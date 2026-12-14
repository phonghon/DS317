# Demo phát hiện gian lận DS317

Web tiếng Việt mở ở Tổng quan hệ thống. Mở [cổng đăng ký](http://localhost:8767/#apply) và [hàng đợi nhân viên](http://localhost:8767/#queue) trên hai cửa sổ. Để minh họa, chọn **Nhiều tín hiệu bất thường**, bấm **Sinh hồ sơ ngẫu nhiên**, hoàn tất ba bước rồi gửi. Hàng đợi hiện cả hồ sơ dưới ngưỡng và hồ sơ có cảnh báo, ưu tiên hồ sơ nộp mới. Có thể lọc 10 phút hoặc 1 giờ gần nhất. Mở cảnh báo trực tuyến và chọn **Yêu cầu xác minh** để xem trạng thái cập nhật phía khách hàng.

Bảng việc làm, nhà ở và phân vị thu nhập trong `demo/backend/application_options.json` là quy ước mô phỏng. Các biến ngân hàng chưa tích hợp được lấy từ một hồ sơ nền BAF cố định theo kịch bản, chọn theo phân vị điểm của mô hình. Độ giống tên với email được ước tính bằng cách chuẩn hóa rồi so khớp chuỗi. Giao diện nhân viên ghi nguồn từng biến. Trang khách hàng chỉ trả mã hồ sơ và trạng thái. Phiên demo cục bộ chia sẻ một hàng đợi giữa các cửa sổ. Dùng thông tin giả khi trình diễn.

## Chuẩn bị một lần trên Windows

Chạy các lệnh từ gốc repo. Cần Python 3.11, Node 24 và BAF Base tại `data/raw/Base.csv`. Git không chứa dữ liệu thô và trọng số được tạo cục bộ.

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r demo/backend/requirements.txt
.\.venv\Scripts\python.exe demo/backend/train_model.py --threads 4
npm.cmd --prefix demo/frontend ci
npm.cmd --prefix demo/frontend run build
```

Mở `demo/run_demo.bat` để chạy tại [localhost](http://localhost:8767/). Frontend, font và mô hình đã chuẩn bị chạy ngoại tuyến. Khi tái lập mô hình cần giữ cùng SHA-256 bộ BAF, seed, cấu hình và phiên bản thư viện đã khóa.

## Docker

```powershell
docker compose -f demo/docker-compose.yml build
docker compose -f demo/docker-compose.yml up -d --no-build --pull never
```

Dừng web Windows trước khi Docker dùng cổng 8767. SQLite của Docker nằm trên volume `review`. Có thể bàn giao image bằng `docker save ds317-demo:local -o ds317-demo.tar` rồi nạp trên máy trình chiếu qua `docker load -i ds317-demo.tar`.

## Kiến trúc và nguồn số liệu

Tổng quan dùng thống kê theo tháng, kênh, thiết bị và nhãn. Chạy `python demo/backend/build_dashboard.py` để tái tạo `demo/data/dashboard.json` từ Base đã xác minh SHA-256. Trang phân tích chi tiết đọc thống kê theo từng tháng, nhãn và thuộc tính. Chạy `.\.venv\Scripts\python.exe demo/backend/build_eda_columns.py` để tái tạo bảng tổng hợp trước khi build frontend. Các khoảng số dùng chung ranh giới phân vị trên toàn bộ Base để so sánh được giữa các tháng.

```mermaid
flowchart LR
  UI[React và ECharts] --> API[FastAPI]
  API --> PRE[Tiền xử lý V1]
  PRE --> GBM[LightGBM và TreeSHAP]
  API --> SQLite[SQLite]
  API --> Results[Kết quả V1–V6 và CCRW-E]
  API --> EDA[Thống kê BAF tính trước]
```

- **Huấn luyện** dùng 794.733 hồ sơ tháng 0–5. Tập meta gồm 256 hồ sơ. Tháng 6 dùng chọn ngưỡng và tháng 7 dùng đánh giá.
- **Phiên bản chấm trực tiếp** là V1 LightGBM không trọng số, candidate 0, seed 42. Ngưỡng 0,0409685001. AP tháng 7 đạt 0,2141773, Recall 55,2521%, FPR 4,4951%. Xem thêm đối chiếu tại màn Đánh giá mô hình.
- **Khảo sát** có 792 dòng với 6 phiên bản, 22 cấu hình, 3 seed và 2 tháng. Các bảng CCRW-E giữ phạm vi pilot V1 và khảo sát D1–D3.
- **Ngày mô phỏng** dùng mẫu hồi cứu BAF. Thay ngưỡng mô phỏng chỉ tác động hàng đợi. CSV do người dùng tải lên được xử lý trong bộ nhớ. Khi đưa cảnh báo vào hàng đợi, hệ thống lưu mã nội bộ, điểm và tên yếu tố giải thích, đồng thời bỏ giá trị thô.
- **Trạng thái** dùng SQLite. Đặt `DEMO_STATE_DIR` để chạy phiên độc lập. Chức năng Làm lại từ đầu xóa lịch sử, cảnh báo CSV và hồ sơ đăng ký trong phiên hiện tại.

## Kiểm thử

```powershell
.\.venv\Scripts\python.exe -m pip install -r demo/tests/requirements.txt
.\.venv\Scripts\python.exe -m pytest demo/tests -q
Set-Location demo/frontend
$env:DEMO_URL = "http://localhost:8767"
npx.cmd playwright test
```

Tệp mẫu hợp lệ và mẫu thiếu cột đặt tại `demo/data/samples`. Cho phép Chrome trên máy chạy kiểm thử giao diện. Dùng môi trường localhost riêng khi thử đặt lại hoặc sửa hàng đợi.

## Kịch bản bảo vệ dưới ba phút

| Mốc | Thao tác |
|---|---|
| 0:00–0:25 | Mở Tổng quan, lọc tháng và thiết bị để xem chênh lệch tỷ lệ gian lận. |
| 0:25–0:50 | Mở Kết quả thực nghiệm và Đánh giá mô hình. Đối chiếu AP, Recall, FPR tháng 7. |
| 0:50–1:20 | Điền thông tin mẫu ở cổng mở tài khoản và gửi hồ sơ. |
| 1:20–1:45 | Mở cảnh báo trực tuyến bên nhân viên, giải thích SHAP và nguồn đặc trưng. |
| 1:45–2:10 | Yêu cầu xác minh và xem trạng thái cập nhật ở cửa sổ khách hàng. |
| 2:10–2:35 | Kéo ngưỡng, quan sát Recall, Precision, FPR và chi phí. |
| 2:35–2:50 | Mở giám sát công bằng và xuất bảng báo cáo. |
| 2:50–3:00 | Dự phòng. |

Nếu gặp lỗi `Chưa có mô hình`, chạy bước huấn luyện ở trên. Nếu cổng đã được sử dụng, kiểm tra phiên web hoặc container đang chạy. Nếu tệp CSV lỗi, xem danh sách cột và dòng hiển thị trên trang chấm điểm.

## Nhật ký thay đổi và sử dụng AI

Bản nâng cấp hợp nhất điều hướng, tái lập mô hình V1, thêm EDA, đánh giá, mô phỏng chi phí, giám sát, lưu SQLite và đóng gói Docker. Codex hỗ trợ triển khai mã, viết kiểm thử và soạn hướng dẫn. Số liệu trên web được tính từ mô hình và đối chiếu với các bảng thực nghiệm trong repo.
