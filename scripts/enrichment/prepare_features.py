"""Reconstruct the reported BAF feature groups using training-only fits."""

from argparse import ArgumentParser
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

import numpy as np
from sklearn.cluster import KMeans
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import IsolationForest
from sklearn.impute import SimpleImputer
from sklearn.mixture import GaussianMixture
from sklearn.model_selection import KFold
from sklearn.neighbors import LocalOutlierFactor
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from lightgbm import LGBMRegressor

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src"))
import baf


CLUSTER_FIELDS = [
    "income", "credit_risk_score", "proposed_credit_limit",
    "current_address_months_count", "prev_address_months_count",
    "bank_months_count", "has_other_cards", "employment_status",
    "housing_status", "payment_type",
]
REGRESSION_TARGETS = ("credit_risk_score", "proposed_credit_limit", "income")
MISSING_FLAGS = ("prev_address_months_count", "bank_months_count")


def encoder(frame, categorical_weight=1.0):
    categories = [c for c in frame.columns if c in baf.CATEGORICAL_COLUMNS]
    numerical = [c for c in frame.columns if c not in categories]
    return ColumnTransformer([
        ("num", make_pipeline(SimpleImputer(strategy="median", keep_empty_features=True),
                              StandardScaler()), numerical),
        ("cat", make_pipeline(SimpleImputer(strategy="constant", fill_value="__MISSING__"),
                              OneHotEncoder(handle_unknown="ignore", sparse_output=False,
                                            dtype=np.float32)), categories),
    ], transformer_weights={"cat": categorical_weight})


def cluster_features(parts, seed, sample_size):
    inputs = {
        name: frame[CLUSTER_FIELDS].assign(**{
            f"missing_{field}": frame[field].isna().astype(np.float32)
            for field in MISSING_FLAGS
        })
        for name, frame in parts.items()
    }
    transform = encoder(inputs["train"], categorical_weight=0.5).fit(inputs["train"])
    sampled = inputs["train"].sample(n=min(sample_size, len(inputs["train"])), random_state=seed)
    fit = transform.transform(sampled)
    kmeans = KMeans(n_clusters=6, n_init=10, random_state=seed).fit(fit)
    mixture = GaussianMixture(
        n_components=6, covariance_type="diag", reg_covar=1e-5, random_state=seed
    ).fit(fit.astype(np.float64))
    outputs = {}
    for name, frame in inputs.items():
        matrix = transform.transform(frame)
        distances = kmeans.transform(matrix)
        nearest = np.argmin(distances, axis=1)
        first, second = np.sort(distances, axis=1)[:, :2].T
        outputs[name] = np.column_stack([
            np.eye(6, dtype=np.float32)[nearest], first, second - first,
            mixture.score_samples(matrix), mixture.predict_proba(matrix).max(axis=1),
        ])
    return outputs


def outlier_features(parts, folds, seed, sample_size, threads):
    columns = [c for c in parts["train"] if c != "customer_age"]
    inputs = {name: frame[columns] for name, frame in parts.items()}
    train = inputs["train"]
    transform = encoder(train).fit(train)
    matrices = {name: transform.transform(frame) for name, frame in inputs.items()}
    q1, q3 = np.quantile(matrices["train"], [0.25, 0.75], axis=0)
    width = q3 - q1
    isolation = IsolationForest(random_state=seed, n_jobs=threads).fit(matrices["train"])

    def lof(fit):
        sample = fit.sample(n=min(sample_size, len(fit)), random_state=seed)
        encoded = encoder(sample).fit(sample)
        model = LocalOutlierFactor(n_neighbors=min(20, len(sample) - 1),
                                   novelty=True, n_jobs=threads)
        return encoded, model.fit(encoded.transform(sample))

    def score_lof(encoded, model, frame):
        return np.concatenate([
            -model.score_samples(encoded.transform(frame.iloc[start:start + 8192]))
            for start in range(0, len(frame), 8192)
        ])

    # Novelty scores use reference rows outside the fold being scored.
    train_lof = np.empty(len(train))
    for fit_idx, holdout_idx in folds:
        fit_encoder, fit_lof = lof(train.iloc[fit_idx])
        train_lof[holdout_idx] = score_lof(fit_encoder, fit_lof, train.iloc[holdout_idx])
    full_encoder, full_lof = lof(train)
    outputs = {}
    for name, matrix in matrices.items():
        beyond = np.maximum(q1 - 1.5 * width - matrix, matrix - q3 - 1.5 * width)
        iqr = (beyond > 0).sum(axis=1)
        local = train_lof if name == "train" else score_lof(full_encoder, full_lof, inputs[name])
        outputs[name] = np.column_stack([iqr, -isolation.score_samples(matrix), local])
    return outputs


def regression_features(parts, folds, seed, threads):
    train = parts["train"]
    outputs = {name: [] for name in parts}
    for target in REGRESSION_TARGETS:
        predictors = [c for c in train.columns if c != target]

        def fit_regressor(frame):
            observed = frame.loc[frame[target].notna()]
            if len(observed) < 2:
                raise ValueError(f"Too few observed values for {target}")
            transform = encoder(observed[predictors])
            model = LGBMRegressor(
                n_estimators=100, random_state=seed, n_jobs=threads, verbosity=-1,
                deterministic=True, force_col_wise=True,
            )
            return make_pipeline(transform, model).fit(observed[predictors], observed[target])

        prediction = np.empty(len(train))
        for fit_idx, holdout_idx in folds:
            model = fit_regressor(train.iloc[fit_idx])
            prediction[holdout_idx] = model.predict(train.iloc[holdout_idx][predictors])
        full_model = fit_regressor(train)
        for name, frame in parts.items():
            predicted = prediction if name == "train" else full_model.predict(frame[predictors])
            # Zero residual encodes the case where there is no observed value to subtract.
            residual = np.where(frame[target].notna(), frame[target] - predicted, 0.0)
            outputs[name].extend((predicted, residual, np.abs(residual)))
    return {name: np.column_stack(columns) for name, columns in outputs.items()}


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT / "data/raw/Base.csv")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--seed", type=int, default=317)
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument("--cluster-sample", type=int, default=200_000)
    parser.add_argument("--lof-sample", type=int, default=10_000)
    parser.add_argument("--expected-rows", type=int, default=1_000_000)
    parser.add_argument("--synthetic", action="store_true", help="Label a synthetic smoke-test input")
    args = parser.parse_args()
    if args.output.exists():
        parser.error(f"Output already exists: {args.output}")
    if args.threads < 1 or args.cluster_sample < 6 or args.lof_sample < 2:
        parser.error("Use positive threads, at least 6 clustering rows and at least 2 LOF rows")

    frame = baf.load_data(args.data, expected_rows=args.expected_rows)
    raw_parts = baf.temporal_parts(frame)
    parts = {name: baf.clean_features(part.loc[:, frame.columns.intersection(baf.BASE_COLUMNS)])
             for name, part in raw_parts.items()}
    folds = list(KFold(3, shuffle=True, random_state=args.seed).split(parts["train"]))
    raw_encoder = encoder(parts["train"]).fit(parts["train"])
    clusters = cluster_features(parts, args.seed, args.cluster_sample)
    outliers = outlier_features(parts, folds, args.seed, args.lof_sample, args.threads)
    regressions = regression_features(parts, folds, args.seed, args.threads)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=args.output.parent) as temp:
        staging = Path(temp) / "prepared"
        staging.mkdir()
        files = {}
        for name, data in parts.items():
            destination = staging / f"{name}.npz"
            arrays = {
                "raw": raw_encoder.transform(data).astype(np.float32, copy=False),
                "clusters": clusters[name].astype(np.float32, copy=False),
                "outliers": outliers[name].astype(np.float32, copy=False),
                "regression": regressions[name].astype(np.float32, copy=False),
                "labels": raw_parts[name].fraud_bool.to_numpy(dtype=np.int8),
                "row_index": raw_parts[name].index.to_numpy(),
            }
            baf.require([arrays[k].shape[1] for k in ("clusters", "outliers", "regression")]
                        == [10, 3, 9], "Unexpected enriched feature counts")
            baf.require(all(np.isfinite(value).all() for value in arrays.values()),
                        f"Non-finite prepared array in {name}")
            np.savez(destination, **arrays)
            files[destination.name] = baf.sha256(destination)
        baf.write_json(staging / "manifest.json", {
            "implementation": "report_reconstruction",
            "dataset": "synthetic" if args.synthetic else "BAF Base input",
            "input_sha256": baf.sha256(args.data),
            "seed": args.seed,
            "threads": args.threads,
            "cluster_sample": args.cluster_sample,
            "lof_sample": args.lof_sample,
            "folds": 3,
            "raw_features": raw_encoder.get_feature_names_out().tolist(),
            "groups": {"clusters": 10, "outliers": 3, "regression": 9},
            "partitions": baf.profile(raw_parts),
            "files": files,
            "packages": baf.package_versions(),
        })
        staging.rename(args.output)
    print(f"Prepared {args.output} with {len(raw_encoder.get_feature_names_out())} Raw columns"
          f" and 22 additional columns ({'synthetic' if args.synthetic else 'input CSV'}).")


if __name__ == "__main__":
    main()
