# Sản phẩm bàn giao, nguồn số liệu và hướng dẫn thực thi DS317

Tài liệu ghi bảng sản phẩm đã thực hiện theo minh chứng hiện có và truy xuất các bảng, hình trong [báo cáo cuối](report/DS317_Final_Report.pdf). Bảng kế hoạch gốc trong [docs/proposal/](proposal/) được giữ nguyên.

## 1. Bảng sản phẩm bàn giao đã thực hiện

| Sản phẩm | Phạm vi & nội dung có minh chứng | Điểm vào / vị trí tệp |
| --- | --- | --- |
| **EDA và chất lượng dữ liệu** | Phân tích 1.000.000 hồ sơ `Base.csv` (T0–T7): kiểm kê, từ điển 32 cột, đánh giá 6 chiều CLDL, kiểm tra trùng lặp trên `Base.csv` (3 phép kiểm đều `0`), `1.715.706` ô thiếu theo quy ước BAF, `206` ô ngoài 2 miền kiểm tra, bảng trước–sau điền trung vị và 6 biểu đồ EDA Chương 3. | [01_BAF_EDA.ipynb](../notebooks/eda/01_BAF_EDA.ipynb), `scripts/baf_eda.py`, `scripts/baf_eda_plots.py`, `results/eda/`, `results/report/eda/` |
| **Thực nghiệm V1–V6** | Sáu thành viên phụ trách riêng từng phiên bản theo cùng giao thức (**V1** – Hoàng Phong, **V2** – Nguyễn An, **V3** – Doanh Lê, **V4** – Tuấn Anh, **V5** – Ngô Trường, **V6** – Hoàng Khang), bàn giao sáu tệp `Vn_bi_metrics.csv`. Nhóm tổng hợp thành bảng **792 dòng** (`6 phiên bản × 22 cấu hình × 3 seed × 2 tháng`), kiểm tra khóa duy nhất, seed `{42, 317, 2026}`, `T6 = validation`, `T7 = test`, mã băm dữ liệu, phân vùng, giao thức và cấu hình T7 khóa từ T6. | `demo/data/bi_metrics/V1..V6_bi_metrics.csv`, [19_compare_versions.ipynb](../notebooks/data_versions/19_compare_versions.ipynb), `results/report/data_versions/` |
| **Làm giàu đặc trưng (Raw–Enriched)** | Bảng riêng với V1–V6. Bổ sung 22 đặc trưng (10 cụm K-means/GMM, 3 ngoại lai IQR/IF/LOF, 9 hồi quy OOF) vào 51 cột Raw. Đánh giá hồi quy logistic và LightGBM trên 5 bộ đặc trưng ở T6 và T7 với seed `317`. | [01_enrichment.ipynb](../notebooks/experiments/01_enrichment.ipynb), `scripts/enrichment/`, `results/report/enrichment_reconstruction/` |
| **CCRW-E và phân tích lỗi** | So sánh `U`, `CW` và `CCRW-E` trên V1 (giữ cả kết quả bất lợi), khảo sát độ nhạy D1–D3, ma trận nhầm lẫn và bất đồng cảnh báo tại ngưỡng khóa T6 của từng phương pháp, hai hồ sơ T7 gần ngưỡng (seed 42), so sánh cùng ngân sách 4.842 lượt rà soát và Gain theo thuộc tính. | [02_ccrw_e.ipynb](../notebooks/experiments/02_ccrw_e.ipynb), `scripts/baf_ccrw_e.py`, `scripts/evaluate_ccrw_e.py`, `scripts/tune_ccrw_e.py`, `scripts/ccrw_e/export_feature_gain.py`, `results/report/ccrw_e/` |
| **Web demo** | Ứng dụng FastAPI + React/ECharts do Vũ Thiên An phụ trách tích hợp: **chấm điểm hồ sơ** (đơn lẻ, CSV, form mở tài khoản mô phỏng, SHAP), **hàng đợi rà soát** (3 mức ưu tiên, quyết định duyệt/xác minh/từ chối, thanh chọn ngưỡng cảnh báo), và **dashboard** (5 trang BI đọc `demo/data/bi_metrics/`, `demo/data/dashboard.json`, `results/report/ccrw_e/` cùng 5 quy tắc giám sát T7). Mô hình phục vụ: `V1 / lgbm_none / seed 42`. | `demo/backend/`, `demo/frontend/`, `demo/data/`, `demo/tests/`, [demo/README.md](../demo/README.md) |
| **Báo cáo và mã nguồn** | Báo cáo cuối PDF, slide thuyết trình PDF, thuyết minh và phụ lục Word, README, `requirements.txt`, `THIRD_PARTY_NOTICES.md`, mã nguồn `src/`, `supplement/`, `scripts/`, `notebooks/`. | [docs/report/](report/), [docs/slides/](slides/), [docs/proposal/](proposal/), [README.md](../README.md), [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) |

## 2. Kế hoạch và hướng phát triển (ngoài bảng đã thực hiện)

- Đánh giá CCRW-E trên **BAF Variant I–V** của Feedzai (khác với sáu phiên bản **V1–V6** trên `Base.csv`).
- Đối chứng cơ chế **REC / PERM** và phân tích đóng góp từng hồ sơ cho CCRW-E.
- Xác định kích thước hiệu ứng tối thiểu (**MDE**) và ước lượng khoảng tin cậy bootstrap cho chênh lệch AP.
- Kiểm tra trùng lặp hồ sơ **giữa các Variant** (phần kiểm tra trùng trên `Base.csv` nằm trong mục EDA).
- Sản phẩm riêng `Prediction_Run`.

## 3. Phân công và luồng tổng hợp V1–V6

| Phiên bản | Thành viên phụ trách | Tệp bàn giao | Số dòng |
| --- | --- | --- | ---: |
| V1 | Hoàng Phong (Đinh Hoàng Phong) | `demo/data/bi_metrics/V1_bi_metrics.csv` | 132 |
| V2 | Nguyễn An | `demo/data/bi_metrics/V2_bi_metrics.csv` | 132 |
| V3 | Doanh Lê (Lê Nguyễn Hồng Doanh) | `demo/data/bi_metrics/V3_bi_metrics.csv` | 132 |
| V4 | Tuấn Anh (Phan Tuấn Anh) | `demo/data/bi_metrics/V4_bi_metrics.csv` | 132 |
| V5 | Ngô Trường | `demo/data/bi_metrics/V5_bi_metrics.csv` | 132 |
| V6 | Hoàng Khang (Nguyễn Cao Hoàng Khang) | `demo/data/bi_metrics/V6_bi_metrics.csv` | 132 |

Mỗi thành viên chuẩn bị và chạy phiên bản được giao theo cùng giao thức, sau đó nhóm sao chép sáu tệp vào `results/data_versions_team/full/bi_inbox/` và chạy [19_compare_versions.ipynb](../notebooks/data_versions/19_compare_versions.ipynb) để kiểm tra và tổng hợp thành bảng 792 dòng.

### Hai cách diễn giải AP tháng 7 (trung bình ba seed)

- **Cao nhất trong toàn bộ bảng V1–V6 (132 cấu hình):** `V2 / xgboost / xgb_focal` đạt **0,218409 ± 0,001316** (AP T6: 0,180195), tiếp theo là `V1 / xgboost / xgb_weighted` đạt **0,217904 ± 0,000447** (AP T6: 0,180335).
- **Cao nhất trong nhóm sáu cấu hình đứng đầu T6:** `V2 / xgboost / xgb_none` đạt **0,217877 ± 0,000977** (AP T6: 0,180926, đứng thứ ba trên T6 sau `V3 / lgbm_none` 0,181546 và `V1 / lgbm_none` 0,181468).

## 4. Đóng góp từ gói bàn giao nhóm

| Thành viên | Nội dung bàn giao | Vị trí tích hợp trong repo |
| --- | --- | --- |
| Nguyễn Cao Hoàng Khang | Kiểm kê, từ điển dữ liệu và đánh giá độ đầy đủ | `notebooks/eda/01_BAF_EDA.ipynb`, `scripts/baf_eda.py` |
| Nguyễn An | Phân bố nhãn, giá trị thiếu, bản ghi trùng và độ bao phủ theo thời gian | `notebooks/eda/01_BAF_EDA.ipynb`, `scripts/baf_eda.py` |
| Vũ Thiên An | Tính nhất quán, so sánh biến thể BAF và biến động theo tháng | `notebooks/eda/01_BAF_EDA.ipynb`, `scripts/baf_eda.py`, `demo/` |
| Lê Nguyễn Hồng Doanh | Phân bố gian lận theo tháng × tuổi và kiểm tra tính hợp lệ | `notebooks/eda/01_BAF_EDA.ipynb`, `scripts/baf_eda.py` |
| Phan Tuấn Anh | Rà soát tính duy nhất và tài liệu độ đo | `notebooks/eda/01_BAF_EDA.ipynb` |
| Ngô Trường | Đối chiếu tính chính xác (`data-quality.tar` có notebook 0 byte) | `notebooks/eda/01_BAF_EDA.ipynb` |
| Đinh Hoàng Phong | Tổng hợp chất lượng dữ liệu, tài liệu phương pháp và runner thực nghiệm | `notebooks/eda/01_BAF_EDA.ipynb`, `scripts/`, `notebooks/experiments/` |

Gói bàn giao `drive-download-20261223T073521Z-1-001.zip` có SHA-256 `9390419f342ff2d059457679d31685ae9b92f2c0900e981e8c8eead3606e3224`. Ghi nhận nguồn và giấy phép bên thứ ba nằm ở [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).

## 5. Ánh xạ bảng và hình trong báo cáo cuối

| Phần báo cáo | Mã nguồn / điểm vào | Đầu ra chính thức |
| --- | --- | --- |
| Bảng 3.1–3.6, Hình 3.1–3.6, Bảng 5.1 | `01_BAF_EDA.ipynb`, `scripts/baf_eda.py`, `scripts/baf_eda_plots.py` | `results/eda/`, `results/report/eda/` |
| Bảng 3.7–3.8, Bảng 5.2, Hình 5.1 | `01_enrichment.ipynb`, `scripts/enrichment/` | `results/report/enrichment_reconstruction/` |
| Bảng 3.9–3.10, Bảng 4.1, Bảng 5.3–5.6, Hình 5.2 | `demo/data/bi_metrics/`, `19_compare_versions.ipynb`, `scripts/baf_variants.py` | `results/report/data_versions/` |
| Bảng 4.2, Bảng 5.7–5.14, Hình 5.3–5.4 | `02_ccrw_e.ipynb`, `scripts/baf_ccrw_e.py`, `scripts/evaluate_ccrw_e.py`, `scripts/tune_ccrw_e.py`, `scripts/ccrw_e/export_feature_gain.py` | `results/report/ccrw_e/` |
| Bảng 6.1–6.5, Hình 6.1–6.8 | `demo/backend/`, `demo/frontend/`, `demo/tests/` | `demo/backend/artifacts/`, `demo/data/` |

Bảng số liệu chính thức dùng để trích dẫn nằm trong [results/report/](../results/report/). Notebook có output để minh họa quy trình thực thi. Chỉ số Raw–Enriched và CCRW-E trong output phụ thuộc cấu hình số học của môi trường.

Manifest truy xuất nguồn và mã băm SHA-256: [SOURCE_MANIFEST.json](../results/report/SOURCE_MANIFEST.json).

## 6. Thứ tự sử dụng và tệp loại trừ

1. **EDA:** mở [01_BAF_EDA.ipynb](../notebooks/eda/01_BAF_EDA.ipynb) (đã chạy `11/11` ô, nhúng 6 biểu đồ Chương 3).
2. **Làm giàu đặc trưng:** mở [01_enrichment.ipynb](../notebooks/experiments/01_enrichment.ipynb) (đã chạy `4/4` ô, nhúng biểu đồ K-means T7).
3. **Tổng hợp V1–V6:** đặt sáu CSV bàn giao vào `results/data_versions_team/full/bi_inbox/` rồi mở [19_compare_versions.ipynb](../notebooks/data_versions/19_compare_versions.ipynb) (đã chạy và lưu output).
4. **CCRW-E trên V1:** mở [02_ccrw_e.ipynb](../notebooks/experiments/02_ccrw_e.ipynb) (đã chạy `5/5` ô, nhúng biểu đồ lỗi và Gain).
5. **Web demo:** làm theo [demo/README.md](../demo/README.md) để huấn luyện, build giao diện, khởi chạy server và chạy kiểm thử.

Tất cả notebook tự dò gốc repo bằng `Path.cwd()` nên mở được từ gốc `BAF_project/` lẫn thư mục con mà không sửa đường dẫn. Dữ liệu raw (`data/raw/Base.csv`), cache, mảng trung gian `.npz`/`.npy`, checkpoint, log (`results/repro_runs/`, `results/ccrw_e/`, `results/data_versions_team/`), `demo/backend/artifacts/`, `node_modules/` và `__pycache__/` được loại trừ qua `.gitignore`.
