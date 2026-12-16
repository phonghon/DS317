"""API tests for the demo, mapped to the course's demo requirements.

    python -m pip install -r demo/tests/requirements.txt
    python -m pytest demo/tests -q

Needs the trained artifacts in demo/backend/artifacts (train_model.py), not Base.csv.
Decisions and online applications go to a temporary DEMO_STATE_DIR, so the presenter's
queue is never touched.
"""

import os
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[2]
_state = tempfile.TemporaryDirectory()
os.environ["DEMO_STATE_DIR"] = _state.name
sys.path.insert(0, str(ROOT / "demo" / "backend"))

from fastapi.testclient import TestClient  # noqa: E402

import app as demo  # noqa: E402

client = TestClient(demo.app)
SAMPLES = client.get("/api/samples").json()["rows"]
ALERT = next(r for r in SAMPLES if r["model_alert"])
REPORT = pd.read_csv(ROOT / "results" / "report" / "data_versions" / "bi_metrics.csv")
METRICS = ["ap", "roc_auc", "recall_frozen_threshold", "fpr_frozen_threshold",
           "precision_frozen_threshold", "alert_rate_frozen_threshold"]


def csv_upload(frame: pd.DataFrame):
    return client.post("/api/predict-csv", files={"file": ("x.csv", frame.to_csv(index=False), "text/csv")})


# --- Bắt buộc 3: độ đo trên tập kiểm thử trùng khớp báo cáo ---------------------------
@pytest.mark.parametrize("split,month", [("validation", 6), ("test", 7)])
def test_metrics_match_report_table(split, month):
    shown = client.get("/api/overview").json()["metrics"][split]
    row = REPORT.query("version == 'V1' and method == 'lgbm_none' and seed == 42 and month == @month")
    assert len(row) == 1
    for key in METRICS:
        assert shown[key] == pytest.approx(row.iloc[0][key], abs=1e-6), key


def test_report_check_recorded_at_training():
    check = client.get("/api/overview").json()["report_check"]
    assert check["max_abs_diff"] <= 1e-6


def test_experiment_table_is_complete():
    data = client.get("/api/experiments").json()
    keys = {(r["version"], r["method"], r["seed"], r["month"]) for r in data["rows"]}
    assert len(data["rows"]) == len(keys) == 792
    assert data["versions"] == ["V1", "V2", "V3", "V4", "V5", "V6"]


# --- Bắt buộc 1–2: nạp dữ liệu, tiền xử lý như lúc huấn luyện, chạy mô hình thật -------
def test_predict_json_and_csv_agree():
    single = client.post("/api/predict", json={"records": [ALERT]})
    assert single.status_code == 200, single.text
    result = single.json()["results"][0]
    assert result["alert"] and result["probability"] >= demo.META["threshold"]
    batch = csv_upload(pd.DataFrame([ALERT]))
    assert batch.status_code == 200, batch.text
    assert batch.json()["rows"][0]["probability"] == pytest.approx(result["probability"], abs=1e-12)


def test_shap_drivers_add_up_to_the_score():
    # TreeSHAP contributions summed back to the 30 fields must reproduce the model's log-odds.
    import numpy as np
    full = demo.score([ALERT], top_k=len(demo.FEATURES))[0]
    logit = full["base_logit"] + sum(d["contribution"] for d in full["drivers"])
    assert 1 / (1 + np.exp(-logit)) == pytest.approx(full["probability"], rel=1e-6)


def test_samples_flag_matches_threshold():
    flagged = [r for r in SAMPLES if r["model_alert"]]
    probs = client.post("/api/predict", json={"records": flagged}).json()["results"]
    assert all(p["alert"] for p in probs)


def test_bad_input_is_rejected_with_a_message():
    assert csv_upload(pd.DataFrame({"income": [0.5]})).status_code == 422
    bad = client.post("/api/predict", json={"records": [{**ALERT, "payment_type": "ZZ"}]})
    assert bad.status_code == 422 and "payment_type" in bad.json()["detail"]
    assert client.post("/api/predict", json={"records": []}).status_code == 422


# --- Bắt buộc 4: danh sách cần ưu tiên kèm lý do --------------------------------------
def test_queue_is_sorted_and_explained():
    queue = client.get("/api/review/queue").json()
    probs = [c["probability"] for c in queue["cases"]]
    assert probs == sorted(probs, reverse=True)
    assert all(p >= demo.META["threshold"] for p in probs)
    assert all(c["reasons"] for c in queue["cases"])
    case = client.get(f"/api/review/case/{queue['cases'][0]['id']}").json()
    assert len(case["drivers"]) == 8 and case["label"] in (0, 1)


# --- Khuyến khích: chỉnh tham số và xem tác động --------------------------------------
def test_threshold_controls_queue_size():
    low = client.get("/api/review/queue", params={"threshold": 0.02}).json()["day"]["flagged"]
    mid = client.get("/api/review/queue").json()["day"]["flagged"]
    high = client.get("/api/review/queue", params={"threshold": 0.2}).json()["day"]["flagged"]
    assert low > mid > high
    assert client.get("/api/review/queue", params={"threshold": 0}).status_code == 422


def test_threshold_curve_contains_locked_point():
    data = client.get("/api/review/threshold-curve").json()
    point = next(p for p in data["curve"] if p["threshold"] == data["default_threshold"])
    assert point["fpr"] <= data["max_fpr"]


# --- Luồng nghiệp vụ: khách nộp hồ sơ -> mô hình chấm -> nhân viên quyết định ----------
FORM = {"name": "Nguyễn Văn Thử", "birth": "1990-05-12", "email": "nguyenvanthu@gmail.com",
        "phone": "0912345678", "address": "12 Đường Minh Họa", "residence": "2020-06-01", "bank_months": 24,
        "employment": "CA", "housing": "BE", "income_band": 4, "consent": True}


def application(profile, **changes):
    form = {**FORM, **changes, "profile": profile, "opened_at": datetime.now(timezone.utc).isoformat()}
    response = client.post("/api/applications", json=form, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0)"})
    assert response.status_code == 201, response.text
    return response.json()


def status(app_id, token):
    return client.get(f"/api/applications/{app_id}/status", headers={"Authorization": f"Bearer {token}"})


def test_form_choices_reach_the_model_as_baf_codes():
    client.post("/api/review/reset")
    receipt = application("unusual", employment="CC", housing="BA", income_band=8)
    case = client.get(f"/api/review/case/{receipt['id']}").json()
    assert (case["record"]["employment_status"], case["record"]["housing_status"], case["record"]["income"]) == ("CC", "BA", 0.9)
    assert case["origins"]["housing_status"] == "Khách chọn · quy ước mô phỏng"
    assert case["origins"]["credit_risk_score"] == "Tín hiệu nội bộ mô phỏng"
    assert "Thuê nhà → BA" in case["registration"]["Nhà ở (khách chọn)"]
    # Drivers name the BAF field and its code, never the made-up label.
    assert all("Thuê" not in str(d["value"]) for d in case["drivers"])
    bad = {**FORM, "profile": "typical", "housing": "ZZ", "opened_at": datetime.now(timezone.utc).isoformat()}
    assert client.post("/api/applications", json=bad).status_code == 422
    assert set(client.get("/api/applications/options").json()["housing"]) == {"BA", "BB", "BC", "BD", "BE", "BF", "BG"}
    client.post("/api/review/reset")


def test_online_application_lifecycle():
    client.post("/api/review/reset")
    receipts = [application("typical") for _ in range(3)] + [application("unusual", housing="BA") for _ in range(3)]
    queue_ids = {c["id"] for c in client.get("/api/review/queue").json()["cases"]}
    for r in receipts:
        # Held by the model <=> waiting for an analyst; otherwise approved automatically.
        assert status(r["id"], r["token"]).json()["status"] == ("pending" if r["id"] in queue_ids else "approve")
    unusual = next(r for r in receipts[3:] if r["id"] in queue_ids)
    assert status(unusual["id"], "sai-ma").status_code == 404
    case = client.get(f"/api/review/case/{unusual['id']}").json()
    assert case["record"]["source"] == "INTERNET" and case["record"]["device_os"] == "windows"
    assert case["origins"]

    assert client.post(f"/api/review/case/{unusual['id']}/decision", json={"action": "verify"}).status_code == 200
    assert status(unusual["id"], unusual["token"]).json() == {"id": unusual["id"], "status": "verify", "decided_by": "analyst"}
    assert client.post(f"/api/review/case/{unusual['id']}/decision", json={"action": "ban"}).status_code == 422

    assert client.post("/api/review/reset").status_code == 200
    assert status(unusual["id"], unusual["token"]).status_code == 404


# --- CCRW-E và giám sát ----------------------------------------------------------------
def test_ccrw_e_matches_pilot_csv():
    data = client.get("/api/ccrw-e").json()
    raw = pd.read_csv(ROOT / "results" / "report" / "ccrw_e" / "pilot_month_7.csv")
    for method in ("u", "cw", "ccrw_e"):
        row = next(p for p in data["pilot"] if p["method"] == method and p["month"] == 7)
        assert row["seeds"] == 3
        assert row["ap"] == pytest.approx(raw.loc[raw.method == method, "ap"].mean(), abs=1e-12)
    assert {r["window"] for r in data["rolling_next_month"]} == {"D1", "D2", "D3"}


def test_monitoring_rules():
    data = client.get("/api/monitoring").json()
    checks = {c["name"]: c for c in data["checks"]}
    assert checks["FPR tại ngưỡng đã khóa"]["status"] == "ok"
    assert checks["FPR nhóm ≥ 50 tuổi / nhóm < 50 tuổi"]["value"] == pytest.approx(
        demo.META["months"]["7"]["fpr_older"] / demo.META["months"]["7"]["fpr_younger"])
    assert [m["month"] for m in data["monthly"]] == list(range(8))
    assert data["rolling_over_limit"] == ["D1", "D3"]


def test_pages_are_served():
    if not demo.DIST.is_dir():
        pytest.skip("frontend chưa build")
    assert client.get("/").status_code == 200
    assert client.get("/app.html", follow_redirects=False).headers["location"] == "/#queue"
