#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

root="$(cd .. && pwd)"
version="$(node -p "require('./package.json').version")"
arch="$(uname -m)"
if [[ "$arch" == "arm64" ]]; then
    arch_label="arm64"
else
    arch_label="x64"
fi

python=.build/venv-mac/bin/python
if [[ ! -x "$python" ]]; then
    python3 -m venv .build/venv-mac
fi

"$python" -m pip install --upgrade pip
"$python" -m pip install -r ../requirements.txt -r requirements-build.txt
npm ci --no-audit --no-fund
"$python" prepare_resources.py

"$python" -m PyInstaller --noconfirm --onedir --name caveqis-engine \
    --paths "$root" --add-data "$root/static:static" --exclude-module PIL \
    --specpath .build --workpath .build/pyinstaller --distpath .build/engine engine_entry.py

npm run build:mac

app_bundle="$(find dist -maxdepth 3 -name 'CAVEQIS.app' -print -quit)"
if [[ -z "$app_bundle" ]]; then
    echo "CAVEQIS.app was not produced by electron-builder." >&2
    exit 1
fi

# Free ad-hoc codesign (same method as yezicheng2011/symath; avoids Apple Silicon "damaged" prompt).
xattr -cr "$app_bundle"
codesign --force --deep --timestamp=none --sign - "$app_bundle"
codesign --verify --deep --strict --verbose=2 "$app_bundle"

dmg_root=".build/dmg-root"
rm -rf "$dmg_root"
mkdir -p "$dmg_root"
ditto "$app_bundle" "$dmg_root/CAVEQIS.app"
ln -s /Applications "$dmg_root/Applications"

dmg_out="dist/CAVEQIS-${version}-macos-${arch_label}.dmg"
rm -f "$dmg_out"
hdiutil create -volname "CAVEQIS ${version}" -srcfolder "$dmg_root" -fs HFS+ -format UDZO -ov "$dmg_out"

# Verify the ad-hoc signature survives inside the mounted DMG.
mnt="$(hdiutil attach -nobrowse -readonly "$dmg_out" | awk -F'\t' '/\/Volumes\// {print $NF}' | tail -1)"
trap 'hdiutil detach "$mnt" >/dev/null 2>&1 || true' EXIT
codesign --verify --deep --strict "$mnt/CAVEQIS.app"
hdiutil detach "$mnt"
trap - EXIT

echo "Built signed macOS DMG: $dmg_out"
