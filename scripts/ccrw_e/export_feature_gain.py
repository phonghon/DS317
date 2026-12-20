"""Export per-feature gains from an existing CW/CCRW-E V1 run."""

from argparse import ArgumentParser
from collections import defaultdict
from pathlib import Path
import csv
import json
import sys
from tempfile import TemporaryDirectory

import joblib
from lightgbm import Booster

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src"))
from baf import require, sha256


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--run", required=True, type=Path, help="Trusted local run with models and preprocessor")
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    if args.output.exists():
        parser.error(f"Output already exists: {args.output}")
    frozen = json.loads((args.run / "FROZEN.json").read_text(encoding="utf-8"))
    encoder = args.run / "preprocessor.joblib"
    require(sha256(encoder) == frozen["preprocessor_sha256"], "Preprocessor hash mismatch")
    state = joblib.load(encoder)  # Only load a joblib file from your own trusted run.
    require(len(state["categorical"]) == len(state["cardinalities"]), "Invalid category mapping")
    owners = list(state["numeric"]) + [
        name for name, size in zip(state["categorical"], state["cardinalities"])
        for _ in range(size)
    ]
    features = list(dict.fromkeys(owners))
    with (args.run / "evaluation" / "test_runs.csv").open(newline="", encoding="utf-8-sig") as stream:
        metrics = [row for row in csv.DictReader(stream) if row["method"] in ("cw", "ccrw_e")]
    expected = {(method, str(seed)) for method in ("cw", "ccrw_e") for seed in (42, 317, 2026)}
    require(len(metrics) == len(expected) and {(r["method"], r["seed"]) for r in metrics} == expected,
            "Expected CW and CCRW-E for seeds 42, 317 and 2026")
    rows = []
    for row in metrics:
        filename = Path(row["model"])
        require(filename.name == row["model"], "Expected a model filename")
        model_file = args.run / filename
        require(sha256(model_file) == row["model_sha256"], f"Model hash mismatch: {filename}")
        model = Booster(model_file=str(model_file))
        iteration = int(row["best_iteration"])
        require(0 < iteration <= model.num_trees(), f"Invalid iteration: {filename}")
        gains = model.feature_importance("gain", iteration=iteration)
        require(len(gains) == len(owners) and gains.sum() > 0, f"Invalid gains: {filename}")
        totals = defaultdict(float)
        for name, gain in zip(owners, gains):
            totals[name] += float(gain)
        for feature in features:
            rows.append({
                "method": row["method"], "seed": row["seed"], "feature": feature,
                "gain": f"{totals[feature]:.12f}", "gain_share": f"{totals[feature] / gains.sum():.12f}",
                "best_iteration": iteration, "model_sha256": row["model_sha256"],
            })
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=args.output.parent) as temp:
        output = Path(temp) / args.output.name
        with output.open("w", newline="", encoding="utf-8") as stream:
            writer = csv.DictWriter(stream, fieldnames=list(rows[0]), lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
        output.rename(args.output)
    print(f"{len(rows)} rows: {args.output}")


if __name__ == "__main__":
    main()
