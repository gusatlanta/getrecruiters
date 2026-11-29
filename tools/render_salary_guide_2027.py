"""Render the 2027 planning edition from its checked-in HTML and 2026 sample.

Requires WeasyPrint and Poppler (pdftoppm). Run from any working directory.
The 2026 edition and historical aggregates are intentionally left alone.
"""
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory

from weasyprint import CSS, HTML

root = Path(__file__).resolve().parents[1]
source = root / "downloads/getrecruiters-salary-guide-recruiters-2027.html"
html = re.sub(
    r'<link rel="stylesheet" href="https://fonts\.googleapis\.com[^"]*">',
    "",
    source.read_text(encoding="utf-8"),
)
# WeasyPrint does not resolve the responsive viewport units used in browser headings.
html = html.replace(
    "</style>",
    "h2 { font-size: 26px !important; } "
    ".cover h1 { font-size: 60px !important; } </style>",
    1,
)
HTML(string=html, base_url=source.as_uri()).write_pdf(
    root / "downloads/GetRecruiters-Salary-Guide-2027-Recruiters.pdf"
)
with TemporaryDirectory() as tmp:
    cover = html.replace("<body>", '<body class="only-cover">', 1)
    cover_pdf = Path(tmp) / "cover.pdf"
    HTML(string=cover, base_url=source.as_uri(), media_type="screen").write_pdf(
        cover_pdf,
        stylesheets=[CSS(string="@page { size: 680px 880px; margin: 0 }")],
    )
    subprocess.run(
        ["pdftoppm", "-singlefile", "-r", "96", "-png", str(cover_pdf),
         str(root / "img/getrecruiters-recruiters-cover-2027")],
        check=True,
    )
