# DS317 · Phát hiện gian lận hồ sơ mở tài khoản ngân hàng

Đồ án Nhóm 7 so sánh các phương pháp xử lý mất cân bằng lớp trên sáu phiên bản của bộ dữ liệu Bank Account Fraud (BAF) và minh họa quy trình chấm điểm hồ sơ bằng web demo.

## Hồ sơ nộp

- [Báo cáo cuối · PDF](docs/report/DS317_Final_Report.pdf)
- [Slide thuyết trình · PDF](docs/slides/DS317_Presentation.pdf)
- [Thuyết minh · Word](docs/proposal/DS317_Thuyet_minh_BAF.docx) · [PDF](docs/proposal/DS317_Thuyet_minh_BAF.pdf)
- [Phụ lục thuyết minh · Word](docs/proposal/DS317_Phu_luc_thuyet_minh_BAF.docx) · [PDF](docs/proposal/DS317_Phu_luc_thuyet_minh_BAF.pdf)

## Số liệu đối chiếu

| Nội dung | Tệp |
| --- | --- |
| Chất lượng dữ liệu và phân bố theo tháng | [EDA](results/report/eda/) |
| So sánh V1–V6 qua ba seed trên tháng 6 và tháng 7 | [Bảng theo seed](results/report/data_versions/bi_metrics.csv) · [Bảng tổng hợp](results/report/data_versions/metrics_summary.csv) · [Notebook tổng hợp](notebooks/data_versions/19_compare_versions.ipynb) |
| Raw–Enriched | [Bảng kết quả](results/report/enrichment_reconstruction/metrics.csv) · [Notebook](notebooks/experiments/01_enrichment.ipynb) |
| CCRW-E, kiểm tra độ nhạy, phân tích lỗi và Gain | [Các bảng đối chiếu](results/report/ccrw_e/) · [Notebook](notebooks/experiments/02_ccrw_e.ipynb) |

Tháng 0–5 dùng để huấn luyện. Tháng 6 dùng để chọn cấu hình theo AP và chốt ngưỡng. Tháng 7 dùng để đánh giá cấu hình đã chốt. [Hướng dẫn đọc số liệu báo cáo](results/report/README.md)

Mở [notebook EDA](notebooks/eda/01_BAF_EDA.ipynb) và chọn **Run All**. Notebook đọc `Base.csv`, phân tích chất lượng dữ liệu và xuất sáu biểu đồ cùng các bảng CSV. Bạn có thể chạy notebook độc lập với `Base.csv` và các thư viện ghi ở đầu notebook.

## Mở web demo

Web minh họa quy trình nộp hồ sơ, chấm điểm và rà soát cảnh báo, kèm dashboard kết quả. Web đọc số liệu từ `demo/data/bi_metrics/` và `results/report/`. [Cách cài và chạy](demo/README.md)

## Mã nguồn

[Mã nguồn theo từng phần, bảng đối chiếu báo cáo và hướng dẫn kiểm tra](docs/REPRODUCIBILITY.md).

```text
data/raw/       Vị trí đặt bộ dữ liệu gốc Base.csv
notebooks/      Chuẩn bị V1–V6, chạy phương pháp 02–18 và gộp bảng 19
src/            Đọc dữ liệu, mô hình và thuật toán trọng số
supplement/     Tiền xử lý, huấn luyện và tính độ đo
scripts/        Chạy thực nghiệm, làm giàu đặc trưng và xuất bảng báo cáo
demo/           Mã web, dữ liệu tổng hợp và kiểm thử API
results/report/ Bảng và biểu đồ dùng đối chiếu báo cáo
docs/           Hồ sơ nộp, hướng dẫn kỹ thuật và giấy phép
```

Để chạy thực nghiệm, tạo môi trường Python 3.11 trở lên, chọn bản PyTorch phù hợp với CPU hoặc CUDA rồi chạy `pip install -r requirements.txt`. Đặt `Base.csv` vào `data/raw/`. Chạy notebook **01** của phiên bản cần khảo sát, sau đó chạy **02–18** để chọn cấu hình theo AP tháng 6. Bật đánh giá tháng 7 sau khi chốt cấu hình rồi dùng notebook **19** để gộp kết quả. [Thiết lập V1–V6 và thứ tự chi tiết](docs/DATA_VERSIONS.md) · [Cài PyTorch](https://pytorch.org/get-started/locally/) · [BAF trên Kaggle](https://www.kaggle.com/datasets/sgpjesus/bank-account-fraud-dataset-neurips-2022)

[Ghi nhận nguồn và giấy phép bên thứ ba](THIRD_PARTY_NOTICES.md).
