import os
import tempfile
from collections import Counter
from datetime import datetime, timezone

import pandas as pd
from fastapi.testclient import TestClient

state = tempfile.TemporaryDirectory()
os.environ["DEMO_STATE_DIR"] = state.name
from demo.backend import app as demo

client = TestClient(demo.app)
sample = next(row for row in client.get("/api/samples").json()["rows"] if row["model_alert"])


def upload(frame, enqueue=False):
    return client.post("/api/predict-csv", params={"enqueue": enqueue},
                       files={"file": ("sample.csv", frame.to_csv(index=False), "text/csv")})


def test_frozen_run():
    result = client.get("/api/evaluation").json()
    assert result["verified"]
    assert max(abs(point["demo"] - point["report"]) for split in result["comparison"].values()
               for point in split.values()) <= 1e-6
    rows = client.get("/api/experiments").json()["rows"]
    assert len(rows) == len({(r["version"], r["method"], r["seed"], r["month"]) for r in rows}) == 792
    assert set(Counter((r["version"], r["month"]) for r in rows).values()) == {66}


def test_predict_and_csv():
    single = client.post("/api/predict", json={"records": [sample]})
    assert single.status_code == 200, single.text
    batch = upload(pd.DataFrame([sample]))
    assert batch.status_code == 200, batch.text
    assert batch.json()["rows"][0]["probability"] == single.json()["results"][0]["probability"]
    assert len(single.json()["results"][0]["drivers"]) == 6
    assert upload(pd.DataFrame({"income": [1]})).status_code == 422
    assert upload(pd.DataFrame(columns=list(sample))).status_code == 422
    bad = {**sample, "income": "invalid"}
    assert "dòng 1" in upload(pd.DataFrame([bad])).json()["detail"]
    assert upload(pd.DataFrame([{**sample, "fraud_bool": 3}])).status_code == 422


def test_session_threshold_and_history():
    assert client.get("/api/review/queue?threshold=0").status_code == 422
    assert client.post("/api/review/reset", headers={"Origin": "https://example.invalid"}).status_code == 403
    result = upload(pd.DataFrame([sample]), enqueue=True)
    assert result.status_code == 200 and result.json()["summary"]["enqueued"] == 1
    queue = client.get("/api/review/queue").json()
    case = next(row for row in queue["cases"] if row["source"] == "CSV")
    assert client.get("/api/review/case/" + case["id"]).json()["record"] == {}
    assert client.post("/api/review/case/" + case["id"] + "/decision",
                       json={"action": "verify", "note": "Mẫu", "threshold": 0.02}).status_code == 200
    assert client.get("/api/review/history").json()["rows"][0]["threshold"] == 0.02
    assert client.post("/api/review/reset").status_code == 200
    assert client.get("/api/review/history").json()["rows"] == []
    assert all(row["source"] != "CSV" for row in client.get("/api/review/queue").json()["cases"])


def test_online_application_lifecycle():
    form = {"name": "Nguyễn Minh An", "birth": "1990-05-12", "email": "nguyenminhan@gmail.com",
            "phone": "0900000000", "province": "TP. Hồ Chí Minh", "address": "12 Đường Minh Họa",
            "employment": "CA", "housing": "BB", "income": 15000000, "residence": "2020-06-01",
            "bank_months": 24, "opened_at": datetime.now(timezone.utc).isoformat(), "consent": True}
    assert client.post("/api/applications", json={**form, "email": "invalid"}).status_code == 422
    standard = client.post("/api/applications", json=form)
    assert standard.status_code == 201, standard.text
    assert standard.json()["status"] == "received"
    standard_id = standard.json()["id"]
    assert not any(item["id"] == standard_id for item in client.get("/api/review/alerts").json()["cases"])
    queue = client.get("/api/review/queue").json()
    assert queue["cases"][0]["id"] == standard_id
    assert queue["cases"][0]["alert"] is False
    assert queue["day"]["received"] == 1
    assert client.get(f"/api/review/case/{standard_id}").json()["alert"] is False
    assert client.post(f"/api/review/case/{standard_id}/decision", json={"action": "approve"}).status_code == 409

    unusual = client.post("/api/applications", json={**form, "scenario": "unusual", "housing": "BA",
                                                    "employment": "CC", "email": "ma79demo@gmail.com"},
                          headers={"User-Agent": "Windows"})
    assert unusual.status_code == 201, unusual.text
    assert unusual.json()["status"] == "review"
    case_id, token = unusual.json()["id"], unusual.json()["token"]
    alert, previous, *_ = client.get("/api/review/queue?threshold=0.99").json()["cases"]
    assert alert["id"] == case_id and alert["alert"] is True
    assert previous["id"] == standard_id and previous["alert"] is False
    assert alert["threshold"] == demo.META["threshold"]
    assert client.post(f"/api/review/case/{case_id}/decision", json={"action": "approve"}).status_code == 200
    status = client.get(f"/api/applications/{case_id}/status", headers={"Authorization": f"Bearer {token}"})
    assert status.json() == {"id": case_id, "status": "approve"}
    assert client.post("/api/review/reset").status_code == 200
    assert client.get(f"/api/applications/{case_id}/status", headers={"Authorization": f"Bearer {token}"}).status_code == 404
