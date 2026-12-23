# Số liệu báo cáo DS317

[PDF báo cáo cuối](../../docs/report/DS317_Final_Report.pdf).

## Kết quả chính trên BAF Base

| Nội dung | Tệp |
|---|---|
| Phân bố lớp theo tháng | [CSV](eda/class_by_month.csv) |
| Giá trị thiếu theo biến sau áp dụng quy ước BAF | [CSV](eda/missing_by_feature.csv) |
| Tổng quan dữ liệu và biểu đồ giá trị thiếu | [PNG](eda/base_overview.png) |
| Tình trạng bàn giao V1–V6 | [CSV](data_versions/coverage.csv) |
| Số hồ sơ trong từng phân vùng đã kiểm chứng | [CSV](data_versions/partition_counts.csv) |
| Số hồ sơ đích sau tăng cường của V1–V6 | [CSV](data_versions/train_sampling_targets.csv) |
| Số liệu cho BI theo từng seed | [CSV](data_versions/bi_metrics.csv) |
| Trung bình và độ lệch chuẩn qua ba seed | [CSV](data_versions/metrics_summary.csv) |
| AP tháng 6 và tháng 7 của các cấu hình đứng đầu xác thực | [CSV](data_versions/validation_leaders.csv) · [PNG](data_versions/validation_leaders.png) |

BAF Base có 1.000.000 hồ sơ, trong đó 11.029 hồ sơ gian lận (1,1029%). Tỷ lệ gian lận là 1,3405% ở tháng 6 và 1,4746% ở tháng 7. Theo quy ước làm sạch dùng trong mã, hai biến có tỷ lệ thiếu cao nhất là `intended_balcon_amount` (74,2523%) và `prev_address_months_count` (71,2920%).

Bảng BI chính thức có **792 dòng** của V1–V6, tổng hợp từ sáu tệp `Vn_bi_metrics.csv` do sáu thành viên phụ trách riêng từng phiên bản bàn giao (**V1** – Hoàng Phong, **V2** – Nguyễn An, **V3** – Doanh Lê, **V4** – Tuấn Anh, **V5** – Ngô Trường, **V6** – Hoàng Khang), đủ 22 cấu hình × 3 seed × 2 tháng cho mỗi phiên bản. Bảng `partition_counts.csv` ghi kiểm kê phân vùng của V1 và V5. Bảng `train_sampling_targets.csv` ghi quy tắc tăng cường cho cả sáu phiên bản. Trong số liệu theo seed, tháng 6 dùng chọn cấu hình, tháng 7 dùng đánh giá cấu hình đã khóa. `ap_mean` là trung bình AP qua ba seed và `ap_std` là độ lệch chuẩn mẫu.

Khi đọc AP tháng 7 (trung bình ba seed), cần phân biệt rõ hai phạm vi:
- **Cao nhất trong toàn bộ bảng V1–V6 (132 cấu hình):** `V2 / xgboost / xgb_focal` đạt **0,218409 ± 0,001316** (AP T6: 0,180195), tiếp theo là `V1 / xgboost / xgb_weighted` đạt **0,217904 ± 0,000447** (AP T6: 0,180335).
- **Cao nhất trong nhóm sáu cấu hình đứng đầu T6:** `V2 / xgboost / xgb_none` đạt **0,217877 ± 0,000977** (AP T6: 0,180926, đứng thứ ba trên T6 sau `V3 / lgbm_none` 0,181546 và `V1 / lgbm_none` 0,181468).

Biểu đồ chọn một cấu hình theo thứ tự bảng để trình bày khi có đồng hạng AP tháng 6. CSV đi kèm giữ tất cả cấu hình đồng hạng và AP tháng 7 tương ứng.

## So sánh Raw và đặc trưng làm giàu

Bảng Raw–Enriched trong báo cáo lấy AP tháng 6 và tháng 7 trên BAF Base với seed 317. [Mã thực nghiệm](../../scripts/enrichment/README.md). Cột chênh lệch lấy AP của cấu hình có thêm đặc trưng trừ AP Raw của cùng mô hình. [CSV AP T6 và T7](enrichment_reconstruction/metrics.csv) · [Cấu hình đặc trưng](enrichment_reconstruction/prepared_manifest.json) · [Cấu hình đối sánh](enrichment_reconstruction/evaluation_manifest.json) · [Số hồ sơ và ca gian lận theo cụm T7](enrichment_reconstruction/cluster_t7.csv).

## CCRW‑E là thực nghiệm bổ sung

| Nội dung | Tệp |
|---|---|
| V1 tháng 6 và tháng 7 theo seed | [Tháng 6](ccrw_e/pilot_month_6.csv) · [Tháng 7](ccrw_e/pilot_month_7.csv) |
| So sánh các lựa chọn trọng số qua D1–D3 | [Xác thực](ccrw_e/rolling_validation.csv) · [Tháng kế tiếp](ccrw_e/rolling_next_month.csv) |
| TP, FP, FN, TN theo nhóm hồ sơ và seed | [CSV](ccrw_e/error_slices_by_seed.csv) |
| Hồ sơ chỉ một trong hai phương pháp CW và CCRW‑E cảnh báo | [CSV](ccrw_e/alert_disagreements_by_seed.csv) |
| Recall và FPR theo nhóm ở tháng 7 | [PNG](ccrw_e/error_slices.png) |
| Gain của CW và CCRW‑E theo thuộc tính và seed | [CSV](ccrw_e/feature_gain_by_seed.csv) · [PNG](ccrw_e/feature_gain.png) |
| So sánh ở cùng 4.842 lượt rà soát | [CSV](ccrw_e/fixed_budget_by_seed.csv) |
| Hai hồ sơ gần ngưỡng ở seed 42 | [JSON](ccrw_e/threshold_examples.json) |

Trên V1 tháng 7, AP trung bình của CW là **0,214023**, so với **0,211782** của CCRW‑E. Bản CCRW‑E dùng hai tháng gần nhất tốt nhất trong lưới khảo sát D1–D3 vẫn có AP thấp hơn CW ở 9/9 cặp cửa sổ–seed trên tháng kế tiếp. U, CW và CCRW-E dùng cùng mô hình nền LightGBM trên V1.

### Gain theo thuộc tính

Gain được trích từ các mô hình LightGBM V1 đã lưu ở lần chạy `fit_20261223_152547_08a2bfbf`. Với mỗi mô hình, cộng Gain của các cột one-hot về thuộc tính gốc rồi chia cho tổng Gain để thu được `gain_share`. Lấy trung bình `gain_share` qua seed 42, 317 và 2026 để đối chiếu hình trong báo cáo. Ví dụ, tình trạng nhà ở chiếm 24,43% ở CW và 25,31% ở CCRW‑E. CSV ghi mã băm từng mô hình để đối chiếu với bảng tháng 7.

Xuất lại CSV từ run đã lưu:

~~~powershell
python scripts/ccrw_e/export_feature_gain.py --run results/ccrw_e/v1_pilot/fit_20261223_152547_08a2bfbf --output results/ccrw_e/feature_gain_by_seed.csv
~~~

### Phân tích lỗi tháng 7

Mỗi phương pháp dùng ngưỡng cảnh báo riêng đã chốt từ tháng 6. Các số trong bảng là trung bình ba seed trên cùng tập hồ sơ.

| Nhóm | Hồ sơ gian lận | Recall CW | Recall CCRW‑E | FPR CW | FPR CCRW‑E |
|---|---:|---:|---:|---:|---:|
| Toàn bộ | 1.428 | 53,48% | 47,67% | 4,04% | 3,22% |
| Dưới 50 tuổi | 1.010 | 46,86% | 40,36% | 3,17% | 2,40% |
| Từ 50 tuổi | 418 | 69,46% | 65,31% | 9,94% | 8,78% |
| Có ít nhất một ô thiếu | 1.418 | 53,86% | 48,00% | 4,30% | 3,42% |
| Không có ô thiếu | 10 | 0,00% | 0,00% | 0,08% | 0,05% |

Trung bình mỗi seed, **109,67** hồ sơ gian lận chỉ CW cảnh báo và **26,67** hồ sơ gian lận chỉ CCRW‑E cảnh báo. Tại ngưỡng đã khóa, CCRW‑E giảm trung bình **789,67** cảnh báo sai và phát hiện ít hơn **83** ca gian lận. Với cùng **4.842** lượt rà soát, CCRW‑E phát hiện ít hơn CW trung bình **10,67** ca.

Nhóm không có ô thiếu chỉ có 10 hồ sơ gian lận. Kết quả theo ô thiếu và theo tuổi mang tính mô tả. Các nhóm tuổi và nhóm thiếu có thể chồng nhau. So sánh tại ngưỡng khóa phản ánh hai mức cảnh báo khác nhau. AP dùng thêm điểm dự đoán toàn bộ để đánh giá chất lượng xếp hạng.

## Tổng hợp bộ số liệu báo cáo

Trình xuất dùng `Base.csv` đúng SHA-256, CSV bàn giao chế độ `full` và điểm dự đoán đã lưu. Lệnh chỉ đọc các kết quả, tính lại thống kê và biểu đồ. Tệp [SOURCE_MANIFEST.json](SOURCE_MANIFEST.json) ghi nguồn và mã băm để đối chiếu trên máy có dữ liệu.

```powershell
python -B scripts/build_report_artifacts.py `
  --pilot results/ccrw_e/v1_pilot/fit_20261223_152547_08a2bfbf `
  --rolling results/ccrw_e/rolling/tune_20261223_153151_9b0bbcbf
```

Khi có CSV bàn giao còn thiếu, đặt `Vn_bi_metrics.csv` vào `results/data_versions_team/full/Vn/` rồi xuất lại. Trình xuất kiểm tra schema, seed, cấu hình đã khóa và mã băm phân vùng trước khi gộp. Sau khi clone, có thể xem ngay các số liệu tổng hợp trong thư mục này.
