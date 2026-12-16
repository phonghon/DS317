// Public account-opening form (customer side). Submissions are scored at once and, if held,
// land in the analyst queue. Flow adapted from the demo_an branch; see backend/applications.py
// for which fields come from the form and which from a real BAF background profile.
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Clock, ExternalLink, FileWarning, ShieldCheck, XCircle } from "lucide-react";
import { applications, type ApplicationForm, type ApplicationStatus } from "../api";

type Profile = ApplicationForm["profile"];
type Fields = { name: string; birth: string; email: string; phone: string; address: string; residence: string; bank_months: string };
type Receipt = { id: string; token: string };

const BLANK: Fields = { name: "", birth: "", email: "", phone: "", address: "", residence: "", bank_months: "" };
const STEPS = ["Thông tin cá nhân", "Cư trú và ngân hàng", "Xác nhận"];
const RECEIPT_KEY = "ds317-application";

const SURNAMES = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Võ", "Đặng", "Bùi"];
const MIDDLE = ["Minh", "Thị", "Văn", "Ngọc", "Hải", "Thanh", "Quốc", "Gia"];
const GIVEN = ["An", "Bình", "Châu", "Dũng", "Hân", "Khoa", "Linh", "Nam", "Phúc", "Trang"];
const STREETS = ["Lê Lợi", "Trần Hưng Đạo", "Nguyễn Huệ", "Hai Bà Trưng", "Điện Biên Phủ"];
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
const ascii = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
const monthsAgo = (n: number) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - n); return d.toISOString().slice(0, 7); };

/**
 * Made-up applicant. "unusual" follows fraud rates measured on BAF Base: fraud is more common among
 * older applicants (50+: 2-5% vs 0.5% for 20-29), long-time residents (>5 years: ~1.7% vs 0.4% for
 * recent movers), emails unrelated to the name (1.9%), and applicants with no bank history (1.6%).
 */
function sample(profile: Profile): Fields {
  const name = `${pick(SURNAMES)} ${pick(MIDDLE)} ${pick(GIVEN)}`;
  const year = new Date().getFullYear() - (profile === "typical" ? 22 + Math.floor(Math.random() * 12) : 52 + Math.floor(Math.random() * 14));
  const birth = `${year}-0${1 + Math.floor(Math.random() * 9)}-1${Math.floor(Math.random() * 9)}`;
  const phone = "09" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
  const address = `${1 + Math.floor(Math.random() * 200)} ${pick(STREETS)}, TP. Hồ Chí Minh`;
  if (profile === "typical") {
    return { name, birth, phone, address, email: ascii(name).replace(/ /g, "") + "@hopthu.vn",
      residence: monthsAgo(6 + Math.floor(Math.random() * 30)), bank_months: String(12 + Math.floor(Math.random() * 20)) };
  }
  const junk = Math.random().toString(36).slice(2, 9);
  return { name, birth, phone, address, email: `${junk}@gmail.com`, residence: monthsAgo(90 + Math.floor(Math.random() * 60)), bank_months: "" };
}

const STATUS: Record<ApplicationStatus["status"], { title: string; body: string; icon: typeof Clock; tone: string }> = {
  pending: { title: "Đang xác minh thông tin", body: "Hồ sơ cần nhân viên ngân hàng kiểm tra thêm. Trang này tự cập nhật khi có kết quả.",
    icon: Clock, tone: "bg-brand-soft text-brand" },
  approve: { title: "Tài khoản đã được mở", body: "Hồ sơ đạt yêu cầu. Thông tin đăng nhập sẽ được gửi qua email và tin nhắn.",
    icon: CheckCircle2, tone: "bg-good-soft text-good-ink" },
  verify: { title: "Cần bổ sung xác minh", body: "Ngân hàng sẽ liên hệ để xác minh danh tính trước khi mở tài khoản.",
    icon: FileWarning, tone: "bg-[#fff4d6] text-[#8a5a00]" },
  reject: { title: "Hồ sơ chưa được chấp thuận", body: "Ngân hàng chưa thể mở tài khoản với thông tin đã cung cấp.",
    icon: XCircle, tone: "bg-critical-soft text-critical-ink" },
};

const input = "mt-1.5 block w-full rounded-lg bg-surface px-3 py-2 text-[14px] text-ink ring-1 ring-black/[0.12] outline-none focus:ring-2 focus:ring-brand";
const primary = "inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-[14px] font-semibold text-white transition hover:brightness-110 disabled:opacity-50";
const secondary = "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-[14px] font-medium text-ink ring-1 ring-black/[0.12] hover:bg-page";

export default function Apply() {
  const [fields, setFields] = useState<Fields>(BLANK);
  const [profile, setProfile] = useState<Profile>("typical");
  const [step, setStep] = useState(0);
  const [keepAlive, setKeepAlive] = useState(false);
  const [consent, setConsent] = useState(false);
  const [openedAt, setOpenedAt] = useState(() => new Date().toISOString());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(() => {
    try { return JSON.parse(sessionStorage.getItem(RECEIPT_KEY) ?? "null"); } catch { return null; }
  });
  const [status, setStatus] = useState<ApplicationStatus | null>(null);

  useEffect(() => {
    if (!receipt) return;
    let alive = true;
    const poll = () => applications.status(receipt.id, receipt.token)
      .then((s) => { if (alive) { setStatus(s); setError(null); } })
      .catch((e) => { if (alive) setError(e.message); });
    poll();
    const timer = window.setInterval(poll, 2000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [receipt]);

  const set = (key: keyof Fields) => (e: { target: { value: string } }) => setFields({ ...fields, [key]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (step < 2) { setStep(step + 1); return; }
    setBusy(true);
    try {
      const result = await applications.submit({
        profile, name: fields.name, birth: fields.birth, email: fields.email, phone: fields.phone, address: fields.address,
        residence: fields.residence + "-01", bank_months: fields.bank_months === "" ? null : Number(fields.bank_months),
        keep_alive: keepAlive, opened_at: openedAt, consent,
      });
      sessionStorage.setItem(RECEIPT_KEY, JSON.stringify(result));
      setReceipt(result);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function restart() {
    sessionStorage.removeItem(RECEIPT_KEY);
    setReceipt(null); setStatus(null); setFields(BLANK); setStep(0); setConsent(false); setKeepAlive(false);
    setOpenedAt(new Date().toISOString()); setError(null);
  }

  return (
    <div className="min-h-screen bg-page">
      <header className="bg-[#102a43] text-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          <span className="flex items-center gap-2 font-semibold"><ShieldCheck size={22} /> Ngân hàng mô phỏng · Mở tài khoản trực tuyến</span>
          <a className="inline-flex items-center gap-1.5 text-[13px] text-[#c9dbf0] hover:text-white" href="#queue" target="_blank" rel="noreferrer">
            Màn hình nhân viên <ExternalLink size={14} />
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-10">
        <h1 className="text-[28px] font-semibold tracking-tight text-ink">Đăng ký mở tài khoản thanh toán</h1>
        <p className="mt-2 text-[14px] text-ink-2">Bản trình diễn của đồ án: chỉ nhập thông tin tự đặt, không nhập dữ liệu cá nhân thật.</p>

        <div className="mt-6 rounded-2xl bg-surface p-6 ring-1 ring-black/[0.06] sm:p-8">
          {receipt ? (
            <ReceiptView receipt={receipt} status={status} onRestart={restart} />
          ) : (
            <form onSubmit={submit}>
              {step === 0 && (
                <div className="mb-6 flex flex-wrap items-end gap-3 rounded-xl bg-page px-4 py-3">
                  <label className="text-[13px] text-ink-2">Bối cảnh trình diễn
                    <select className={input} value={profile} onChange={(e) => setProfile(e.target.value as Profile)}>
                      <option value="typical">Khách hàng thông thường</option>
                      <option value="unusual">Hồ sơ có dấu hiệu bất thường</option>
                    </select>
                  </label>
                  <button type="button" className={secondary} onClick={() => { setFields(sample(profile)); setKeepAlive(profile === "typical"); setOpenedAt(new Date().toISOString()); }}>
                    Điền thông tin mẫu
                  </button>
                  <p className="basis-full text-[12.5px] leading-relaxed text-ink-3">
                    BAF đã ẩn danh thu nhập, việc làm, nhà ở và các bộ đếm hành vi, nên những trường đó lấy từ một hồ sơ thật của tháng 7
                    (mô hình chấm thấp nếu chọn "thông thường", cao nếu chọn "bất thường"). Tuổi, email, thời gian cư trú, lịch sử ngân hàng,
                    thiết bị và thời lượng phiên lấy từ chính đơn này.
                  </p>
                </div>
              )}

              <ol className="mb-6 flex flex-wrap gap-2 text-[12.5px]">
                {STEPS.map((s, i) => (
                  <li key={s} aria-current={step === i ? "step" : undefined}
                    className={`rounded-full px-3 py-1 font-medium ${step === i ? "bg-brand text-white" : i < step ? "bg-brand-soft text-brand" : "bg-page text-ink-3"}`}>
                    {i + 1}. {s}
                  </li>
                ))}
              </ol>

              {step === 0 && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Họ và tên"><input className={input} required minLength={2} maxLength={120} value={fields.name} onChange={set("name")} /></Field>
                  <Field label="Ngày sinh"><input className={input} required type="date" value={fields.birth} onChange={set("birth")} /></Field>
                  <Field label="Email"><input className={input} required type="email" value={fields.email} onChange={set("email")} /></Field>
                  <Field label="Số điện thoại di động"><input className={input} required type="tel" placeholder="09xxxxxxxx" value={fields.phone} onChange={set("phone")} /></Field>
                </div>
              )}
              {step === 1 && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Địa chỉ cư trú hiện tại" wide><input className={input} required minLength={4} maxLength={240} value={fields.address} onChange={set("address")} /></Field>
                  <Field label="Bắt đầu ở địa chỉ này từ"><input className={input} required type="month" value={fields.residence} onChange={set("residence")} /></Field>
                  <Field label="Đã dùng dịch vụ ngân hàng bao nhiêu tháng (không bắt buộc)">
                    <input className={input} type="number" min={0} max={1200} value={fields.bank_months} onChange={set("bank_months")} />
                  </Field>
                </div>
              )}
              {step === 2 && (
                <>
                  <dl className="grid gap-x-6 gap-y-3 rounded-xl bg-page p-4 text-[13.5px] sm:grid-cols-2">
                    {([["Họ và tên", fields.name], ["Ngày sinh", fields.birth], ["Email", fields.email], ["Điện thoại", fields.phone],
                      ["Địa chỉ", fields.address], ["Ở địa chỉ này từ", fields.residence],
                      ["Số tháng dùng ngân hàng", fields.bank_months || "Không khai"]] as const).map(([k, v]) => (
                      <div key={k} className="min-w-0"><dt className="text-ink-2">{k}</dt><dd className="break-words font-medium text-ink">{v}</dd></div>
                    ))}
                  </dl>
                  <label className="mt-4 flex items-center gap-2 text-[14px]">
                    <input type="checkbox" checked={keepAlive} onChange={(e) => setKeepAlive(e.target.checked)} /> Ghi nhớ đăng nhập trên thiết bị này
                  </label>
                  <label className="mt-2 flex items-center gap-2 text-[14px]">
                    <input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                    Tôi đồng ý gửi hồ sơ trong môi trường mô phỏng
                  </label>
                </>
              )}

              <div className="mt-7 flex flex-wrap gap-3">
                {step > 0 && <button type="button" className={secondary} disabled={busy} onClick={() => setStep(step - 1)}><ArrowLeft size={16} /> Quay lại</button>}
                <button className={primary} disabled={busy}>
                  {busy ? "Đang gửi…" : step === 2 ? "Gửi hồ sơ" : "Tiếp tục"} <ArrowRight size={16} />
                </button>
              </div>
            </form>
          )}
          {error && <p role="alert" className="mt-4 text-[13.5px] text-critical-ink">{error}</p>}
        </div>
      </main>
    </div>
  );
}

function Field({ label, wide = false, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return <label className={`text-[13.5px] font-medium text-ink ${wide ? "sm:col-span-2" : ""}`}>{label}{children}</label>;
}

function ReceiptView({ receipt, status, onRestart }: { receipt: Receipt; status: ApplicationStatus | null; onRestart: () => void }) {
  const s = status ? STATUS[status.status] : null;
  const Icon = s?.icon ?? Clock;
  return (
    <section aria-live="polite">
      <p className="text-[13px] text-ink-2">Mã hồ sơ <b className="font-mono text-ink">{receipt.id}</b></p>
      {s ? (
        <div className={`mt-3 flex items-start gap-3 rounded-xl px-4 py-4 ${s.tone}`}>
          <Icon className="mt-0.5 size-6 shrink-0" />
          <div>
            <h2 className="text-[20px] font-semibold">{s.title}</h2>
            <p className="mt-1 text-[14px] opacity-90">{s.body}</p>
            {status?.decided_by === "auto" && status.status === "approve" && (
              <p className="mt-1 text-[12.5px] opacity-80">Mô hình chấm điểm dưới ngưỡng nên hồ sơ được duyệt tự động.</p>
            )}
          </div>
        </div>
      ) : <p className="mt-3 text-ink-2">Đang tải trạng thái…</p>}
      {status?.status === "pending" && (
        <p className="mt-3 text-[13px] text-ink-2">
          Mở <a className="font-medium text-brand hover:underline" href="#queue" target="_blank" rel="noreferrer">Màn hình nhân viên</a> để xử lý
          hồ sơ {receipt.id}; trạng thái ở đây sẽ đổi theo.
        </p>
      )}
      <button className={`${secondary} mt-6`} onClick={onRestart}>Tạo hồ sơ mới</button>
    </section>
  );
}
