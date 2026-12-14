import { useEffect, useState } from "react";
import { Card, Chart, Loading, PageHeader, Segmented, axisStyle } from "../components/ui";
import { categoryLabel, label } from "../labels";

type Group = [number, string, string, number, number];
type Bucket = [number, string, string, number, number, number];
type Box = { n: number; q: number[] };
type Analytics = { groups: Group[]; bins: Record<string, string[]>; counts: Record<string, Bucket[]>; boxes: Record<string, Box[]> };
type Total = { n: number; fraud: number };
const number = (n: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
const percent = (n: number) => number(n) + "%";
const rate = ({ n, fraud }: Total) => n ? fraud * 100 / n : 0;
const range = [0, 1, 2, 3, 4, 5, 6, 7];
const blue = "#2563eb", amber = "#b45309";
const distribution = ["name_email_similarity", "device_distinct_emails_8w", "proposed_credit_limit"];
const segments = ["device_os", "source", "customer_age", "foreign_request"];
const percentAxis = { type: "value", min: 0, axisLabel: { formatter: percent } };
const grid = { left: 12, right: 24, bottom: 12, top: 34, containLabel: true };
const tooltip = { trigger: "axis", confine: true };
function title(field: string, bucket: string) {
  if (field === "foreign_request") return bucket === "1" ? "Từ nước ngoài" : bucket === "0" ? "Trong nước" : bucket;
  if (field === "customer_age" && bucket !== "Thiếu") return bucket + " tuổi";
  return categoryLabel(field, bucket);
}
function bar(name: string, data: unknown[], color = blue) {
  return { name, type: "bar", data, itemStyle: { color, borderRadius: [4, 4, 0, 0] } };
}
function category(data: string[]) { return { type: "category", data, ...axisStyle }; }

export default function BankDashboard() {
  const [data, setData] = useState<Analytics>();
  const [error, setError] = useState("");
  const [first, setFirst] = useState(0);
  const [last, setLast] = useState(7);
  const [channel, setChannel] = useState("");
  const [device, setDevice] = useState("");
  const [feature, setFeature] = useState(distribution[0]);
  const [heat, setHeat] = useState(segments[0]);
  const [view, setView] = useState<"trend" | "groups" | "distribution">("trend");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/dashboard/analytics", { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error("Không tải được dữ liệu tổng quan.");
      return response.json();
    }).then(setData).catch((cause: Error) => { if (cause.name !== "AbortError") setError(cause.message); });
    return () => controller.abort();
  }, []);
  if (!data) return <Loading error={error} />;

  const selected = range.slice(first, last + 1);
  const matches = ([m, c, d]: Group | Bucket) => m >= first && m <= last && (!channel || channel === c) && (!device || device === d);
  const monthly = range.map((): Total => ({ n: 0, fraud: 0 }));
  data.groups.filter(matches).forEach(([month, , , fraud, n]) => {
    monthly[month].n += n;
    monthly[month].fraud += n * fraud;
  });
  const sum = monthly.reduce((a, b) => ({ n: a.n + b.n, fraud: a.fraud + b.fraud }), { n: 0, fraud: 0 });
  function bySegment(field: string) {
    const bucketNames = data!.bins[field];
    const table = range.map(() => bucketNames.map((): Total => ({ n: 0, fraud: 0 })));
    data!.counts[field].filter(matches).forEach(([month, , , fraud, bin, n]) => {
      table[month][bin].n += n;
      table[month][bin].fraud += fraud * n;
    });
    return bucketNames.map((bucket, index) => {
      const months = selected.map(m => table[m][index]);
      const total = months.reduce((a, b) => ({ n: a.n + b.n, fraud: a.fraud + b.fraud }), { n: 0, fraud: 0 });
      return { ...total, name: title(field, bucket), months };
    }).filter(group => group.n > 0);
  }
  const os = bySegment("device_os").sort((a, b) => rate(b) - rate(a));
  const age = bySegment("customer_age");
  const sources = bySegment("source");
  const foreign = bySegment("foreign_request");
  const dist = bySegment(feature);
  const heatRows = bySegment(heat);
  const heatCells = heatRows.flatMap((group, y) => group.months.flatMap((m, x) =>
    m.n ? [[x, y, rate(m), m.fraud, m.n]] : []));
  const boxes = data.boxes[[first, last, channel, device].join("|")];
  const monthNames = selected.map(m => "T" + m);
  const timeTotals = selected.map(m => monthly[m]);
  const change = last > first && monthly[last].n && monthly[last - 1].n ? rate(monthly[last]) - rate(monthly[last - 1]) : null;
  const compareLegend = { top: 0, data: ["Hồ sơ hợp lệ", "Gian lận"] };
  const groupRate = (group: Total) => ({ value: rate(group), name: percent(rate(group)) + " · " + number(group.fraud) + "/" + number(group.n) });
  const doubleBars = (groups: Total[]) => [
    bar("Hồ sơ hợp lệ", groups.map(g => g.n - g.fraud)), bar("Gian lận", groups.map(g => g.fraud), amber),
  ];
  const countAxis = { type: "value", axisLabel: { formatter: number }, minInterval: 1 };
  const comparison = { grid, legend: compareLegend, tooltip, yAxis: countAxis };


  return <div className="bank-overview space-y-5">
    <PageHeader title="Tổng quan hệ thống">Hồ sơ mở tài khoản trong BAF Base.</PageHeader>
    <div className="eda-filters" role="group" aria-label="Bộ lọc dữ liệu">
      <label>Từ tháng <select aria-label="Từ tháng" value={first} onChange={e => setFirst(Number(e.target.value))}>
        {range.slice(0, last + 1).map(m => <option key={m}>{m}</option>)}</select></label>
      <label>Đến tháng <select aria-label="Đến tháng" value={last} onChange={e => setLast(Number(e.target.value))}>
        {range.slice(first).map(m => <option key={m}>{m}</option>)}</select></label>
      <label>Kênh <select aria-label="Kênh đăng ký" value={channel} onChange={e => setChannel(e.target.value)}>
        <option value="">Tất cả</option>{data.bins.source.filter(item => item !== "Thiếu").map(item =>
          <option key={item} value={item}>{title("source", item)}</option>)}</select></label>
      <label>Thiết bị <select aria-label="Hệ điều hành" value={device} onChange={e => setDevice(e.target.value)}>
        <option value="">Tất cả</option>{data.bins.device_os.filter(item => item !== "Thiếu").map(item =>
          <option key={item} value={item}>{title("device_os", item)}</option>)}</select></label>
      <button onClick={() => { setFirst(0); setLast(7); setChannel(""); setDevice(""); setFeature(distribution[0]); setHeat(segments[0]); }}>Đặt lại</button>
    </div>
    <div className="kpi-grid" aria-label="Chỉ số theo bộ lọc">
      <div><span>Tổng hồ sơ</span><strong>{number(sum.n)}</strong></div>
      <div><span>Hồ sơ gian lận</span><strong>{number(sum.fraud)}</strong></div>
      <div><span>Tỷ lệ gian lận</span><strong>{sum.n ? percent(rate(sum)) : "—"}</strong>
        {change !== null && <small>{change > 0 ? "+" : ""}{number(change)} điểm % trong T{last} so với T{last - 1}</small>}
      </div>
    </div>
    {!sum.n && <p role="status">Không có hồ sơ khớp bộ lọc.</p>}
    {!!sum.n && <>
      <div className="overview-views" role="group" aria-label="Góc phân tích">
        <Segmented value={view} onChange={setView} options={[
          { value: "trend", label: "Theo thời gian" },
          { value: "groups", label: "Theo nhóm hồ sơ" },
          { value: "distribution", label: "Phân bố dữ liệu" },
        ]} />
      </div>
      {view === "trend" && <div className="overview-charts overview-trend">
        <Card title="Gian lận theo tháng">
          <Chart height={285} option={{ grid, tooltip, legend: { top: 0 }, xAxis: category(monthNames),
            yAxis: [countAxis, percentAxis],
            series: [bar("Hồ sơ gian lận", timeTotals.map(m => m.fraud)),
              { name: "Tỷ lệ gian lận (%)", type: "line", yAxisIndex: 1, data: timeTotals.map(m => m.n ? +rate(m).toFixed(2) : null), itemStyle: { color: amber } }] }} />
        </Card>
        <Card title="Tỷ lệ gian lận theo hệ điều hành">
          <Chart height={285} option={{ grid, tooltip: { trigger: "item", formatter: "{b}" }, xAxis: percentAxis,
            yAxis: { ...category(os.map(g => g.name)), inverse: true }, series: [bar("Tỷ lệ", os.map(groupRate))] }} />
        </Card>
      </div>}
      {view === "groups" && <div className="overview-charts">
        <Card title="Gian lận theo nhóm tuổi">
          <Chart height={270} option={{ grid, tooltip, legend: { top: 0 }, xAxis: { ...category(age.map(g => g.name)), axisLabel: { hideOverlap: true } },
            yAxis: [countAxis, percentAxis], series: [bar("Hồ sơ", age.map(g => g.n)),
              { name: "Tỷ lệ gian lận (%)", type: "line", yAxisIndex: 1, data: age.map(g => +rate(g).toFixed(2)), itemStyle: { color: amber } }] }} />
        </Card>
        <Card title="Hồ sơ theo kênh đăng ký">
          <Chart height={270} option={{ ...comparison, xAxis: category(sources.map(g => g.name)), series: doubleBars(sources) }} />
        </Card>
      </div>}
      {view === "distribution" && <div className="overview-charts">
        <Card title="Phân bố đặc trưng" subtitle="Tỷ trọng tính riêng trong nhóm hợp lệ và nhóm gian lận.">
          <select aria-label="Thuộc tính phân bố" className="dataset-select mb-1" value={feature} onChange={e => setFeature(e.target.value)}>
            {distribution.map(key => <option key={key} value={key}>{label(key)}</option>)}</select>
          <Chart height={275} option={{ ...comparison, yAxis: percentAxis,
            xAxis: { ...category(dist.map(g => g.name)), axisLabel: { rotate: dist.length > 6 ? 30 : 0, hideOverlap: true } },
            series: [bar("Hồ sơ hợp lệ", dist.map(g => +(100 * (g.n - g.fraud) / (sum.n - sum.fraud || 1)).toFixed(2))),
              bar("Gian lận", dist.map(g => +(100 * g.fraud / (sum.fraud || 1)).toFixed(2)), amber)] }} />
        </Card>
        <Card title="Thời lượng đăng ký" subtitle="Phút. Chỉ tính hồ sơ có thời lượng.">
          <Chart height={300} option={{ grid, tooltip: { trigger: "item", confine: true }, yAxis: { type: "value", name: "Phút" },
            xAxis: category(boxes.map((b, i) => (i ? "Gian lận" : "Hợp lệ") + " · n=" + number(b.n))),
            series: [{ type: "boxplot", data: boxes.map(b => b.n ? b.q : "-"), itemStyle: { color: "#dbeafe", borderColor: blue } }] }} />
        </Card>
      </div>}
      {view === "groups" && <Card title="Yêu cầu từ trong và ngoài nước">
          <Chart height={200} option={{ grid, tooltip: { trigger: "item", formatter: "{b}" },
            xAxis: percentAxis, yAxis: { type: "category", data: ["Tỷ lệ gian lận"] },
            series: [{ type: "line", showSymbol: false, data: foreign.map(g => [rate(g), 0]), lineStyle: { color: "#94a3b8" }, tooltip: { show: false } },
              ...foreign.map((g, i) => ({ type: "scatter", name: g.name, data: [{ value: [rate(g), 0],
                name: g.name + " · " + percent(rate(g)) + " · " + number(g.fraud) + "/" + number(g.n) }],
              symbolSize: 15, itemStyle: { color: i ? amber : blue }, label: { show: true, position: i ? "bottom" : "top", formatter: g.name } }))] }} />
      </Card>}
      {view === "trend" && <Card title="Tỷ lệ gian lận theo tháng và nhóm">
        <select className="dataset-select" aria-label="Phân khúc bản đồ nhiệt" value={heat} onChange={e => setHeat(e.target.value)}>
          {segments.map(key => <option key={key} value={key}>{label(key)}</option>)}</select>
        <Chart height={330} option={{ grid: { ...grid, bottom: 45 }, xAxis: category(monthNames), yAxis: category(heatRows.map(row => row.name)),
          tooltip: { confine: true, formatter: ({ value }: { value: number[] }) => monthNames[value[0]] + " · " + heatRows[value[1]].name + "<br>" + percent(value[2]) + " · " + number(value[3]) + "/" + number(value[4]) },
          visualMap: { show: true, orient: "horizontal", left: "center", bottom: 0, min: 0, max: Math.max(1, ...heatCells.map(item => item[2])),
            dimension: 2, text: [percent(Math.max(1, ...heatCells.map(item => item[2]))), "0%"], formatter: percent, inRange: { color: ["#eff6ff", "#2563eb", "#102a43"] } },
          series: [{ type: "heatmap", data: heatCells }] }} />
      </Card>}
    </>}
  </div>;
}
