# Demo web – Phát hiện gian lận mở tài khoản (BAF)

Web demo của nhóm 7 DS317.R11: backend **FastAPI** chấm điểm hồ sơ bằng LightGBM, frontend **React + Vite + Tailwind + ECharts**.

Một trang web duy nhất, thanh điều hướng bên trái chia hai nhóm.

**Nghiệp vụ ngân hàng** – chạy trên một **ngày mô phỏng**: 3.228 hồ sơ (1/30 tháng 7, chọn ngẫu nhiên với seed 42) được chấm điểm khi khởi động backend, cộng với hồ sơ khách gửi qua trang Mở tài khoản.

| Trang | Nội dung |
|---|---|
| Mở tài khoản (khách) | Form mở tài khoản trực tuyến 3 bước, hiện toàn màn hình như trang của ngân hàng. Hồ sơ được chấm ngay: dưới ngưỡng thì duyệt tự động, vượt ngưỡng thì vào hàng đợi; khách xem trạng thái tự cập nhật khi nhân viên quyết định. Xem mục *Hồ sơ trực tuyến* bên dưới |
| Hàng đợi rà soát | Hồ sơ vượt ngưỡng, xếp theo rủi ro (Rất cao ≥ 4×, Cao ≥ 2×, Cần xem ≥ 1× ngưỡng). Xem lý do (SHAP), toàn bộ thông tin hồ sơ (hồ sơ trực tuyến có thêm nguồn gốc từng trường), rồi **Duyệt / Yêu cầu xác minh / Từ chối** kèm ghi chú. Phím tắt A/V/R, J/K. Sắp theo rủi ro hoặc giờ nộp; **"Xuất báo cáo ngày"** tải CSV. "Làm lại từ đầu" xoá quyết định và hồ sơ trực tuyến. Ô "Hiện đáp án" bật nhãn thật để trình bày |
| Chấm điểm hồ sơ | Chọn hồ sơ thật tháng 7 hoặc tự sửa từng trường → xác suất, quyết định, giải thích SHAP. Tab CSV chấm cả danh sách: lọc, sắp xếp, **xuất kết quả CSV** |
| Ngưỡng cảnh báo | Kéo chọn số hồ sơ bị giữ/ngày, xem recall, tỉ lệ giữ nhầm (cảnh báo nếu > 5%), precision ước lượng trên tháng 6; áp dụng ngưỡng mới cho hàng đợi (lưu trong trình duyệt) |

**Dữ liệu và mô hình**

| Trang | Nội dung |
|---|---|
| Tổng quan đồ án | Bài toán, KPI tháng 7, **bảng đối chiếu số của demo với bảng kết quả trong báo cáo**, cách chia tháng 0–5 / 6 / 7, quy trình thực nghiệm |
| Dashboard dữ liệu | Toàn bộ BAF Base, **lọc theo khoảng tháng, kênh nộp, hệ điều hành**: KPI, gian lận theo tháng, theo hệ điều hành, nhóm tuổi, kênh, heatmap tháng × nhóm, phân bố đặc trưng theo nhãn, boxplot thời lượng phiên; xuất số liệu theo tháng ra CSV. Số liệu tổng hợp sẵn bằng `build_dashboard.py` → `demo/data/dashboard.json` |
| Đánh giá mô hình | Ma trận nhầm lẫn tại ngưỡng đã khóa, đủ 8 độ đo, phân bố điểm rủi ro hai lớp, đường ROC và PR (đánh dấu điểm vận hành), đặc trưng quan trọng nhất |
| Kịch bản × phương pháp | Heatmap 22 phương pháp × V1–V6, so sánh từng cặp kịch bản, bảng sắp xếp được, **xuất bảng đang xem hoặc toàn bộ kết quả theo seed**; thử nghiệm CCRW-E (U, CW, CCRW-E qua 3 seed, recall/FPR theo nhóm tuổi, kiểm tra cuốn chiếu D1–D3) |
| Vận hành & công bằng | Số hồ sơ phải rà soát, đường recall–precision, FPR theo nhóm tuổi; **giám sát sau triển khai**: 5 quy tắc kiểm tra tháng 7 (FPR, recall, khối lượng cảnh báo, dịch chuyển tỉ lệ gian lận, chênh lệch theo tuổi) và bằng chứng D1–D3 cho việc hiệu chỉnh ngưỡng hằng tháng |

Khung giao diện (thanh bên tối), Dashboard dữ liệu, trang Đánh giá và luồng Mở tài khoản được chuyển từ nhánh `demo_an` và nối vào backend của nhánh này. Link cũ `/app.html` chuyển về `/#queue`.

### Hồ sơ trực tuyến

`demo/backend/applications.py` ghép 30 trường BAF như sau, và màn hình rà soát tô màu nguồn của từng trường:

- **Khách hàng khai:** tuổi (quy về nhóm 10 năm như BAF), số tháng ở địa chỉ hiện tại, số tháng dùng ngân hàng (bỏ trống = không khai).
- **Tính từ thông tin khách khai:** độ giống tên – email, email miễn phí, số di động hợp lệ.
- **Hệ thống ghi nhận:** kênh Internet, hệ điều hành theo User-Agent, thời lượng phiên từ lúc mở form, ghi nhớ đăng nhập.
- **Khách chọn · quy ước mô phỏng:** việc làm, nhà ở, thu nhập. BAF đã ẩn danh các trường này (mã CA–CG, BA–BG, thu nhập theo phân vị 0,1–0,9). Nhãn tiếng Việt và mức VND trong `demo/backend/application_options.json` **do nhóm tự đặt** để form giống thực tế, không phải ý nghĩa gốc của dữ liệu. Nhãn chỉ hiện trên trang khách (kèm mã và dòng ghi chú); mô hình chỉ nhận mã, và mọi trang phân tích, lý do SHAP, Dashboard vẫn dùng mã BAF.
- **Tín hiệu nội bộ mô phỏng:** các tín hiệu ngân hàng thật lấy từ hệ thống tín dụng, nhận diện thiết bị, lịch sử hồ sơ (điểm tín dụng, bộ đếm hồ sơ, số email trên thiết bị…) lấy từ một hồ sơ thật trong `samples.csv`. Ô *Tín hiệu nội bộ (mô phỏng)* chọn hồ sơ mô hình chấm dưới ½ ngưỡng ("không có tín hiệu bất thường") hoặc trên 2× ngưỡng ("có tín hiệu bất thường").

Lựa chọn của khách có tác động thật: với tín hiệu nội bộ "không có", khách khai CA + BE bị giữ 1/20 lần, đổi sang BA bị giữ 8/20 lần. Nút "Điền thông tin mẫu" sinh khách giả theo tỉ lệ gian lận đo trên BAF Base; thử 100 lần mỗi loại: mẫu thông thường bị giữ 0/100, mẫu bất thường bị giữ 99/100. Hồ sơ lưu ở `demo/backend/artifacts/web_applications.json`.

## Chạy

Cần Python 3.11+, Node 20+ và `Base.csv` của BAF. Chạy từ thư mục gốc repo.

```powershell
# 1. Backend
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r demo/backend/requirements.txt
.\.venv\Scripts\python.exe demo/backend/train_model.py --data data/raw/Base.csv   # ~15 giây, ghi demo/backend/artifacts/
# (tuỳ chọn) dựng lại số liệu Dashboard dữ liệu; file đã có sẵn trong repo
.\.venv\Scripts\python.exe demo/backend/build_dashboard.py --data data/raw/Base.csv  # ~8 giây

# 2. Frontend (build một lần)
cd demo/frontend; npm install; npm run build; cd ../..

# 3. Mở http://localhost:8000 (trang khách hàng: http://localhost:8000/#apply)
.\.venv\Scripts\python.exe -m uvicorn app:app --app-dir demo/backend --port 8000
```

Khi sửa giao diện, chạy thêm `npm run dev` trong `demo/frontend` và mở http://localhost:5173 (tự reload, gọi API ở cổng 8000).

## Cập nhật kết quả thực nghiệm

Trang *Kịch bản × phương pháp* đọc mọi file `V*_bi_metrics.csv` trong `demo/data/bi_metrics/` mỗi lần tải trang. Thêm phiên bản mới (ví dụ `V5_bi_metrics.csv`) chỉ cần chép file vào thư mục đó rồi bấm F5, không cần build lại. Có thể trỏ sang thư mục khác bằng biến môi trường `BI_METRICS_DIR`.

## Kiểm thử

```powershell
python -m pip install -r demo/tests/requirements.txt
python -m pytest demo/tests -q
```

16 test API, không cần `Base.csv`: số liệu trên web khớp `bi_metrics.csv` (sai lệch ≤ 1e-6), bảng thực nghiệm đủ 792 dòng, chấm JSON và CSV cho cùng kết quả, đóng góp SHAP cộng lại đúng điểm của mô hình, dữ liệu lỗi bị từ chối kèm thông báo, hàng đợi sắp theo rủi ro và có lý do, ngưỡng thay đổi được số hồ sơ cần rà soát, luồng khách nộp hồ sơ → nhân viên quyết định → khách thấy kết quả, lựa chọn việc làm/nhà ở/thu nhập đến mô hình dưới dạng mã BAF, số CCRW-E khớp CSV pilot và các quy tắc giám sát. Test ghi quyết định vào thư mục tạm (`DEMO_STATE_DIR`) nên không ảnh hưởng hàng đợi đang trình diễn.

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
