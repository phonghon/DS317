import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, RotateCcw, Undo2, FlaskConical, Clock3 } from "lucide-react";
import { review, type Action, type CaseDetail, type DecisionRecord, type Driver, type Level, type Queue } from "../api";
import { FEATURE_LABELS, FIELD_GROUPS, categoryLabel, isAnonymizedCategory, label } from "../labels";
import { Loading, Segmented } from "../components/ui";
import { ACTIONS, ActionBadge, LevelBadge, storedThreshold } from "./shared";

type LevelFilter = "all" | Level;
type StatusFilter = "pending" | "done" | "received" | "all";

const BINARY = new Set(["email_is_free", "phone_home_valid", "phone_mobile_valid", "has_other_cards",
  "foreign_request", "keep_alive_session"]);
const MISSING_WHEN_NEGATIVE = new Set(["prev_address_months_count", "current_address_months_count",
  "bank_months_count", "session_length_in_minutes", "device_distinct_emails_8w"]);

/** Raw dataset value → text an analyst can read. */
export function showValue(feature: string, raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined || raw === "") return "không có";
  const n = Number(raw);
  if (BINARY.has(feature) && !Number.isNaN(n)) return n === 1 ? "Có" : "Không";
  if (MISSING_WHEN_NEGATIVE.has(feature) && n < 0) return "không khai báo";
  if (feature === "intended_balcon_amount" && n < 0) return "không khai báo";
  if (feature === "income" || feature === "name_email_similarity")
    return n.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (!Number.isNaN(n) && typeof raw !== "boolean" && String(raw).trim() !== "")
    return Number.isInteger(n) ? n.toLocaleString("vi-VN") : n.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
  return categoryLabel(feature, String(raw));
}

const pct1 = (v: number) => `${(v * 100).toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

const hourRanges = [
  { title: "00:00–06:00 · Rạng sáng", from: "00:00", to: "06:00" },
  { title: "06:00–12:00 · Buổi sáng", from: "06:00", to: "12:00" },
  { title: "12:00–18:00 · Buổi chiều", from: "12:00", to: "18:00" },
  { title: "18:00–24:00 · Buổi tối", from: "18:00", to: "24:00" },
];

function submittedTime(item: { source: string; submitted_at: string }) {
  if (item.submitted_at.length <= 5) return item.submitted_at;
  return new Date(item.submitted_at).toLocaleTimeString("vi-VN", {
    timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
}

function isInTimeRange(time: string, from: string, to: string) {
  if (!from || !to || from === to) return false;
  return from < to ? from <= time && time < to : time >= from || time < to;
}

export default function QueuePage() {
  const [threshold] = useState(storedThreshold);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [now, setNow] = useState(Date.now);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState<LevelFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [source, setSource] = useState("all");
  const [query, setQuery] = useState("");
  const [hourFilter, setHourFilter] = useState("all");
  const [from, setFrom] = useState("08:00");
  const [to, setTo] = useState("17:00");
  const [selected, setSelected] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);

  const load = useCallback(() => review.queue(threshold).then(setQueue).catch((e) => setError(e.message)), [threshold]);
  useEffect(() => {
    let active = true;
    let timer: number;
    async function poll() {
      try {
        const state = await review.queue(threshold);
        if (active) { setQueue(state); setNow(Date.now()); setError(null); }
      } catch (cause) {
        if (active) setError((cause as Error).message);
      }
      if (active) timer = window.setTimeout(poll, 1000);
    }
    void poll();
    return () => { active = false; window.clearTimeout(timer); };
  }, [threshold]);

  const recentMinutes = hourFilter === "last10" ? 10 : hourFilter === "last60" ? 60 : null;
  const visible = useMemo(() => {
    const hours = hourFilter === "custom" ? { from, to } : hourRanges[Number(hourFilter)];
    return (queue?.cases ?? []).filter(c => {
      const caseStatus = c.alert === false ? "received" : c.decision ? "done" : "pending";
      const submitted = c.submitted_at.length > 5 ? Date.parse(c.submitted_at) : NaN;
      const inRecentWindow = recentMinutes === null || (submitted >= now - recentMinutes * 60_000 && submitted <= now);
      return (level === "all" || (c.alert !== false && c.level === level)) &&
        (source === "all" || (source === "baf" ? !["CSV", "WEB"].includes(c.source) : c.source === source)) &&
        (status === "all" || caseStatus === status) &&
        (!hours || isInTimeRange(submittedTime(c), hours.from, hours.to)) && inRecentWindow &&
        (!query || c.id.toLowerCase().includes(query.trim().toLowerCase()));
    });
  }, [queue, level, status, query, source, hourFilter, from, to, recentMinutes, now]);

  // keep a valid selection when filters change
  useEffect(() => {
    if (!visible.length) { setSelected(null); return; }
    if (!selected || !visible.some((c) => c.id === selected)) setSelected(visible[0].id);
  }, [visible, selected]);

  if (!queue) return <Loading error={error} />;

  const onDecided = async (id: string, action: Action | null, note: string) => {
    const index = visible.findIndex((c) => c.id === id);
    const { decision } = await review.decide(id, action, note, threshold);
    const next = await review.queue(threshold);
    setQueue(next);
    // auto-advance to the next pending case in the same list
    if (action && status === "pending") {
      const after = visible.slice(index + 1).concat(visible.slice(0, index)).find((c) => !c.decision && c.id !== id);
      setSelected(after?.id ?? null);
    }
    return decision;
  };

  const { day } = queue;
  const onlinePending = queue.cases.filter(c => c.source === "WEB" && c.alert !== false && !c.decision).length;

  return (
    <div className="space-y-5">
      {onlinePending > 0 && <button type="button"
        className="rounded-lg border border-line bg-surface px-3 py-2 text-left text-sm font-medium text-brand"
        onClick={() => { setSource("WEB"); setStatus("pending"); setLevel("all"); setQuery(""); setHourFilter("all"); }}>
        Hồ sơ trực tuyến cần rà soát ({onlinePending})
      </button>}

      <div className="queue-toolbar" aria-label="Bộ lọc hồ sơ" role="group">
        <Segmented value={status} onChange={setStatus} options={[
          { value: "all", label: "Tất cả" },
          { value: "pending", label: `Chờ xử lý · ${day.pending}` },
          { value: "received", label: `Dưới ngưỡng · ${day.received}` },
          { value: "done", label: `Đã xử lý · ${day.decided}` },
        ]} />
        <select aria-label="Mức rủi ro" className="dataset-select" value={level} onChange={e => setLevel(e.target.value as LevelFilter)}>
          <option value="all">Mọi mức rủi ro</option><option value="critical">Rất cao</option>
          <option value="high">Cao</option><option value="review">Cần xem</option>
        </select>
        <select aria-label="Nguồn hồ sơ" className="dataset-select" value={source} onChange={e => setSource(e.target.value)}>
          <option value="all">Mọi nguồn</option><option value="baf">BAF mô phỏng</option><option value="CSV">Tệp CSV</option><option value="WEB">Đăng ký trực tuyến</option>
        </select>
        <label className="inline-flex items-center gap-1.5 text-sm">
          <Clock3 size={15} aria-hidden="true" /> Giờ nộp
          <select aria-label="Khung giờ nộp" className="dataset-select" value={hourFilter} onChange={e => setHourFilter(e.target.value)}>
            <option value="all">Mọi thời điểm</option>
            <option value="last10">10 phút gần nhất</option>
            <option value="last60">1 giờ gần nhất</option>
            {hourRanges.map((range, i) => <option key={range.from} value={i}>{range.title}</option>)}
            <option value="custom">Chọn giờ…</option>
          </select>
        </label>
        {recentMinutes !== null && <small className="text-ink-2">Chỉ hiện hồ sơ có ngày và giờ nộp.</small>}
        {hourFilter === "custom" && <div className="flex flex-wrap items-center gap-2 text-sm">
          <label>Từ <input className="dataset-select" aria-label="Từ giờ" type="time" value={from} onChange={e => setFrom(e.target.value)} /></label>
          <label>Đến <input className="dataset-select" aria-label="Đến giờ" type="time" value={to} onChange={e => setTo(e.target.value)} /></label>
          {(!from || !to || from === to) && <span role="status" className="text-ink-2">Chọn hai giờ khác nhau.</span>}
          {from && to && from > to && <span className="text-ink-2">Qua nửa đêm</span>}
        </div>}
        <label className="flex min-w-48 flex-1 items-center gap-2 rounded-lg bg-surface px-3 py-1.5 ring-1 ring-black/[0.1] focus-within:ring-2 focus-within:ring-brand">
          <Search className="size-4 text-ink-3" />
          <input aria-label="Tìm mã hồ sơ" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm mã hồ sơ, ví dụ HS-7000123"
            className="w-full bg-transparent text-[13px] outline-none placeholder:text-ink-3" />
        </label>
        <details className="queue-options">
          <summary>Công cụ mô phỏng</summary>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink-2">
          <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} className="accent-brand" />
          <FlaskConical className="size-4" /> Hiện nhãn BAF
        </label>
        <button onClick={async () => { if (confirm("Khởi tạo lại phiên và xóa lịch sử, hồ sơ đăng ký và các cảnh báo từ CSV?")) { await review.reset(); load(); } }}
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] text-ink-2 hover:bg-black/[0.04] hover:text-ink">
          <RotateCcw className="size-3.5" /> Đặt lại phiên
        </button>
          </div>
        </details>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
        <CaseList cases={visible} selected={selected} onSelect={setSelected} />
        {selected
          ? <CaseView key={selected} id={selected} threshold={threshold} demo={demo} onDecided={onDecided}
              onMove={(step) => {
                const i = visible.findIndex((c) => c.id === selected);
                const target = visible[i + step];
                if (target) setSelected(target.id);
              }} />
          : <div className="grid h-72 place-items-center rounded-2xl bg-surface text-[14px] text-ink-2 ring-1 ring-black/[0.06]">
              {status === "pending" && day.pending === 0 ? "Không còn hồ sơ chờ xử lý." : "Không có hồ sơ nào khớp bộ lọc."}
            </div>}
      </div>
    </div>
  );
}

function CaseList({ cases, selected, onSelect }: {
  cases: Queue["cases"]; selected: string | null; onSelect: (id: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>(`[data-id="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  return (
    <div className="overflow-hidden rounded-2xl bg-surface ring-1 ring-black/[0.06]">
      <div className="border-b border-line px-4 py-2.5 text-[12px] font-medium text-ink-3">
        {cases.length} hồ sơ · Hồ sơ mới ở đầu danh sách
      </div>
      <div ref={ref} className="max-h-64 overflow-y-auto lg:max-h-[calc(100vh-245px)] lg:min-h-48">
        {cases.map((c) => (
          <button key={c.id} data-id={c.id} onClick={() => onSelect(c.id)}
            className={`block w-full border-b border-line/70 px-4 py-3 text-left transition last:border-b-0 ${
              c.id === selected ? "bg-brand-soft/70 shadow-[inset_3px_0_0_var(--color-brand)]" : "hover:bg-page"}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[13px] font-medium text-ink">{c.id}</span>
              <span className="text-[13px] font-semibold text-ink tabular">{pct1(c.probability)}</span>
            </div>
            <div className="mt-1.5 flex items-center gap-1.5">
              {c.alert === false ? <span className="text-xs font-medium text-good-ink">Dưới ngưỡng</span> : <LevelBadge level={c.level} compact />}
              {c.source === "WEB" && <span className="text-xs text-brand">Trực tuyến</span>}
              {c.decision && <ActionBadge action={c.decision.action} />}
              <span className="ml-auto text-[12px] text-ink-3 tabular">{submittedTime(c)}</span>
            </div>

          </button>
        ))}
      </div>
    </div>
  );
}

function CaseView({ id, threshold, demo, onDecided, onMove }: {
  id: string; threshold: number | undefined; demo: boolean;
  onDecided: (id: string, action: Action | null, note: string) => Promise<DecisionRecord | null>;
  onMove: (step: number) => void;
}) {
  const [detail, setDetail] = useState<CaseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    review.case(id, threshold).then((d) => { setDetail(d); setNote(d.decision?.note ?? ""); })
      .catch((e) => setError(e.message));
  }, [id, threshold]);

  const decide = useCallback(async (action: Action | null) => {
    setBusy(true);
    setError(null);
    try {
      const decision = await onDecided(id, action, action ? note : "");
      setDetail(d => d && { ...d, decision });
    } catch (cause) {
      setError((cause as Error).message);
    } finally { setBusy(false); }
  }, [id, note, onDecided]);

  // keyboard: A/V/R decide, J/K or ↓/↑ move — ignored while typing a note
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey) return;
      const k = e.key.toLowerCase();
      const action = (Object.keys(ACTIONS) as Action[]).find((a) => ACTIONS[a].key.toLowerCase() === k);
      if (action && !busy && detail && detail.alert !== false) { e.preventDefault(); decide(action); }
      if (k === "j" || e.key === "ArrowDown") { e.preventDefault(); onMove(1); }
      if (k === "k" || e.key === "ArrowUp") { e.preventDefault(); onMove(-1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [decide, onMove, busy, detail]);

  if (!detail) return <div className="rounded-2xl bg-surface ring-1 ring-black/[0.06]"><Loading error={error} /></div>;

  const up = detail.drivers.filter((d) => d.contribution > 0);
  const down = detail.drivers.filter((d) => d.contribution < 0);

  return (
    <div className="space-y-4">
      {/* header */}
      <section className="rounded-2xl bg-surface p-6 ring-1 ring-black/[0.06]">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-mono text-[20px] font-semibold text-ink">{detail.id}</h2>
              {detail.alert === false ? <span className="rounded bg-good-soft px-2 py-1 text-xs font-medium text-good-ink">Dưới ngưỡng</span> : <LevelBadge level={detail.level} />}
            </div>
            <p className="mt-1.5 text-[13px] text-ink-2">
              Nộp lúc {submittedTime(detail)} · {detail.age} tuổi · kênh {({ INTERNET: "Trình duyệt", TELEAPP: "Ứng dụng", WEB: "Đăng ký trực tuyến", CSV: "CSV" }[detail.source] ?? detail.source)} · thiết bị {detail.device_os}
            </p>
          </div>
          <div className="text-right">
            <div className="text-[12px] font-medium uppercase tracking-wide text-ink-3">Xác suất gian lận</div>
            <div className="mt-1 text-[34px] font-semibold leading-none text-ink tabular">{pct1(detail.probability)}</div>
            <div className="mt-1.5 text-[12.5px] text-ink-2">gấp <b className="text-ink">{detail.risk_ratio.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}</b> lần ngưỡng{detail.threshold && <> đã khóa ({(100 * detail.threshold).toLocaleString("vi-VN", { maximumFractionDigits: 3 })}%)</>}</div>
          </div>
        </div>
        {demo && detail.label !== null && (
          <div className={`mt-4 rounded-lg px-3 py-2 text-[13px] font-medium ${
            detail.label ? "bg-critical-soft text-critical-ink" : "bg-good-soft text-good-ink"}`}>
            Đáp án trong dữ liệu: {detail.label ? "hồ sơ GIAN LẬN" : "hồ sơ hợp lệ"}
          </div>
        )}
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        {/* reasons */}
        <section className="rounded-2xl bg-surface p-6 ring-1 ring-black/[0.06]">
          <h3 className="text-base font-semibold text-ink">{detail.alert === false ? "Điểm hồ sơ được tính thế nào?" : "Vì sao mô hình báo hồ sơ này?"}</h3>
          <p className="mt-1 text-[13px] text-ink-2">Thanh dài hơn nghĩa là yếu tố đó tác động nhiều hơn đến điểm.</p>
          <ReasonBars title="Đẩy điểm lên" detail={detail} drivers={up} max={Math.max(...detail.drivers.map((d) => Math.abs(d.contribution)))} />
          {down.length > 0 && <ReasonBars title="Kéo điểm xuống" detail={detail} drivers={down} max={Math.max(...detail.drivers.map((d) => Math.abs(d.contribution)))} />}
        </section>

        {/* decision */}
        <section className="h-fit rounded-2xl bg-surface p-5 ring-1 ring-black/[0.06] xl:sticky xl:top-20">
          <h3 className="text-[15px] font-semibold text-ink">Quyết định</h3>
          {error && <p role="alert" className="mt-2 text-sm text-critical-ink">{error}</p>}
          {detail.alert === false ? <p className="mt-2 text-sm text-ink-2">Đã tiếp nhận. Điểm dưới ngưỡng cảnh báo nên hồ sơ không cần rà soát.</p> : detail.decision ? (
            <div className="mt-3 space-y-2 text-[13px] text-ink-2">
              <div className="flex items-center gap-2"><ActionBadge action={detail.decision.action} /> lúc {detail.decision.at}</div>
              {detail.decision.note && <p className="rounded-lg bg-page px-3 py-2 text-ink">{detail.decision.note}</p>}
              <button disabled={busy} onClick={() => decide(null)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-ink-2 hover:bg-black/[0.04] hover:text-ink">
                <Undo2 className="size-3.5" /> Huỷ quyết định
              </button>
            </div>
          ) : (
            <>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500}
                placeholder="Ghi chú cho hồ sơ (không bắt buộc)"
                className="mt-3 w-full resize-none rounded-lg bg-page px-3 py-2 text-[13px] outline-none ring-1 ring-black/[0.08] focus:ring-2 focus:ring-brand" />
              <div className="mt-3 space-y-2">
                {(Object.keys(ACTIONS) as Action[]).map((a) => {
                  const { label: l, key, icon: Icon, tone } = ACTIONS[a];
                  return (
                    <button key={a} disabled={busy} onClick={() => decide(a)}
                      className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[13.5px] font-medium transition disabled:opacity-50 ${tone}`}>
                      <Icon className="size-4" strokeWidth={2.4} /> {l}
                      <kbd className="ml-auto rounded bg-surface/80 px-1.5 text-[11px] font-semibold ring-1 ring-black/[0.08]">{key}</kbd>
                    </button>
                  );
                })}
              </div>
            </>
          )}

        </section>
      </div>

      {detail.registration && <section className="rounded-2xl bg-surface p-6 ring-1 ring-line">
        <h3 className="font-semibold">Thông tin khách hàng đã khai</h3>
        <dl className="mt-4 grid gap-3 sm:grid-cols-3">
          {Object.entries(detail.registration).map(([key, value]) => <div key={key}>
            <dt className="text-xs text-ink-2">{key}</dt><dd className="text-sm">{value}</dd>
          </div>)}
        </dl>
      </section>}
      <details className="rounded-xl border border-line bg-surface p-4 sm:p-5">
        <summary className="cursor-pointer font-semibold">Dữ liệu mô hình sử dụng</summary>
        <div className="mt-4 grid gap-x-8 gap-y-5 md:grid-cols-2">
          {FIELD_GROUPS.map((g) => (
            <div key={g.title}>
              <div className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-ink-3">{g.title}</div>
              <dl className="divide-y divide-line/70">
                {g.fields.map((f) => {
                  const flagged = up.some((d) => d.feature === f);
                  return (
                    <div key={f} className="flex items-baseline justify-between gap-4 py-1.5 text-[13px]">
                      <dt className={flagged ? "font-medium text-critical-ink" : "text-ink-2"}>{FEATURE_LABELS[f] ?? f}</dt>
                      <dd className="text-right text-ink tabular">{caseValue(detail, f, detail.record[f])}
                        {detail.origins?.[f] && <small className="block text-ink-2">{detail.origins[f]}</small>}</dd>
                    </div>
                  );
                })}
              </dl>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

function caseValue(detail: CaseDetail, feature: string, value: Driver["value"] | number | undefined) {
  const declared = feature === "housing_status" ? detail.registration?.["Nhà ở"]
    : feature === "employment_status" ? detail.registration?.["Việc làm"] : undefined;
  if (declared) return declared + " (quy đổi demo)";
  if (value != null && isAnonymizedCategory(feature)) return showValue(feature, value) + " (nhóm ẩn danh BAF)";
  return showValue(feature, value);
}

function ReasonBars({ title, drivers, max, detail }: { title: string; drivers: Driver[]; max: number; detail: CaseDetail }) {
  if (!drivers.length) return null;
  const up = drivers[0].contribution > 0;
  return (
    <div className="mt-4">
      <div className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-ink-3">{title}</div>
      <ul className="space-y-1.5">
        {drivers.map((d) => (
          <li key={d.feature} className="grid grid-cols-[minmax(0,1fr)_minmax(54px,28%)] items-center gap-3 rounded-lg bg-page px-2.5 py-2 text-[13px]">
            <span className="min-w-0 break-words">
              <strong className="font-medium text-ink">{label(d.feature)}</strong>
              <span className="block text-ink-2">{caseValue(detail, d.feature, d.value)}</span>
              {detail.origins?.[d.feature] && <small className="block text-ink-2">{detail.origins[d.feature]}</small>}
            </span>
            <span aria-hidden="true" className="h-1.5 rounded-full bg-line">
              <span className={`block h-full rounded-full ${up ? "bg-critical" : "bg-brand"}`}
                style={{ width: `${Math.max(4, (Math.abs(d.contribution) / max) * 100)}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
