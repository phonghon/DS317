"""Build the dashboard's anonymous month-by-label aggregates from BAF Base."""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "supplement")]
import baf
from data_versions import BASE_SHA256


def summarize(raw):
    features = baf.clean_features(raw)
    month = raw["month"].to_numpy(dtype=int)
    fraud = raw["fraud_bool"].to_numpy(dtype=int)
    result = {}
    for name, values in features.items():
        distinct = values.nunique()
        if pd.api.types.is_numeric_dtype(values) and distinct > 16:
            bounds = np.unique(values.quantile(np.linspace(0, 1, 11)).to_numpy())
            cuts = bounds[1:-1]
            codes = np.searchsorted(cuts, values.to_numpy(), side="right")
            labels = [
                {"from": float(lo), "to": float(hi)}
                for lo, hi in zip(bounds[:-1], bounds[1:])
            ]
        else:
            categories = sorted(values.dropna().unique())
            codes = pd.Categorical(values, categories=categories).codes.astype(int)
            labels = [str(value) for value in categories]
        missing = values.isna().to_numpy()
        codes[missing] = len(labels)
        width = len(labels) + 1
        counts = np.bincount((month * 2 + fraud) * width + codes, minlength=16 * width)
        result[name] = {"bins": labels, "counts": counts.reshape(8, 2, width).tolist()}
    return result


if __name__ == "__main__":
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "data/raw/Base.csv"
    if baf.sha256(source) != BASE_SHA256:
        raise ValueError("Base.csv không khớp bộ BAF đã kiểm chứng.")
    output = ROOT / "demo/frontend/public/eda-columns.json"
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(summarize(baf.load_data(source)), separators=(",", ":")), encoding="utf-8")
    print(output)
