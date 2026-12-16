# Demo web – Phát hiện gian lận mở tài khoản (BAF)

Web demo của nhóm 7 DS317.R11: backend **FastAPI** chấm điểm hồ sơ bằng LightGBM, frontend **React + Vite + Tailwind + ECharts**.

| Trang | Nội dung |
|---|---|
| Tổng quan | Bài toán, KPI tháng 7, **bảng đối chiếu số của demo với bảng kết quả trong báo cáo**, cách chia tháng 0–5 / 6 / 7, quy trình thực nghiệm |
| Chấm điểm hồ sơ | Chọn hồ sơ thật tháng 7 hoặc tự sửa từng trường → xác suất gian lận, quyết định cảnh báo, giải thích SHAP. Tab CSV chấm cả danh sách: lọc cảnh báo / bỏ qua, bấm tiêu đề cột để sắp xếp, **xuất kết quả CSV** |
| Kịch bản × phương pháp | Heatmap 22 phương pháp × V1–V6, so sánh từng cặp kịch bản, bảng số liệu sắp xếp được, **xuất bảng đang xem hoặc toàn bộ kết quả theo seed** |
| Vận hành & công bằng | Số hồ sơ phải rà soát, đường recall–precision, FPR theo nhóm tuổi, đặc trưng quan trọng |

### App rà soát hồ sơ (`/app.html`)

Ứng dụng cho nhân viên phòng chống gian lận, chạy trên một **ngày mô phỏng**: 3.228 hồ sơ (1/30 tháng 7, chọn ngẫu nhiên với seed 42) được chấm điểm khi khởi động backend.

| Trang | Nội dung |
|---|---|
| Hàng đợi rà soát | Hồ sơ vượt ngưỡng, xếp theo rủi ro (Rất cao ≥ 4×, Cao ≥ 2×, Cần xem ≥ 1× ngưỡng). Xem lý do (SHAP), toàn bộ thông tin hồ sơ, rồi **Duyệt / Yêu cầu xác minh / Từ chối** kèm ghi chú. Phím tắt A/V/R, J/K. Quyết định lưu ở `demo/backend/artifacts/decisions.json`; nút "Làm lại từ đầu" xoá hết. Ô "Hiện đáp án" bật nhãn thật để trình bày. Sắp theo rủi ro hoặc giờ nộp; **"Xuất báo cáo ngày"** tải CSV mọi hồ sơ bị giữ kèm lý do và quyết định |
| Chấm hồ sơ mới | Chấm một hồ sơ nhập tay hoặc file CSV (dùng lại trang Chấm điểm) |
| Ngưỡng cảnh báo | Kéo chọn số hồ sơ bị giữ/ngày, xem recall, tỉ lệ giữ nhầm (cảnh báo nếu > 5%), precision ước lượng trên tháng 6; áp dụng ngưỡng mới cho hàng đợi (lưu trong trình duyệt) |

## Chạy

Cần Python 3.11+, Node 20+ và `Base.csv` của BAF. Chạy từ thư mục gốc repo.

```powershell
# 1. Backend
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r demo/backend/requirements.txt
.\.venv\Scripts\python.exe demo/backend/train_model.py --data data/raw/Base.csv   # ~15 giây, ghi demo/backend/artifacts/

# 2. Frontend (build một lần)
cd demo/frontend; npm install; npm run build; cd ../..

# 3. Mở http://localhost:8000 (báo cáo) hoặc http://localhost:8000/app.html (app rà soát)
.\.venv\Scripts\python.exe -m uvicorn app:app --app-dir demo/backend --port 8000
```

Khi sửa giao diện, chạy thêm `npm run dev` trong `demo/frontend` và mở http://localhost:5173 (tự reload, gọi API ở cổng 8000).

## Cập nhật kết quả thực nghiệm

Trang *Kịch bản × phương pháp* đọc mọi file `V*_bi_metrics.csv` trong `demo/data/bi_metrics/` mỗi lần tải trang. Thêm phiên bản mới (ví dụ `V5_bi_metrics.csv`) chỉ cần chép file vào thư mục đó rồi bấm F5, không cần build lại. Có thể trỏ sang thư mục khác bằng biến môi trường `BI_METRICS_DIR`.

## Docker

Chép `Base.csv` vào `data/raw/Base.csv`, rồi từ thư mục gốc repo:

```powershell
docker build -f demo/Dockerfile -t ds317-demo .
docker run --rm -p 8000:8000 ds317-demo      # mở http://localhost:8000
```

Image build frontend bằng Node, **huấn luyện lại mô hình ngay trong lúc build** (~30 giây) rồi chạy FastAPI. Không đóng gói mô hình đã lưu sẵn vì bộ mã hoá lưu bằng joblib phụ thuộc phiên bản scikit-learn. `train_model.py` dừng với lỗi nếu bất kỳ độ đo nào lệch báo cáo quá 1e-6, nên image build thành công nghĩa là số liệu đã khớp. `.dockerignore` chỉ đưa vào `src/`, `supplement/`, `demo/`, bảng kết quả và `Base.csv`.

## Mô hình demo = mô hình trong báo cáo

Dòng **V1 · `lgbm_none` · seed 42** của `results/report/data_versions/bi_metrics.csv`, tái lập bằng chính code của nhóm (`demo/backend/pipeline.py`, không sửa gì trong `src/` hay `supplement/`):

- **Chia dữ liệu:** `data_versions.partitions` – tháng 0–5 huấn luyện (bỏ 256 hồ sơ tham chiếu tháng 5), tháng 6 xác thực, tháng 7 kiểm thử. Kiểm SHA-256 của `Base.csv` trước khi chạy.
- **Tiền xử lý:** `baf.clean_features` (mã −1 / số âm → ô thiếu) rồi `data_versions.Preprocessing` của V1: chuẩn hoá cột số (giữ NaN), one-hot 5 cột phân loại. Lúc chấm điểm, API dùng lại đúng bộ mã hoá đã fit (`artifacts/encoder.joblib`).
- **Mô hình:** LightGBM như `gru.research_fit_lgbm` (candidate 0 = 15 lá, learning rate 0,05, early stopping 30 vòng theo AP tháng 6), ngưỡng `baf.select_threshold` ở FPR ≤ 5% tháng 6, độ đo tính bằng `reporting.metrics`.
- **Kết quả tháng 7:** AP 0,214177 · ROC-AUC 0,8971 · Recall 55,25% · FPR 4,50% · ngưỡng 0,04097. Chênh lệch lớn nhất so với báo cáo trên 14 chỉ số (tháng 6 và 7) là **0**. Kết quả này được lưu trong `meta.json` và hiển thị ở trang Tổng quan.
- **Giải thích:** SHAP của LightGBM (`pred_contrib`) tính trên từng cột sau mã hoá, rồi cộng về 30 trường gốc (các cột one-hot cộng lại thành cột phân loại tương ứng).
