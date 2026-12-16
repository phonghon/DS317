// Month-7 evaluation of the served model: confusion matrix, ROC, PR, score distribution, importance.
import type { Overview } from "../api";
import { Card, Chart, INK, Loading, PageHeader, SERIES, axisStyle } from "../components/ui";
import { int, label, num, pct } from "../labels";

const unitAxis = (name: string) => ({
  type: "value", name, nameLocation: "middle", nameGap: 28, min: 0, max: 1, ...axisStyle,
  axisLabel: { ...axisStyle.axisLabel, formatter: (v: number) => pct(v, 0) },
});
const grid = { left: 12, right: 20, top: 16, bottom: 12, containLabel: true };
const curve = (data: number[][], color = SERIES[0]) => ({
  type: "line", showSymbol: false, data, lineStyle: { width: 2, color }, areaStyle: { color: `${color}14` },
});
const marker = (point: number[], text: string) => ({
  type: "scatter", symbolSize: 12, data: [point], itemStyle: { color: INK.primary, borderColor: "#fff", borderWidth: 2 },
  label: { show: true, position: "right", distance: 10, color: INK.primary, fontSize: 12, fontWeight: 600, formatter: text,
    backgroundColor: "rgba(255,255,255,0.92)", padding: [3, 6], borderRadius: 4 },
});

export default function EvaluationPage({ overview, error }: { overview: Overview | null; error: string | null }) {
  if (!overview) return <Loading error={error} />;
  const m = overview.months["7"], t = overview.metrics.test;
  const tn = m.n - m.fraud - m.false_alerts;
  const f1 = (2 * m.caught) / (2 * m.caught + m.missed + m.false_alerts);
  const prevalence = m.fraud / m.n;
  const hist = overview.score_histogram_test;
  const centers = hist.edges.slice(0, -1).map((e, i) => Math.sqrt(e * hist.edges[i + 1]));

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Tháng 7 · tập kiểm thử" title="Đánh giá mô hình">
        LightGBM, kịch bản dữ liệu V1, seed {overview.seed}. Ngưỡng {pct(overview.threshold, 2)} được khóa trên tháng 6 (FPR ≤ 5%) rồi
        áp nguyên cho tháng 7. Mọi số trên trang này khớp bảng kết quả trong báo cáo.
      </PageHeader>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Card title="Ma trận nhầm lẫn tại ngưỡng đã khóa" subtitle={`${int(m.n)} hồ sơ tháng 7, trong đó ${int(m.fraud)} gian lận (${pct(prevalence, 2)})`}>
          <div className="grid grid-cols-[auto_1fr_1fr] gap-2 text-[13px]">
            <div />
            <div className="pb-1 text-center font-medium text-ink-2">Mô hình cảnh báo</div>
            <div className="pb-1 text-center font-medium text-ink-2">Mô hình cho qua</div>
            <div className="self-center pr-2 font-medium text-ink-2">Thực tế gian lận</div>
            <Cell n={m.caught} tone="good" name="Bắt đúng (TP)" share={m.caught / m.fraud} of="số gian lận" />
            <Cell n={m.missed} tone="bad" name="Bỏ sót (FN)" share={m.missed / m.fraud} of="số gian lận" />
            <div className="self-center pr-2 font-medium text-ink-2">Thực tế hợp lệ</div>
            <Cell n={m.false_alerts} tone="warn" name="Cảnh báo nhầm (FP)" share={m.false_alerts / (m.n - m.fraud)} of="số hợp lệ" />
            <Cell n={tn} tone="good" name="Cho qua đúng (TN)" share={tn / (m.n - m.fraud)} of="số hợp lệ" />
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-2 text-[13px] sm:grid-cols-4">
            {[["AP", num(t.ap, 4)], ["ROC-AUC", num(t.roc_auc, 4)], ["Precision", pct(t.precision_frozen_threshold, 2)],
              ["Recall", pct(t.recall_frozen_threshold, 2)], ["FPR", pct(t.fpr_frozen_threshold, 2)], ["F1", pct(f1, 2)],
              ["Tỉ lệ cảnh báo", pct(t.alert_rate_frozen_threshold, 2)], ["Recall tốt nhất khi FPR ≤ 5%", pct(t.recall_at_fpr5_curve, 2)]]
              .map(([k, v]) => <div key={k}><dt className="text-ink-2">{k}</dt><dd className="font-semibold text-ink tabular">{v}</dd></div>)}
          </dl>
        </Card>

        <Card title="Phân bố điểm rủi ro" subtitle="Trục ngang theo thang log. Phần bên phải đường ngưỡng bị giữ lại để rà soát.">
          <Chart height={330} option={{
            grid: { ...grid, top: 36, bottom: 30 },
            legend: { top: 0, textStyle: { color: INK.secondary } },
            tooltip: { trigger: "axis", confine: true, axisPointer: { type: "shadow" },
              formatter: (ps: { axisValue: number; seriesName: string; value: number[] }[]) =>
                `Điểm ≈ ${pct(Number(ps[0].value[0]), 2)}<br/>` + ps.map((p) => `${p.seriesName}: ${num(p.value[1] * 100, 2)}%`).join("<br/>") },
            xAxis: { type: "log", min: hist.edges[0], max: 1, ...axisStyle, name: "Xác suất gian lận do mô hình chấm",
              nameLocation: "middle", nameGap: 28, axisLabel: { ...axisStyle.axisLabel, formatter: (v: number) => pct(v, v < 0.01 ? 2 : 0) } },
            yAxis: { type: "value", ...axisStyle, axisLabel: { ...axisStyle.axisLabel, formatter: (v: number) => pct(v, 0) } },
            series: [
              { name: "Hồ sơ hợp lệ", type: "line", step: "middle", showSymbol: false, itemStyle: { color: SERIES[0] }, lineStyle: { color: SERIES[0], width: 2 },
                areaStyle: { color: `${SERIES[0]}22` }, data: centers.map((c, i) => [c, hist.legit[i] / (m.n - m.fraud)]),
                markLine: { symbol: "none", silent: true, lineStyle: { color: INK.primary, type: "dashed" },
                  label: { formatter: `ngưỡng ${pct(overview.threshold, 2)}`, color: INK.primary, fontSize: 11.5 },
                  data: [{ xAxis: overview.threshold }] } },
              { name: "Hồ sơ gian lận", type: "line", step: "middle", showSymbol: false, itemStyle: { color: SERIES[1] }, lineStyle: { color: SERIES[1], width: 2 },
                areaStyle: { color: `${SERIES[1]}22` }, data: centers.map((c, i) => [c, hist.fraud[i] / m.fraud]) },
            ],
          }} />
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Đường ROC" subtitle={`ROC-AUC = ${num(t.roc_auc, 4)}. Đường chéo là mô hình đoán ngẫu nhiên.`}>
          <Chart height={320} option={{
            grid: { ...grid, bottom: 34 }, tooltip: { trigger: "axis", formatter: (ps: { value: number[] }[]) => `FPR ${pct(ps[0].value[0], 1)}<br/>Recall ${pct(ps[0].value[1], 1)}` },
            xAxis: unitAxis("FPR (tỉ lệ khách thật bị giữ nhầm)"), yAxis: { ...unitAxis("Recall"), nameGap: 36 },
            series: [
              curve(overview.roc_curve_test.map((p) => [p.fpr, p.tpr])),
              { type: "line", showSymbol: false, silent: true, data: [[0, 0], [1, 1]], lineStyle: { color: INK.axis, type: "dashed", width: 1 } },
              marker([t.fpr_frozen_threshold, t.recall_frozen_threshold], `ngưỡng đã khóa\nFPR ${pct(t.fpr_frozen_threshold, 1)} · recall ${pct(t.recall_frozen_threshold, 0)}`),
            ],
          }} />
        </Card>
        <Card title="Đường Precision – Recall" subtitle={`AP = ${num(t.ap, 4)}. Đường ngang là precision nếu cảnh báo ngẫu nhiên (${pct(prevalence, 2)}).`}>
          <Chart height={320} option={{
            grid: { ...grid, bottom: 34 }, tooltip: { trigger: "axis", formatter: (ps: { value: number[] }[]) => `Recall ${pct(ps[0].value[0], 1)}<br/>Precision ${pct(ps[0].value[1], 1)}` },
            xAxis: unitAxis("Recall (tỉ lệ gian lận bắt được)"), yAxis: { ...unitAxis("Precision"), nameGap: 36 },
            series: [
              curve(overview.pr_curve_test.map((p) => [p.recall, p.precision]), SERIES[0]),
              { type: "line", showSymbol: false, silent: true, data: [[0, prevalence], [1, prevalence]], lineStyle: { color: INK.axis, type: "dashed", width: 1 } },
              marker([t.recall_frozen_threshold, t.precision_frozen_threshold], `ngưỡng đã khóa\nprecision ${pct(t.precision_frozen_threshold, 1)}`),
            ],
          }} />
        </Card>
      </div>

      <Card title="Đặc trưng quan trọng nhất" subtitle="Tổng gain của LightGBM, cộng gộp các cột one-hot về trường gốc. Giải thích cho từng hồ sơ nằm ở Hàng đợi rà soát và Chấm điểm hồ sơ.">
        <Chart height={340} option={{
          grid: { ...grid, left: 4 }, tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v: number) => int(Math.round(v)) },
          xAxis: { type: "value", ...axisStyle, axisLabel: { ...axisStyle.axisLabel, formatter: (v: number) => int(v) } },
          yAxis: { type: "category", inverse: true, ...axisStyle, data: overview.importance.slice(0, 10).map((r) => label(r.feature)) },
          series: [{ type: "bar", barMaxWidth: 22, itemStyle: { color: SERIES[0], borderRadius: [0, 3, 3, 0] },
            data: overview.importance.slice(0, 10).map((r) => r.gain) }],
        }} />
      </Card>
    </div>
  );
}

function Cell({ n, name, share, of, tone }: { n: number; name: string; share: number; of: string; tone: "good" | "bad" | "warn" }) {
  const cls = tone === "good" ? "bg-good-soft text-good-ink" : tone === "bad" ? "bg-critical-soft text-critical-ink" : "bg-[#fff4d6] text-[#8a5a00]";
  return (
    <div className={`rounded-xl px-4 py-3 ${cls}`}>
      <div className="text-[12px] font-medium">{name}</div>
      <div className="mt-1 text-[24px] font-semibold leading-none tabular">{int(n)}</div>
      <div className="mt-1 text-[12px] opacity-80">{pct(share, 1)} {of}</div>
    </div>
  );
}
