# Báo cáo đồ án DS317

[PDF đã biên dịch](DS317_Final_Report.pdf) · [Bảng kết quả và minh chứng](../../results/report/README.md).

Mở `main.tex` làm tệp chính và biên dịch bằng XeLaTeX từ thư mục này. Nếu biên dịch bằng tay, chạy XeLaTeX, BibTeX rồi XeLaTeX hai lần để cập nhật tài liệu tham khảo, mục lục và tham chiếu.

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

Từ thư mục gốc repo, xuất ZIP bằng `git archive --format=zip -o DS317_Report.zip HEAD:docs/report -- . ':(exclude)DS317_Final_Report.pdf'`. Nhập ZIP và chọn `main.tex` khi dùng trình soạn thảo trực tuyến. Nếu môi trường thiếu Times New Roman, báo cáo dùng TeX Gyre Termes.
