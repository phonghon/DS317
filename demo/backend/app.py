"""FastAPI backend for the BAF fraud demo.

    uvicorn app:app --app-dir demo/backend --port 8000

Endpoints (all under /api):
  GET  /overview        model, split, threshold, month 6/7 results
  GET  /schema          input fields for the scoring form
  GET  /samples         month-7 applications to try (with true label)
  POST /predict         score one or more applications (JSON)
  POST /predict-csv     score an uploaded CSV
  GET  /experiments     every Vn_bi_metrics.csv found, merged
If demo/frontend/dist exists it is served at / as well.
"""

from __future__ import annotations

import hashlib
import hmac
import io
import secrets
import json
import os
import sys
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from uuid import uuid4
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
from fastapi import FastAPI, File, Header, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "src"))
import baf  # noqa: E402

if __package__:
    from .applications import Application, OPTIONS, SAMPLES_BY_SCENARIO, convert
else:
    from applications import Application, OPTIONS, SAMPLES_BY_SCENARIO, convert

ARTIFACTS = HERE / "artifacts"
METRICS_DIR = Path(os.environ.get("BI_METRICS_DIR", HERE.parent / "data" / "bi_metrics"))
DIST = HERE.parent / "frontend" / "dist"

SCENARIOS = {
    "V1": {"missing": "Giữ nguyên ô thiếu", "imbalance": "Không xử lý", "ratio": None},
    "V2": {"missing": "Điền trung vị", "imbalance": "Không xử lý", "ratio": None},
    "V3": {"missing": "Giữ nguyên ô thiếu", "imbalance": "ROS", "ratio": 0.10},
    "V4": {"missing": "Điền trung vị", "imbalance": "ROS", "ratio": 0.10},
    "V5": {"missing": "Điền trung vị", "imbalance": "SMOTENC", "ratio": 0.10},
    "V6": {"missing": "Điền trung vị", "imbalance": "SMOTENC", "ratio": 0.05},
}
PAIRS = [
    {"a": "V1", "b": "V2", "question": "Giữ ô thiếu hay điền trung vị?"},
    {"a": "V2", "b": "V4", "question": "Có nên nhân bản mẫu gian lận (ROS)?"},
    {"a": "V4", "b": "V5", "question": "ROS hay SMOTENC ở cùng tỷ lệ 0,10?"},
    {"a": "V5", "b": "V6", "question": "SMOTENC 0,10 hay 0,05?"},
    {"a": "V1", "b": "V3", "question": "ROS khi vẫn giữ ô thiếu?"},
]
SUITE_LABELS = {
    "lightgbm": "LightGBM", "losses": "Hàm mất mát", "meta": "Meta-weighting",
    "xgboost": "XGBoost", "lsr": "LSR",
}


def load_artifacts():
    if not (ARTIFACTS / "model.txt").is_file():
        raise RuntimeError("Chưa có mô hình. Chạy: python demo/backend/train_model.py --data <Base.csv>")
    meta = json.loads((ARTIFACTS / "meta.json").read_text(encoding="utf-8"))
    booster = lgb.Booster(model_str=(ARTIFACTS / "model.txt").read_text(encoding="utf-8"))
    samples = pd.read_csv(ARTIFACTS / "samples.csv")
    return meta, booster, samples


META, BOOSTER, SAMPLES = load_artifacts()
FEATURES = META["feature_order"]
SCHEMA = {f["name"]: f for f in META["schema"]}

app = FastAPI(title="BAF Fraud Demo – Nhóm 7 DS317")


@app.middleware("http")
async def local_web_requests(request: Request, call_next):
    origin = request.headers.get("origin")
    if request.method == "POST" and origin:
        allowed = {str(request.base_url).rstrip("/"), "http://localhost:5173", "http://127.0.0.1:5173"}
        if origin not in allowed:
            return JSONResponse({"detail": "Nguồn yêu cầu không được phép."}, status_code=403)
    return await call_next(request)




def prepare(records: list[dict]) -> pd.DataFrame:
    raw = pd.DataFrame(records)
    missing = [c for c in FEATURES if c not in raw.columns]
    if missing:
        raise HTTPException(422, f"Thiếu cột: {', '.join(missing)}")
    raw = raw[FEATURES].copy()
    raw["fraud_bool"], raw["month"] = 0, 0
    invalid = []
    for column in FEATURES:
        if column in baf.CATEGORICAL_COLUMNS:
            bad = ~raw[column].isin(META["categorical_vocab"][column])
        else:
            values = pd.to_numeric(raw[column], errors="coerce")
            bad = (raw[column].notna() & values.isna()) | np.isinf(values)
            if SCHEMA[column].get("min") == 0 and SCHEMA[column].get("max") == 1:
                bad |= values.notna() & ~values.isin([0, 1])
            if SCHEMA[column]["type"] == "integer":
                bad |= values.notna() & values.mod(1).ne(0)
        if bad.any():
            invalid.append(f"{column} (dòng {', '.join(map(str, np.flatnonzero(bad)[:5] + 1))})")
    if invalid:
        raise HTTPException(422, "Giá trị không hợp lệ: " + "; ".join(invalid))
    for column in baf.CATEGORICAL_COLUMNS:
        raw[column] = raw[column].astype(str)
    try:
        features = baf.clean_features(raw)
    except (ValueError, TypeError) as error:
        raise HTTPException(422, f"Giá trị không hợp lệ: {error}") from error
    if encoding := META.get("encoding"):
        numeric = features[encoding["numeric"]].to_numpy(dtype=np.float32)
        numeric -= np.asarray(encoding["mean"])
        numeric /= np.asarray(encoding["scale"])
        scaled = numeric
        arrays = [scaled]
        for column in encoding["categorical"]:
            values = META["categorical_vocab"][column]
            codes = pd.Categorical(features[column].astype(str), categories=values).codes + 1
            arrays.append(np.eye(len(values) + 1, dtype=np.float32)[codes])
        return np.column_stack(arrays)
    for column, values in META["categorical_vocab"].items():
        unknown = set(features[column].dropna()) - set(values)
        if unknown:
            raise HTTPException(422, f"{column}: giá trị lạ {sorted(unknown)}")
        features[column] = features[column].astype(pd.CategoricalDtype(categories=values))
    return features


def score(records: list[dict], top_k: int = 6) -> list[dict]:
    features = prepare(records)
    probs = BOOSTER.predict(features).astype(np.float32)
    contrib = BOOSTER.predict(features, pred_contrib=True)  # log-odds, last column = bias
    names = FEATURES
    display = baf.clean_features(pd.DataFrame(records).assign(fraud_bool=0, month=0)[FEATURES + ["fraud_bool", "month"]])
    if encoding := META.get("encoding"):
        names = encoding["numeric"] + encoding["categorical"]
        lengths = [1] * len(encoding["numeric"]) + [len(META["categorical_vocab"][c]) + 1 for c in encoding["categorical"]]
        offsets = np.cumsum([0] + lengths)[:-1]
        contrib = np.column_stack([np.add.reduceat(contrib[:, :-1], offsets, axis=1), contrib[:, -1]])
    results = []
    for i, p in enumerate(probs):
        row = contrib[i, :-1]
        order = np.argsort(-np.abs(row))[:top_k]
        results.append({
            "probability": float(p),
            "alert": bool(p >= META["threshold"]),
            "risk_ratio": float(p / META["threshold"]),
            "base_logit": float(contrib[i, -1]),
            "drivers": [{
                "feature": names[j],
                "value": None if pd.isna(display.iloc[i][names[j]]) else str(display.iloc[i][names[j]]),
                "contribution": float(row[j]),
            } for j in order],
        })
    return results


class PredictRequest(BaseModel):
    records: list[dict]


@app.get("/api/overview")
def overview():
    keys = ("model", "seed", "params", "fit_seconds", "threshold", "max_fpr", "older_age",
            "split", "metrics", "months", "pr_curve_test", "importance")
    return {k: META[k] for k in keys}


@app.get("/api/schema")
def schema():
    return {"fields": META["schema"]}


SAMPLE_PROBS = BOOSTER.predict(prepare(SAMPLES.to_dict(orient="records")))


@app.get("/api/samples")
def samples():
    rows = json.loads(SAMPLES.to_json(orient="records"))
    for row, p in zip(rows, SAMPLE_PROBS):
        row["model_alert"] = bool(p >= META["threshold"])
    return {"rows": rows}


@app.post("/api/predict")
def predict(request: PredictRequest):
    if not request.records:
        raise HTTPException(422, "Không có hồ sơ nào")
    if len(request.records) > 5000:
        raise HTTPException(413, "Tối đa 5000 hồ sơ mỗi lần")
    return {"threshold": META["threshold"], "results": score(request.records)}


@app.post("/api/predict-csv")
async def predict_csv(file: UploadFile = File(...), enqueue: bool = False):
    content = await file.read(20 * 1024 * 1024 + 1)
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(413, "File tối đa 20 MB")
    try:
        frame = pd.read_csv(io.BytesIO(content))
    except Exception as error:  # noqa: BLE001
        raise HTTPException(422, f"Không đọc được CSV: {error}") from error
    if frame.empty:
        raise HTTPException(422, "CSV không có hồ sơ.")
    if len(frame) > 5000:
        raise HTTPException(413, "Tối đa 5000 hồ sơ mỗi lần")
    if "fraud_bool" in frame and not frame["fraud_bool"].isin([0, 1]).all():
        raise HTTPException(422, "Cột fraud_bool chỉ nhận 0 hoặc 1.")
    results = score(frame.to_dict(orient="records"), top_k=3)
    ids = frame["application_id"].astype(str).str.slice(0, 100).tolist() if "application_id" in frame else \
        [str(i + 1) for i in range(len(frame))]
    labels = frame["fraud_bool"].tolist() if "fraud_bool" in frame else [None] * len(frame)
    rows = [{"id": i, "label": l, **r} for i, l, r in zip(ids, labels, results)]
    summary = {"n": len(rows), "alerts": sum(r["alert"] for r in rows)}
    if "fraud_bool" in frame:
        y = frame["fraud_bool"].to_numpy()
        a = np.array([r["alert"] for r in rows])
        summary |= {"fraud": int(y.sum()), "caught": int((a & (y == 1)).sum()),
                    "false_alerts": int((a & (y == 0)).sum())}
    if enqueue:
        from uuid import uuid4

        at = datetime.now(timezone.utc).isoformat(timespec="seconds")
        alerts = [{"id": f"CSV-{uuid4().hex[:12]}", "submitted_at": at,
                   "probability": row["probability"],
                   "drivers": [{**driver, "value": None} for driver in row["drivers"]]}
                  for row in rows if row["alert"]]
        with database() as conn:
            conn.executemany("INSERT INTO uploads VALUES (?,?)",
                             [(item["id"], json.dumps(item, ensure_ascii=False)) for item in alerts])
        summary["enqueued"] = len(alerts)
    return {"threshold": META["threshold"], "summary": summary, "rows": rows}


@app.get("/api/experiments")
def experiments():
    files = sorted(METRICS_DIR.glob("V*_bi_metrics.csv"))
    if not files:
        return {"versions": [], "rows": [], "scenarios": SCENARIOS, "pairs": PAIRS}
    frame = pd.concat([pd.read_csv(f) for f in files], ignore_index=True)
    frame = frame.drop(columns=["base_sha256", "partition_sha256", "protocol_sha256", "mode"],
                       errors="ignore")
    frame = frame.replace([np.inf, -np.inf], np.nan).astype(object).where(frame.notna(), None)
    return {
        "versions": sorted(frame["version"].unique().tolist()),
        "expected_versions": list(SCENARIOS),
        "scenarios": SCENARIOS,
        "pairs": PAIRS,
        "suites": SUITE_LABELS,
        "rows": frame.to_dict(orient="records"),
    }


# ---------------------------------------------------------------- review app
# A simulated working day (1/30 of month 7, see train_model.py) scored once at startup.
DAY = pd.read_csv(ARTIFACTS / "day.csv")
DAY_RESULTS = score(DAY.to_dict(orient="records"), top_k=8)
DAY_INDEX = {aid: i for i, aid in enumerate(DAY["application_id"])}
STATE = Path(os.environ.get("DEMO_STATE_DIR", ARTIFACTS))
STATE.mkdir(parents=True, exist_ok=True)
DB = STATE / "review.sqlite3"
ACTIONS = ("approve", "verify", "reject")


@contextmanager
def database():
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    try:
        with conn:
            yield conn
    finally:
        conn.close()


with database() as conn:
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS history (
            sequence INTEGER PRIMARY KEY, case_id TEXT, action TEXT, note TEXT, at TEXT,
            threshold REAL, model TEXT
        );
        CREATE TABLE IF NOT EXISTS uploads (case_id TEXT PRIMARY KEY, payload TEXT);
        CREATE TABLE IF NOT EXISTS applications (
            case_id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, payload TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS migrations (id TEXT PRIMARY KEY);
    """)
    legacy = ARTIFACTS / "decisions.json"
    if legacy.is_file() and not conn.execute("SELECT 1 FROM migrations WHERE id='json-v1'").fetchone():
        conn.executemany(
            "INSERT INTO history(case_id,action,note,at,threshold,model) VALUES (?,?,?,?,?,?)",
            [(key, item["action"], item["note"], item["at"], META["threshold"], META["model"])
             for key, item in json.loads(legacy.read_text(encoding="utf-8")).items()],
        )
        conn.execute("INSERT INTO migrations VALUES ('json-v1')")


def _decisions():
    with database() as conn:
        return {row["case_id"]: dict(row) for row in conn.execute("""
            SELECT * FROM history WHERE sequence IN
            (SELECT max(sequence) FROM history GROUP BY case_id) AND action IS NOT NULL
        """)}


def _uploads():
    with database() as conn:
        return [json.loads(row["payload"]) for row in conn.execute("SELECT payload FROM uploads")]


def _applications(case_id=None):
    with database() as conn:
        query = "SELECT payload FROM applications"
        rows = conn.execute(query) if case_id is None else conn.execute(query + " WHERE case_id=?", (case_id,))
        return [json.loads(row["payload"]) for row in rows]


def scenario_base(scenario):
    ordered = np.argsort(SAMPLE_PROBS, kind="stable")
    index = round((len(ordered) - 1) * OPTIONS["scenarios"][scenario]["quantile"])
    raw = SAMPLES.iloc[ordered[index]][FEATURES].to_dict()
    return {key: None if pd.isna(value) else value for key, value in raw.items()}


@app.get("/api/demo/scenarios")
def demo_scenarios():
    return {"employment": OPTIONS["employment"], "housing": OPTIONS["housing"],
            "scenarios": {key: {"label": spec["label"]} for key, spec in OPTIONS["scenarios"].items()},
            "samples": {key: [{field: value for field, value in sample.items() if field != "signals"}
                              for sample in samples] for key, samples in SAMPLES_BY_SCENARIO.items()}}


def token_digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


@app.post("/api/applications", status_code=201)
def submit_application(form: Application, request: Request):
    now = datetime.now(timezone.utc)
    record, origins, masked = convert(form, scenario_base(form.scenario),
                                      request.headers.get("user-agent", ""), now)
    result = score([record])[0]
    case_id = f"APP-{uuid4().hex[:12].upper()}"
    token = secrets.token_urlsafe(32)
    item = {"id": case_id, "submitted_at": now.isoformat(), "record": record, "origins": origins,
            "registration": masked, "threshold": META["threshold"], **result}
    with database() as conn:
        conn.execute("INSERT INTO applications VALUES (?,?,?)",
                     (case_id, token_digest(token), json.dumps(item, ensure_ascii=False)))
    return {"id": case_id, "token": token, "status": "review" if result["alert"] else "received"}


@app.get("/api/applications/{case_id}/status")
def application_status(case_id: str, authorization: str = Header(default="")):
    with database() as conn:
        row = conn.execute("SELECT * FROM applications WHERE case_id=?", (case_id,)).fetchone()
        if row is None or not authorization.startswith("Bearer ") or not hmac.compare_digest(
            row["token_hash"], token_digest(authorization.removeprefix("Bearer "))
        ):
            raise HTTPException(404, "Không tìm thấy hồ sơ hoặc mã truy cập không hợp lệ.")
        item = json.loads(row["payload"])
        decision = conn.execute("SELECT action FROM history WHERE case_id=? ORDER BY sequence DESC LIMIT 1",
                                (case_id,)).fetchone()
    status = (decision["action"] if decision else None) or ("review" if item["alert"] else "received")
    return JSONResponse({"id": case_id, "status": status}, headers={"Cache-Control": "no-store"})


def application_summary(item, decisions):
    preview = {k: item[k] for k in ("id", "submitted_at", "probability", "drivers")}
    return {**upload_summary(preview, decisions, item["threshold"]), "source": "WEB",
            "submitted_at": item["submitted_at"], "age": item["record"]["customer_age"],
            "device_os": item["record"]["device_os"], "payment_type": item["record"]["payment_type"],
            "registration": item["registration"], "threshold": item["threshold"], "alert": item["alert"]}


@app.get("/api/review/alerts")
def review_alerts():
    decisions = _decisions()
    return {"cases": [application_summary(item, decisions) for item in _applications() if item["alert"]]}


def _level(ratio: float) -> str:
    return "critical" if ratio >= 4 else "high" if ratio >= 2 else "review"


def _case_summary(i: int, decisions: dict, threshold: float) -> dict:
    row, res = DAY.iloc[i], DAY_RESULTS[i]
    aid = row["application_id"]
    return {
        "id": aid,
        "submitted_at": row["submitted_at"],
        "probability": res["probability"],
        "risk_ratio": res["probability"] / threshold,
        "level": _level(res["probability"] / threshold),
        "age": int(row["customer_age"]),
        "source": row["source"],
        "device_os": row["device_os"],
        "payment_type": row["payment_type"],
        "reasons": [d["feature"] for d in res["drivers"] if d["contribution"] > 0][:3],
        "decision": decisions.get(aid),
    }


def _queue_sort_key(case):
    # Legacy CSV and the BAF demonstration day only have a time of day.
    submitted = case["submitted_at"]
    if len(submitted) > 5:
        return (0, -datetime.fromisoformat(submitted).timestamp())
    return (1, -case["probability"])


@app.get("/api/review/queue")
def review_queue(threshold: float | None = None):
    threshold = META["threshold"] if threshold is None else threshold
    if not 0 < threshold < 1:
        raise HTTPException(422, "Ngưỡng phải nằm trong (0, 1)")
    decisions = _decisions()
    flagged = [i for i, r in enumerate(DAY_RESULTS) if r["probability"] >= threshold]
    cases = [_case_summary(i, decisions, threshold) for i in flagged]
    uploads = _uploads()
    cases.extend(upload_summary(item, decisions, threshold) for item in uploads if item["probability"] >= threshold)
    applications = _applications()
    cases.extend(application_summary(item, decisions) for item in applications)
    cases.sort(key=_queue_sort_key)
    alerts = [case for case in cases if case.get("alert", True)]
    by_action = {a: sum(1 for c in alerts if c["decision"] and c["decision"]["action"] == a) for a in ACTIONS}
    decided = sum(by_action.values())
    return {
        "threshold": threshold,
        "default_threshold": META["threshold"],
        "day": {"n": len(DAY) + len(uploads) + len(applications), "flagged": len(alerts), "decided": decided,
                "pending": len(alerts) - decided, "received": len(cases) - len(alerts), "by_action": by_action},
        "cases": cases,
    }


@app.get("/api/review/case/{case_id}")
def review_case(case_id: str, threshold: float | None = None):
    threshold = checked_threshold(threshold)
    if case_id not in DAY_INDEX:
        applications = _applications(case_id)
        if applications:
            item = applications[0]
            return {**application_summary(item, _decisions()), "record": item["record"],
                    "origins": item["origins"], "label": None}
        item = next((item for item in _uploads() if item["id"] == case_id), None)
        if item is None:
            raise HTTPException(404, "Không tìm thấy hồ sơ")
        return {**upload_summary(item, _decisions(), threshold), "drivers": item["drivers"], "record": {}, "label": None}
    i = DAY_INDEX[case_id]
    row = DAY.iloc[i]
    record = {c: (None if pd.isna(row[c]) else row[c].item() if hasattr(row[c], "item") else row[c])
              for c in FEATURES}
    return {
        **_case_summary(i, _decisions(), threshold),
        "drivers": DAY_RESULTS[i]["drivers"],
        "record": record,
        "label": int(row["fraud_bool"]),
    }


class Decision(BaseModel):
    action: str | None
    note: str = ""
    threshold: float | None = None


@app.post("/api/review/case/{case_id}/decision")
def review_decide(case_id: str, decision: Decision):
    applications = _applications(case_id)
    if applications and not applications[0]["alert"]:
        raise HTTPException(409, "Hồ sơ dưới ngưỡng cảnh báo và không cần quyết định rà soát.")
    if case_id not in DAY_INDEX and not applications and not any(item["id"] == case_id for item in _uploads()):
        raise HTTPException(404, "Không tìm thấy hồ sơ")
    if decision.action is not None and decision.action not in ACTIONS:
        raise HTTPException(422, "Quyết định không hợp lệ")
    threshold = checked_threshold(decision.threshold)
    if applications:
        threshold = applications[0]["threshold"]
    at = datetime.now().astimezone().isoformat(timespec="seconds")
    with database() as conn:
        conn.execute(
            "INSERT INTO history(case_id,action,note,at,threshold,model) VALUES (?,?,?,?,?,?)",
            (case_id, decision.action, decision.note[:500], at, threshold, META["model"]),
        )
    return {"ok": True, "decision": _decisions().get(case_id)}


@app.get("/api/review/history")
def history():
    with database() as conn:
        return {"rows": [dict(row) for row in conn.execute("SELECT * FROM history ORDER BY sequence DESC")]}


@app.post("/api/review/reset")
def review_reset():
    with database() as conn:
        conn.execute("DELETE FROM history")
        conn.execute("DELETE FROM uploads")
        conn.execute("DELETE FROM applications")
    return {"ok": True}


def checked_threshold(threshold):
    threshold = META["threshold"] if threshold is None else threshold
    if not 0 < threshold < 1:
        raise HTTPException(422, "Ngưỡng phải nằm trong (0, 1)")
    return threshold


def upload_summary(item, decisions, threshold):
    ratio = item["probability"] / threshold
    return {**item, "source": "CSV", "risk_ratio": ratio, "level": _level(ratio),
            "decision": decisions.get(item["id"]), "age": 0, "device_os": "", "payment_type": "",
            "reasons": [driver["feature"] for driver in item["drivers"] if driver["contribution"] > 0][:3]}


@app.get("/api/review/threshold-curve")
def review_threshold_curve():
    return {"default_threshold": META["threshold"], "max_fpr": META["max_fpr"],
            "daily_applications": len(DAY),
            "prevalence": META["months"]["6"]["fraud"] / META["months"]["6"]["n"],
            "curve": META["threshold_curve"]}


REPORT = ROOT / "results" / "report"


def report_rows(filename):
    frame = pd.read_csv(REPORT / filename).astype(object)
    return frame.where(frame.notna(), None).to_dict("records")


@app.get("/api/health")
def health():
    return {"ok": True, "model": META["model"], "verified": META.get("verified", False)}


@app.get("/api/dashboard/analytics")
def dashboard_analytics():
    path = HERE.parent / "data" / "dashboard.json"
    if not path.is_file():
        raise HTTPException(503, "Chưa có thống kê dashboard. Hãy chạy build_dashboard.py.")
    return FileResponse(path, media_type="application/json")


@app.get("/api/eda")
def eda():
    profile = ARTIFACTS / "eda.json"
    return {"months": report_rows("eda/class_by_month.csv"), "missing": report_rows("eda/missing_by_feature.csv"),
            "partitions": report_rows("data_versions/partition_counts.csv"), "scenarios": SCENARIOS,
            "fields": META["schema"], "profile": json.loads(profile.read_text(encoding="utf-8")) if profile.is_file() else {}}


@app.get("/api/evaluation")
def evaluation():
    keys = ("metrics", "months", "pr_curve_test", "roc_curve_test", "importance", "shap_summary",
            "score_histogram", "comparison", "verified", "seed")
    return {key: META.get(key) for key in keys}


@app.get("/api/ccrw-e")
def ccrw_e():
    return {name: report_rows(f"ccrw_e/{name}.csv") for name in
            ("pilot_month_6", "pilot_month_7", "rolling_next_month", "error_slices_by_seed")}


@app.get("/api/monitoring")
def monitoring():
    return {"months": META["months"], "groups": META.get("monitoring", []),
            "monthly": report_rows("eda/class_by_month.csv")}


@app.get("/api/simulation")
def simulation():
    return review_threshold_curve()


@app.get("/app.html", include_in_schema=False)
def old_review():
    return RedirectResponse("/#queue")


@app.get("/bi_dashboard.html", include_in_schema=False)
def old_bi():
    return RedirectResponse("/#overview")


if DIST.is_dir():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="frontend")
