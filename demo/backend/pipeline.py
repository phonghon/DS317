"""V1 preprocessing and LightGBM fit, identical to the group's data-version experiment.

The encoder is the group's own `supplement/data_versions.Preprocessing` (fitted on
months 0-5 only); the feature matrix is the experiment's `tree.npy` array:
standard-scaled numeric columns with missing cells kept as NaN (V1 = keep
missing), then one-hot categorical blocks (index 0 = value unseen in training). The fit
mirrors `gru.research_fit_lgbm` for method `lgbm_none` (no sample weights).
Nothing under src/ or supplement/ is modified.
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
for folder in ("src", "supplement"):
    if str(ROOT / folder) not in sys.path:
        sys.path.insert(0, str(ROOT / folder))

import baf  # noqa: E402
from data_versions import BASE_SHA256, Preprocessing, partitions  # noqa: E402,F401

LEAVES = (15, 31, 63)  # gru.research_recipes, candidates 0-2
TREE_ROUNDS = 300  # gru ResearchConfig.tree_rounds


def fit_encoder(clean_train) -> Preprocessing:
    """V1 = keep missing values (no median imputation), no LSR."""
    return Preprocessing(clean_train, use_median=False, use_lsr=False)


def matrix(encoder: Preprocessing, clean) -> np.ndarray:
    numeric, cat = encoder.encode(clean)
    scaled = encoder.scaler.transform(numeric).astype(np.float32, copy=False)
    return np.column_stack([scaled, *[np.eye(size, dtype=np.float32)[cat[:, i]]
                                      for i, size in enumerate(encoder.cardinalities)]])


def column_owners(encoder: Preprocessing) -> list[str]:
    """Original feature behind every matrix column, used to sum SHAP / gain per feature."""
    return list(encoder.numeric) + [name for name, size in zip(encoder.categorical, encoder.cardinalities)
                                    for _ in range(size)]


def fit_lightgbm(train_x, train_y, val_x, val_y, *, leaves, seed, threads):
    import lightgbm as lgb
    from sklearn.metrics import average_precision_score

    model = lgb.LGBMClassifier(
        n_estimators=TREE_ROUNDS, num_leaves=leaves, learning_rate=0.05, min_child_samples=100,
        reg_lambda=1.0, subsample=0.9, subsample_freq=1, colsample_bytree=0.9, n_jobs=threads,
        random_state=seed, verbosity=-1, metric="None", deterministic=True, force_col_wise=True,
    )

    def metric(labels, scores):
        return "unweighted_AP", average_precision_score(labels, scores), True

    model.fit(train_x, train_y, sample_weight=np.ones(len(train_y)), eval_set=[(val_x, val_y)],
              eval_metric=metric, callbacks=[lgb.early_stopping(30, first_metric_only=True, verbose=False)])
    return model
