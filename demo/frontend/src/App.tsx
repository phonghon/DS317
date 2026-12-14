import { lazy, Suspense, useEffect, useState } from "react";
import { Activity, ChartNoAxesCombined, FileDown, Gauge, Grid3x3, History, Inbox, LayoutDashboard, Menu, ScanSearch, X, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { api, type Experiments, type Overview } from "./api";
import Apply from "./pages/Apply";
import BankDashboard from "./pages/BankDashboard";
import QueuePage from "./review/QueuePage";
import { Loading, PageHeader } from "./components/ui";

const ExperimentsPage = lazy(() => import("./pages/Experiments"));
const OperationsPage = lazy(() => import("./pages/Operations"));
const ScorePage = lazy(() => import("./pages/Score"));
const ThresholdPage = lazy(() => import("./review/ThresholdPage"));
const analytics = () => import("./pages/Analytics");
const EdaPage = lazy(() => analytics().then(module => ({ default: module.EdaPage })));
const EvaluationPage = lazy(() => analytics().then(module => ({ default: module.EvaluationPage })));
const ExperimentTables = lazy(() => analytics().then(module => ({ default: module.ExperimentTables })));
const HistoryPage = lazy(() => analytics().then(module => ({ default: module.HistoryPage })));
const MonitoringDetails = lazy(() => analytics().then(module => ({ default: module.MonitoringDetails })));
const ReportsPage = lazy(() => analytics().then(module => ({ default: module.ReportsPage })));

const sections = [
  { title: "Hồ sơ", items: [
    { id: "overview", label: "Tổng quan hệ thống", icon: LayoutDashboard },

    { id: "apply", label: "Mở tài khoản", icon: ShieldCheck },
    { id: "queue", label: "Hàng đợi rà soát", icon: Inbox },
    { id: "history", label: "Lịch sử xử lý", icon: History },
  ] },
  { title: "Dữ liệu và mô hình", items: [
    { id: "data", label: "Phân tích dữ liệu", icon: ChartNoAxesCombined },
    { id: "experiments", label: "Kết quả thực nghiệm", icon: Grid3x3 },
    { id: "evaluation", label: "Đánh giá mô hình", icon: Activity },
    { id: "explain", label: "Giải thích dự đoán", icon: ScanSearch },
  ] },
  { title: "Quản lý rủi ro", items: [
    { id: "threshold", label: "Mô phỏng ngưỡng", icon: SlidersHorizontal },
    { id: "operations", label: "Giám sát và công bằng", icon: ShieldCheck },
  ] },
  { title: "Công cụ", items: [
    { id: "score", label: "Chấm điểm kỹ thuật và CSV", icon: Gauge },
    { id: "reports", label: "Báo cáo và xuất dữ liệu", icon: FileDown },
  ] },
];
const items = sections.flatMap(group => group.items);
function current() {
  return items.find(item => location.hash === "#" + item.id) ?? items[0];
}

export default function App() {
  const [page, setPage] = useState(current);
  const [collapsed, setCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [experiments, setExperiments] = useState<Experiments | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const onHash = () => { setPage(current()); setMenuOpen(false); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", onHash);

    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    if (!overview && ["score", "evaluation", "explain", "operations"].includes(page.id)) {
      api.overview().then(setOverview).catch(e => setError(e.message));
    }
  }, [page.id, overview]);
  useEffect(() => {
    if (!experiments && ["experiments", "operations", "reports"].includes(page.id)) {
      api.experiments().then(setExperiments).catch(e => setError(e.message));
    }
  }, [page.id, experiments]);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        document.getElementById("workspace-menu")?.focus();
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menuOpen]);
  if (page.id === "apply") return <Apply />;
  return <div className={["workspace", collapsed && "nav-compact", menuOpen && "menu-open"].filter(Boolean).join(" ")}>
    <a href="#workspace-main" className="workspace-skip" onClick={event => {
      event.preventDefault();
      document.getElementById("workspace-main")?.focus();
    }}>Đến nội dung chính</a>
    {menuOpen && <button className="workspace-scrim print-hide" aria-label="Đóng menu" tabIndex={-1} onClick={() => setMenuOpen(false)} />}
    <aside id="workspace-nav" className="workspace-sidebar print-hide">
      <a className="workspace-brand" href="#overview"><ShieldCheck size={24}/><span>Kiểm soát gian lận<small>DS317.R11 · Nhóm 7</small></span></a>
      <nav aria-label="Các phân hệ">{sections.map(group => <section key={group.title}>
        <h2>{group.title}</h2>{group.items.map(({ id, label, icon: Icon }) =>
          <a key={id} href={"#" + id} onClick={() => setMenuOpen(false)} title={label} aria-label={label} aria-current={page.id === id ? "page" : undefined}><Icon size={18}/><span>{label}</span></a>)}
      </section>)}</nav>
    </aside>
    <div className="workspace-body">
      <header className="workspace-top print-hide">
        <button className="workspace-desktop-menu" aria-label="Thu gọn hoặc mở thanh điều hướng" aria-expanded={!collapsed}
          aria-controls="workspace-nav" onClick={() => setCollapsed(!collapsed)}><Menu size={20} /></button>
        <button id="workspace-menu" className="workspace-mobile-menu" aria-label={menuOpen ? "Đóng điều hướng" : "Mở điều hướng"}
          aria-expanded={menuOpen} aria-controls="workspace-nav" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={20} /> : <Menu size={20} />}</button>
        <span>DS317</span><small>Môi trường mô phỏng</small>
      </header>
      <main id="workspace-main" tabIndex={-1} className="workspace-main" key={page.id}>
        <Suspense fallback={<Loading />}>
        {page.id === "overview" && <BankDashboard />}
        {page.id === "data" && <EdaPage />}
        {page.id === "score" && <ScorePage overview={overview} />}
        {page.id === "queue" && <><PageHeader title="Hàng đợi rà soát" /><QueuePage /></>}
        {page.id === "history" && <HistoryPage />}
        {page.id === "experiments" && <><ExperimentsPage data={experiments} error={error}/><ExperimentTables data={experiments}/></>}
        {page.id === "evaluation" && <EvaluationPage overview={overview}/>}
        {page.id === "explain" && <EvaluationPage overview={overview} explain />}
        {page.id === "threshold" && <><PageHeader title="Mô phỏng ngưỡng cảnh báo">Dữ liệu xác thực tháng 6.</PageHeader><ThresholdPage /></>}
        {page.id === "operations" && <><OperationsPage overview={overview} experiments={experiments} error={error}/><MonitoringDetails /></>}
        {page.id === "reports" && <ReportsPage data={experiments}/>}
        </Suspense>
      </main>
    </div>
  </div>;
}
