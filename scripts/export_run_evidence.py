"""Export compact evidence from completed local BAF runs."""

from argparse import ArgumentParser
import base64
import hashlib
import json
from pathlib import Path
import sys

import nbformat
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
import baf

BASE = ROOT / "data/raw/Base.csv"
REPORT = ROOT / "results/report"
NOTEBOOK = ROOT / "notebooks/eda/01_BAF_EDA.ipynb"
FIGURES = (
    "base_overview.png", "eda_age_fraud.png", "eda_numeric_risk.png",
    "eda_categorical_fraud.png", "eda_corr_top.png", "dq_missing_by_month.png",
)
TOLERANCE = 1e-6


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def files_sha256(folder, names):
    return {name: baf.sha256(folder / name) for name in names}


def eda_evidence(folder):
    notebook = nbformat.read(NOTEBOOK, as_version=4)
    nbformat.validate(notebook)
    cells = [cell for cell in notebook.cells if cell.cell_type == "code"]
    baf.require(all(cell.execution_count is not None for cell in cells), "EDA notebook was not fully run")
    images = [
        base64.b64decode(output.data["image/png"])
        for cell in cells for output in cell.outputs if "image/png" in output.get("data", {})
    ]
    baf.require(len(images) == len(FIGURES), "Expected six generated notebook plots")
    for image, name in zip(images, FIGURES):
        baf.require(image == (folder / name).read_bytes(), f"Notebook output differs: {name}")
    tables = ("class_by_month.csv", "missing_by_feature.csv")
    for name in tables:
        pd.testing.assert_frame_equal(pd.read_csv(folder / name), pd.read_csv(REPORT / "eda" / name))
    inventory = pd.read_csv(folder / "data_inventory.csv").iloc[0]
    suite = pd.read_csv(folder / "baf_suite_inventory.csv")
    return {
        "rows": int(inventory["rows"]),
        "fraud": int(inventory["fraud"]),
        "figure_count": len(images),
        "notebook_source_sha256": hashlib.sha256(
            json.dumps([c.source for c in cells], ensure_ascii=False).encode("utf-8")
        ).hexdigest(),
        "outputs": files_sha256(folder, (*tables, *FIGURES, "baf_suite_inventory.csv",
                                         "fraud_by_month_and_age.csv", "data_quality_checks.csv")),
        "variants_inspected": suite.query("status == 'inspected'")["dataset"].tolist(),
    }


def demo_evidence(folder, base_sha):
    meta = read_json(folder / "meta.json")
    baf.require(meta["base_sha256"] == base_sha, "Demo used different data")
    seed = meta["seed"]
    reference = pd.read_csv(REPORT / "data_versions/bi_metrics.csv").query(
        "version == 'V1' and method == 'lgbm_none' and seed == @seed"
    ).set_index("split")
    deltas = [
        abs(value - float(reference.loc[split, name]))
        for split, metrics in meta["metrics"].items() for name, value in metrics.items()
    ]
    worst = max(deltas)
    baf.require(worst <= TOLERANCE, f"Demo rerun differs from the reported baseline: {worst}")
    return {
        "scope": "V1 / LightGBM unweighted / demo only",
        "seed": meta["seed"],
        "candidate": meta["candidate"],
        "threshold": meta["threshold"],
        "split": meta["split"],
        "metrics": meta["metrics"],
        "max_abs_diff_vs_report": worst,
        "outputs": files_sha256(folder, ("model.txt", "encoder.joblib", "meta.json")),
    }


def enrichment_evidence(folder, base_sha):
    prepared_path = folder / "prepared/manifest.json"
    prepared = read_json(prepared_path)
    evaluated = read_json(folder / "evaluation/manifest.json")
    baf.require(prepared["input_sha256"] == base_sha, "Enrichment used different data")
    baf.require(evaluated["prepared_manifest_sha256"] == baf.sha256(prepared_path),
                "Enrichment evaluation was not run against these features")
    for name, digest in prepared["files"].items():
        baf.require(baf.sha256(folder / "prepared" / name) == digest, f"Enrichment array differs: {name}")
    actual = pd.read_csv(folder / "evaluation/metrics.csv")
    published = pd.read_csv(REPORT / "enrichment_reconstruction/metrics.csv")
    keys = ["model", "features", "split", "month", "seed", "n_features"]
    comparison = actual.merge(published, on=keys, suffixes=("_run", "_report"), validate="one_to_one")
    baf.require(len(comparison) == len(published) == len(actual), "Incomplete enrichment contrasts")
    comparison["delta_ap"] = comparison["ap_run"] - comparison["ap_report"]
    diff = comparison["delta_ap"].abs()
    baf.require(np.isfinite(diff).all(), "Nonfinite AP")
    return {
        "seed": evaluated["seed"],
        "metric_rows": len(actual),
        "groups": prepared["groups"],
        "splits": prepared["partitions"],
        "prepared_files": prepared["files"],
        "max_abs_ap_diff_vs_report": float(diff.max()),
        "within_report_tolerance": bool(diff.le(TOLERANCE).all()),
        "metrics": comparison[keys + ["ap_run", "ap_report", "delta_ap"]].to_dict(orient="records"),
        "outputs": files_sha256(folder, ("prepared/manifest.json", "evaluation/manifest.json",
                                         "evaluation/metrics.csv")),
    }


def handoff_evidence():
    path = REPORT / "data_versions/bi_metrics.csv"
    table = pd.read_csv(path)
    keys = ["version", "method", "seed", "month"]
    expected_groups = {(f"V{i}", month) for i in range(1, 7) for month in (6, 7)}
    counts = table.groupby(["version", "month"]).size()
    baf.require(set(counts.index) == expected_groups and counts.eq(66).all(),
                "Expected 66 handed-off results per version and month")
    baf.require(not table.duplicated(keys).any(), "Duplicate handoff entries")
    baf.require(set(table["seed"]) == {42, 317, 2026}, "Unexpected seeds")
    return {"scope": "member handoff tables, structural check", "rows": len(table), "sha256": baf.sha256(path)}


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--eda", type=Path, required=True)
    parser.add_argument("--demo", type=Path, required=True)
    parser.add_argument("--enrichment", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    base_sha = baf.sha256(BASE)
    expected = read_json(REPORT / "SOURCE_MANIFEST.json")["base_sha256"]
    baf.require(base_sha == expected, "Base differs from the version used for the report")
    evidence = {
        "dataset": "BAF Base",
        "base_sha256": base_sha,
        "packages": baf.package_versions(),
        "sources": files_sha256(ROOT, (
            "demo/backend/train_model.py", "demo/backend/pipeline.py",
            "scripts/enrichment/prepare_features.py", "scripts/enrichment/compare_models.py",
        )),
        "member_tables": handoff_evidence(),
        "eda": eda_evidence(args.eda),
        "demo_v1": demo_evidence(args.demo, base_sha),
    }
    if args.enrichment:
        evidence["enrichment"] = enrichment_evidence(args.enrichment, base_sha)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    baf.write_json(args.output, evidence)
    print(args.output.resolve())


if __name__ == "__main__":
    main()
