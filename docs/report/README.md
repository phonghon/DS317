# Báo cáo đồ án DS317

[PDF đã biên dịch](DS317_Final_Report.pdf) · [Bảng kết quả và minh chứng](../../results/report/README.md).

Mở `main.tex` và biên dịch bằng XeLaTeX. Nếu biên dịch bằng tay, chạy XeLaTeX, BibTeX rồi XeLaTeX hai lần để cập nhật tài liệu tham khảo, mục lục và tham chiếu.

```text
xelatex main.tex
bibtex main
xelatex main.tex
xelatex main.tex
```

- `frontmatter.tex` chứa bìa, mục lục, từ viết tắt và bảng phân công.
- `chapters/` chứa bảy chương theo thứ tự trong `main.tex`.
- `figures/` chứa các hình dùng trong báo cáo.
- `preamble.tex` quy định định dạng dùng chung.
- `references.bib` chứa nguồn trích dẫn.

Khi nhập dự án vào trình soạn thảo LaTeX trực tuyến, tải toàn bộ ZIP và đặt `main.tex` làm tệp chính. Nếu môi trường thiếu Times New Roman, báo cáo dùng TeX Gyre Termes.
