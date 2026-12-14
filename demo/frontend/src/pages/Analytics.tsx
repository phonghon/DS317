import DashboardEda from "./DashboardEda";
import { useEffect, useMemo, useState } from "react";
import { Download, ArrowUpRight } from "lucide-react";
import { Card, Chart, Loading, PageHeader, axisStyle } from "../components/ui";
import { type Overview, type Experiments } from "../api";
import { label, methodLabel, pct, num } from "../labels";

type Row = Record<string, string | number | boolean | null>;
type Profile = { n: number; duplicates: number; missing_cells: number; invalid_binary: Record<string, number>;
  histograms: Record<string, { from: number; to: number; n: number }[]>;
  boxes: { feature: string; n: number; box: number[]; outliers: number }[];
  rates: Row[]; psi: Row[]; correlation: { features: string[]; values: number[][] } };
type Eda = { months: Row[]; missing: Row[]; partitions: Row[]; fields: { name: string; type: string; min?: number; max?: number; options?: string[]; missing_code?: boolean }[];
  scenarios: Experiments["scenarios"]; profile: Partial<Profile> };
type Evaluation = { verified: boolean; seed: number; roc_curve_test: { fpr: number; tpr: number }[];
  score_histogram: { from: number; to: number; n: number }[]; shap_summary: { feature: string; mean_abs: number }[];
};

export function useData<T>(path: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    setData(undefined);
    setError(null);
    fetch("/api/" + path, { signal: abort.signal }).then(async (response) => {
      if (!response.ok) throw new Error("Không tải được dữ liệu. Hãy tải lại trang.");
      setData(await response.json());
    }).catch((e: Error) => { if (e.name !== "AbortError") setError(e.message); });
    return () => abort.abort();
  }, [path]);
  return { data, error };
}

const count = (n: number) => n.toLocaleString("vi-VN");
const labels: Record<string, string> = { month: "Tháng", rows: "Hồ sơ", n: "Hồ sơ", fraud: "Gian lận", legit: "Hợp lệ",
  fraud_share: "Tỷ lệ gian lận", rate: "Tỷ lệ", feature: "Thuộc tính", missing_rows: "Ô thiếu", missing_share: "Tỷ lệ thiếu",
  version: "Phiên bản", partition: "Phân vùng", seed: "Seed", method: "Phương pháp", suite: "Nhóm mô hình",
  older_n: "Hồ sơ ≥50 tuổi", younger_n: "Hồ sơ <50 tuổi", group: "Nhóm", value: "Giá trị", psi: "PSI", at: "Thời gian",
  case_id: "Mã hồ sơ", action: "Quyết định", note: "Ghi chú", threshold: "Ngưỡng", model: "Mô hình", tpr: "Recall",
  alert_rate_frozen_threshold: "Tỷ lệ cảnh báo", recall_frozen_threshold: "Recall",
  precision_frozen_threshold: "Precision", fpr_frozen_threshold: "FPR", roc_auc: "ROC-AUC", ap: "AP",
  validation: "Xác thực tháng 6", test: "Đánh giá tháng 7", outliers: "Ngoại lai IQR", precision: "Precision",
  fpr: "FPR", recall: "Recall", from: "Từ", to: "Đến" };
const words: Record<string,string> = { approve: "Duyệt", verify: "Yêu cầu xác minh", reject: "Từ chối",
  train: "Huấn luyện", validation: "Xác thực", test: "Đánh giá", meta: "Tập meta" };
function display(key: string, value: Row[string]) {
  if (value == null) return "—";
  if (key === "feature") return label(String(value));
  if (key === "method") return methodLabel(String(value));
  if (typeof value === "number" && /share|^rate$|^tpr$|fpr|recall|precision|threshold/.test(key)) return pct(value, 2);
  return words[String(value)] ?? (typeof value === "number" && !Number.isInteger(value) ? num(value) : String(value));
}

export function downloadCsv(name: string, rows: Row[], keys = Object.keys(rows[0] ?? {})) {
  const escape = (value: Row[string]) => {
    const raw = String(value ?? "");
    const safe = typeof value === "string" && /^[\s\u0000-\u001f]*[=+@-]/.test(raw) ? "'" + raw : raw;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const csv = [keys.map(escape).join(","), ...rows.map(row => keys.map(key => escape(row[key])).join(","))].join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function DataTable({ rows, columns, title, filters = [] }: { rows: Row[]; columns: string[]; title: string; filters?: string[] }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<{ key: string; desc: boolean }>();
  const [selected, setSelected] = useState<Record<string, string>>({});
  const shown = useMemo(() => {
    const result = rows.filter(r => filters.every(k => !selected[k] || String(r[k]) === selected[k])
      && columns.some(k => display(k, r[k]).toLocaleLowerCase("vi").includes(query.toLocaleLowerCase("vi"))));
    if (sort) result.sort((a, b) => {
      const x = a[sort.key], y = b[sort.key];
      return (sort.desc ? -1 : 1) * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "vi"));
    });
    return result;
  }, [rows, filters, columns, selected, query, sort]);
  return <Card title={title}>
    <div className="table-tools print-hide">
      <input aria-label="Tìm trong bảng" placeholder="Tìm trong bảng" value={query} onChange={e => { setQuery(e.target.value); setPage(0); }} />
      {filters.map(key => <select key={key} aria-label={labels[key] ?? key} value={selected[key] ?? ""} onChange={e => { setSelected({ ...selected, [key]: e.target.value }); setPage(0); }}>
        <option value="">{labels[key] ?? key} · Tất cả</option>
        {[...new Set(rows.map(r => String(r[key])))].sort().map(value => <option key={value} value={value}>{display(key, value)}</option>)}
      </select>)}
      <button onClick={() => downloadCsv("ds317.csv", shown, columns)}><Download size={15} /> Xuất CSV</button>
      <button onClick={() => window.print()}>In / Lưu PDF</button>
    </div>
    <div className="table-wrap"><table className="registry-table"><thead><tr>{columns.map(key => <th key={key} aria-sort={sort?.key === key ? sort.desc ? "descending" : "ascending" : undefined}><button onClick={() => setSort({ key, desc: sort?.key === key ? !sort.desc : false })}>{labels[key] ?? key} ↕</button></th>)}</tr></thead><tbody>
      {shown.map((row, i) => <tr className={i < page * 12 || i >= (page + 1) * 12 ? "print-row" : ""} key={i}>{columns.map(key => <td key={key}>{display(key, row[key])}</td>)}</tr>)}
    </tbody></table></div>
    <div className="table-tools print-hide"><span>{count(shown.length)} dòng</span><button disabled={page === 0} onClick={() => setPage(page - 1)}>Trước</button><button disabled={(page + 1) * 12 >= shown.length} onClick={() => setPage(page + 1)}>Sau</button></div>
  </Card>;
}

function Bar({ title, subtitle, names, values, horizontal = false }: { title: string; subtitle: string; names: string[]; values: number[]; horizontal?: boolean }) {
  const category = { type: "category", data: names, ...axisStyle };
  return <Card title={title} subtitle={subtitle}><Chart height={270} option={{
    grid: { left: 15, right: 22, top: 15, bottom: 10, containLabel: true }, tooltip: { trigger: "axis" },
    xAxis: horizontal ? { type: "value" } : category, yAxis: horizontal ? { ...category, inverse: true } : { type: "value" },
    series: [{ type: "bar", data: values, itemStyle: { color: "#2563eb", borderRadius: [3, 3, 0, 0] } }],
  }} /></Card>;
}
const metricColumns = ["month", "version", "suite", "method", "seed", "ap", "roc_auc", "precision_frozen_threshold",
  "recall_frozen_threshold", "fpr_frozen_threshold", "alert_rate_frozen_threshold"];

export function Dashboard() {
  const eda = useData<Eda>("eda");
  if (!eda.data) return <Loading error={eda.error} />;
  const months = eda.data.months.map(row => ({ month: Number(row.month), rows: Number(row.rows), fraud: Number(row.fraud) }));
  const baseTotal = months.reduce((sum, row) => sum + row.rows, 0);
  const baseFraud = months.reduce((sum, row) => sum + row.fraud, 0);
  return <div className="space-y-5">
    <PageHeader title="Tổng quan hệ thống">Khám phá dữ liệu hồ sơ mở tài khoản ngân hàng trên BAF Base.</PageHeader>
    <section aria-labelledby="base-kpis">
      <h2 id="base-kpis" className="mb-2 text-sm font-semibold text-ink">Toàn bộ BAF Base · tháng 0–7</h2>
      <div className="kpi-grid">
        <div><span>Tổng hồ sơ</span><strong>{count(baseTotal)}</strong></div>
        <div><span>Hồ sơ gian lận</span><strong>{count(baseFraud)}</strong></div>
        <div><span>Tỷ lệ gian lận</span><strong>{pct(baseFraud / baseTotal, 2)}</strong></div>
      </div>
    </section>
    <DashboardEda months={months} />
  </div>;
}

export function EdaPage() {
  const { data, error } = useData<Eda>("eda");
  const [feature, setFeature] = useState("income");
  if (!data) return <Loading error={error} />;
  const p = data.profile, hist = p.histograms?.[feature] ?? [], box = p.boxes?.find(b => b.feature === feature);
  return <div className="space-y-6">
    <PageHeader title="Phân tích dữ liệu">BAF Base · hồ sơ tổng hợp do Feedzai công bố tại NeurIPS 2022.</PageHeader>
    <DataTable title="Quy mô và biến động theo tháng" rows={data.months} columns={["month","rows","fraud","legit","fraud_share"]} />
    <Card title="Chất lượng dữ liệu" subtitle="Ô thiếu được tính sau khi quy đổi mã sentinel theo quy tắc BAF">
      <dl className="quality-list">
        <dt>Tính đầy đủ</dt><dd>{p.missing_cells === undefined ? "Chưa có thống kê" : count(p.missing_cells) + " ô thiếu trong 30 thuộc tính đầu vào."}</dd>
        <dt>Tính nhất quán</dt><dd>Kiểm tra nhãn nhị phân và miền mã phân loại trong bộ dữ liệu.</dd>
        <dt>Tính hợp lệ</dt><dd>{Object.entries(p.invalid_binary ?? {}).map(([k, v]) => k + " · " + v + " ngoài miền").join(" · ") || "Chưa có thống kê."} Ngoại lai thống kê dùng hàng rào 1,5 IQR.</dd>
        <dt>Tính duy nhất</dt><dd>{p.duplicates ?? "Chưa kiểm tra"} hàng trùng toàn bộ giá trị. BAF Base thiếu mã khách hàng để đối chiếu trùng thực thể.</dd>
        <dt>Tính chính xác</dt><dd>Chưa có nguồn độc lập để xác minh nhãn hoặc giá trị từng hồ sơ.</dd>
        <dt>Tính kịp thời</dt><dd>Có thứ tự tháng 0–7. Chưa có thời điểm nhập liệu để đo độ trễ.</dd>
      </dl>
    </Card>
    <DataTable title="Giá trị thiếu theo thuộc tính" rows={data.missing} columns={["feature","missing_rows","missing_share"]}/>
    <Card title="Phân bố thuộc tính số" subtitle="Histogram gom các giá trị dưới P1 và trên P99 vào hai đầu">
      <select aria-label="Thuộc tính" className="dataset-select" value={feature} onChange={e => setFeature(e.target.value)}>{Object.keys(p.histograms ?? {}).map(k => <option key={k} value={k}>{label(k)}</option>)}</select>
      <div className="analysis-grid">
        <Bar title="Histogram" subtitle="Số hồ sơ có giá trị" names={hist.map(x => num(x.from))} values={hist.map(x => x.n)} />
        {box && <Card title="Boxplot" subtitle={count(box.n) + " giá trị quan sát · " + count(box.outliers) + " ngoại lai"}><Chart height={270} option={{ grid: { left: 70, right: 20 }, tooltip: { trigger: "item" }, xAxis: { type: "value" }, yAxis: { type: "category", data: [label(feature)] }, series: [{ type: "boxplot", data: [box.box] }] }} /></Card>}
      </div>
      <DataTable title="Số liệu histogram" rows={hist} columns={["from","to","n"]} />
    </Card>
    {p.correlation && <Card title="Tương quan Pearson" subtitle="Tính theo từng cặp giá trị quan sát"><Chart height={520} option={{
      grid: { left: 160, bottom: 138, right: 20, top: 15 }, tooltip: { position: "top" },
      xAxis: { type: "category", data: p.correlation.features.map(label), axisLabel: { rotate: 55, fontSize: 9, width: 110, overflow: "truncate", interval: 0 } },
      yAxis: { type: "category", data: p.correlation.features.map(label), axisLabel: { fontSize: 9, width: 145, overflow: "truncate", interval: 0 } },
      visualMap: { min: -1, max: 1, orient: "horizontal", bottom: 0, inRange: { color: ["#b91c1c", "#fff", "#2563eb"] } },
      series: [{ type: "heatmap", data: p.correlation.values.flatMap((row, y) => row.map((v, x) => [x,y,v])) }],
    }} /></Card>}
    <DataTable title="Tỷ lệ gian lận theo nhóm thuộc tính" rows={p.rates ?? []} columns={["feature","value","n","fraud","rate"]} filters={["feature"]}/>
    <Card title="Tiền xử lý và sáu phiên bản"><p className="mb-4 text-sm">Làm sạch mã thiếu → mã hóa bằng tập huấn luyện → điền trung vị hoặc giữ thiếu → tăng cường trên tập huấn luyện.</p>
      <dl className="quality-list">{Object.entries(data.scenarios).flatMap(([v, x]) => [<dt key={v}>{v}</dt>, <dd key={v+"t"}>{x.missing} · {x.imbalance}{x.ratio ? " · tỷ lệ " + pct(x.ratio) : ""}</dd>])}</dl>
    </Card>
    <DataTable title="Phân vùng đã đối soát" rows={data.partitions} columns={["version","partition","rows"]} filters={["version","partition"]}/>
    <DataTable title="Từ điển 30 thuộc tính đầu vào" rows={data.fields.map(f => ({ feature: f.name, "Kiểu": f.type === "categorical" ? "Danh mục" : f.type === "integer" ? "Số nguyên" : "Số thực", "Miền quan sát": f.options?.join(", ") ?? (num(f.min!) + " đến " + num(f.max!)), "Mã thiếu": f.missing_code ? "Theo quy ước BAF" : "—" }))} columns={["feature","Kiểu","Miền quan sát","Mã thiếu"]}/>
  </div>;
}

export function ExperimentTables({ data }: { data: Experiments | null }) {
  const ccrw = useData<Record<string, Row[]>>("ccrw-e");
  const names: Record<string,string> = {pilot_month_6:"CCRW-E · pilot V1 tháng 6",pilot_month_7:"CCRW-E · pilot V1 tháng 7",rolling_next_month:"CCRW-E · kiểm tra độ nhạy D1–D3",error_slices_by_seed:"CCRW-E · phân tích lỗi theo seed"};
  return <div className="space-y-6 mt-6">
    {data && <ConfigurationComparison data={data} />}
    <DataTable title="Kết quả chi tiết V1–V6" rows={data?.rows ?? []} columns={metricColumns} filters={["month","version","suite","method","seed"]} />
    {ccrw.error && <p role="alert">{ccrw.error}</p>}
    {Object.entries(ccrw.data ?? {}).map(([name, rows]) => <DataTable key={name} title={names[name]} rows={rows} columns={Object.keys(rows[0] ?? {})}/>)}
  </div>;
}

function ConfigurationComparison({ data }: { data: Experiments }) {
  const options = [...new Set(data.rows.map(r => r.version + "|" + r.method))].sort();
  const [a, setA] = useState("V1|lgbm_none");
  const [b, setB] = useState("V2|lgbm_none");
  const keys = ["ap", "roc_auc", "recall_frozen_threshold", "fpr_frozen_threshold", "precision_frozen_threshold"] as const;
  const rows = [a, b].flatMap((selection, i) => {
    const [version, method] = selection.split("|");
    return [6, 7].map(month => {
      const trials = data.rows.filter(r => r.version === version && r.method === method && r.month === month);
      return Object.fromEntries([["Lựa chọn", i ? "B" : "A"], ["month", month], ["version", version], ["method", method],
        ...keys.map(key => [key, trials.length ? trials.reduce((sum, r) => sum + r[key], 0) / trials.length : null])]) as Row;
    });
  });
  return <Card title="So sánh hai cấu hình bất kỳ" subtitle="Trung bình 3 seed · chọn theo tháng 6 và đọc kết quả đánh giá ở tháng 7">
    <div className="table-tools">{[["A", a, setA], ["B", b, setB]].map(([id, selected, change]) =>
      <label key={String(id)} className="flex gap-2 items-center">{String(id)}<select aria-label={"Cấu hình " + id} value={String(selected)} onChange={e => (change as (next: string) => void)(e.target.value)}>
        {options.map(value => { const [v, m] = value.split("|"); return <option key={value} value={value}>{v} · {methodLabel(m)}</option>; })}
      </select></label>)}</div>
    <DataTable title="Kết quả theo tháng" rows={rows} columns={["Lựa chọn","month","version","method",...keys]} />
  </Card>;
}

export function EvaluationPage({ overview, explain = false }: { overview: Overview | null; explain?: boolean }) {
  const { data, error } = useData<Evaluation>("evaluation");
  if (!data || !overview) return <Loading error={error} />;
  const m = overview.months["7"], metrics = overview.metrics.test;
  const pair = (title: string, x: string, y: string, points: number[][]) => <Card title={title} subtitle="Tháng 7 · LightGBM V1 · seed 42"><Chart height={265} option={{
    grid: { left: 21, right: 14, bottom: 24, top: 12, containLabel: true }, tooltip: { trigger: "item" }, xAxis: { type: "value", name: x, nameLocation: "middle", nameGap: 22, max: 1 }, yAxis: { type: "value", name: y, max: 1 }, series: [{ type: "line", showSymbol: false, data: points, itemStyle: { color: "#2563eb" } }],
  }} /></Card>;
  return <div className="space-y-6">
    <PageHeader title={explain ? "Giải thích dự đoán" : "Đánh giá mô hình"}>LightGBM V1 không trọng số · seed {data.seed} · ngưỡng khóa {pct(overview.threshold, 2)}.</PageHeader>
    {explain ? <>
      <div className="analysis-grid">
        <Bar title="Mức đóng góp trung bình của thuộc tính" subtitle="SHAP tuyệt đối · mẫu cố định 300 hồ sơ tháng 7" names={(data.shap_summary ?? []).slice(0, 9).map(r => label(r.feature))} values={(data.shap_summary ?? []).slice(0, 9).map(r => r.mean_abs)} horizontal />
        <Bar title="Độ quan trọng của thuộc tính" subtitle="Gain trong mô hình LightGBM" names={overview.importance.slice(0, 9).map(r => label(r.feature))} values={overview.importance.slice(0, 9).map(r => r.gain)} horizontal />
      </div>
      <a className="primary-button" href="#score">Giải thích một hồ sơ <ArrowUpRight size={16}/></a>
    </> : <>
      <Card title="Kết quả tháng 7" subtitle={data.verified ? "Đã đối soát với bảng báo cáo" : "Đang chờ đối soát với bảng báo cáo"}>
        <dl className="quality-list">
          <dt>Hồ sơ kiểm thử</dt><dd>{count(m.n)} · {count(m.fraud)} gian lận ({pct(m.fraud / m.n, 2)})</dd>
          <dt>AP / ROC-AUC</dt><dd>{num(metrics.ap)} / {num(metrics.roc_auc)}</dd>
          <dt>Precision / Recall / FPR</dt><dd>{pct(metrics.precision_frozen_threshold,2)} / {pct(metrics.recall_frozen_threshold,2)} / {pct(metrics.fpr_frozen_threshold,2)}</dd>
          <dt>F1</dt><dd>{pct(2*m.caught/(2*m.caught+m.missed+m.false_alerts),2)}</dd>
          <dt>TP / FP / FN / TN</dt><dd>{[m.caught,m.false_alerts,m.missed,m.n-m.fraud-m.false_alerts].map(count).join(" / ")}</dd>
        </dl>
      </Card>
      <div className="analysis-grid">
        {data.roc_curve_test?.length > 0 && pair("ROC", "FPR", "TPR", data.roc_curve_test.map(p => [p.fpr,p.tpr]))}
        {pair("Precision–Recall", "Recall", "Precision", overview.pr_curve_test.map(p => [p.recall,p.precision]))}
      </div>
    </>}
  </div>;
}

export function MonitoringDetails() {
  const { data, error } = useData<{ groups: Row[] }>("monitoring");
  const eda = useData<Eda>("eda");
  if (!data || !eda.data) return <Loading error={error ?? eda.error} />;
  const [under, over] = data.groups;
  return <div className="space-y-6 mt-6">
    <Card title="Giám sát hồi cứu" subtitle="Đánh giá tháng 7 và biến động tháng 6–7 so với dữ liệu huấn luyện">
      {under && over && <p>Chênh lệch nhóm từ 50 tuổi trở lên so với nhóm dưới 50 tuổi là {pct(Number(over.fpr)-Number(under.fpr),2)} điểm phần trăm FPR và {pct(Number(over.tpr)-Number(under.tpr),2)} điểm phần trăm recall.</p>}
      <p className="mt-2 text-sm text-ink-2">Khi PSI đạt 0,25 hoặc FPR vượt 5%, kiểm tra dữ liệu, đối soát nhãn, đánh giá lại trên kỳ gần nhất rồi mới huấn luyện lại. Lưu gói hiện hành để có thể khôi phục khi mô hình thay thế suy giảm.</p>
    </Card>
    <DataTable title="Chỉ số theo tuổi và tình trạng thiếu" rows={data.groups} columns={["group","n","fraud","tpr","fpr"]}/>
    <DataTable title="PSI theo tháng và thuộc tính" rows={(eda.data.profile.psi ?? []).map(r => ({ ...r, "Trạng thái": Number(r.psi) >= .25 ? "Cần kiểm tra" : Number(r.psi) >= .1 ? "Theo dõi" : "Ổn định" }))} columns={["month","feature","psi","Trạng thái"]} filters={["month"]}/>
  </div>;
}

export function HistoryPage() {
  const { data, error } = useData<{rows: Row[]}>("review/history");
  if (!data) return <Loading error={error} />;
  return <><PageHeader title="Lịch sử xử lý" />
    <DataTable title="Nhật ký quyết định" rows={data.rows} columns={["at","case_id","action","note","threshold","model"]} filters={["action"]}/></>;
}

export function ReportsPage({ data }: { data: Experiments | null }) {
  return <><PageHeader title="Báo cáo và xuất dữ liệu" />
    <DataTable title="Kết quả thực nghiệm" rows={data?.rows ?? []} columns={metricColumns} filters={["month","version","suite","method","seed"]}/></>;
}
