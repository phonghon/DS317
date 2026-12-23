"""Explore BAF Base and export data quality tables without training models."""

from argparse import ArgumentParser
from pathlib import Path
import sys

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "supplement")]

import baf
import reporting
from baf_eda_plots import (
    age_plot, categorical_risk_plot, correlation_plot, missing_trend_plot,
    numeric_risk_plot, save_plot,
)


def export_eda(frame, output, *, detailed=True):
    output = Path(output)
    output.mkdir(parents=True, exist_ok=True)
    month = summarize_labels(frame.groupby("month").fraud_bool)
    columns = baf.clean_features(frame)
    missing = columns.isna().sum().rename("missing_rows").sort_values(ascending=False).rename_axis("feature").reset_index()
    missing["missing_share"] = missing["missing_rows"] / len(frame)
    tables = {"class_by_month.csv": month, "missing_by_feature.csv": missing}
    if detailed:
        tables.update(detailed_tables(frame, columns))
    for name, table in tables.items():
        reporting.write_csv(table, output / name)

    fig, (ax, bx) = plt.subplots(1, 2, figsize=(10, 3.8), layout="constrained", gridspec_kw={"width_ratios": [0.9, 1.3]})
    ax.bar(month["month"], month.fraud_share * 100, color=[{6: "#bb7428", 7: "#7953a1"}.get(m, "#197d78") for m in month["month"]])
    ax.set(xlabel="Tháng", ylabel="Tỷ lệ gian lận (%)", title="Gian lận theo tháng", xticks=month["month"])
    top = missing[missing.missing_rows.gt(0)].head(8).iloc[::-1]
    bx.barh(top.feature, top.missing_share * 100, color="#197d78")
    bx.set(xlabel="Tỷ lệ thiếu (%)", title="Biến có giá trị thiếu sau làm sạch")
    for axis in (ax, bx):
        axis.spines[["top", "right"]].set_visible(False)
    save_plot(fig, output / "base_overview.png")
    if detailed:
        age_plot(tables["class_by_age_band.csv"], output)
        numeric_risk_plot(tables["fraud_by_financial_group.csv"], output)
        categorical_risk_plot(tables["fraud_by_category.csv"], output)
        correlation_plot(tables["pearson_with_fraud.csv"], output)
        missing_trend_plot(tables["missing_by_month.csv"], output)
    return tables


def summarize_labels(labels):
    counts = labels.agg(rows="size", fraud="sum").reset_index()
    counts["legit"] = counts["rows"] - counts["fraud"]
    counts["fraud_share"] = counts["fraud"] / counts["rows"]
    return counts


VALUE_RANGES = {"prev_address_months_count": (-1, 380), "proposed_credit_limit": (200, 2000)}
BINARY_FIELDS = (
    "fraud_bool", "email_is_free", "phone_home_valid", "phone_mobile_valid",
    "has_other_cards", "foreign_request", "keep_alive_session", "device_fraud_count",
)
BASE_REFERENCE = {"rows": 1_000_000, "columns": 32, "fraud": 11_029, "months": 8}


def quality_checks(frame, features):
    repeated_profiles = frame.loc[
        frame.duplicated(subset=features.columns.tolist(), keep=False)
    ]
    cross_month = repeated_profiles.groupby(
        features.columns.tolist(), dropna=False, observed=True
    )["month"].transform("nunique").gt(1).sum()

    raw_missing = int(frame.isna().sum().sum())
    semantic_missing = int(features.isna().sum().sum())
    semantic_missing += int(frame[["fraud_bool", "month"]].isna().sum().sum())
    rows = [
        ("inventory", "rows", len(frame), BASE_REFERENCE["rows"]),
        ("inventory", "columns", len(frame.columns), BASE_REFERENCE["columns"]),
        ("completeness", "literal_missing_cells", raw_missing, None),
        ("completeness", "missing_cells_after_baf_rules", semantic_missing, None),
        ("completeness", "missing_share_of_all_cells", semantic_missing / frame.size, None),
        ("completeness", "completeness_share", 1 - semantic_missing / frame.size, None),
        ("uniqueness", "duplicate_rows_all_columns", int(frame.duplicated().sum()), None),
        ("uniqueness", "duplicate_rows_excluding_month", int(frame.duplicated(
            subset=frame.columns.drop("month").tolist()
        ).sum()), None),
        ("uniqueness", "rows_in_profiles_repeated_across_months", int(cross_month), None),
        ("timeliness", "months_covered", frame["month"].nunique(), BASE_REFERENCE["months"]),
        ("timeliness", "month_coverage_share", frame["month"].isin(range(8)).groupby(
            frame["month"]
        ).any().reindex(range(8), fill_value=False).mean(), 1),
        ("accuracy", "fraud_rows", int(frame["fraud_bool"].sum()), BASE_REFERENCE["fraud"]),
        ("accuracy", "fraud_share", frame["fraud_bool"].mean(),
         BASE_REFERENCE["fraud"] / BASE_REFERENCE["rows"]),
        ("accuracy", "has_expected_column_set", set(frame.columns) == baf.BASE_COLUMNS, True),
        ("accuracy", "has_expected_label_set", set(frame["fraud_bool"]) == {0, 1}, True),
        ("accuracy", "has_expected_month_set", set(frame["month"]) == set(range(8)), True),
    ]
    return pd.DataFrame(rows, columns=["dimension", "check", "value", "reference"])


def range_violations(frame):
    violations = []
    for name, (lower, upper) in VALUE_RANGES.items():
        values = frame[name].dropna()
        outside = values.loc[~values.between(lower, upper)]
        violations.append(pd.DataFrame({
            "row_index": outside.index, "feature": name, "value": outside.to_numpy(),
            "lower": lower, "upper": upper,
        }))
    return pd.concat(violations, ignore_index=True)


def consistency_by_month(frame):
    overall_types = frame.apply(pd.api.types.infer_dtype)
    expected_categories = {
        name: frozenset(frame[name].dropna()) for name in baf.CATEGORICAL_COLUMNS
    }
    records = []
    for month, part in frame.groupby("month"):
        matching = part.apply(pd.api.types.infer_dtype).eq(overall_types)
        records.append({
            "month": month,
            "matching_column_types": int(matching.sum()),
            "total_columns": len(frame.columns),
            "matching_categorical_domains": sum(
                frozenset(part[name].dropna()) == values
                for name, values in expected_categories.items()
            ),
            "categorical_columns": len(expected_categories),
            "invalid_binary_cells": int((part[list(BINARY_FIELDS)].notna()
                                         & ~part[list(BINARY_FIELDS)].isin([0, 1])).sum().sum()),
        })
    return pd.DataFrame(records)


def compare_imputation(frame, features):
    # Compare the same cells before and after applying only T0-T5 medians.
    # The counts in missing_before preserve the original missingness.
    training = frame["month"].lt(6)
    numeric = features.select_dtypes(include="number")
    medians = numeric.loc[training].median()
    records = []
    splits = {"train": training, "validation": frame["month"].eq(6), "test": frame["month"].eq(7)}
    for split, selection in splits.items():
        part = features.loc[selection]
        filled = part.fillna(medians)
        before = part.isna().sum()
        after = filled.isna().sum()
        range_before = range_violations(part).groupby("feature").size()
        range_after = range_violations(filled).groupby("feature").size()
        records.append(pd.DataFrame({
            "split": split,
            "feature": before.index,
            "rows": len(part),
            "missing_before": before,
            "missing_after": after,
            "filled_cells": before - after,
            "train_median": medians.reindex(before.index),
            "range_violations_before": range_before.reindex(before.index),
            "range_violations_after": range_after.reindex(before.index),
            "same_dtype_after": part.dtypes.eq(filled.dtypes),
        }))
    return pd.concat(records, ignore_index=True)


def data_dictionary(frame, features):
    rows = []
    for name, values in frame.items():
        categorical = name in baf.CATEGORICAL_COLUMNS
        cleaned = features[name] if name in features else values
        rule = "no special missing code"
        if name in baf.MISSING_MINUS_ONE:
            rule = "-1"
        if name == "intended_balcon_amount":
            rule = "< 0"
        rows.append({
            "feature": name,
            "role": {"fraud_bool": "target", "month": "time"}.get(name, "input"),
            "dtype": str(values.dtype),
            "n_distinct_observed": cleaned.nunique(),
            "min_observed": None if categorical else cleaned.min(),
            "max_observed": None if categorical else cleaned.max(),
            "categories": ", ".join(sorted(map(str, cleaned.dropna().unique()))) if categorical else None,
            "missing_rule": rule,
            "missing_cells": int(cleaned.isna().sum()),
        })
    return pd.DataFrame(rows)


def group_risk(groups, labels):
    counts = []
    for feature, group in groups.items():
        summary = summarize_labels(labels.groupby(group.rename("level"), observed=True))
        counts.append(summary.assign(feature=feature))
    return pd.concat(counts, ignore_index=True)


def age_band_counts(frame):
    # Ages are already given in decades in BAF; the report pools ages 60 and over.
    decade = frame["customer_age"].clip(upper=60)
    table = summarize_labels(frame["fraud_bool"].groupby(decade.rename("age_band"), observed=True))
    table["age_band"] = table["age_band"].astype(int).astype(str).replace({"60": "60+"})
    return table


def financial_groups(frame):
    quartiles = ["Q1", "Q2", "Q3", "Q4"]
    return {
        "credit_risk_score": pd.qcut(frame["credit_risk_score"], 4, labels=quartiles),
        "proposed_credit_limit": pd.cut(
            frame["proposed_credit_limit"], [-float("inf"), 200, 500, float("inf")],
            labels=["≤200", "201–500", ">500"],
        ),
        "income": pd.qcut(frame["income"], 4, labels=quartiles),
    }


def missing_risk(frame, features):
    columns = [*baf.MISSING_MINUS_ONE, "intended_balcon_amount"]
    groups = {name: features[name].isna().map({True: "missing", False: "observed"}) for name in columns}
    return group_risk(groups, frame["fraud_bool"])


def detailed_tables(frame, features):
    missing_month = (
        features.isna()
        .groupby(frame["month"])
        .mean()
        .melt(ignore_index=False, var_name="feature", value_name="missing_share")
        .reset_index()
    )
    age = pd.cut(
        frame["customer_age"], [-float("inf"), 50, float("inf")],
        labels=["under_50", "50_or_older"], right=False,
    ).cat.add_categories(["missing"]).fillna("missing")
    by_age = summarize_labels(frame["fraud_bool"].groupby(age.rename("age_group"), observed=True))

    numeric = features.drop(columns="device_fraud_count").select_dtypes(include="number")
    training = frame["month"].lt(6)
    raw_numeric = frame[numeric.columns]
    correlation = pd.DataFrame(
        {
            "pearson_all_months": numeric.corrwith(frame["fraud_bool"]),
            "pearson_train_months": numeric.loc[training].corrwith(frame.loc[training, "fraud_bool"]),
            "pearson_raw_all_months": raw_numeric.corrwith(frame["fraud_bool"]),
            "pearson_raw_train_months": raw_numeric.loc[training].corrwith(frame.loc[training, "fraud_bool"]),
        }
    ).rename_axis("feature").reset_index()
    return {
        "missing_by_month.csv": missing_month,
        "class_by_age_group.csv": by_age,
        "class_by_age_band.csv": age_band_counts(frame),
        "fraud_by_missing_status.csv": missing_risk(frame, features),
        "fraud_by_financial_group.csv": group_risk(financial_groups(frame), frame["fraud_bool"]),
        "fraud_by_category.csv": group_risk(
            {"housing_status": features["housing_status"], "device_os": features["device_os"]},
            frame["fraud_bool"],
        ),
        "pearson_with_fraud.csv": correlation,
        "data_quality_checks.csv": quality_checks(frame, features),
        "data_dictionary.csv": data_dictionary(frame, features),
        "schema_consistency_by_month.csv": consistency_by_month(frame),
        "range_violations.csv": range_violations(frame),
        "imputation_before_after.csv": compare_imputation(frame, features),
    }


def write_inventory(path, frame, output):
    path = Path(path)
    reporting.save_json(Path(output) / "data_inventory.json", {
        "filename": path.name,
        "size_bytes": path.stat().st_size,
        "sha256": baf.sha256(path),
        "records": len(frame),
        "columns": len(frame.columns),
        "features": len(frame.columns.drop(["fraud_bool", "month"])),
        "fraud_records": int(frame["fraud_bool"].sum()),
        "legitimate_records": int(frame["fraud_bool"].eq(0).sum()),
        "months": sorted(map(int, frame["month"].unique())),
    })


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT / "data/raw/Base.csv")
    parser.add_argument("--output", type=Path, default=ROOT / "results/eda")
    args = parser.parse_args()
    frame = baf.load_data(args.data)
    export_eda(frame, args.output)
    write_inventory(args.data, frame, args.output)
    print(f"EDA outputs: {args.output.resolve()}")


if __name__ == "__main__":
    main()
