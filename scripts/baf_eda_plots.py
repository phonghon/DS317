"""Render the EDA figures from the aggregate tables computed on BAF Base."""

import matplotlib.pyplot as plt
import numpy as np

TEAL = "#197d78"
ORANGE = "#bb7428"
PURPLE = "#7953a1"


def save_plot(fig, output):
    for axis in fig.axes:
        axis.spines[["top", "right"]].set_visible(False)
    fig.savefig(output, dpi=160, bbox_inches="tight", facecolor="white")
    plt.close(fig)


def labeled_bars(axis, groups, values, *, percent=True, color=TEAL):
    if percent:
        bars = axis.bar(groups, values * 100, color=color)
        axis.bar_label(bars, fmt="%.2f%%", padding=3)
        axis.set_ylabel("Tỷ lệ gian lận (%)")
    else:
        bars = axis.bar(groups, values / 1_000, color=color)
        axis.bar_label(bars, fmt="%.1fk", padding=3)
        axis.set_ylabel("Số hồ sơ (nghìn)")
    axis.margins(y=0.17)


def age_plot(table, output):
    colors = [ORANGE if label in {"50", "60+"} else TEAL for label in table["age_band"]]
    fig, (count, rate) = plt.subplots(1, 2, figsize=(10, 3.6), layout="constrained")
    labeled_bars(count, table["age_band"], table["rows"], percent=False, color=colors)
    labeled_bars(rate, table["age_band"], table["fraud_share"], color=colors)
    count.set(title="Số lượng hồ sơ theo nhóm tuổi", xlabel="Nhóm tuổi")
    rate.set(title="Tỷ lệ gian lận theo nhóm tuổi", xlabel="Nhóm tuổi")
    save_plot(fig, output / "eda_age_fraud.png")


def numeric_risk_plot(table, output):
    panels = (
        ("credit_risk_score", "Điểm rủi ro tín dụng", "Nhóm tứ phân vị"),
        ("proposed_credit_limit", "Hạn mức đề xuất", "Nhóm hạn mức"),
        ("income", "Thu nhập (thang chuẩn hóa)", "Nhóm tứ phân vị"),
    )
    fig, axes = plt.subplots(1, 3, figsize=(11.4, 3.6), layout="constrained")
    for axis, (feature, title, xlabel) in zip(axes, panels):
        group = table.loc[table["feature"].eq(feature)]
        labeled_bars(axis, group["level"], group["fraud_share"])
        axis.set(title=title, xlabel=xlabel)
    save_plot(fig, output / "eda_numeric_risk.png")


def categorical_risk_plot(table, output):
    panels = (
        ("housing_status", "Tỷ lệ gian lận theo tình trạng nhà ở"),
        ("device_os", "Tỷ lệ gian lận theo hệ điều hành thiết bị"),
    )
    fig, axes = plt.subplots(1, 2, figsize=(10.5, 3.6), layout="constrained")
    for axis, (feature, title) in zip(axes, panels):
        group = table.loc[table["feature"].eq(feature)].sort_values("fraud_share")
        bars = axis.barh(group["level"], group["fraud_share"] * 100, color=TEAL)
        axis.bar_label(bars, fmt="%.2f%%", padding=3)
        axis.set(title=title, xlabel="Tỷ lệ gian lận (%)")
        axis.margins(x=0.2)
    save_plot(fig, output / "eda_categorical_fraud.png")


def correlation_plot(table, output):
    # Rank by magnitude, keeping the sign in the chart.
    top = table.dropna(subset=["pearson_all_months"]).sort_values(
        "pearson_all_months", key=lambda values: values.abs(), ascending=False
    ).head(8).iloc[::-1]
    positions = np.arange(len(top))
    fig, axis = plt.subplots(figsize=(9.5, 3.8), layout="constrained")
    axis.barh(positions - 0.18, top["pearson_all_months"], 0.36, color=TEAL, label="Toàn bộ (T0–T7)")
    axis.barh(positions + 0.18, top["pearson_train_months"], 0.36, color=PURPLE, label="Tập huấn luyện (T0–T5)")
    axis.axvline(0, color="#626d78", linewidth=0.8)
    axis.set(yticks=positions, yticklabels=top["feature"], xlabel="Hệ số tương quan Pearson r",
             title="Tám thuộc tính có |r| cao nhất với nhãn gian lận")
    axis.legend(loc="upper left", frameon=False)
    save_plot(fig, output / "eda_corr_top.png")


def missing_trend_plot(table, output):
    order = table.groupby("feature")["missing_share"].mean()
    order = order.loc[order.gt(0)].sort_values(ascending=False).index
    fig, axes = plt.subplots(1, 2, figsize=(11, 3.8), layout="constrained")
    for axis, names, title in zip(axes, (order[:3], order[3:]),
                                 ("Nhóm tỷ lệ thiếu cao", "Nhóm tỷ lệ thiếu thấp")):
        for feature, color in zip(names, (TEAL, ORANGE, PURPLE)):
            series = table.loc[table["feature"].eq(feature)]
            axis.plot(series["month"], series["missing_share"] * 100, color=color,
                      marker="o", label=feature)
        axis.set(title=title, xlabel="Tháng", ylabel="Tỷ lệ thiếu (%)", xticks=range(8))
        if axis.lines:
            axis.legend(frameon=False)
    save_plot(fig, output / "dq_missing_by_month.png")
