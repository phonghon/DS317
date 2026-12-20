"""Compare fixed Raw and enriched feature sets on the same BAF partitions."""

from argparse import ArgumentParser
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from lightgbm import LGBMClassifier
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src"))
import baf


FEATURE_SETS = {
    "raw": ("raw",),
    "raw_clusters": ("raw", "clusters"),
    "raw_outliers": ("raw", "outliers"),
    "raw_regression": ("raw", "regression"),
    "raw_enriched": ("raw", "clusters", "outliers", "regression"),
}


def read_split(directory, manifest, split):
    name = split + ".npz"
    path = directory / name
    baf.require(baf.sha256(path) == manifest["files"][name], f"Hash mismatch: {path}")
    with np.load(path, allow_pickle=False) as data:
        return dict(data.items())


def design(data, columns):
    if len(columns) == 1:
        return data[columns[0]]
    return np.column_stack([data[column] for column in columns])


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--prepared", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--seed", type=int, default=317)
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument("--evaluate-test", action="store_true", help="Also score the fixed contrasts on T7")
    args = parser.parse_args()
    if args.output.exists():
        parser.error(f"Output already exists: {args.output}")
    if args.threads < 1:
        parser.error("--threads must be positive")

    manifest_path = args.prepared / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    splits = ("train", "validation", "test") if args.evaluate_test else ("train", "validation")
    data = {split: read_split(args.prepared, manifest, split) for split in splits}
    labels = data["train"]["labels"]
    tree_parameters = dict(baf.TREE_PARAMETERS, random_state=args.seed, n_jobs=args.threads)
    logistic_parameters = {"max_iter": 1000, "random_state": args.seed}
    rows = []
    for name, columns in FEATURE_SETS.items():
        train = design(data["train"], columns)
        models = {
            "logistic_regression": make_pipeline(StandardScaler(), LogisticRegression(**logistic_parameters)),
            "lightgbm": LGBMClassifier(**tree_parameters),
        }
        for method, model in models.items():
            model.fit(train, labels)
            if method == "logistic_regression":
                iterations = int(model.named_steps["logisticregression"].n_iter_.max())
                baf.require(iterations < logistic_parameters["max_iter"],
                            f"Logistic regression reached its iteration limit for {name}")
            print(f"Fitted {method}: {name}", flush=True)
            for split in splits[1:]:
                block = data[split]
                scores = model.predict_proba(design(block, columns))[:, 1]
                rows.append({
                    "dataset": manifest["dataset"], "model": method, "features": name,
                    "split": split, "month": 6 if split == "validation" else 7,
                    "seed": args.seed, "n_features": train.shape[1],
                    "ap": average_precision_score(block["labels"], scores),
                })

    report = pd.DataFrame(rows)
    baseline = report.loc[report.features.eq("raw")].set_index(["model", "split"])["ap"]
    report["delta_ap_vs_raw"] = [
        row.ap - baseline.loc[(row.model, row.split)] for row in report.itertuples()
    ]
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=args.output.parent) as temp:
        staging = Path(temp) / "comparison"
        staging.mkdir()
        report.to_csv(staging / "metrics.csv", index=False)
        baf.write_json(staging / "manifest.json", {
            "implementation": "report_reconstruction",
            "dataset": manifest["dataset"],
            "prepared_manifest_sha256": baf.sha256(manifest_path),
            "seed": args.seed, "threads": args.threads, "evaluate_test": args.evaluate_test,
            "feature_sets": FEATURE_SETS,
            "lightgbm_parameters": tree_parameters,
            "logistic_regression_parameters": {**logistic_parameters, "standardized_inputs": True},
            "packages": baf.package_versions(),
        })
        staging.rename(args.output)
    print(f"{manifest['dataset']}: {args.output / 'metrics.csv'}")


if __name__ == "__main__":
    main()
