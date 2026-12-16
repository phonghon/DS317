// Data dashboard over the whole BAF Base, filterable by month range, channel and device.
// Chart set adapted from the demo_an branch; aggregates come from backend/build_dashboard.py.
import { useEffect, useState } from "react";
import { Card, Chart, ExportButton, Loading, PageHeader, SERIES, Segmented, Select, axisStyle, downloadCsv } from "../components/ui";
import { label } from "../labels";

type Group = [number, string, string, number, number];            // month, source, os, fraud, n
type Bucket = [number, string, string, number, number, number];   // month, source, os, fraud, bin, n
type Box = { n: number; q: number[] };
type Data = { groups: Group[]; bins: Record<string, string[]>; counts: Record<string, Bucket[]>; boxes: Record<string, Box[]> };
type Total = { n: number; fraud: number };
type View = "trend" | "groups" | "distribution";

const MONTHS = [0, 1, 2, 3, 4, 5, 6, 7];
const BLUE = SERIES[0], ORANGE = SERIES[1];
const DISTRIBUTION = ["name_email_similarity", "device_distinct_emails_8w", "proposed_credit_limit"];
const SEGMENTS = ["device_os", "source", "customer_age", "foreign_request"];
const NAMES: Record<string, Record<string, string>> = {
  source: { INTERNET: "Internet", TELEAPP: "Tele-app" },
  device_os: { windows: "Windows", macintosh: "macOS", linux: "Linux", x11: "X11", other: "Khác" },
  foreign_request: { 0: "Trong nước", 1: "Nước ngoài" },
};
const MONTH_ROLE = (m: number) => (m <= 5 ? "huấn luyện" : m === 6 ? "xác thực" : "kiểm thử");

const fmt = (n: number, d = 0) => n.toLocaleString("vi-VN", { maximumFractionDigits: d });
const pctText = (n: number) => fmt(n, 2) + "%";
const rate = ({ n, fraud }: Total) => (n ? (fraud * 100) / n : 0);
const add = (a: Total, b: Total): Total => ({ n: a.n + b.n, fraud: a.fraud + b.fraud });
const ZERO: Total = { n: 0, fraud: 0 };

function bucketName(field: string, bucket: string) {
  if (bucket === "Thiếu") return "Không khai báo";
  if (field === "customer_age") return `${bucket}–${Number(bucket) + 9} tuổi`;
  return NAMES[field]?.[bucket] ?? bucket;
}

const grid = { left: 8, right: 16, bottom: 8, top: 36, containLabel: true };
const category = (data: string[]) => ({ type: "category", data, ...axisStyle });
const countAxis = { type: "value", ...axisStyle, axisLabel: { ...axisStyle.axisLabel, formatter: (v: number) => fmt(v) } };
const percentAxis = { type: "value", min: 0, ...axisStyle, axisLabel: { ...axisStyle.axisLabel, formatter: (v: number) => pctText(v) } };
const bar = (name: string, data: unknown[], color = BLUE) =>
  ({ name, type: "bar", data, itemStyle: { color, borderRadius: [3, 3, 0, 0] }, barMaxWidth: 36 });
const line = (name: string, data: unknown[], axis = 1) =>
  ({ name, type: "line", yAxisIndex: axis, data, itemStyle: { color: ORANGE }, lineStyle: { width: 2 }, symbolSize: 6 });

export default function DataDashboard() {
  const [data, setData] = useState<Data>();
  const [error, setError] = useState<string | null>(null);
  const [first, setFirst] = useState(0);
  const [last, setLast] = useState(7);
  const [channel, setChannel] = useState("");
  const [device, setDevice] = useState("");
  const [view, setView] = useState<View>("trend");
  const [feature, setFeature] = useState(DISTRIBUTION[0]);
  const [heat, setHeat] = useState(SEGMENTS[0]);

  useEffect(() => {
    fetch("/api/dashboard").then((r) => {
      if (!r.ok) throw new Error("Chưa có số liệu dashboard. Chạy backend/build_dashboard.py.");
      return r.json();
    }).then(setData).catch((e: Error) => setError(e.message));
  }, []);
  if (!data) return <Loading error={error} />;

  const selected = MONTHS.slice(first, last + 1);
  const keep = ([m, c, d]: Group | Bucket) => m >= first && m <= last && (!channel || c === channel) && (!device || d === device);
  const monthly = MONTHS.map(() => ({ ...ZERO }));
  data.groups.filter(keep).forEach(([m, , , fraud, n]) => { monthly[m].n += n; monthly[m].fraud += fraud * n; });
  const total = selected.map((m) => monthly[m]).reduce(add, ZERO);

  const bySegment = (field: string) => {
    const bins = data.bins[field];
    const table = MONTHS.map(() => bins.map(() => ({ ...ZERO })));
    data.counts[field].filter(keep).forEach(([m, , , fraud, bin, n]) => { table[m][bin].n += n; table[m][bin].fraud += fraud * n; });
    return bins.map((b, i) => {
      const months = selected.map((m) => table[m][i]);
      return { ...months.reduce(add, ZERO), name: bucketName(field, b), months };
    }).filter((g) => g.n > 0);
  };

  const monthNames = selected.map((m) => `T${m}`);
  const trend = selected.map((m) => monthly[m]);
  const change = last > first && monthly[last].n && monthly[last - 1].n ? rate(monthly[last]) - rate(monthly[last - 1]) : null;
  const legend = { top: 0, textStyle: { color: "#5f6368" } };
  const tooltip = { trigger: "axis", confine: true };

  const reset = () => { setFirst(0); setLast(7); setChannel(""); setDevice(""); };
  const exportMonthly = () => downloadCsv("dashboard_theo_thang.csv",
    ["thang", "vai_tro", "ho_so", "gian_lan", "ty_le_gian_lan_pct", "kenh", "thiet_bi"],
    selected.map((m) => [m, MONTH_ROLE(m), monthly[m].n, monthly[m].fraud, +rate(monthly[m]).toFixed(4),
      channel || "tat_ca", device || "tat_ca"]));

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Khám phá dữ liệu" title="Dashboard dữ liệu BAF Base">
        1.000.000 hồ sơ mở tài khoản trong 8 tháng. Tháng 0–5 dùng để huấn luyện, tháng 6 để chọn ngưỡng, tháng 7 để kiểm thử.
        Bộ lọc áp dụng cho mọi biểu đồ bên dưới.
      </PageHeader>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-surface px-4 py-3 text-[13px] text-ink-2 ring-1 ring-black/[0.06]" role="group" aria-label="Bộ lọc">
        <span className="font-semibold text-ink">Bộ lọc</span>
        <label className="flex items-center gap-2">Từ tháng
          <Select value={String(first)} onChange={(v) => setFirst(Number(v))}>
            {MONTHS.slice(0, last + 1).map((m) => <option key={m} value={m}>T{m}</option>)}
          </Select>
        </label>
        <label className="flex items-center gap-2">đến
          <Select value={String(last)} onChange={(v) => setLast(Number(v))}>
            {MONTHS.slice(first).map((m) => <option key={m} value={m}>T{m}</option>)}
          </Select>
        </label>
        <label className="flex items-center gap-2">Kênh
          <Select value={channel} onChange={setChannel}>
            <option value="">Tất cả</option>
            {data.bins.source.filter((b) => b !== "Thiếu").map((b) => <option key={b} value={b}>{bucketName("source", b)}</option>)}
          </Select>
        </label>
        <label className="flex items-center gap-2">Thiết bị
          <Select value={device} onChange={setDevice}>
            <option value="">Tất cả</option>
            {data.bins.device_os.filter((b) => b !== "Thiếu").map((b) => <option key={b} value={b}>{bucketName("device_os", b)}</option>)}
          </Select>
        </label>
        <button onClick={reset} className="rounded-md px-2 py-1 font-medium text-brand hover:bg-brand-soft">Đặt lại</button>
        <div className="ml-auto"><ExportButton onClick={exportMonthly}>Xuất số liệu theo tháng</ExportButton></div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Hồ sơ" value={fmt(total.n)} hint={`T${first}–T${last}`} />
        <Kpi label="Hồ sơ gian lận" value={fmt(total.fraud)} hint="nhãn fraud_bool = 1" />
        <Kpi label="Tỉ lệ gian lận" value={total.n ? pctText(rate(total)) : "—"}
          hint={change === null ? "trên số hồ sơ đã lọc" : `${change > 0 ? "+" : ""}${fmt(change, 2)} điểm % ở T${last} so với T${last - 1}`} />
      </div>

      {!total.n ? <p className="text-ink-2" role="status">Không có hồ sơ nào khớp bộ lọc.</p> : <>
        <Segmented value={view} onChange={setView} options={[
          { value: "trend", label: "Theo thời gian" },
          { value: "groups", label: "Theo nhóm khách" },
          { value: "distribution", label: "Phân bố đặc trưng" },
        ]} />

        {view === "trend" && <>
          <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
            <Card title="Gian lận theo tháng" subtitle="Cột: số hồ sơ gian lận · đường: tỉ lệ gian lận">
              <Chart height={290} option={{ grid, tooltip, legend, xAxis: category(monthNames), yAxis: [countAxis, percentAxis],
                series: [bar("Hồ sơ gian lận", trend.map((m) => m.fraud)), line("Tỉ lệ gian lận (%)", trend.map((m) => m.n ? +rate(m).toFixed(2) : null))] }} />
            </Card>
            <OsCard groups={bySegment("device_os")} />
          </div>
          <Card title="Tỉ lệ gian lận theo tháng và nhóm" subtitle="Ô càng đậm, tỉ lệ gian lận càng cao"
            action={<Select value={heat} onChange={setHeat}>{SEGMENTS.map((k) => <option key={k} value={k}>{label(k)}</option>)}</Select>}>
            <Heatmap rows={bySegment(heat)} monthNames={monthNames} />
          </Card>
        </>}

        {view === "groups" && <GroupsView age={bySegment("customer_age")} sources={bySegment("source")} foreign={bySegment("foreign_request")} />}

        {view === "distribution" && (() => {
          const dist = bySegment(feature);
          const legit = total.n - total.fraud || 1, fraud = total.fraud || 1;
          const boxes = data.boxes[[first, last, channel, device].join("|")];
          return (
            <div className="grid gap-4 xl:grid-cols-2">
              <Card title="Phân bố đặc trưng theo nhãn" subtitle="Tỉ trọng tính riêng trong nhóm hợp lệ và nhóm gian lận"
                action={<Select value={feature} onChange={setFeature}>{DISTRIBUTION.map((k) => <option key={k} value={k}>{label(k)}</option>)}</Select>}>
                <Chart height={300} option={{ grid, tooltip, legend, yAxis: percentAxis,
                  xAxis: { ...category(dist.map((g) => g.name)), axisLabel: { ...axisStyle.axisLabel, rotate: dist.length > 6 ? 30 : 0, hideOverlap: true } },
                  series: [bar("Hợp lệ", dist.map((g) => +((100 * (g.n - g.fraud)) / legit).toFixed(2))),
                    bar("Gian lận", dist.map((g) => +((100 * g.fraud) / fraud).toFixed(2)), ORANGE)] }} />
              </Card>
              <Card title={label("session_length_in_minutes")} subtitle="Hộp: tứ phân vị · râu: nhỏ nhất – lớn nhất. Chỉ tính hồ sơ có khai báo.">
                <Chart height={300} option={{ grid, tooltip: { trigger: "item", confine: true },
                  yAxis: { ...countAxis, name: "phút", nameTextStyle: { color: "#5f6368" } },
                  xAxis: category(boxes.map((b, i) => `${i ? "Gian lận" : "Hợp lệ"} · n=${fmt(b.n)}`)),
                  series: [{ type: "boxplot", data: boxes.map((b) => (b.n ? b.q : "-")),
                    itemStyle: { color: "#e8f1fd", borderColor: BLUE } }] }} />
              </Card>
            </div>
          );
        })()}
      </>}
    </div>
  );
}

function Kpi({ label: l, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-2xl bg-surface px-5 py-4 ring-1 ring-black/[0.06]">
      <div className="text-[12px] font-medium uppercase tracking-wide text-ink-3">{l}</div>
      <div className="mt-2 text-[28px] font-semibold leading-none text-ink tabular">{value}</div>
      <div className="mt-2 text-[12.5px] text-ink-2">{hint}</div>
    </div>
  );
}

type Segment = Total & { name: string; months: Total[] };

function OsCard({ groups }: { groups: Segment[] }) {
  const sorted = [...groups].sort((a, b) => rate(b) - rate(a));
  return (
    <Card title="Tỉ lệ gian lận theo hệ điều hành">
      <Chart height={290} option={{ grid, tooltip: { trigger: "item", formatter: "{b}" }, xAxis: percentAxis,
        yAxis: { ...category(sorted.map((g) => g.name)), inverse: true },
        series: [{ type: "bar", barMaxWidth: 26, itemStyle: { color: BLUE, borderRadius: [0, 3, 3, 0] },
          data: sorted.map((g) => ({ value: +rate(g).toFixed(3), name: `${g.name}: ${pctText(rate(g))} · ${fmt(g.fraud)}/${fmt(g.n)}` })) }] }} />
    </Card>
  );
}

function Heatmap({ rows, monthNames }: { rows: Segment[]; monthNames: string[] }) {
  const cells = rows.flatMap((g, y) => g.months.flatMap((m, x) => (m.n ? [[x, y, +rate(m).toFixed(3), m.fraud, m.n]] : [])));
  const max = Math.max(1, ...cells.map((c) => c[2]));
  return (
    <Chart height={Math.max(220, 60 + rows.length * 34)} option={{
      grid: { ...grid, top: 8, bottom: 48 }, xAxis: category(monthNames), yAxis: category(rows.map((r) => r.name)),
      tooltip: { confine: true, formatter: ({ value }: { value: number[] }) =>
        `${monthNames[value[0]]} · ${rows[value[1]].name}<br/>${pctText(value[2])} · ${fmt(value[3])}/${fmt(value[4])} hồ sơ` },
      // cells are [x, y, rate, fraud, n]; colour by the rate, not by the last dimension (n)
      visualMap: { min: 0, max, dimension: 2, orient: "horizontal", left: "center", bottom: 0, itemHeight: 160, text: [pctText(max), "0%"],
        textStyle: { color: "#5f6368" }, inRange: { color: ["#eef5fe", "#6aabf1", "#1757ac", "#0e3d7e"] } },
      series: [{ type: "heatmap", data: cells, itemStyle: { borderColor: "#fff", borderWidth: 2 } }],
    }} />
  );
}

function GroupsView({ age, sources, foreign }: { age: Segment[]; sources: Segment[]; foreign: Segment[] }) {
  const legend = { top: 0, textStyle: { color: "#5f6368" } };
  const tooltip = { trigger: "axis", confine: true };
  const rates = (groups: Segment[]) => groups.map((g) => +rate(g).toFixed(2));
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card title="Theo nhóm tuổi" subtitle="Cột: số hồ sơ · đường: tỉ lệ gian lận">
        <Chart height={290} option={{ grid, tooltip, legend, xAxis: category(age.map((g) => g.name)), yAxis: [countAxis, percentAxis],
          series: [bar("Hồ sơ", age.map((g) => g.n)), line("Tỉ lệ gian lận (%)", rates(age))] }} />
      </Card>
      <Card title="Theo kênh nộp và nơi gửi yêu cầu" subtitle="Tỉ lệ gian lận của từng nhóm">
        <Chart height={290} option={{ grid, tooltip: { trigger: "item", formatter: "{b}" }, xAxis: percentAxis,
          yAxis: { ...category([...sources, ...foreign].map((g) => g.name)), inverse: true },
          series: [{ type: "bar", barMaxWidth: 26, itemStyle: { color: BLUE, borderRadius: [0, 3, 3, 0] },
            data: [...sources, ...foreign].map((g) => ({ value: +rate(g).toFixed(3),
              name: `${g.name}: ${pctText(rate(g))} · ${fmt(g.fraud)}/${fmt(g.n)}` })) }] }} />
      </Card>
    </div>
  );
}
