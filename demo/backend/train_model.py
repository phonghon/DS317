"""Train the LightGBM model served by the demo.

Reproduces the report's V1 / lgbm_none / seed 42 model with the group's own
preprocessing (see pipeline.py): train on months 0-5, early-stop and pick the
alert threshold on month 6 (FPR <= 5%), report month 7. Every metric is checked
against results/report/data_versions/bi_metrics.csv and stored in meta.json. Writes demo/backend/artifacts/ (git-ignored, re-creatable).

    python demo/backend/train_model.py --data data/raw/Base.csv
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path
from types import SimpleNamespace

import joblib
import numpy as np
import pandas as pd

import pipeline
from pipeline import ROOT, baf
import reporting  # supplement/reporting.py, the metric code behind the report tables

ARTIFACTS = Path(__file__).resolve().parent / "artifacts"
REFERENCE = ROOT / "results/report/data_versions/bi_metrics.csv"
SEED = 42
OLDER_AGE = 50
CHECKED = ("ap", "roc_auc", "recall_at_fpr5_curve", "recall_frozen_threshold",
           "fpr_frozen_threshold", "precision_frozen_threshold", "alert_rate_frozen_threshold")


def month_summary(labels, scores, threshold, ages):
    labels = np.asarray(labels)
    alert = np.asarray(scores) >= threshold
    older = np.asarray(ages) >= OLDER_AGE

    def fpr(mask):
        negatives = (labels == 0) & mask
        return float(alert[negatives].mean()) if negatives.any() else None

    return {
        "n": int(len(labels)),
        "fraud": int(labels.sum()),
        "alerts": int(alert.sum()),
        "caught": int((alert & (labels == 1)).sum()),
        "missed": int((~alert & (labels == 1)).sum()),
        "false_alerts": int((alert & (labels == 0)).sum()),
        "fpr_older": fpr(older),
        "fpr_younger": fpr(~older),
    }


def curve_points(labels, scores, n=240):
    """PR and ROC points at cut-offs spaced on a log scale of the score rank.

    Uniform spacing over the threshold list leaves the top of the ranking (where
    precision changes fastest) with only a handful of points; log spacing keeps it smooth.
    """
    order = np.argsort(-scores, kind="stable")
    tp = np.cumsum(labels[order])
    fp = np.cumsum(1 - labels[order])
    positives, negatives = tp[-1], fp[-1]
    cut = np.unique(np.geomspace(1, len(scores), n).astype(int)) - 1
    pr = [{"recall": float(tp[i] / positives), "precision": float(tp[i] / (i + 1))} for i in cut]
    roc = [{"fpr": 0.0, "tpr": 0.0}] + [{"fpr": float(fp[i] / negatives), "tpr": float(tp[i] / positives)}
                                         for i in cut]
    return pr, roc


def score_histogram(labels, scores, bins=40):
    """Score distribution per class on a log axis (most scores sit far below the threshold)."""
    edges = np.geomspace(max(float(scores.min()), 1e-5), 1.0, bins + 1)
    return {"edges": edges.tolist(),
            "legit": np.histogram(np.clip(scores[labels == 0], edges[0], 1), edges)[0].tolist(),
            "fraud": np.histogram(np.clip(scores[labels == 1], edges[0], 1), edges)[0].tolist()}


def threshold_curve(labels, scores, n=160):
    """Month-6 trade-off for the threshold page: alert rate, recall, FPR, precision per threshold."""
    order = np.argsort(-scores)
    sorted_scores, sorted_labels = scores[order], labels[order]
    tp, fp = np.cumsum(sorted_labels), np.cumsum(1 - sorted_labels)
    positives, negatives = labels.sum(), len(labels) - labels.sum()
    cut = np.unique(np.geomspace(1, len(scores), n).astype(int)) - 1
    return [{
        "threshold": float(sorted_scores[i]),
        "alert_rate": float((i + 1) / len(scores)),
        "recall": float(tp[i] / positives),
        "fpr": float(fp[i] / negatives),
        "precision": float(tp[i] / (i + 1)),
    } for i in cut]


def feature_schema(raw_train):
    schema = []
    for column in raw_train.columns:
        if column in ("fraud_bool", "month"):
            continue
        values = raw_train[column]
        if column in baf.CATEGORICAL_COLUMNS:
            schema.append({
                "name": column, "type": "categorical",
                "options": sorted(map(str, values.dropna().unique())),
                "default": str(values.mode().iloc[0]),
            })
        else:
            integer = bool(np.all(np.mod(values.dropna(), 1) == 0))
            schema.append({
                "name": column, "type": "integer" if integer else "number",
                "min": float(values.min()), "max": float(values.max()),
                "default": float(values.median()),
                "missing_code": column in baf.MISSING_MINUS_ONE or column == "intended_balcon_amount",
            })
    return schema


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=str(ROOT / "data/raw/Base.csv"))
    parser.add_argument("--threads", type=int, default=8)
    parser.add_argument("--artifacts", type=Path, default=ARTIFACTS)
    args = parser.parse_args()

    if baf.sha256(args.data) != pipeline.BASE_SHA256:
        raise SystemExit("Base.csv không khớp SHA-256 của bộ BAF mà nhóm dùng.")
    # Same partitions as the experiment: months 0-5 minus the 256-row month-5 reference set.
    parts = pipeline.partitions(args.data, SimpleNamespace(mode="full", meta_per_class=128))
    train = baf.clean_features(parts["train"])
    encoder = pipeline.fit_encoder(train)
    x = {name: pipeline.matrix(encoder, baf.clean_features(parts[name])) for name in ("train", "validation", "test")}

    reference = pd.read_csv(REFERENCE).query("version == 'V1' and method == 'lgbm_none' and seed == @SEED")
    reference = reference.set_index("split")
    candidate = int(reference.loc["validation", "candidate"])

    start = time.perf_counter()
    model = pipeline.fit_lightgbm(x["train"], parts["train"].fraud_bool.to_numpy(),
                                  x["validation"], parts["validation"].fraud_bool.to_numpy(),
                                  leaves=pipeline.LEAVES[candidate], seed=SEED, threads=args.threads)
    fit_seconds = time.perf_counter() - start
    booster_text = model.booster_.model_to_string(num_iteration=model.best_iteration_)

    # Scores are float32 in the experiment (validation_score.npy); keep that for identical ties.
    scores = {name: model.predict_proba(x[name])[:, 1].astype(np.float32) for name in ("validation", "test")}
    threshold = baf.select_threshold(parts["validation"].fraud_bool, scores["validation"], 0.05)

    metrics, months, report_check = {}, {}, {}
    for name, month in (("validation", 6), ("test", 7)):
        y = parts[name].fraud_bool.to_numpy()
        m = reporting.metrics(y, scores[name], parts[name].customer_age.to_numpy(), threshold)
        metrics[name] = {k: m[k] for k in CHECKED}
        months[str(month)] = month_summary(y, scores[name], threshold, parts[name].customer_age)
        report_check[name] = {k: {"demo": m[k], "report": float(reference.loc[name, k])} for k in CHECKED}
    worst = max(abs(v["demo"] - v["report"]) for split in report_check.values() for v in split.values())

    y_test = parts["test"].fraud_bool.to_numpy()
    pr_test, roc_test = curve_points(y_test, scores["test"])
    rng = np.random.default_rng(SEED)
    fraud_idx = rng.choice(np.flatnonzero(y_test == 1), 60, replace=False)
    legit_idx = rng.choice(np.flatnonzero(y_test == 0), 240, replace=False)
    pick = np.sort(np.concatenate([fraud_idx, legit_idx]))
    samples = parts["test"].iloc[pick].drop(columns=["month"]).reset_index(drop=True)
    samples.insert(0, "application_id", [f"M7-{i:04d}" for i in pick])

    # One simulated working day for the review app: a random 1/30 of month 7,
    # with synthetic submission times (month 7 has no timestamps in BAF).
    day_idx = np.sort(rng.choice(len(y_test), len(y_test) // 30, replace=False))
    day = parts["test"].iloc[day_idx].drop(columns=["month"]).reset_index(drop=True)
    seconds = np.sort(rng.integers(0, 24 * 3600, len(day)))
    day.insert(0, "submitted_at", [f"{s // 3600:02d}:{s % 3600 // 60:02d}" for s in seconds])
    day.insert(0, "application_id", [f"HS-{7_000_000 + i}" for i in day_idx])

    gain = pd.Series(model.booster_.feature_importance("gain"), index=pipeline.column_owners(encoder))
    gain = gain.groupby(level=0).sum().sort_values(ascending=False)
    importance = [{"feature": f, "gain": float(g)} for f, g in gain.items()]

    args.artifacts.mkdir(parents=True, exist_ok=True)
    # LightGBM's C writer fails on non-ASCII paths (e.g. "Đại học"), so write from Python.
    (args.artifacts / "model.txt").write_text(booster_text, encoding="utf-8")
    joblib.dump(encoder, args.artifacts / "encoder.joblib")
    samples.to_csv(args.artifacts / "samples.csv", index=False)
    day.to_csv(args.artifacts / "day.csv", index=False)
    meta = {
        "model": "LightGBM (lgbm_none), data scenario V1",
        "seed": SEED,
        "candidate": candidate,
        "params": {"num_leaves": pipeline.LEAVES[candidate], "learning_rate": 0.05, "min_child_samples": 100,
                   "reg_lambda": 1.0, "subsample": 0.9, "colsample_bytree": 0.9,
                   "best_iteration": int(model.best_iteration_), "max_rounds": pipeline.TREE_ROUNDS},
        "fit_seconds": fit_seconds,
        "threshold": threshold,
        "max_fpr": 0.05,
        "older_age": OLDER_AGE,
        "split": {k: {"months": v["months"], "n": v["n"], "fraud": v["positive"]}
                  for k, v in baf.profile(parts).items()},
        "metrics": metrics,
        "months": months,
        "pr_curve_test": pr_test,
        "roc_curve_test": roc_test,
        "score_histogram_test": score_histogram(y_test, scores["test"]),
        "threshold_curve": threshold_curve(parts["validation"].fraud_bool.to_numpy(), scores["validation"]),
        "importance": importance,
        "categorical_vocab": {name: [v for v in values if v != "__MISSING__"]
                              for name, values in encoder.categories.items()},
        "report_check": {"source": REFERENCE.relative_to(ROOT).as_posix(), "max_abs_diff": worst,
                         "splits": report_check},
        "feature_order": list(train.columns),
        "schema": feature_schema(parts["train"]),
        "base_sha256": baf.sha256(args.data),
    }
    baf.write_json(args.artifacts / "meta.json", meta)
    print(json.dumps({"threshold": threshold, **{k: v["ap"] for k, v in metrics.items()},
                      "fit_seconds": round(fit_seconds, 1), "max_abs_diff_vs_report": worst}, indent=2))
    if worst > 1e-6:
        raise SystemExit(f"Kết quả lệch báo cáo {worst:.2e} – kiểm tra lại phiên bản thư viện/dữ liệu.")


if __name__ == "__main__":
    main()
