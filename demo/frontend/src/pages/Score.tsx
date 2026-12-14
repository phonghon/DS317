import { downloadCsv } from "./Analytics";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileUp, Shuffle } from "lucide-react";
import { api, type CsvResult, type Field, type Overview, type Prediction, type Sample } from "../api";
import { Card, Chart, DIVERGING, INK, Loading, Segmented, Select, axisStyle } from "../components/ui";
import { BAF_DATASHEET, categoryLabel, FIELD_GROUPS, int, isAnonymizedCategory, label, num, pct } from "../labels";
import { PageHeader } from "../components/ui";

type Values = Record<string, string | number>;
const strip = (s: Sample): Values => {
  const { application_id: _id, fraud_bool: _y, model_alert: _a, ...rest } = s;
  return rest as Values;
};

export default function ScorePage({ overview }: { overview: Overview | null }) {
  const [mode, setMode] = useState<"single" | "csv">("single");
  return (
    <>
      <PageHeader title="Chấm điểm kỹ thuật và CSV" />
      <div className="mb-5">
        <Segmented value={mode} onChange={setMode}
          options={[{ value: "single", label: "Một hồ sơ" }, { value: "csv", label: "Tải lên CSV" }]} />
      </div>
      {mode === "single" ? <Single overview={overview} /> : <Batch />}
    </>
  );
}

function Single({ overview }: { overview: Overview | null }) {
  const [fields, setFields] = useState<Field[] | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [filter, setFilter] = useState<"all" | "fraud" | "legit">("all");
  const [selected, setSelected] = useState<Sample | null>(null);
  const [values, setValues] = useState<Values>({});
  const [edited, setEdited] = useState(false);
  const [result, setResult] = useState<Prediction | null>(null);
  const [baseline, setBaseline] = useState<Prediction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([api.schema(), api.samples()]).then(([s, r]) => {
      setFields(s.fields);
      setSamples(r.rows);
      // open on a fraud case the model catches – the typical demo story
      const first = r.rows.find((x) => x.fraud_bool === 1 && x.model_alert) ?? r.rows[0];
      pick(first);
    }).catch((e) => setError(e.message));
  }, []);

  const visible = useMemo(() => samples.filter((s) =>
    filter === "all" || (filter === "fraud" ? s.fraud_bool === 1 : s.fraud_bool === 0)), [samples, filter]);

  async function run(v: Values) {
    setBusy(true); setError(null);
    try {
      const next = (await api.predict([v])).results[0];
      setResult(next);
      if (!edited || v !== values) setBaseline(next);
    }
    catch (e) { setError((e as Error).message); setResult(null); }
    finally { setBusy(false); }
  }
  function pick(s: Sample) {
    setSelected(s); setEdited(false);
    const v = strip(s); setValues(v); run(v);
  }
  function randomPick() {
    if (visible.length) pick(visible[Math.floor(Math.random() * visible.length)]);
  }

  if (!fields) return <Loading error={error} />;
  const byName = Object.fromEntries(fields.map((f) => [f.name, f]));

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
      <div className="space-y-6">
        <Card title="Chọn hồ sơ mẫu" subtitle="300 hồ sơ mẫu từ BAF Base tháng 7, kèm nhãn để đối chiếu.">

          <div className="flex flex-wrap items-center gap-3">
            <Segmented value={filter} onChange={setFilter} options={[
              { value: "all", label: "Tất cả" }, { value: "fraud", label: "Gian lận" }, { value: "legit", label: "Hợp lệ" }]} />
            <Select className="min-w-56" value={selected?.application_id ?? ""}
              onChange={(id) => { const s = samples.find((x) => x.application_id === id); if (s) pick(s); }}>
              {visible.map((s) => (
                <option key={s.application_id} value={s.application_id}>
                  {s.application_id} · {s.fraud_bool ? "gian lận" : "hợp lệ"} · {String(s.customer_age)} tuổi
                </option>
              ))}
            </Select>
            <button onClick={randomPick}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium text-brand ring-1 ring-brand/30 hover:bg-brand-soft">
              <Shuffle size={15} /> Ngẫu nhiên
            </button>
          </div>
        </Card>

        <Card title="Thông tin hồ sơ"
          subtitle="Sửa giá trị rồi chấm lại. −1 là mã dữ liệu thiếu."
          action={
            <button onClick={() => run(values)} disabled={busy}
              className="shrink-0 whitespace-nowrap rounded-lg bg-brand px-4 py-2 text-[13.5px] font-semibold text-white hover:bg-[#1757ac] disabled:opacity-60">
              {busy ? "Đang chấm…" : "Chấm điểm"}
            </button>}>
          <div className="space-y-6">
            {FIELD_GROUPS.map((g) => (
              <fieldset key={g.title}>
                <legend className="mb-3 text-[12px] font-semibold uppercase tracking-wide text-ink-3">{g.title}</legend>
                <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2 2xl:grid-cols-3">
                  {g.fields.filter((n) => byName[n]).map((n) => (
                    <FieldInput key={n} field={byName[n]} value={values[n]}
                      onChange={(v) => { setValues((old) => ({ ...old, [n]: v })); setEdited(true); }} />
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        </Card>
      </div>

      <div className="space-y-6 xl:sticky xl:top-6">
        <ResultCard result={result} threshold={overview?.threshold} error={error}
          truth={selected && !edited ? selected.fraud_bool : null} />
        {result && baseline && edited && <Card title="So sánh với hồ sơ ban đầu">
          <p>{pct(baseline.probability, 2)} → {pct(result.probability, 2)} · chênh {((result.probability - baseline.probability) * 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} điểm phần trăm</p>
        </Card>}
        {result && <Drivers result={result} />}
      </div>
    </div>
  );
}

function FieldInput({ field, value, onChange }: { field: Field; value: string | number | undefined; onChange: (v: string | number) => void }) {
  const common = "mt-1 w-full rounded-lg bg-surface px-3 py-1.5 text-[13.5px] ring-1 ring-black/[0.1] outline-none focus:ring-2 focus:ring-brand tabular";
  let input;
  if (field.type === "categorical") {
    input = (
      <select className={common} value={String(value ?? field.default)} onChange={(e) => onChange(e.target.value)}>
        {field.options.map((o) => <option key={o} value={o}>{categoryLabel(field.name, o)}</option>)}
      </select>
    );
  } else if (field.type === "integer" && field.min === 0 && field.max === 1) {
    const on = Number(value) === 1;
    input = (
      <button type="button" onClick={() => onChange(on ? 0 : 1)}
        className={`mt-1 flex h-[34px] w-fit items-center gap-2 rounded-lg px-3 text-[13px] font-medium ring-1 ${
          on ? "bg-brand-soft text-brand ring-brand/30" : "bg-surface text-ink-2 ring-black/[0.1]"}`}>
        <span className={`size-3 rounded-full ${on ? "bg-brand" : "bg-axis"}`} />{on ? "Có" : "Không"}
      </button>
    );
  } else {
    input = (
      <input type="number" className={common} value={value ?? ""} step={field.type === "integer" ? 1 : "any"}
        onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))} />
    );
  }
  return (
    <label className="block text-[12.5px] text-ink-2">
      {label(field.name)}
      {input}
      {isAnonymizedCategory(field.name) && <small className="mt-1 block text-xs text-ink-2">
        Feedzai ẩn danh các nhóm và không công bố bảng giải mã. <a href={BAF_DATASHEET} target="_blank" rel="noreferrer" className="underline">Tài liệu BAF</a>
      </small>}
    </label>
  );
}

function ResultCard({ result, threshold, truth, error }: {
  result: Prediction | null; threshold?: number; truth: number | null; error: string | null;
}) {
  if (error) return <Card title="Kết quả"><p className="text-[13.5px] text-critical-ink">{error}</p></Card>;
  if (!result || threshold === undefined) return <Card title="Kết quả"><p className="text-[13.5px] text-ink-2">Chọn một hồ sơ để chấm điểm.</p></Card>;
  const scaleMax = Math.max(0.2, Math.min(1, result.probability * 1.15));
  const at = (x: number) => `${Math.min(100, (x / scaleMax) * 100)}%`;
  const alert = result.alert;
  const correct = truth === null ? null : (truth === 1) === alert;
  return (
    <Card title="Kết quả">
      <div className={`flex items-center gap-3 rounded-xl px-4 py-3.5 ${alert ? "bg-critical-soft" : "bg-good-soft"}`}>
        {alert ? <AlertTriangle className="text-critical" size={26} /> : <CheckCircle2 className="text-good" size={26} />}
        <div>
          <div className={`text-[16px] font-semibold ${alert ? "text-critical-ink" : "text-good-ink"}`}>
            {alert ? "Cảnh báo – chuyển rà soát" : "Không cảnh báo"}
          </div>
          <div className="text-[12.5px] text-ink-2">
            {alert ? `Điểm rủi ro gấp ${num(result.risk_ratio, 1)} lần ngưỡng` : `Điểm rủi ro bằng ${pct(result.risk_ratio, 0)} ngưỡng`}
          </div>
        </div>
      </div>

      <div className="mt-5">
        <div className="flex items-baseline justify-between">
          <span className="text-[12.5px] text-ink-2">Xác suất gian lận</span>
          <span className="text-[26px] font-semibold tabular">{pct(result.probability, 2)}</span>
        </div>
        <div className="relative mt-2 h-2.5 rounded-full bg-page ring-1 ring-black/[0.05]">
          <div className={`h-full rounded-full ${alert ? "bg-critical" : "bg-good"}`} style={{ width: at(result.probability) }} />
          <div className="absolute -top-1.5 h-5 w-0.5 rounded bg-ink" style={{ left: at(threshold) }} />
        </div>
        <div className="relative mt-1.5 h-4 text-[11.5px] text-ink-2">
          <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: at(threshold) }}>ngưỡng {pct(threshold, 2)}</span>
        </div>
      </div>

      {truth !== null && (
        <div className="mt-4 flex items-center justify-between rounded-lg bg-page px-3 py-2 text-[13px]">
          <span className="text-ink-2">Nhãn thật: <b className="text-ink">{truth ? "Gian lận" : "Hợp lệ"}</b></span>
          <span className={`font-medium ${correct ? "text-good-ink" : "text-critical-ink"}`}>
            {correct ? "✓ Mô hình đúng" : "✗ Mô hình sai"}
          </span>
        </div>
      )}
    </Card>
  );
}

function Drivers({ result }: { result: Prediction }) {
  const rows = [...result.drivers].reverse();
  const option = {
    grid: { left: 8, right: 56, top: 8, bottom: 8, containLabel: true },
    tooltip: {
      trigger: "item",
      formatter: (p: { dataIndex: number }) => {
        const d = rows[p.dataIndex];
        return `<b>${label(d.feature)}</b><br/>Giá trị: ${d.value ?? "không có"}<br/>` +
          `Đóng góp: ${d.contribution > 0 ? "+" : ""}${num(d.contribution, 2)} log-odds`;
      },
    },
    xAxis: { type: "value", splitNumber: 3, ...axisStyle, splitLine: { lineStyle: { color: INK.grid } } },
    yAxis: { type: "category", data: rows.map((d) => label(d.feature)), ...axisStyle, axisLine: { show: false } },
    series: [{
      type: "bar", barWidth: 14,
      data: rows.map((d) => ({
        value: d.contribution,
        itemStyle: { color: d.contribution > 0 ? DIVERGING.neg : DIVERGING.pos, borderRadius: d.contribution > 0 ? [0, 4, 4, 0] : [4, 0, 0, 4] },
      })),
      label: { show: true, position: "right", color: INK.secondary, fontSize: 11.5,
        formatter: (p: { value: number }) => `${p.value > 0 ? "+" : ""}${num(p.value, 2)}` },
    }],
  };
  return (
    <Card title="Vì sao mô hình cho điểm này?"
      subtitle={<>Đóng góp của từng đặc trưng (SHAP, log-odds). <span className="text-critical-ink">Đỏ</span> = tăng rủi ro, <span className="text-brand">xanh</span> = giảm rủi ro.</>}>
      <Chart option={option} height={260} />
    </Card>
  );
}

function Batch() {
  const [result, setResult] = useState<CsvResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [filter, setFilter] = useState("all");
  const [ascending, setAscending] = useState(false);
  const [page, setPage] = useState(0);
  async function selectFile(next: File) {
    setFile(undefined); setResult(null); setPreview(""); setError(null); setPage(0);
    if (next.size > 20 * 1024 * 1024) { setError("Tệp tối đa 20 MB."); return; }
    const text = await next.slice(0, 4096).text();
    setPreview(text.split(/\r?\n/).slice(0, 4).join("\n"));
    setFile(next);
  }
  async function upload(enqueue = false) {
    if (!file) return;
    setBusy(true); setError(null);
    try { setResult(await api.predictCsv(file, enqueue)); } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function downloadTemplate() {
    try { downloadCsv("ho_so_mau_thang7.csv", (await api.samples()).rows); }
    catch (e) { setError((e as Error).message); }
  }
  const sorted = result ? result.rows
    .filter(row => filter === "all" || row.alert === (filter === "alert"))
    .sort((a, b) => (ascending ? 1 : -1) * (a.probability - b.probability)) : [];
  const s = result?.summary;

  return (
    <div className="space-y-6">
      <Card title="Tải lên danh sách hồ sơ"
        subtitle="CSV có đủ 30 cột đặc trưng của BAF (tối đa 5.000 dòng). Cột application_id và fraud_bool là tùy chọn – nếu có nhãn, demo sẽ tính số gian lận bắt được.">
        <div className="flex flex-wrap items-center gap-3" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void selectFile(f); }}>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-brand px-4 py-2 text-[13.5px] font-semibold text-white hover:bg-[#1757ac]">
            <FileUp size={16} /> {busy ? "Đang chấm…" : "Chọn hoặc thả tệp CSV"}
            <input type="file" accept=".csv" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void selectFile(f); e.target.value = ""; }} />
          </label>
          <button onClick={downloadTemplate}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium text-brand ring-1 ring-brand/30 hover:bg-brand-soft">
            <Download size={15} /> Tải file mẫu (300 hồ sơ tháng 7)
          </button>
        </div>
        {file && <div className="mt-3"><p>{file.name}</p><pre className="table-wrap text-xs">{preview}</pre>
          <button className="primary-button mt-3" disabled={busy} onClick={() => void upload()}>Chấm tệp CSV</button></div>}
        {error && <p role="alert" className="mt-3 text-[13px] text-critical-ink">{error}</p>}
      </Card>

      {result && s && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Mini label="Số hồ sơ" value={int(s.n)} />
            <Mini label="Bị cảnh báo" value={`${int(s.alerts)} (${pct(s.alerts / s.n)})`} />
            {s.fraud !== undefined && <Mini label="Gian lận bắt được" value={`${int(s.caught!)} / ${int(s.fraud)}`} />}
            {s.false_alerts !== undefined && <Mini label="Cảnh báo nhầm" value={int(s.false_alerts)} />}
          </div>
          <Card title="Danh sách ưu tiên rà soát" subtitle="Sắp theo xác suất gian lận giảm dần.">
            <div className="table-tools"><select aria-label="Lọc kết quả" value={filter} onChange={e => { setFilter(e.target.value); setPage(0); }}>
              <option value="all">Tất cả</option><option value="alert">Có cảnh báo</option><option value="safe">Dưới ngưỡng</option></select>
              <button onClick={() => setAscending(!ascending)}>Đảo thứ tự điểm</button>
              <button onClick={() => downloadCsv("ket_qua_cham_diem.csv", sorted.map(r => ({ id: r.id, probability: r.probability, alert: r.alert, label: r.label })))}>Xuất CSV</button>
              <button disabled={busy || !s.alerts || s.enqueued !== undefined} onClick={() => void upload(true)}>{s.enqueued === undefined ? "Chuyển cảnh báo vào hàng đợi" : "Đã chuyển " + s.enqueued + " hồ sơ"}</button>
            </div>
            <div className="max-h-[520px] overflow-auto rounded-lg ring-1 ring-black/[0.06]">
              <table className="w-full text-[13px]">
                <thead className="sticky top-0 bg-page text-left text-[12px] text-ink-2">
                  <tr>
                    <th className="px-3 py-2 font-medium">Hồ sơ</th>
                    <th className="px-3 py-2 text-right font-medium">Xác suất</th>
                    <th className="px-3 py-2 font-medium">Quyết định</th>
                    <th className="px-3 py-2 font-medium">Lý do chính</th>
                    <th className="px-3 py-2 font-medium">Nhãn thật</th>
                  </tr>
                </thead>
                <tbody className="tabular">
                  {sorted.slice(page * 20, (page + 1) * 20).map((r, i) => (
                    <tr key={r.id + i} className="border-t border-line">
                      <td className="px-3 py-2 font-medium">{r.id}</td>
                      <td className="px-3 py-2 text-right">{pct(r.probability, 2)}</td>
                      <td className="px-3 py-2">
                        {r.alert
                          ? <span className="inline-flex items-center gap-1 text-critical-ink"><AlertTriangle size={14} /> Cảnh báo</span>
                          : <span className="inline-flex items-center gap-1 text-good-ink"><CheckCircle2 size={14} /> Bỏ qua</span>}
                      </td>
                      <td className="px-3 py-2 text-ink-2">
                        {r.drivers.filter((d) => d.contribution > 0).slice(0, 2).map((d) => label(d.feature)).join(", ") || "—"}
                      </td>
                      <td className="px-3 py-2">{r.label === null ? "—" : r.label ? "Gian lận" : "Hợp lệ"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="table-tools"><button disabled={page === 0} onClick={() => setPage(page - 1)}>Trước</button><button disabled={(page + 1) * 20 >= sorted.length} onClick={() => setPage(page + 1)}>Sau</button></div>
          </Card>
        </>
      )}
    </div>
  );
}

function Mini({ label: l, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface px-4 py-3 ring-1 ring-black/[0.06]">
      <div className="text-[12px] text-ink-3">{l}</div>
      <div className="mt-1 text-[18px] font-semibold tabular">{value}</div>
    </div>
  );
}
