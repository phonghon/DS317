export type MonthSummary = {
  n: number; fraud: number; alerts: number; caught: number; missed: number;
  false_alerts: number; fpr_older: number; fpr_younger: number;
};
export type SplitMetrics = {
  ap: number; roc_auc: number; recall_at_fpr5_curve: number; recall_frozen_threshold: number;
  fpr_frozen_threshold: number; precision_frozen_threshold: number; alert_rate_frozen_threshold: number;
};
export type Overview = {
  model: string; seed: number; fit_seconds: number; threshold: number; max_fpr: number;
  older_age: number;
  split: Record<"train" | "validation" | "test", { months: number[]; n: number; fraud: number }>;
  metrics: Record<"validation" | "test", SplitMetrics>;
  months: Record<"6" | "7", MonthSummary>;
  pr_curve_test: { recall: number; precision: number }[];
  roc_curve_test: { fpr: number; tpr: number }[];
  score_histogram_test: { edges: number[]; legit: number[]; fraud: number[] };
  importance: { feature: string; gain: number }[];
  report_check: {
    source: string; max_abs_diff: number;
    splits: Record<"validation" | "test", Record<string, { demo: number; report: number }>>;
  };
};
export type Field =
  | { name: string; type: "categorical"; options: string[]; default: string }
  | { name: string; type: "integer" | "number"; min: number; max: number; default: number; missing_code: boolean };
export type Driver = { feature: string; value: string | null; contribution: number };
export type Prediction = {
  probability: number; alert: boolean; risk_ratio: number; base_logit: number; drivers: Driver[];
};
export type Sample = Record<string, string | number | boolean> & {
  application_id: string; fraud_bool: number; model_alert: boolean;
};
export type ExperimentRow = {
  version: string; suite: string; method: string; split: "validation" | "test"; seed: number;
  month: number; candidate: number; ap: number; roc_auc: number; recall_at_fpr5_curve: number;
  recall_frozen_threshold: number; fpr_frozen_threshold: number; precision_frozen_threshold: number;
  alert_rate_frozen_threshold: number; older_fpr: number; younger_fpr: number;
  older_tpr: number; younger_tpr: number; fpr_gap_older_minus_younger: number; fpr_ratio_min_max: number;
};
export type Scenario = { missing: string; imbalance: string; ratio: number | null };
export type Experiments = {
  versions: string[]; expected_versions: string[]; rows: ExperimentRow[];
  scenarios: Record<string, Scenario>; pairs: { a: string; b: string; question: string }[];
  suites: Record<string, string>;
};
export type CsvResult = {
  threshold: number;
  summary: { n: number; alerts: number; fraud?: number; caught?: number; false_alerts?: number };
  rows: (Prediction & { id: string; label: number | null })[];
};

type WithSd<K extends string> = { [P in K]: number } & { [P in `${K}_sd`]: number | null };
export type CcrwPilot = { method: string; month: 6 | 7; seeds: number } & WithSd<
  "ap" | "roc_auc" | "recall_frozen_threshold" | "fpr_frozen_threshold" | "precision_frozen_threshold" |
  "older_fpr" | "younger_fpr" | "fpr_ratio_min_max">;
export type CcrwSlice = { method: string; group: string; rows: number; positive: number; negative: number; seeds: number }
  & WithSd<"recall" | "fpr" | "precision">;
export type RollingRow = { window: string; candidate: string; ap: number; recall_frozen_threshold: number;
  fpr_frozen_threshold: number; fpr_gap_older_minus_younger: number };
export type CcrwE = {
  methods: Record<string, string>; slices: Record<string, string>;
  config: { method: string; q: number; rho_0: number; rho_1: number; min_ess_fraction: number }[];
  pilot: CcrwPilot[]; error_slices: CcrwSlice[];
  disagreements: { group: string; cw_only_fraud: number; ccrw_e_only_fraud: number; cw_only_legit: number; ccrw_e_only_legit: number }[];
  rolling_validation: { candidate: string; D1: number; D2: number; D3: number; mean_ap: number; delta_vs_cw: number }[];
  rolling_next_month: RollingRow[];
  windows: Record<string, { train: string; threshold: string; next: string }>;
};
export type MonitorCheck = { name: string; value: number; limit: number; status: "ok" | "warn"; unit: "pct" | "pp" | "rel" | "x"; note: string };
export type Monitoring = {
  checks: MonitorCheck[]; max_fpr: number; train_fraud_rate: number;
  monthly: { month: number; rows: number; fraud: number; legit: number; fraud_share: number }[];
  months: Record<"6" | "7", MonthSummary>; rolling: RollingRow[]; rolling_over_limit: string[];
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, init);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    // FastAPI validation errors come as a list of {loc, msg}; show one readable line instead.
    const detail = Array.isArray(body.detail) ? "Một số trường chưa hợp lệ, hãy kiểm tra lại." : body.detail;
    throw new Error(detail ?? `Lỗi ${response.status}`);
  }
  return body as T;
}

export const api = {
  overview: () => request<Overview>("/overview"),
  schema: () => request<{ fields: Field[] }>("/schema"),
  samples: () => request<{ rows: Sample[] }>("/samples"),
  experiments: () => request<Experiments>("/experiments"),
  ccrwE: () => request<CcrwE>("/ccrw-e"),
  monitoring: () => request<Monitoring>("/monitoring"),
  predict: (records: Record<string, unknown>[]) =>
    request<{ threshold: number; results: Prediction[] }>("/predict", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ records }),
    }),
  predictCsv: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<CsvResult>("/predict-csv", { method: "POST", body: form });
  },
};

// ---------------------------------------------------------------- review app
export type Level = "critical" | "high" | "review";
export type Action = "approve" | "verify" | "reject";
export type DecisionRecord = { action: Action; note: string; at: string };
export type CaseSummary = {
  id: string; submitted_at: string; probability: number; risk_ratio: number; level: Level;
  age: number; source: string; device_os: string; payment_type: string; reasons: string[];
  decision: DecisionRecord | null;
  web: boolean;
};
export type CaseDetail = CaseSummary & {
  drivers: Driver[]; record: Record<string, string | number | null>; label: number | null;
  origins?: Record<string, string>; registration?: Record<string, string>; base_id?: string;
};
export type Queue = {
  threshold: number; default_threshold: number;
  day: { n: number; web: number; flagged: number; decided: number; pending: number; by_action: Record<Action, number> };
  cases: CaseSummary[];
};
export type CurvePoint = { threshold: number; alert_rate: number; recall: number; fpr: number; precision: number };
export type ThresholdCurve = {
  default_threshold: number; max_fpr: number; daily_applications: number; curve: CurvePoint[];
};

const json = (body: unknown): RequestInit => ({
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

export const review = {
  queue: (threshold?: number) => request<Queue>(`/review/queue${threshold ? `?threshold=${threshold}` : ""}`),
  case: (id: string, threshold?: number) =>
    request<CaseDetail>(`/review/case/${id}${threshold ? `?threshold=${threshold}` : ""}`),
  decide: (id: string, action: Action | null, note = "") =>
    request<{ ok: boolean; decision: DecisionRecord | null }>(`/review/case/${id}/decision`, json({ action, note })),
  reset: () => request<{ ok: boolean }>("/review/reset", { method: "POST" }),
  curve: () => request<ThresholdCurve>("/review/threshold-curve"),
};

export type ApplicationForm = {
  profile: "typical" | "unusual"; name: string; birth: string; email: string; phone: string; address: string;
  residence: string; bank_months: number | null; employment: string; housing: string; income_band: number;
  keep_alive: boolean; opened_at: string; consent: boolean;
};
export type ApplicationOptions = {
  note: string; employment: Record<string, string>; housing: Record<string, string>; income_bands: string[];
};
export type ApplicationStatus = { id: string; status: "pending" | Action; decided_by: "auto" | "analyst" };

export const applications = {
  options: () => request<ApplicationOptions>("/applications/options"),
  submit: (form: ApplicationForm) => request<{ id: string; token: string }>("/applications", json(form)),
  status: (id: string, token: string) =>
    request<ApplicationStatus>(`/applications/${id}/status`, { headers: { Authorization: `Bearer ${token}` } }),
};
