import base64
import textwrap
import zlib
from pathlib import Path
from html import escape

root = Path(__file__).resolve().parent
work = root / "src"
deps = root / "node_modules"
docs = root / "docs"
page = (work / "shell.html").read_text()
for key, source in {
    "STYLES": "style.css",
    "CLIPPER": "vendor/clipper.js",
    "ZIP": deps / "fflate/umd/index.js",
    "EARCUT": deps / "earcut/dist/earcut.min.js",
    "PROJECT": "project.js",
    "PROJECT_UI": "project-ui.js",
    "GEOMETRY": "geometry.js",
    "BOOK": "book.js",
    "APP": "app.js",
}.items():
    page = page.replace(f"/* {key} */", (work / source).read_text())
for key, text in {
    "CATALOG": (work / "catalog.json").read_text().replace("<", "\\u003c"),
    "FONTS": (work / "fonts.json").read_text().replace("<", "\\u003c"),
    "ZIP_LICENSE": escape((deps / "fflate/LICENSE").read_text()),
    "EARCUT_LICENSE": escape((deps / "earcut/LICENSE").read_text()),
    "BOOST": escape((work / "vendor/boost.txt").read_text()),
}.items():
    page = page.replace(f"<!-- {key} -->", text)
marker = "/* DOWNLOAD_BRIDGE */"
(docs / "index.html").write_text(page.replace(marker, ""))
orca_note = "Exports are saved to your Downloads folder."
orca_page = page.replace(marker, (work / "orca-download.js").read_text())
orca_page = orca_page.replace('id="project-status" class="export-note" role="status"></p>',
                              f'id="project-status" class="export-note" role="status">{orca_note}</p>')
bundle = base64.b64encode(zlib.compress(orca_page.encode(), 9)).decode()
payload = "\n".join(f'    "{line}"' for line in textwrap.wrap(bundle, width=100))
plugin = (work / "orca-plugin.py").read_text().replace("    # BUNDLED_PAGE", payload)
(docs / "downloads/first-layer-pattern-lab-orca.py").write_text(plugin)
