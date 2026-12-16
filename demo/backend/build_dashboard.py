"""Precompute dashboard aggregates from the verified BAF Base."""
import json
from pathlib import Path
import sys

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "supplement")]
import baf
from data_versions import BASE_SHA256

FIELDS = ("device_os", "customer_age", "source", "foreign_request", "name_email_similarity",
          "device_distinct_emails_8w", "proposed_credit_limit")


def summarize(raw):
    clean = baf.clean_features(raw)
    keys = ["month", "source", "device_os", "fraud_bool"]
    frame = clean[list(FIELDS)].assign(month=raw["month"], fraud_bool=raw["fraud_bool"])
    groups = frame.groupby(keys, observed=True).size()
    bins, counts = {}, {}
    for field in FIELDS:
        values = frame[field]
        if field in ("name_email_similarity", "proposed_credit_limit"):
            edges = np.linspace(values.min(), values.max(), 11)
            bins[field] = [f"{a:.2f}–{b:.2f}" if field == "name_email_similarity" else f"{a:.0f}–{b:.0f}"
                           for a, b in zip(edges[:-1], edges[1:])]
            codes = np.searchsorted(edges[1:-1], values, side="right")
        else:
            categories = sorted(values.dropna().unique())
            codes = pd.Categorical(values, categories=categories).codes
            bins[field] = [str(value) if isinstance(value, str) else str(int(value)) for value in categories]
        # Keep missing values as a separate bin even when this slice has none.
        codes = np.where(values.isna(), len(bins[field]), codes)
        bins[field].append("Thiếu")
        counts[field] = [[int(month), channel, os, int(fraud), int(bucket), int(n)]
                         for (month, channel, os, fraud, bucket), n
                         in frame.assign(bucket=codes).groupby(keys + ["bucket"], observed=True).size().items()]

    boxes = {}
    durations = clean.assign(month=raw["month"], fraud_bool=raw["fraud_bool"])
    for channel in ["", *sorted(frame.source.unique())]:
        for os in ["", *sorted(frame.device_os.unique())]:
            subset = durations
            if channel:
                subset = subset[subset.source == channel]
            if os:
                subset = subset[subset.device_os == os]
            series = {(month, fraud): rows.session_length_in_minutes.dropna().to_numpy()
                      for (month, fraud), rows in subset.groupby(["month", "fraud_bool"])}
            for first in range(8):
                for last in range(first, 8):
                    result = []
                    for fraud in [0, 1]:
                        arrays = [series[(m, fraud)] for m in range(first, last + 1) if (m, fraud) in series]
                        values = np.concatenate(arrays) if arrays else np.array([])
                        result.append({"n": len(values), "q": np.percentile(values, [0, 25, 50, 75, 100]).tolist()
                                       if len(values) else []})
                    boxes[f"{first}|{last}|{channel}|{os}"] = result
    return {"groups": [[int(m), c, o, int(y), int(n)] for (m, c, o, y), n in groups.items()],
            "bins": bins, "counts": counts, "boxes": boxes}


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=str(ROOT / "data/raw/Base.csv"))
    source = Path(parser.parse_args().data)
    if baf.sha256(source) != BASE_SHA256:
        raise ValueError("Base.csv không khớp bộ BAF đã kiểm chứng.")
    target = ROOT / "demo/data/dashboard.json"
    target.write_text(json.dumps(summarize(baf.load_data(source)), ensure_ascii=False, separators=(",", ":")),
                      encoding="utf-8")
    print(target, target.stat().st_size)
