"""FastAPI backend for the BAF fraud demo.

    uvicorn app:app --app-dir demo/backend --port 8000

Endpoints (all under /api):
  GET  /overview        model, split, threshold, month 6/7 results
  GET  /schema          input fields for the scoring form
  GET  /samples         month-7 applications to try (with true label)
  POST /predict         score one or more applications (JSON)
  POST /predict-csv     score an uploaded CSV
  GET  /experiments     every Vn_bi_metrics.csv found, merged
  GET  /dashboard       BAF Base aggregates for the data dashboard (build_dashboard.py)
  POST /applications    online account application -> scored -> review queue
  GET  /review/...      analyst review queue, case detail, decisions, threshold curve
If demo/frontend/dist exists it is served at / as well.
"""

from __future__ import annotations

import hashlib
import hmac
import io
import json
import os
import secrets
import sys
import threading
from datetime import datetime, timezone
from pathlib import Path

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd
from fastapi import FastAPI, File, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import pipeline  # noqa: E402  (adds src/ and supplement/ to sys.path)
from pipeline import baf  # noqa: E402
import applications  # noqa: E402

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
    if not (ARTIFACTS / "encoder.joblib").is_file():
        raise RuntimeError("Chưa có mô hình. Chạy: python demo/backend/train_model.py --data <Base.csv>")
    meta = json.loads((ARTIFACTS / "meta.json").read_text(encoding="utf-8"))
    booster = lgb.Booster(model_str=(ARTIFACTS / "model.txt").read_text(encoding="utf-8"))
    encoder = joblib.load(ARTIFACTS / "encoder.joblib")
    samples = pd.read_csv(ARTIFACTS / "samples.csv")
    return meta, booster, encoder, samples


META, BOOSTER, ENCODER, SAMPLES = load_artifacts()
FEATURES = META["feature_order"]
# SHAP is computed per matrix column (scaled numerics + one-hot blocks); sum it back per input field.
OWNER_INDEX = pd.Index(FEATURES).get_indexer(pipeline.column_owners(ENCODER))
SCHEMA = {f["name"]: f for f in META["schema"]}

app = FastAPI(title="BAF Fraud Demo – Nhóm 7 DS317")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


def prepare(records: list[dict]) -> pd.DataFrame:
    raw = pd.DataFrame(records)
    missing = [c for c in FEATURES if c not in raw.columns]
    if missing:
        raise HTTPException(422, f"Thiếu cột: {', '.join(missing)}")
    raw = raw[FEATURES].copy()
    raw["fraud_bool"], raw["month"] = 0, 0
    for column in baf.CATEGORICAL_COLUMNS:
        raw[column] = raw[column].astype(str)
    try:
        features = baf.clean_features(raw)
    except (ValueError, TypeError) as error:
        raise HTTPException(422, f"Giá trị không hợp lệ: {error}") from error
    for column, values in META["categorical_vocab"].items():
        unknown = set(features[column].dropna()) - set(values)
        if unknown:
            raise HTTPException(422, f"{column}: giá trị lạ {sorted(unknown)}")
    return features


def score(records: list[dict], top_k: int = 6) -> list[dict]:
    """Same path as training: baf.clean_features -> group's V1 Preprocessing -> LightGBM."""
    features = prepare(records)
    x = pipeline.matrix(ENCODER, features)
    probs = BOOSTER.predict(x)
    raw = BOOSTER.predict(x, pred_contrib=True)  # log-odds per matrix column, last column = bias
    contrib = np.zeros((len(x), len(FEATURES)))
    np.add.at(contrib.T, OWNER_INDEX, raw[:, :-1].T)
    results = []
    for i, p in enumerate(probs):
        row = contrib[i]
        order = np.argsort(-np.abs(row))[:top_k]
        results.append({
            "probability": float(p),
            "alert": bool(p >= META["threshold"]),
            "risk_ratio": float(p / META["threshold"]),
            "base_logit": float(raw[i, -1]),
            "drivers": [{
                "feature": FEATURES[j],
                "value": None if pd.isna(features.iloc[i, j]) else str(features.iloc[i, j]),
                "contribution": float(row[j]),
            } for j in order],
        })
    return results


class PredictRequest(BaseModel):
    records: list[dict]


@app.get("/api/overview")
def overview():
    keys = ("model", "seed", "params", "fit_seconds", "threshold", "max_fpr", "older_age",
            "split", "metrics", "months", "pr_curve_test", "roc_curve_test", "score_histogram_test",
            "importance", "report_check")
    return {k: META[k] for k in keys}


@app.get("/api/schema")
def schema():
    return {"fields": META["schema"]}


SAMPLE_PROBS = BOOSTER.predict(pipeline.matrix(ENCODER, prepare(SAMPLES.to_dict(orient="records"))))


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
async def predict_csv(file: UploadFile = File(...)):
    content = await file.read()
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(413, "File tối đa 20 MB")
    try:
        frame = pd.read_csv(io.BytesIO(content))
    except Exception as error:  # noqa: BLE001
        raise HTTPException(422, f"Không đọc được CSV: {error}") from error
    if len(frame) > 5000:
        raise HTTPException(413, "Tối đa 5000 hồ sơ mỗi lần")
    results = score(frame.to_dict(orient="records"), top_k=3)
    ids = frame["application_id"].astype(str).tolist() if "application_id" in frame else \
        [str(i + 1) for i in range(len(frame))]
    labels = frame["fraud_bool"].tolist() if "fraud_bool" in frame else [None] * len(frame)
    rows = [{"id": i, "label": l, **r} for i, l, r in zip(ids, labels, results)]
    summary = {"n": len(rows), "alerts": sum(r["alert"] for r in rows)}
    if "fraud_bool" in frame:
        y = frame["fraud_bool"].to_numpy()
        a = np.array([r["alert"] for r in rows])
        summary |= {"fraud": int(y.sum()), "caught": int((a & (y == 1)).sum()),
                    "false_alerts": int((a & (y == 0)).sum())}
    return {"threshold": META["threshold"], "summary": summary, "rows": rows}


@app.get("/api/dashboard")
def dashboard():
    path = HERE.parent / "data" / "dashboard.json"
    if not path.is_file():
        raise HTTPException(503, "Chưa có số liệu dashboard. Chạy: python demo/backend/build_dashboard.py --data <Base.csv>")
    return FileResponse(path, media_type="application/json")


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
DECISIONS_FILE = ARTIFACTS / "decisions.json"
WEB_FILE = ARTIFACTS / "web_applications.json"
ACTIONS = {"approve", "verify", "reject"}
_lock = threading.Lock()


def _decisions() -> dict:
    if DECISIONS_FILE.is_file():
        return json.loads(DECISIONS_FILE.read_text(encoding="utf-8"))
    return {}


def _web() -> dict:
    if WEB_FILE.is_file():
        return json.loads(WEB_FILE.read_text(encoding="utf-8"))
    return {}


def _level(ratio: float) -> str:
    return "critical" if ratio >= 4 else "high" if ratio >= 2 else "review"


def _summary(aid: str, submitted_at: str, record: dict, res: dict, decisions: dict, threshold: float) -> dict:
    return {
        "id": aid,
        "submitted_at": submitted_at,
        "probability": res["probability"],
        "risk_ratio": res["probability"] / threshold,
        "level": _level(res["probability"] / threshold),
        "age": int(record["customer_age"]),
        "source": record["source"],
        "device_os": record["device_os"],
        "payment_type": record["payment_type"],
        "reasons": [d["feature"] for d in res["drivers"] if d["contribution"] > 0][:3],
        "decision": decisions.get(aid),
        "web": aid.startswith("WEB-"),
    }


def _day_record(i: int) -> dict:
    row = DAY.iloc[i]
    return {c: (None if pd.isna(row[c]) else row[c].item() if hasattr(row[c], "item") else row[c])
            for c in FEATURES}


def _all_cases(decisions: dict, threshold: float) -> list[dict]:
    day = [_summary(aid, DAY.at[i, "submitted_at"], _day_record(i), DAY_RESULTS[i], decisions, threshold)
           for aid, i in DAY_INDEX.items()]
    web = [_summary(aid, item["submitted_at"], item["record"], item["result"], decisions, threshold)
           for aid, item in _web().items()]
    return day + web


@app.get("/api/review/queue")
def review_queue(threshold: float | None = None):
    threshold = META["threshold"] if threshold is None else threshold
    if not 0 < threshold < 1:
        raise HTTPException(422, "Ngưỡng phải nằm trong (0, 1)")
    decisions = _decisions()
    every = _all_cases(decisions, threshold)
    cases = sorted((c for c in every if c["probability"] >= threshold), key=lambda c: -c["probability"])
    by_action = {a: sum(1 for c in cases if c["decision"] and c["decision"]["action"] == a) for a in ACTIONS}
    decided = sum(by_action.values())
    return {
        "threshold": threshold,
        "default_threshold": META["threshold"],
        "day": {"n": len(every), "web": sum(c["web"] for c in every), "flagged": len(cases),
                "decided": decided, "pending": len(cases) - decided, "by_action": by_action},
        "cases": cases,
    }


@app.get("/api/review/case/{case_id}")
def review_case(case_id: str, threshold: float | None = None):
    threshold = META["threshold"] if threshold is None else threshold
    decisions = _decisions()
    if case_id in DAY_INDEX:
        i = DAY_INDEX[case_id]
        record, res = _day_record(i), DAY_RESULTS[i]
        return {**_summary(case_id, DAY.at[i, "submitted_at"], record, res, decisions, threshold),
                "drivers": res["drivers"], "record": record, "label": int(DAY.at[i, "fraud_bool"])}
    item = _web().get(case_id)
    if item is None:
        raise HTTPException(404, "Không tìm thấy hồ sơ")
    return {**_summary(case_id, item["submitted_at"], item["record"], item["result"], decisions, threshold),
            "drivers": item["result"]["drivers"], "record": item["record"], "label": None,
            "origins": item["origins"], "registration": item["registration"], "base_id": item["base_id"]}


class Decision(BaseModel):
    action: str | None
    note: str = ""


@app.post("/api/review/case/{case_id}/decision")
def review_decide(case_id: str, decision: Decision):
    if case_id not in DAY_INDEX and case_id not in _web():
        raise HTTPException(404, "Không tìm thấy hồ sơ")
    if decision.action is not None and decision.action not in ACTIONS:
        raise HTTPException(422, f"Quyết định phải là một trong {sorted(ACTIONS)}")
    with _lock:
        decisions = _decisions()
        if decision.action is None:
            decisions.pop(case_id, None)
        else:
            decisions[case_id] = {"action": decision.action, "note": decision.note[:500],
                                  "at": datetime.now().strftime("%H:%M")}
        DECISIONS_FILE.write_text(json.dumps(decisions, ensure_ascii=False, indent=1), encoding="utf-8")
    return {"ok": True, "decision": decisions.get(case_id)}


@app.post("/api/review/reset")
def review_reset():
    """Start the working day over: clear decisions and online applications."""
    with _lock:
        DECISIONS_FILE.unlink(missing_ok=True)
        WEB_FILE.unlink(missing_ok=True)
    return {"ok": True}


# ------------------------------------------------------- online applications
# Background profiles: real month-7 applications that the model scores well below
# ("typical") or well above ("unusual") the threshold. See applications.py.
PROFILES = {
    "typical": [i for i, p in enumerate(SAMPLE_PROBS) if p < META["threshold"] / 2],
    "unusual": [i for i, p in enumerate(SAMPLE_PROBS) if p >= META["threshold"] * 2],
}
_rng = secrets.SystemRandom()


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


@app.post("/api/applications", status_code=201)
def submit_application(form: applications.Application, request: Request):
    now = datetime.now(timezone.utc)
    i = _rng.choice(PROFILES[form.profile])
    base = {c: (None if pd.isna(v) else v.item() if hasattr(v, "item") else v)
            for c, v in SAMPLES.iloc[i][FEATURES].items()}
    record, origins, registration = applications.convert(
        form, base, SCHEMA, request.headers.get("user-agent", ""), now)
    result = score([record], top_k=8)[0]
    case_id = f"WEB-{secrets.token_hex(3).upper()}"
    token = secrets.token_urlsafe(24)
    with _lock:
        web = _web()
        web[case_id] = {"token": _digest(token), "submitted_at": datetime.now().strftime("%H:%M"),
                        "record": record, "origins": origins, "registration": registration,
                        "base_id": SAMPLES.at[i, "application_id"], "result": result}
        WEB_FILE.write_text(json.dumps(web, ensure_ascii=False), encoding="utf-8")
    return {"id": case_id, "token": token}


@app.get("/api/applications/{case_id}/status")
def application_status(case_id: str, authorization: str = Header(default="")):
    item = _web().get(case_id)
    if item is None or not hmac.compare_digest(item["token"], _digest(authorization.removeprefix("Bearer "))):
        raise HTTPException(404, "Không tìm thấy hồ sơ hoặc mã tra cứu không đúng.")
    decision = _decisions().get(case_id)
    # Applications under the threshold go straight through; held ones wait for an analyst.
    status = decision["action"] if decision else "pending" if item["result"]["alert"] else "approve"
    return {"id": case_id, "status": status, "decided_by": "analyst" if decision else "auto"}


@app.get("/api/review/threshold-curve")
def review_threshold_curve():
    return {"default_threshold": META["threshold"], "max_fpr": META["max_fpr"],
            "daily_applications": len(DAY), "curve": THRESHOLD_CURVE}


@app.get("/app.html", include_in_schema=False)
def old_review_app():
    return RedirectResponse("/#queue")


if DIST.is_dir():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="frontend")
