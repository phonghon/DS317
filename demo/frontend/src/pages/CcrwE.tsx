// CCRW-E pilot (Chapter 5): U, CW and CCRW-E on V1 over 3 seeds, the D1–D3 rolling check and
// error slices. Numbers come straight from results/report/ccrw_e via /api/ccrw-e.
import { useEffect, useState } from "react";
import { api, type CcrwE } from "../api";
import { Card, Chart, INK, Loading, SERIES, Segmented, axisStyle, downloadCsv, ExportButton } from "../components/ui";
import { int, num, pct } from "../labels";

const ORDER = ["u", "cw", "ccrw_e"];

export default function CcrwESection() {
  const [data, setData] = useState<CcrwE | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [month, setMonth] = useState<"7" | "6">("7");
  useEffect(() => { api.ccrwE().then(setData).catch((e) => setError(e.message)); }, []);
  if (!data) return <div className="mt-6"><Loading error={error} /></div>;

  const pilot = ORDER.map((m) => data.pilot.find((p) => p.method === m && String(p.month) === month)!).filter(Boolean);
  const cfg = Object.fromEntries(data.config.map((c) => [c.method, c]));
  const sd = (v: number | null, d: number, f = num) => (v === null ? "" : ` ± ${f(v, d)}`);

  const groups = ["overall", "under_50", "50_or_older"];
  const sliceChart = (key: "recall" | "fpr") => ({
    grid: { left: 8, right: 16, top: 36, bottom: 8, containLabel: true },
    legend: { top: 0, left: 0, icon: "roundRect", itemWidth: 12, itemHeight: 12, textStyle: { color: INK.secondary } },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v: number) => pct(v, 2) },
    xAxis: { type: "category", data: groups.map((g) => data.slices[g]), ...axisStyle },
    yAxis: { type: "value", ...axisStyle, axisLabel: { ...axisStyle.axisLabel, formatter: (v: number) => pct(v, 0) } },
    series: ORDER.map((m, i) => ({
      name: data.methods[m], type: "bar", barWidth: 16, itemStyle: { color: SERIES[i], borderRadius: [3, 3, 0, 0] },
      data: groups.map((g) => data.error_slices.find((s) => s.method === m && s.group === g)?.[key] ?? null),
    })),
  });

  const overall = data.disagreements.find((d) => d.group === "overall");
  const exportPilot = () => downloadCsv(`ccrw_e_thang_${month}.csv`,
    ["phuong_phap", "q", "rho_0", "rho_1", "ap", "ap_sd", "recall", "fpr", "precision", "fpr_tu_50", "fpr_duoi_50", "ti_so_fpr_min_max", "so_seed"],
    pilot.map((p) => [data.methods[p.method], cfg[p.method]?.q, cfg[p.method]?.rho_0, cfg[p.method]?.rho_1, p.ap, p.ap_sd,
      p.recall_frozen_threshold, p.fpr_frozen_threshold, p.precision_frozen_threshold, p.older_fpr, p.younger_fpr, p.fpr_ratio_min_max, p.seeds]));

  return (
    <>
      <h2 className="mt-10 text-[20px] font-semibold text-ink">Thử nghiệm CCRW-E</h2>
      <p className="mt-1 max-w-4xl text-[13.5px] leading-relaxed text-ink-2">
        CCRW-E đánh trọng số mẫu huấn luyện theo mức giống các tháng gần nhất, có sàn trọng số ρ để không bỏ hẳn tháng cũ.
        Pilot chạy trên kịch bản V1 với LightGBM, 3 seed. Ngưỡng khóa ở tháng 6 với FPR ≤ 5% rồi áp cho tháng 7, như mô hình demo.
      </p>

      <Card className="mt-4" title="So sánh U, CW và CCRW-E"
        subtitle={<>Trung bình ± độ lệch chuẩn qua 3 seed · tháng {month}{month === "7" ? " (kiểm thử)" : " (xác thực)"}.</>}
        action={<div className="flex flex-wrap items-center gap-2">
          <Segmented value={month} onChange={setMonth} options={[{ value: "7", label: "Tháng 7" }, { value: "6", label: "Tháng 6" }]} />
          <ExportButton onClick={exportPilot} />
        </div>}>
        <div className="overflow-auto">
          <table className="w-full text-[13px] tabular">
            <thead className="text-left text-ink-2">
              <tr>{["Phương pháp", "Cấu hình", "AP", "Recall", "FPR", "Precision", "FPR ≥ 50 tuổi", "FPR < 50 tuổi", "Tỉ số FPR min/max"]
                .map((h, i) => <th key={h} className={`py-2 pr-4 font-medium ${i > 1 ? "text-right" : ""}`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {pilot.map((p) => {
                const c = cfg[p.method];
                const best = Math.max(...pilot.map((x) => x.ap)) === p.ap;
                return (
                  <tr key={p.method} className="border-t border-line">
                    <td className="py-2 pr-4 font-medium">{data.methods[p.method]}</td>
                    <td className="py-2 pr-4 text-ink-2">q = {num(c.q, 2)} · ρ = ({num(c.rho_0, 2)}; {num(c.rho_1, 2)})</td>
                    <td className={`py-2 pr-4 text-right ${best ? "font-semibold text-brand" : ""}`}>{num(p.ap, 4)}<span className="text-ink-3">{sd(p.ap_sd, 4)}</span></td>
                    <td className="py-2 pr-4 text-right">{pct(p.recall_frozen_threshold, 2)}</td>
                    <td className="py-2 pr-4 text-right">{pct(p.fpr_frozen_threshold, 2)}</td>
                    <td className="py-2 pr-4 text-right">{pct(p.precision_frozen_threshold, 2)}</td>
                    <td className="py-2 pr-4 text-right">{pct(p.older_fpr, 2)}</td>
                    <td className="py-2 pr-4 text-right">{pct(p.younger_fpr, 2)}</td>
                    <td className="py-2 pr-4 text-right">{num(p.fpr_ratio_min_max, 3)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[12.5px] leading-relaxed text-ink-2">
          U được huấn luyện lại trong quy trình pilot (seed 42 dừng ở vòng 193, mô hình demo dừng ở vòng 215),
          nên số của U lệch nhẹ so với mô hình demo trên trang Đánh giá mô hình. Tỉ số FPR min/max càng gần 1 thì hai nhóm tuổi càng được đối xử giống nhau.
        </p>
      </Card>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card title="Recall theo nhóm tuổi (tháng 7)" subtitle="Trung bình 3 seed. Nhóm từ 50 tuổi có recall cao hơn hẳn.">
          <Chart option={sliceChart("recall")} height={280} />
        </Card>
        <Card title="Cảnh báo nhầm theo nhóm tuổi (tháng 7)" subtitle="CCRW-E giảm FPR ở cả hai nhóm, nhưng nhóm trẻ giảm nhanh hơn nên chênh lệch tương đối còn lớn hơn.">
          <Chart option={sliceChart("fpr")} height={280} />
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[3fr_2fr]">
        <Card title="Kiểm tra cuốn chiếu D1–D3"
          subtitle="Mỗi cửa sổ huấn luyện trên các tháng đầu, khóa ngưỡng ở tháng kế, rồi chấm tháng sau đó như khi triển khai thật.">
          <table className="w-full text-[13px] tabular">
            <thead className="text-left text-ink-2">
              <tr>{["Cửa sổ", "Huấn luyện", "Khóa ngưỡng", "Chấm", "Trọng số", "AP", "Recall", "FPR"]
                .map((h, i) => <th key={h} className={`py-2 pr-3 font-medium ${i > 4 ? "text-right" : ""}`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {data.rolling_next_month.map((r) => {
                const w = data.windows[r.window];
                const over = r.fpr_frozen_threshold > 0.05;
                return (
                  <tr key={r.window + r.candidate} className="border-t border-line">
                    <td className="py-1.5 pr-3 font-medium">{r.window}</td>
                    <td className="py-1.5 pr-3">{w.train}</td><td className="py-1.5 pr-3">{w.threshold}</td><td className="py-1.5 pr-3">{w.next}</td>
                    <td className="py-1.5 pr-3 text-ink-2">{r.candidate === "cw" ? "CW" : "CCRW-E (k = 2)"}</td>
                    <td className="py-1.5 pr-3 text-right">{num(r.ap, 4)}</td>
                    <td className="py-1.5 pr-3 text-right">{pct(r.recall_frozen_threshold, 1)}</td>
                    <td className={`py-1.5 pr-3 text-right ${over ? "font-semibold text-[#c0392b]" : ""}`}>{pct(r.fpr_frozen_threshold, 2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-3 text-[12.5px] leading-relaxed text-ink-2">
            Ở D1 và D3, ngưỡng khóa ở tháng trước cho FPR vượt 5% ở tháng sau. Đây là lý do trang Vận hành
            đặt quy tắc giám sát FPR hằng tháng và hiệu chỉnh lại ngưỡng khi vượt mức.
          </p>
        </Card>
        <Card title="Hồ sơ chỉ một phương pháp cảnh báo" subtitle="Tháng 7, trung bình 3 seed, so CW với CCRW-E.">
          {overall && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
              <dt className="text-ink-2">Gian lận chỉ CW bắt được</dt><dd className="text-right font-semibold">{int(Math.round(overall.cw_only_fraud))}</dd>
              <dt className="text-ink-2">Gian lận chỉ CCRW-E bắt được</dt><dd className="text-right font-semibold">{int(Math.round(overall.ccrw_e_only_fraud))}</dd>
              <dt className="text-ink-2">Khách hợp lệ chỉ CW giữ nhầm</dt><dd className="text-right font-semibold">{int(Math.round(overall.cw_only_legit))}</dd>
              <dt className="text-ink-2">Khách hợp lệ chỉ CCRW-E giữ nhầm</dt><dd className="text-right font-semibold">{int(Math.round(overall.ccrw_e_only_legit))}</dd>
            </dl>
          )}
          <p className="mt-4 text-[12.5px] leading-relaxed text-ink-2">
            CCRW-E cảnh báo ít hơn: bớt được khách hợp lệ bị giữ nhầm nhưng cũng bỏ sót thêm gian lận,
            nên recall tháng 7 thấp hơn CW. Kết quả pilot chưa đủ để thay mô hình demo.
          </p>
        </Card>
      </div>
    </>
  );
}
