// Monitoring rules for the deployed model (month 7 vs month 6 and training months) and the
// D1–D3 rolling evidence for monthly threshold recalibration. Data from /api/monitoring.
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { api, type MonitorCheck, type Monitoring } from "../api";
import { Card, Chart, INK, Loading, SERIES, axisStyle } from "../components/ui";
import { num, pct } from "../labels";

const show = (c: MonitorCheck, v: number) =>
  c.unit === "pct" ? pct(v, 2) : c.unit === "pp" ? `${v > 0 ? "+" : ""}${num(v * 100, 1)} điểm %` : c.unit === "x" ? `${num(v, 2)} lần` : `${v > 0 ? "+" : ""}${pct(v, 1)}`;
const limit = (c: MonitorCheck) =>
  c.unit === "pct" ? `≤ ${pct(c.limit, 0)}` : c.unit === "pp" ? `≥ ${num(c.limit * 100, 0)} điểm %` : c.unit === "x" ? `≤ ${num(c.limit, 2)} lần` : `trong ±${pct(c.limit, 0)}`;

export default function MonitoringPanel() {
  const [data, setData] = useState<Monitoring | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.monitoring().then(setData).catch((e) => setError(e.message)); }, []);
  if (!data) return <div className="mt-6"><Loading error={error} /></div>;

  const warn = data.checks.filter((c) => c.status === "warn").length;
  const drift = {
    grid: { left: 8, right: 16, top: 36, bottom: 8, containLabel: true },
    legend: { top: 0, left: 0, textStyle: { color: INK.secondary } },
    tooltip: { trigger: "axis", valueFormatter: (v: number) => pct(v, 2) },
    xAxis: { type: "category", data: data.monthly.map((m) => `T${m.month}`), ...axisStyle },
    yAxis: { type: "value", min: 0, ...axisStyle, axisLabel: { ...axisStyle.axisLabel, formatter: (v: number) => pct(v, 1) } },
    series: [
      { name: "Tỉ lệ gian lận", type: "line", symbolSize: 7, lineStyle: { width: 2, color: SERIES[1] }, itemStyle: { color: SERIES[1] },
        data: data.monthly.map((m) => m.fraud_share) },
      { name: "Trung bình T0–T5 (huấn luyện)", type: "line", symbol: "none", lineStyle: { type: "dashed", color: INK.secondary, width: 1.5 },
        itemStyle: { color: INK.secondary }, data: data.monthly.map(() => data.train_fraud_rate) },
    ],
  };
  const rolling = {
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v: number) => pct(v, 2) },
    xAxis: { type: "category", data: data.rolling.map((r) => r.window), ...axisStyle },
    yAxis: { type: "value", min: 0, ...axisStyle, axisLabel: { ...axisStyle.axisLabel, formatter: (v: number) => pct(v, 0) } },
    series: [{
      name: "FPR tháng kế tiếp", type: "bar", barWidth: 36,
      data: data.rolling.map((r) => ({ value: r.fpr_frozen_threshold,
        itemStyle: { color: r.fpr_frozen_threshold > data.max_fpr ? "#ec4647" : SERIES[0], borderRadius: [4, 4, 0, 0] } })),
      label: { show: true, position: "top", color: INK.secondary, fontSize: 11.5, formatter: (p: { value: number }) => pct(p.value, 2) },
      markLine: { symbol: "none", silent: true, lineStyle: { color: INK.axis, type: "dashed" },
        label: { formatter: "giới hạn 5%", position: "insideStartTop", color: INK.secondary }, data: [{ yAxis: data.max_fpr }] },
    }],
  };

  return (
    <>
      <h2 className="mt-10 text-[20px] font-semibold text-ink">Giám sát sau triển khai</h2>
      <p className="mt-1 max-w-4xl text-[13.5px] leading-relaxed text-ink-2">
        Mỗi tháng, khi có nhãn của tháng vừa qua, hệ thống chạy lại các quy tắc dưới đây cho mô hình đang phục vụ.
        Bảng đang hiển thị kết quả cho tháng 7: {warn === 0 ? "không có cảnh báo." : <b className="text-ink">{warn} quy tắc cần xử lý.</b>}
      </p>

      <Card className="mt-4" title="Quy tắc giám sát (tháng 7)">
        <table className="w-full text-[13px] tabular">
          <thead className="text-left text-ink-2">
            <tr>{["", "Chỉ số", "Giá trị", "Ngưỡng", "Hành động khi vượt"].map((h, i) =>
              <th key={i} className={`py-2 pr-4 font-medium ${i === 2 || i === 3 ? "text-right" : ""}`}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {data.checks.map((c) => (
              <tr key={c.name} className="border-t border-line align-top">
                <td className="py-2 pr-2">{c.status === "ok"
                  ? <CheckCircle2 size={17} className="text-[#008a17]" aria-label="đạt" />
                  : <AlertTriangle size={17} className="text-[#d97706]" aria-label="cảnh báo" />}</td>
                <td className="py-2 pr-4 font-medium">{c.name}</td>
                <td className={`py-2 pr-4 text-right ${c.status === "warn" ? "font-semibold text-[#b45309]" : ""}`}>{show(c, c.value)}</td>
                <td className="py-2 pr-4 text-right text-ink-2">{limit(c)}</td>
                <td className="py-2 pr-4 text-ink-2">{c.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card title="Dịch chuyển tỉ lệ gian lận theo tháng"
          subtitle={<>Tháng 7 cao hơn trung bình các tháng huấn luyện ({pct(data.train_fraud_rate, 2)}) khoảng {pct(data.monthly.at(-1)!.fraud_share / data.train_fraud_rate - 1, 0)}.</>}>
          <Chart option={drift} height={280} />
        </Card>
        <Card title="Ngưỡng khóa có còn giữ được FPR ở tháng sau?"
          subtitle={<>Kiểm tra cuốn chiếu D1–D3 (trọng số CW). Ngưỡng vượt 5% ở {data.rolling_over_limit.join(" và ") || "không cửa sổ nào"}, nên cần hiệu chỉnh ngưỡng hằng tháng.</>}>
          <Chart option={rolling} height={280} />
        </Card>
      </div>
    </>
  );
}
