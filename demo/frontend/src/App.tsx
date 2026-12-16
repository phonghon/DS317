import { lazy, Suspense, useEffect, useState } from "react";
import {
  ChartNoAxesCombined, Gauge, Grid3x3, Inbox, LayoutDashboard, Menu, Scale, ShieldCheck,
  SlidersHorizontal, TrendingUp, UserPlus, X,
} from "lucide-react";
import { api, type Experiments, type Overview } from "./api";
import { Loading, PageHeader } from "./components/ui";
import OverviewPage from "./pages/Overview";

const ApplyPage = lazy(() => import("./pages/Apply"));
const DataPage = lazy(() => import("./pages/DataDashboard"));
const EvaluationPage = lazy(() => import("./pages/Evaluation"));
const ExperimentsPage = lazy(() => import("./pages/Experiments"));
const OperationsPage = lazy(() => import("./pages/Operations"));
const ScorePage = lazy(() => import("./pages/Score"));
const QueuePage = lazy(() => import("./review/QueuePage"));
const ThresholdPage = lazy(() => import("./review/ThresholdPage"));

const SECTIONS = [
  { title: "Nghiệp vụ ngân hàng", items: [
    { id: "apply", label: "Mở tài khoản (khách)", icon: UserPlus },
    { id: "queue", label: "Hàng đợi rà soát", icon: Inbox },
    { id: "score", label: "Chấm điểm hồ sơ", icon: Gauge },
    { id: "threshold", label: "Ngưỡng cảnh báo", icon: SlidersHorizontal },
  ] },
  { title: "Dữ liệu và mô hình", items: [
    { id: "overview", label: "Tổng quan đồ án", icon: LayoutDashboard },
    { id: "data", label: "Dashboard dữ liệu", icon: ChartNoAxesCombined },
    { id: "evaluation", label: "Đánh giá mô hình", icon: TrendingUp },
    { id: "experiments", label: "Kịch bản × phương pháp", icon: Grid3x3 },
    { id: "operations", label: "Vận hành & công bằng", icon: Scale },
  ] },
] as const;
type PageId = (typeof SECTIONS)[number]["items"][number]["id"];
const ITEMS: readonly { id: PageId; label: string }[] = SECTIONS.flatMap((s) => [...s.items]);

const current = (): PageId => {
  const id = window.location.hash.slice(1);
  return (ITEMS.some((p) => p.id === id) ? id : "overview") as PageId;
};

export default function App() {
  const [page, setPage] = useState<PageId>(current);
  const [compact, setCompact] = useState(false);
  const [open, setOpen] = useState(false);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [experiments, setExperiments] = useState<Experiments | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onHash = () => { setPage(current()); setOpen(false); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", onHash);
    api.overview().then(setOverview).catch((e) => setError(e.message));
    api.experiments().then(setExperiments).catch((e) => setError(e.message));
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // The applicant sees the bank's public form, not the staff workspace.
  if (page === "apply") return <Suspense fallback={<Loading />}><ApplyPage /></Suspense>;

  const title = ITEMS.find((p) => p.id === page)!.label;
  return (
    <div className={["shell", compact && "compact", open && "open"].filter(Boolean).join(" ")}>
      <button className="shell-scrim" aria-label="Đóng menu" tabIndex={-1} onClick={() => setOpen(false)} />
      <aside id="shell-nav" className="shell-side">
        <a className="shell-brand" href="#overview">
          <ShieldCheck size={24} />
          <span>Kiểm soát gian lận<small>Nhóm 7 · DS317.R11</small></span>
        </a>
        <nav aria-label="Các trang">
          {SECTIONS.map((group) => (
            <section key={group.title}>
              <h2>{group.title}</h2>
              {group.items.map(({ id, label, icon: Icon }) => (
                <a key={id} href={`#${id}`} title={label} aria-current={page === id ? "page" : undefined}>
                  <Icon size={18} /><span>{label}</span>
                </a>
              ))}
            </section>
          ))}
        </nav>
        <p className="note">Dữ liệu: Bank Account Fraud (Feedzai, NeurIPS 2022) – Base, 1 triệu hồ sơ mở tài khoản.</p>
      </aside>
      <div className="min-w-0">
        <header className="shell-top">
          <button className="desktop-toggle" aria-label="Thu gọn thanh điều hướng" aria-expanded={!compact}
            aria-controls="shell-nav" onClick={() => setCompact(!compact)}><Menu size={20} /></button>
          <button className="mobile-toggle" aria-label={open ? "Đóng điều hướng" : "Mở điều hướng"}
            aria-expanded={open} aria-controls="shell-nav" onClick={() => setOpen(!open)}>
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
          <span>{title}</span>
          <small>Môi trường mô phỏng · không dùng dữ liệu khách hàng thật</small>
        </header>
        <main className="shell-main" key={page}>
          <Suspense fallback={<Loading />}>
            {page === "overview" && <OverviewPage overview={overview} experiments={experiments} error={error} />}
            {page === "data" && <DataPage />}
            {page === "evaluation" && <EvaluationPage overview={overview} error={error} />}
            {page === "score" && <ScorePage overview={overview} />}
            {page === "experiments" && <ExperimentsPage data={experiments} error={error} />}
            {page === "operations" && <OperationsPage overview={overview} experiments={experiments} error={error} />}
            {page === "queue" && (
              <>
                <PageHeader eyebrow="Ca làm việc hôm nay" title="Hồ sơ cần rà soát">
                  Mô hình LightGBM chấm điểm mọi hồ sơ ngay khi nộp và giữ lại những hồ sơ vượt ngưỡng. Hồ sơ khách gửi từ trang
                  <a className="mx-1 font-medium text-brand underline-offset-2 hover:underline" href="#apply" target="_blank" rel="noreferrer">Mở tài khoản</a>
                  cũng vào đây nếu bị giữ lại. Mỗi hồ sơ bị giữ cần nhân viên duyệt, yêu cầu xác minh thêm hoặc từ chối.
                </PageHeader>
                <QueuePage />
              </>
            )}
            {page === "threshold" && (
              <>
                <PageHeader eyebrow="Cấu hình" title="Ngưỡng cảnh báo">
                  Ngưỡng quyết định hồ sơ nào bị giữ lại để rà soát. Ngưỡng mặc định được chọn trên tháng 6 sao cho tỉ lệ giữ nhầm
                  khách thật không quá 5%.
                </PageHeader>
                <ThresholdPage />
              </>
            )}
          </Suspense>
        </main>
      </div>
    </div>
  );
}
