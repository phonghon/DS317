import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Check, ShieldCheck } from "lucide-react";

type Sample = {
  id: string; label: string; name: string; birth: string; email: string; province: string;
  employment: string; housing: string; income: number; months_here: number; bank_months: number | null;
};
type Options = {
  employment: Record<string, string>;
  housing: Record<string, string>;
  scenarios: Record<string, { label: string }>;
  samples: Record<string, Sample[]>;
};
const blank = {
  name: "", birth: "", email: "", phone: "", province: "", address: "",
  employment: "", housing: "", income: "", residence: "", bank_months: "",
};
const stages = ["Thông tin cá nhân", "Nghề nghiệp và tài chính", "Xác nhận đăng ký"];
const statusLabels: Record<string, string> = {
  received: "Đã tiếp nhận", review: "Đang rà soát", approve: "Đã phê duyệt",
  verify: "Cần xác minh thêm", reject: "Đã từ chối",
};
const steps = [
  [["name", "Họ và tên", "text"], ["birth", "Ngày sinh", "date"], ["email", "Email", "email"],
    ["phone", "Số điện thoại", "tel"], ["province", "Tỉnh hoặc thành phố", "text"], ["address", "Địa chỉ cư trú", "text"]],
  [["employment", "Tình trạng việc làm", "select"], ["housing", "Tình trạng nhà ở", "select"],
    ["income", "Thu nhập hàng tháng (VNĐ)", "number"], ["residence", "Thời điểm bắt đầu cư trú", "month"],
    ["bank_months", "Số tháng từng sử dụng dịch vụ ngân hàng (tùy chọn)", "number"]],
] as const;

type Receipt = { id: string; token: string; status: string };
const inputStyle = "mt-1 block w-full rounded-lg border border-line bg-white px-3 py-2 text-ink";
const primary = "inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50";

export default function Apply() {
  const [options, setOptions] = useState<Options>();
  const [form, setForm] = useState(blank);
  const [step, setStep] = useState(0);
  const [scenario, setScenario] = useState("standard");
  const [sample, setSample] = useState<Sample | null>(null);
  const [usedSamples, setUsedSamples] = useState<string[]>([]);
  const [keepAlive, setKeepAlive] = useState(false);
  const [consent, setConsent] = useState(false);
  const [openedAt, setOpenedAt] = useState(() => new Date().toISOString());
  const [receipt, setReceipt] = useState<Receipt | null>(() => {
    try { return JSON.parse(sessionStorage.getItem("ds317-receipt") ?? "null"); } catch { return null; }
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const id = receipt?.id;
  const token = receipt?.token;

  useEffect(() => {
    fetch("/api/demo/scenarios").then(response => {
      if (!response.ok) throw new Error("Không tải được cấu hình đăng ký.");
      return response.json();
    }).then(setOptions).catch((cause: Error) => setError(cause.message));
  }, []);
  useEffect(() => {
    if (!id || !token) return;
    let active = true;
    async function refresh() {
      try {
        const response = await fetch("/api/applications/" + id + "/status", {
          headers: { Authorization: "Bearer " + token },
        });
        if (!response.ok) throw new Error(response.status === 404 ? "Hồ sơ không còn trong phiên demo." : "Chưa tải được trạng thái.");
        const data = await response.json();
        if (active) {
          setReceipt({ id: id!, token: token!, status: data.status });
          setError("");
        }
      } catch (cause) {
        if (active) setError((cause as Error).message);
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 1500);
    return () => { active = false; window.clearInterval(timer); };
  }, [id, token]);

  function fillSample() {
    const collection = options?.samples[scenario] ?? [];
    const remaining = collection.filter(item => !usedSamples.includes(item.id));
    const pool = remaining.length ? remaining : collection.filter(item => item.id !== sample?.id);
    const picked = pool[Math.floor(Math.random() * pool.length)];
    if (!picked) return;
    const now = new Date();
    const residence = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - picked.months_here, 1));
    setForm({ name: picked.name, birth: picked.birth, email: picked.email,
      phone: "DEMO-" + picked.id.toUpperCase(), province: picked.province, address: "Đường Minh Họa",
      income: String(picked.income), residence: residence.toISOString().slice(0, 7),
      employment: picked.employment, housing: picked.housing, bank_months: picked.bank_months?.toString() ?? "" });
    setSample(picked);
    setUsedSamples(remaining.length ? [...usedSamples, picked.id] :
      [...usedSamples.filter(id => !collection.some(item => item.id === id)), picked.id]);
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (step < 2) { setStep(step + 1); return; }
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch("/api/applications", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, residence: form.residence + "-01", income: Number(form.income),
          bank_months: form.bank_months === "" ? null : Number(form.bank_months), scenario,
          sample_id: sample?.id, opened_at: openedAt, keep_alive: keepAlive, consent }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(typeof result.detail === "string" ? result.detail : "Một số trường chưa hợp lệ. Hãy kiểm tra lại đơn.");
      sessionStorage.setItem("ds317-receipt", JSON.stringify(result));
      setForm(blank);
      setReceipt(result);
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }

  return <div className="min-h-screen bg-page">
    <header className="bg-[#102A43] text-white">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-4">
        <span className="flex items-center gap-2 font-semibold"><ShieldCheck size={22} /> DS317 · Mở tài khoản mô phỏng</span>
        <a className="text-sm underline underline-offset-4" href="#queue" target="_blank" rel="noreferrer">Màn hình nhân viên</a>
      </div>
    </header>
    <main className="mx-auto max-w-5xl px-5 py-8 sm:py-12">
      <h1 className="text-3xl font-semibold text-ink">Đăng ký mở tài khoản</h1>
      <p className="mt-2 text-sm text-ink-2">Chỉ nhập thông tin mẫu hoặc thông tin tự tạo.</p>
      <div className="mt-6 rounded-2xl bg-surface p-5 ring-1 ring-line sm:p-8">
        {receipt ? <section>
          <p className="flex items-center gap-2 text-sm font-semibold text-brand"><Check size={18} /> Hồ sơ {receipt.id}</p>
          <h2 className="mt-3 text-2xl font-semibold" aria-live="polite">{statusLabels[receipt.status]}</h2>
          {receipt.status === "verify" && <p className="mt-2 text-ink-2">Nhân viên đã yêu cầu kiểm tra lại thông tin đăng ký.</p>}
          <button className={primary + " mt-6"} onClick={() => {
            sessionStorage.removeItem("ds317-receipt"); setReceipt(null); setStep(0);
            setSample(null); setConsent(false); setKeepAlive(false); setOpenedAt(new Date().toISOString()); setError("");
          }}>Tạo hồ sơ mới</button>
        </section> : options && <form onSubmit={submit}>
          {step === 0 && <div className="mb-5 flex flex-wrap items-end gap-3 border-b border-line pb-4">
            <label className="text-sm">Bối cảnh mô phỏng
              <select className={inputStyle} value={scenario} onChange={e => {
                setScenario(e.target.value);
                if (sample && form.phone === "DEMO-" + sample.id.toUpperCase()) setForm({ ...form, phone: "" });
                setSample(null);
              }}>
                {Object.entries(options.scenarios).map(([key, item]) => <option value={key} key={key}>{item.label}</option>)}
              </select>
            </label>
            <button type="button" className="rounded-lg border border-line px-3 py-2 text-sm" onClick={fillSample}>Sinh hồ sơ ngẫu nhiên</button>
          </div>}
          {sample && <p className="mb-4 text-sm text-ink-2" role="status">{sample.label}. Bối cảnh giả lập.</p>}
          <ol className="mb-6 flex flex-wrap gap-2 text-xs">
            {stages.map((title, index) => <li key={title} aria-current={step === index ? "step" : undefined}
              className={step === index ? "rounded bg-brand px-2 py-1 text-white" : "rounded bg-page px-2 py-1 text-ink-2"}>{index + 1}. {title}</li>)}
          </ol>
          <h2 className="sr-only">{stages[step]}</h2>
          {step < 2 && <div className="grid gap-4 sm:grid-cols-2">
            {steps[step].map(([key, label, type]) => <label className="text-sm font-medium" key={key}>{label}
              {type === "select" ? <select required className={inputStyle} value={form[key]}
                onChange={e => setForm({ ...form, [key]: e.target.value })}>
                <option value="">Chọn một mục</option>
                {Object.entries(key === "employment" ? options.employment : options.housing).map(([code, name]) =>
                  <option key={code} value={code}>{name}</option>)}
              </select> : <input className={inputStyle} required={key !== "bank_months"} type={type}
                min={type === "number" ? 0 : undefined} maxLength={key === "address" ? 240 : 120}
                value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })} />}
            </label>)}
          </div>}
          {step === 2 && <>
            <dl className="grid gap-3 rounded-xl bg-page p-4 text-sm sm:grid-cols-2">
              {steps.flat().map(([key, label]) => <div key={key} className="min-w-0"><dt className="text-ink-2">{label}</dt>
                <dd className="break-words font-medium">{key === "employment" ? options.employment[form[key]] :
                  key === "housing" ? options.housing[form[key]] : form[key] || "Chưa khai"}</dd>
              </div>)}
            </dl>
            <label className="mt-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={keepAlive}
              onChange={e => setKeepAlive(e.target.checked)} /> Giữ phiên đăng ký</label>
            <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" required checked={consent}
              onChange={e => setConsent(e.target.checked)} /> Tôi đồng ý gửi hồ sơ trong môi trường mô phỏng</label>
          </>}
          <div className="mt-6 flex flex-wrap gap-3">
            {step > 0 && <button type="button" className="rounded-lg border border-line px-4 py-2" disabled={busy}
              onClick={() => setStep(step - 1)}>Quay lại</button>}
            <button className={primary} disabled={busy}>{busy ? "Đang gửi…" : step === 2 ? "Gửi yêu cầu mở tài khoản" : "Tiếp tục"} <ArrowRight size={16} /></button>
          </div>
        </form>}
        {error && <p role="alert" className="mt-4 text-sm text-critical-ink">{error}</p>}
      </div>
    </main>
  </div>;
}
