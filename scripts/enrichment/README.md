# Làm giàu đặc trưng BAF Base

Mã này dựng lại quy trình từ mô tả trong báo cáo. Mã, cấu hình và đầu ra gốc của Bảng 9–10 vẫn cần đối chiếu riêng. Các lượt chạy mới lưu nhãn `report_reconstruction` trong manifest. Bảng AP lịch sử được giữ tại [bộ số liệu báo cáo](../../results/report/enrichment_ap_month_7.csv).

## Thứ tự chạy

Từ thư mục gốc repo, dùng môi trường Python theo README chính và đặt `Base.csv` tại `data/raw/Base.csv`.

~~~powershell
python scripts/enrichment/prepare_features.py --output results/enrichment/prepared
python scripts/enrichment/compare_models.py --prepared results/enrichment/prepared --output results/enrichment/validation
python scripts/enrichment/compare_models.py --prepared results/enrichment/prepared --output results/enrichment/evaluation --evaluate-test
~~~

Hai lượt so sánh dùng cùng các cấu hình cố định. Hồi quy logistic chuẩn hóa toàn bộ đầu vào theo T0–T5 trước khi khớp mô hình. Lượt có `--evaluate-test` huấn luyện lại các cấu hình này trước khi chấm T7. `metrics.csv` lưu AP và chênh lệch AP so với Raw của cùng mô hình trên cùng tập. Mỗi thư mục đầu ra phải mới. Nếu chạy lại, đặt đường dẫn đầu ra khác.

## Thiết kế của mã dựng lại

- T0–T5 dùng để khớp tiền xử lý và mô hình. T6 dùng để xem kết quả xác thực. T7 dùng để đánh giá các đối sánh đã định trước. Tất cả biến thể đặc trưng dùng chung chỉ số hàng và nhãn.
- Raw dùng trung vị, chuẩn hóa biến số và mã hóa one-hot từ T0–T5. Bộ dữ liệu chuẩn bị gồm Raw và ba nhóm bổ sung 10, 3 và 9 cột.
- Phân cụm dùng K-means và GMM đường chéo với sáu cụm. Không gian phân cụm gồm nhóm thuộc tính tài chính, cư trú và thanh toán, cùng hai cờ thiếu. Cột one-hot nhân hệ số 0,5.
- Ngoại lai dùng IQR, Isolation Forest và LOF. LOF dùng mẫu tham chiếu ngoài fold của hàng được chấm trên tập huấn luyện. Tham số `--lof-sample` mặc định là 10.000 để giới hạn tải tính toán.
- Hồi quy dùng LightGBM và ba fold ngoài mẫu trên T0–T5. Mỗi mục tiêu cho ba cột: dự đoán, phần dư và trị tuyệt đối phần dư. Phần dư bằng 0 khi giá trị quan sát bị thiếu.
- Manifest lưu seed, phiên bản thư viện, số hàng, mã băm dữ liệu đầu vào và các tệp đã chuẩn bị. Giá trị mặc định ở những bước chưa có cấu hình gốc là lựa chọn của bản dựng lại.
