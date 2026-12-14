"""Train the LightGBM model served by the demo.

Same protocol as the group's pipeline: train on months 0-5 (V1: keep missing
values, no resampling), pick the alert threshold on month 6 at FPR <= 5%,
report month 7. Writes demo/backend/artifacts/ (git-ignored, re-creatable).

    python demo/backend/train_model.py --data data/raw/Base.csv
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
from types import SimpleNamespace
from importlib.metadata import version
from sklearn.metrics import precision_recall_curve, roc_curve

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "supplement")]
from data_versions import BASE_SHA256, Preprocessing, partitions
import reporting
import baf  # noqa: E402

ARTIFACTS = Path(__file__).resolve().parent / "artifacts"
SEED = 42
OLDER_AGE = 50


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


def pr_points(labels, scores, n=120):
    precision, recall, _ = precision_recall_curve(labels, scores)
    idx = np.unique(np.linspace(0, len(recall) - 1, n).astype(int))
    return [{"recall": float(recall[i]), "precision": float(precision[i])} for i in idx]


def threshold_curve(labels, scores, threshold, n=160):
    """Month-6 trade-off for the threshold page: alert rate, recall, FPR, precision per threshold."""
    order = np.argsort(-scores)
    sorted_scores, sorted_labels = scores[order], labels[order]
    tp, fp = np.cumsum(sorted_labels), np.cumsum(1 - sorted_labels)
    positives, negatives = labels.sum(), len(labels) - labels.sum()
    ties = np.r_[np.flatnonzero(np.diff(sorted_scores)), len(scores) - 1]
    cut = ties[np.unique(np.geomspace(1, len(ties), n).astype(int)) - 1]
    cut = np.unique(np.r_[cut, np.count_nonzero(scores >= threshold) - 1])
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


def build_eda(parts, test_score, threshold):
    raw = pd.concat(parts.values()).sort_index()
    clean = baf.clean_features(raw)
    numeric = clean.select_dtypes(include="number")
    names = list(numeric)
    correlation = numeric.corr()
    boxes, histograms, monthly_psi = [], {}, []
    for name in names:
        values = numeric[name].dropna()
        if values.empty:
            continue
        low, q1, median, q3, high = values.quantile([0, .25, .5, .75, 1])
        inside = values.between(q1 - 1.5 * (q3 - q1), q3 + 1.5 * (q3 - q1))
        boxes.append({"feature": name, "n": len(values),
                      "box": [float(values[inside].min()), q1, median, q3, float(values[inside].max())],
                      "outliers": int((~inside).sum())})
        bounds = values.quantile([.01, .99]).to_numpy()
        if bounds[0] == bounds[1]:
            bounds = np.array([low - 0.5, high + 0.5])
        counts, edges = np.histogram(np.clip(values, *bounds), bins=12, range=tuple(bounds))
        histograms[name] = [{"from": float(edges[i]), "to": float(edges[i+1]), "n": int(n)}
                            for i, n in enumerate(counts)]
        base = numeric.loc[raw.month.lt(6), name].dropna()
        cuts = np.r_[-np.inf, np.unique(base.quantile([.2,.4,.6,.8])), np.inf]
        base_hist = np.r_[np.histogram(base, cuts)[0], raw.month.lt(6).sum() - len(base)]
        p = (base_hist + .5) / (base_hist.sum() + .5 * len(base_hist))
        for month in (6, 7):
            subset = numeric.loc[raw.month.eq(month), name]
            counts = np.r_[np.histogram(subset.dropna(), cuts)[0], subset.isna().sum()]
            q = (counts + .5) / (counts.sum() + .5 * len(counts))
            monthly_psi.append({"feature": name, "month": month, "psi": float(((q-p)*np.log(q/p)).sum())})
    rates = []
    for name in ("customer_age", "source", "employment_status", "housing_status"):
        grouped = raw.groupby(name, dropna=False)["fraud_bool"].agg(["size", "sum"])
        rates.extend({"feature": name, "value": str(value), "n": int(row["size"]),
                      "fraud": int(row["sum"]), "rate": float(row["sum"] / row["size"])}
                     for value, row in grouped.iterrows())
    test = parts["test"]
    missing = clean.loc[test.index].isna().any(axis=1)
    y = test.fraud_bool.to_numpy()
    monitoring = []
    for label, mask in (("Dưới 50 tuổi", test.customer_age.lt(50)), ("Từ 50 tuổi", test.customer_age.ge(50)),
                        ("Có giá trị thiếu", missing), ("Đủ giá trị", ~missing)):
        summary = month_summary(y[mask], test_score[mask], threshold, test.customer_age.to_numpy()[mask])
        monitoring.append({"group": label, "n": summary["n"], "fraud": summary["fraud"],
                           "tpr": summary["caught"] / summary["fraud"] if summary["fraud"] else None,
                           "fpr": summary["false_alerts"] / max(1, summary["n"] - summary["fraud"])})
    profile = {"n": len(raw), "missing_cells": int(clean.isna().sum().sum()),
               "duplicates": int(raw.duplicated().sum()),
               "invalid_binary": {k: int((~raw[k].isin([0, 1])).sum()) for k in baf.BINARY_COLUMNS} if hasattr(baf, "BINARY_COLUMNS") else {"fraud_bool": int((~raw.fraud_bool.isin([0, 1])).sum())},
               "boxes": boxes, "histograms": histograms, "rates": rates,
               "correlation": {"features": names, "values": correlation.fillna(0).round(4).to_numpy().tolist()},
               "psi": monthly_psi}
    return profile, monitoring


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=str(ROOT / "data/raw/Base.csv"))
    parser.add_argument("--threads", type=int, default=8)
    args = parser.parse_args()

    digest = baf.sha256(args.data)
    if digest != BASE_SHA256:
        raise ValueError("Base.csv không khớp mã SHA-256 của bộ BAF đã kiểm chứng.")
    parts = partitions(args.data, SimpleNamespace(mode="full", meta_per_class=128))
    train = baf.clean_features(parts["train"])
    preprocessing = Preprocessing(train, use_median=False, use_lsr=False)
    vocab = preprocessing.categories
    arrays = {
        key: preprocessing.tree_array(*preprocessing.encode(baf.clean_features(parts[key])))
        for key in ("train", "validation", "test")
    }
    reference = pd.read_csv(ROOT / "results/report/data_versions/bi_metrics.csv")
    reference = reference.query("version == 'V1' and method == 'lgbm_none' and seed == @SEED").set_index("split")
    candidate = int(reference.loc["validation", "candidate"])
    start = time.perf_counter()
    model = baf.fit_research_lightgbm(
        arrays["train"], parts["train"].fraud_bool.to_numpy(),
        arrays["validation"], parts["validation"].fraud_bool.to_numpy(),
        weights=np.ones(len(train)), leaves=(15, 31, 63)[candidate],
        seed=SEED, threads=args.threads, rounds=300,
    )
    fit_seconds = time.perf_counter() - start
    scores = {
        key: model.predict_proba(arrays[key])[:, 1].astype(np.float32)
        for key in ("validation", "test")
    }
    threshold = baf.select_threshold(parts["validation"].fraud_bool, scores["validation"])

    metrics, months, comparison = {}, {}, {}
    for name, month in (("validation", 6), ("test", 7)):
        y = parts[name].fraud_bool.to_numpy()
        m = reporting.metrics(y, scores[name], parts[name].customer_age.to_numpy(), threshold)
        comparison[name] = {k: {"demo": float(m[k]), "report": float(reference.loc[name, k])}
                            for k in ("ap", "roc_auc", "recall_frozen_threshold", "precision_frozen_threshold", "fpr_frozen_threshold")}
        metrics[name] = {k: m[k] for k in (
            "ap", "roc_auc", "recall_at_fpr5_curve", "recall_frozen_threshold",
            "fpr_frozen_threshold", "precision_frozen_threshold", "alert_rate_frozen_threshold")}
        months[str(month)] = month_summary(y, scores[name], threshold, parts[name].customer_age)

    y_test = parts["test"].fraud_bool.to_numpy()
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

    gain = model.booster_.feature_importance("gain")

    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    # LightGBM's C writer fails on non-ASCII paths (e.g. "Đại học"), so write from Python.
    (ARTIFACTS / "model.txt").write_text(model.booster_.model_to_string(), encoding="utf-8")
    samples.to_csv(ARTIFACTS / "samples.csv", index=False)
    day.to_csv(ARTIFACTS / "day.csv", index=False)
    fpr, tpr, _ = roc_curve(y_test, scores["test"])
    roc_indexes = np.unique(np.linspace(0, len(fpr) - 1, 160).astype(int))
    contributions = model.booster_.predict(arrays["test"][pick], pred_contrib=True)
    offsets = np.cumsum([0] + [1] * len(preprocessing.numeric) + preprocessing.cardinalities)
    importance = sorted(
        ({"feature": name, "gain": float(value)} for name, value in zip(
            preprocessing.numeric + preprocessing.categorical, np.add.reduceat(gain, offsets[:-1]))),
        key=lambda row: -row["gain"],
    )
    shap = np.abs(np.add.reduceat(contributions[:, :-1], offsets[:-1], axis=1)).mean(axis=0)
    eda, monitoring = build_eda(parts, scores["test"], threshold)
    baf.write_json(ARTIFACTS / "eda.json", eda)
    hist, bins = np.histogram(scores["test"], bins=np.linspace(0, 1, 21))
    meta = {
        "comparison": comparison, "monitoring": monitoring,
        "verified": all(abs(metric["demo"] - metric["report"]) <= 1e-6
                        for split in comparison.values() for metric in split.values()),
        "packages": {name: version(name) for name in ("lightgbm", "numpy", "pandas", "scikit-learn")},
        "candidate": candidate,
        "encoding": {"numeric": preprocessing.numeric, "mean": preprocessing.scaler.mean_.tolist(),
                     "scale": preprocessing.scaler.scale_.tolist(), "categorical": preprocessing.categorical},
        "roc_curve_test": [{"fpr": float(fpr[i]), "tpr": float(tpr[i])} for i in roc_indexes],
        "score_histogram": [{"from": float(bins[i]), "to": float(bins[i+1]), "n": int(count)}
                            for i, count in enumerate(hist)],
        "shap_summary": sorted(
            ({"feature": f, "mean_abs": float(v)} for f, v in zip(preprocessing.numeric + preprocessing.categorical, shap)),
            key=lambda row: -row["mean_abs"]),

        "model": "LightGBM (lgbm_none), data scenario V1",
        "seed": SEED,
        "params": model.get_params(),
        "fit_seconds": fit_seconds,
        "threshold": threshold,
        "max_fpr": 0.05,
        "older_age": OLDER_AGE,
        "split": {k: {"months": v["months"], "n": v["n"], "fraud": v["positive"]}
                  for k, v in baf.profile({k: parts[k] for k in ("train", "validation", "test")}).items()},
        "metrics": metrics,
        "months": months,
        "pr_curve_test": pr_points(y_test, scores["test"]),
        "threshold_curve": threshold_curve(parts["validation"].fraud_bool.to_numpy(), scores["validation"], threshold),
        "importance": importance,
        "categorical_vocab": vocab,
        "feature_order": list(train.columns),
        "schema": feature_schema(parts["train"]),
        "base_sha256": baf.sha256(args.data),
    }
    baf.write_json(ARTIFACTS / "meta.json", meta)
    print(json.dumps({"threshold": threshold, **{k: v["ap"] for k, v in metrics.items()},
                      "fit_seconds": round(fit_seconds, 1)}, indent=2))


if __name__ == "__main__":
    main()
