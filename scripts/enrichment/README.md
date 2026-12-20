# Làm giàu đặc trưng BAF Base

Thực nghiệm dùng seed 317, bổ sung 22 đặc trưng vào 51 cột Raw trên BAF Base. [Bảng AP dùng trong báo cáo](../../results/report/enrichment_reconstruction/metrics.csv).

## Thứ tự chạy

Từ thư mục gốc repo, dùng môi trường Python theo README chính và đặt `Base.csv` tại `data/raw/Base.csv`.

~~~powershell
python scripts/enrichment/prepare_features.py --output results/enrichment/prepared --seed 317 --threads 4
python scripts/enrichment/compare_models.py --prepared results/enrichment/prepared --output results/enrichment/evaluation --seed 317 --threads 4 --evaluate-test
~~~

Các cấu hình được huấn luyện trên T0–T5 rồi chấm trên T6 và T7 trong cùng một lượt. Hồi quy logistic chuẩn hóa toàn bộ đầu vào theo T0–T5 trước khi khớp mô hình. `metrics.csv` lưu AP và chênh lệch AP so với Raw của cùng mô hình trên cùng tập. Mỗi thư mục đầu ra phải mới. Nếu chạy lại, đặt đường dẫn đầu ra khác.

## Thiết kế thực nghiệm

- T0–T5 dùng để khớp tiền xử lý và mô hình. T6 dùng để xem kết quả xác thực. T7 dùng để đánh giá các đối sánh đã định trước. Tất cả biến thể đặc trưng dùng chung chỉ số hàng và nhãn.
- Raw dùng trung vị, chuẩn hóa biến số và mã hóa one-hot từ T0–T5. Bộ dữ liệu chuẩn bị gồm Raw và ba nhóm bổ sung 10, 3 và 9 cột.
- Phân cụm dùng K-means và GMM đường chéo với sáu cụm. Không gian phân cụm gồm nhóm thuộc tính tài chính, cư trú và thanh toán, cùng hai cờ thiếu. Cột one-hot nhân hệ số 0,5.
- Ngoại lai dùng IQR, Isolation Forest và LOF. LOF dùng mẫu tham chiếu ngoài fold của hàng được chấm trên tập huấn luyện. Tham số `--lof-sample` mặc định là 10.000 để giới hạn tải tính toán.
- Hồi quy dùng LightGBM và ba fold ngoài mẫu trên T0–T5. Mỗi mục tiêu cho ba cột: dự đoán, phần dư và trị tuyệt đối phần dư. Phần dư bằng 0 khi giá trị quan sát bị thiếu.
- Manifest lưu seed, phiên bản thư viện, số hàng, mã băm dữ liệu đầu vào và các tệp đã chuẩn bị.
