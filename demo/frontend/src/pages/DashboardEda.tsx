import { useEffect, useState } from "react";
import { Card, Chart, Loading, axisStyle } from "../components/ui";
import { BAF_DATASHEET, categoryLabel, isAnonymizedCategory, label, pct } from "../labels";

type Columns = Record<string, { bins: (string | { from: number; to: number })[]; counts: number[][][] }>;
type Month = { month: number; rows: number; fraud: number };

const count = (value: number) => value.toLocaleString("vi-VN");
const binNumber = (value: number) => value.toLocaleString("vi-VN", { maximumSignificantDigits: 4 });
const grid = { left: 14, right: 18, top: 45, bottom: 15, containLabel: true };
const color = { legit: "#2563eb", fraud: "#b91c1c" };
const categoricalPresets = ["device_os", "source", "housing_status", "employment_status", "payment_type"];

export default function DashboardEda({ months }: { months: Month[] }) {
  const [columns, setColumns] = useState<Columns>();
  const [error, setError] = useState<string | null>(null);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(7);
  const [feature, setFeature] = useState("device_os");
  const [classFilter, setClassFilter] = useState("all");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/eda-columns.json", { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error("Không tải được thống kê các thuộc tính BAF Base.");
      return response.json();
    }).then(setColumns).catch((e: Error) => { if (e.name !== "AbortError") setError(e.message); });
    return () => controller.abort();
  }, []);

  if (!columns) return <Loading error={error} />;
  const selection = months.filter(row => row.month >= start && row.month <= end);
  const series = columns[feature];
  const range = start === end ? "Tháng " + start : "Tháng " + start + "–" + end;
  const field = label(feature);
  const axisMonths = { type: "category", data: selection.map(row => "T" + row.month), ...axisStyle };
  const classLabel = classFilter === "fraud" ? "Gian lận" : classFilter === "legit" ? "Hợp lệ" : "Cả hai nhãn";
  const byClass = (legit: number, fraud: number) => classFilter === "fraud" ? fraud : classFilter === "legit" ? legit : legit + fraud;
  const bins = [...series.bins.map((bin, i) => typeof bin === "string" ? categoryLabel(feature, bin) :
    binNumber(bin.from) + "–" + binNumber(bin.to) + (i === series.bins.length - 1 ? "" : " (< cận trên)")), "Thiếu"];
  const summary = bins.map((name, i) => ({
    name,
    legit: selection.reduce((sum, row) => sum + series.counts[row.month][0][i], 0),
    fraud: selection.reduce((sum, row) => sum + series.counts[row.month][1][i], 0),
  }));
  const rows = selection.reduce((sum, row) => sum + row.rows, 0);
  const fraud = selection.reduce((sum, row) => sum + row.fraud, 0);
  const selectedCount = byClass(rows - fraud, fraud);
  const missing = summary.at(-1)!;
  const missingCount = byClass(missing.legit, missing.fraud);
  const distribution = missingCount ? summary : summary.slice(0, -1);
  const missingMonthly = selection.map(row => {
    const counts = series.counts[row.month];
    const n = byClass(row.rows - row.fraud, row.fraud);
    return n ? Number((byClass(counts[0].at(-1)!, counts[1].at(-1)!) * 100 / n).toFixed(4)) : null;
  });
  const legitShown = classFilter !== "fraud", fraudShown = classFilter !== "legit";
  const missingByFeature = Object.entries(columns).map(([key, column]) => {
    const n = selection.reduce((sum, row) => {
      const classes = column.counts[row.month];
      return sum + byClass(classes[0].at(-1)!, classes[1].at(-1)!);
    }, 0);
    return { key, n, rate: selectedCount ? n * 100 / selectedCount : 0 };
  }).filter(row => row.n > 0).sort((a, b) => b.rate - a.rate).slice(0, 8);
  const heatBins = missing.legit + missing.fraud ? bins : bins.slice(0, -1);
  const heatCells = selection.flatMap((row, x) => heatBins.flatMap((_, y) => {
    const [normal, flagged] = series.counts[row.month];
    const n = normal[y] + flagged[y];
    return n ? [[x, y, flagged[y] * 100 / n, flagged[y], n]] : [];
  }));
  const highestRate = Math.max(1, ...heatCells.map(cell => cell[2]));
  return <section className="space-y-4" aria-label="Khám phá dữ liệu BAF Base">
    <div className="eda-filters" role="group" aria-label="Bộ lọc dữ liệu">
        <span className="eda-filter-title">Bộ lọc</span>
        <label>Từ tháng <select aria-label="Từ tháng" value={start} onChange={event => setStart(Number(event.target.value))}>
          {months.filter(row => row.month <= end).map(row => <option key={row.month}>{row.month}</option>)}
        </select></label>
        <label>Đến tháng <select aria-label="Đến tháng" value={end} onChange={event => setEnd(Number(event.target.value))}>
          {months.filter(row => row.month >= start).map(row => <option key={row.month}>{row.month}</option>)}
        </select></label>
        <label>Thuộc tính <select aria-label="Thuộc tính" value={feature} onChange={event => setFeature(event.target.value)}>
          {Object.keys(columns).map(key => <option key={key} value={key}>{label(key)}</option>)}
        </select></label>
        <label>Nhãn hồ sơ <select aria-label="Nhãn hồ sơ" value={classFilter} onChange={event => setClassFilter(event.target.value)}>
          <option value="all">Cả hai nhãn</option><option value="legit">Hợp lệ</option><option value="fraud">Gian lận</option>
        </select></label>
        <button onClick={() => { setStart(0); setEnd(7); setFeature("device_os"); setClassFilter("all"); }}>Đặt lại</button>
    </div>
    <div className="eda-filters" role="group" aria-label="Thuộc tính phân loại gợi ý">
      <span className="eda-filter-title">Phân khúc</span>
      {categoricalPresets.filter(key => key in columns).map(key =>
        <button key={key} className="eda-preset" aria-pressed={feature === key} onClick={() => setFeature(key)}>{label(key)}</button>)}
    </div>
    <Card title="Biến động gian lận theo thời gian" subtitle={range + " · " + count(fraud) + " hồ sơ gian lận trên " + count(rows) + " hồ sơ"}>
      <Chart height={310} option={{
        grid, legend: { top: 0 }, tooltip: { trigger: "axis" }, xAxis: axisMonths,
        yAxis: [{ type: "value", name: "Số hồ sơ", minInterval: 1 }, { type: "value", name: "Tỷ lệ", axisLabel: { formatter: "{value}%" } }],
        series: [
          { name: "Số hồ sơ gian lận", type: "bar", barMaxWidth: 47, data: selection.map(row => row.fraud), itemStyle: { color: color.fraud, borderRadius: [4, 4, 0, 0] } },
          { name: "Tỷ lệ gian lận (%)", type: "line", yAxisIndex: 1, data: selection.map(row => Number((row.fraud * 100 / row.rows).toFixed(3))), itemStyle: { color: color.legit } },
        ],
      }} />
      <details className="mt-3"><summary className="cursor-pointer text-sm font-medium text-brand">Xem số liệu từng tháng</summary>
        <div className="table-wrap mt-2"><table className="registry-table">
          <thead><tr><th>Tháng</th><th>Tổng hồ sơ</th><th>Hồ sơ gian lận</th><th>Tỷ lệ gian lận</th></tr></thead>
          <tbody>{selection.map(row => <tr key={row.month}><td>{row.month}</td><td>{count(row.rows)}</td><td>{count(row.fraud)}</td><td>{pct(row.fraud / row.rows, 2)}</td></tr>)}</tbody>
        </table></div>
      </details>
    </Card>
    <div className="analysis-grid">
      <Card title="Cơ cấu nhãn hồ sơ" subtitle={range + " · " + count(rows) + " hồ sơ"}>
        <Chart height={255} option={{
          color: [color.legit, color.fraud], legend: { bottom: 0 }, tooltip: { trigger: "item" },
          graphic: [{ type: "text", left: "center", top: "43%", style: {
            text: pct(fraud / rows, 2) + "\nGian lận", fill: "#102a43", fontSize: 16, lineHeight: 25, textAlign: "center",
          } }],
          series: [{ type: "pie", radius: ["54%", "75%"], center: ["50%", "47%"], label: { show: false }, data: [
            { name: "Hợp lệ", value: rows - fraud }, { name: "Gian lận", value: fraud },
          ] }],
        }} />
        <p className="text-xs text-ink-2">{count(rows - fraud)} hợp lệ · {count(fraud)} gian lận</p>
      </Card>
      <Card title="Thuộc tính có tỷ lệ thiếu cao nhất" subtitle={range + " · " + classLabel + " · tỷ lệ trên " + count(selectedCount) + " hồ sơ"}>
        {missingByFeature.length > 0 ? <Chart height={255} option={{
          grid: { ...grid, top: 12 }, tooltip: { trigger: "axis", valueFormatter: (value: number) => pct(value / 100, 2) },
          xAxis: { type: "value", axisLabel: { formatter: "{value}%" } },
          yAxis: { type: "category", inverse: true, data: missingByFeature.map(row => label(row.key)),
            axisLabel: { width: 145, overflow: "truncate" } },
          series: [{ type: "bar", name: "Tỷ lệ thiếu", data: missingByFeature.map(row => row.rate),
            barMaxWidth: 19, itemStyle: { color: "#b45309", borderRadius: [0, 4, 4, 0] } }],
        }} /> : <p className="my-5 text-sm text-ink-2">Không ghi nhận giá trị thiếu trong phạm vi đang xem.</p>}
      </Card>
    </div>
    <div className={missingCount > 0 ? "analysis-grid" : undefined}>
      <Card title={"Phân bố " + field.toLocaleLowerCase("vi-VN")} subtitle={range + " · " + classLabel + " · " + count(selectedCount) + " hồ sơ"}>
        {isAnonymizedCategory(feature) && <p className="mb-2 text-xs text-ink-2">Các mã là tên nhóm ẩn danh của Feedzai. Có thể so sánh số hồ sơ và tỷ lệ gian lận giữa các mã. <a href={BAF_DATASHEET} target="_blank" rel="noreferrer" className="underline">Tài liệu BAF</a></p>}
        <Chart height={305} option={{
          grid, legend: { top: 0 }, tooltip: { trigger: "axis" },
          xAxis: { type: "category", data: distribution.map(row => row.name), ...axisStyle, axisLabel: { width: 70, overflow: "truncate", rotate: bins.length > 7 ? 30 : 0 } },
          yAxis: { type: "value", name: "Số hồ sơ", minInterval: 1 },
          series: [
            ...(legitShown ? [{ name: "Hợp lệ", type: "bar", stack: "labels", data: distribution.map(row => row.legit), itemStyle: { color: color.legit } }] : []),
            ...(fraudShown ? [{ name: "Gian lận", type: "bar", stack: "labels", data: distribution.map(row => row.fraud), itemStyle: { color: color.fraud } }] : []),
          ],
        }} />
        {missingCount === 0 && <p className="mt-2 text-xs text-ink-2">0 hồ sơ thiếu thuộc tính này trong phạm vi đang chọn.</p>}
        <details className="mt-3"><summary className="cursor-pointer text-sm font-medium text-brand">Xem số liệu theo nhóm giá trị</summary>
          <div className="table-wrap mt-2"><table className="registry-table">
            <thead><tr><th>Giá trị</th>{legitShown && <th>Hợp lệ</th>}{fraudShown && <th>Gian lận</th>}{classFilter === "all" && <th>Tỷ lệ gian lận</th>}</tr></thead>
            <tbody>{distribution.map(row => <tr key={row.name}><td>{row.name}</td>{legitShown && <td>{count(row.legit)}</td>}{fraudShown && <td>{count(row.fraud)}</td>}{classFilter === "all" && <td>{row.legit + row.fraud ? pct(row.fraud / (row.legit + row.fraud), 2) : "—"}</td>}</tr>)}</tbody>
          </table></div>
        </details>
      </Card>
      {missingCount > 0 && <Card title="Giá trị thiếu theo tháng" subtitle={field + " · " + classLabel + " · " + count(missingCount) + " / " + count(selectedCount) + " hồ sơ thiếu"}>
        <Chart height={305} option={{
          grid, tooltip: { trigger: "axis" }, xAxis: axisMonths,
          yAxis: { type: "value", name: "Tỷ lệ thiếu", axisLabel: { formatter: "{value}%" } },
          series: [{ name: "Tỷ lệ thiếu (%)", type: "bar", barMaxWidth: 47, data: missingMonthly, itemStyle: { color: "#b45309", borderRadius: [4, 4, 0, 0] } }],
        }} />
      </Card>}
    </div>
    <Card title="Bản đồ nhiệt tỷ lệ gian lận" subtitle={field + " · " + range + " · mẫu số là tất cả hồ sơ trong từng ô"}>
      <Chart height={Math.max(275, 92 + heatBins.length * 23)} option={{
        grid: { ...grid, top: 16, bottom: 50 },
        tooltip: { trigger: "item", formatter: (point: { value: number[] }) => {
          const [x, y, rate, positive, total] = point.value;
          return "Tháng " + selection[x].month + " · " + heatBins[y] + "<br/>" +
            pct(rate / 100, 2) + " · " + count(positive) + " / " + count(total) + " hồ sơ gian lận";
        } },
        xAxis: { ...axisMonths, axisLabel: { interval: 0 } },
        yAxis: { type: "category", inverse: true, data: heatBins, axisLabel: { width: 140, overflow: "truncate", interval: 0 } },
        visualMap: { min: 0, max: Math.ceil(highestRate), dimension: 2, orient: "horizontal", left: "center", bottom: 4,
          inRange: { color: ["#fff1e8", "#ee956b", "#a51d27"] }, formatter: "{value}%" },
        series: [{ type: "heatmap", data: heatCells, itemStyle: { borderWidth: 1, borderColor: "#fff" },
          label: { show: selection.length <= 4, formatter: (point: { value: number[] }) => pct(point.value[2] / 100, 1) } }],
      }} />
      <p className="mt-2 text-xs text-ink-2">Rê chuột lên ô để xem số gian lận và tổng số hồ sơ. Ô trống là nhóm không có hồ sơ trong tháng đó.</p>
    </Card>
  </section>;
}
