#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

root="$(cd .. && pwd)"
web_out="CAVEQIS/Web"
cache_dir=".build/cache"
pyodide_version="0.27.5"
pyodide_tar="${cache_dir}/pyodide-core-${pyodide_version}.tar.bz2"

mkdir -p "$cache_dir"
rm -rf "$web_out"
mkdir -p "$web_out/static/python" "$web_out/static/pyodide"

# Generate 1024x1024 iOS AppIcon (opaque background required by iOS icon validation).
python3 - "$root/static/caveqis.png" "CAVEQIS/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png" <<'PY'
import sys
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
icon = Image.open(src).convert("RGBA").resize((1024, 1024), Image.Resampling.LANCZOS)
bg = Image.new("RGB", (1024, 1024), (97, 91, 219))
bg.paste(icon, mask=icon.split()[3])
bg.save(dst, "PNG")
PY

# Copy shared web UI and inject iOS adapter scripts.
cp -R "$root/static/." "$web_out/static/"
rm -f "$web_out/static/index.html"
cp web/ios.css web/ios.js web/ios-worker.js "$web_out/static/"

python3 - "$root/static/index.html" "$web_out/index.html" <<'PY'
import sys
src, dst = sys.argv[1], sys.argv[2]
with open(src, "r", encoding="utf-8") as fh:
    html = fh.read()
needle = '  <script defer src="static/app.js"></script>'
inject = (
    '  <link rel="stylesheet" href="static/ios.css">\n'
    '  <script defer src="static/ios.js"></script>\n'
    + needle
)
assert needle in html, "Could not locate app.js script tag"
with open(dst, "w", encoding="utf-8") as fh:
    fh.write(html.replace(needle, inject, 1))
PY

# Copy shared CAVEQIS Python engine and MCP modules.
cp "$root/calculation.py" "$root/engine.py" "$root/equation_solver.py" "$root/caveqis_mcp.py" "$web_out/static/python/"

# Download offline Pyodide core runtime + pure-Python SymPy & mpmath wheels.
if [[ ! -f "$pyodide_tar" ]]; then
    curl -fsSL -o "$pyodide_tar" \
        "https://github.com/pyodide/pyodide/releases/download/${pyodide_version}/pyodide-core-${pyodide_version}.tar.bz2"
fi

rm -rf "${cache_dir}/pyodide-extract"
mkdir -p "${cache_dir}/pyodide-extract"
tar -xjf "$pyodide_tar" -C "${cache_dir}/pyodide-extract"
cp "${cache_dir}/pyodide-extract/pyodide/pyodide.js" \
   "${cache_dir}/pyodide-extract/pyodide/pyodide.asm.js" \
   "${cache_dir}/pyodide-extract/pyodide/pyodide.asm.wasm" \
   "${cache_dir}/pyodide-extract/pyodide/python_stdlib.zip" \
   "${cache_dir}/pyodide-extract/pyodide/pyodide-lock.json" \
   "$web_out/static/pyodide/"

python3 -m pip download --no-deps --only-binary=:all: \
    -d "$web_out/static/pyodide" \
    "mpmath==1.3.0" "sympy==1.14.0"

echo "Prepared offline iOS web bundle in $web_out"
