#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

version="1.6.0"
bash prepare_web.sh

xcodegen generate

rm -rf .build/DerivedData .build/Payload dist
mkdir -p .build/Payload dist

xcodebuild \
    -project CAVEQIS.xcodeproj \
    -scheme CAVEQIS \
    -configuration Release \
    -sdk iphoneos \
    -derivedDataPath .build/DerivedData \
    ARCHS=arm64 \
    CODE_SIGNING_ALLOWED=NO \
    CODE_SIGNING_REQUIRED=NO \
    CODE_SIGN_IDENTITY="" \
    DEVELOPMENT_TEAM="" \
    clean build

app_bundle=".build/DerivedData/Build/Products/Release-iphoneos/CAVEQIS.app"
if [[ ! -d "$app_bundle" ]]; then
    echo "CAVEQIS.app not found at $app_bundle" >&2
    exit 1
fi

# Verify Info.plist retained our version, ATS local networking, and launch screen keys.
python3 - "$app_bundle/Info.plist" "$version" <<'PY'
import plistlib, sys
plist_path, expected_ver = sys.argv[1], sys.argv[2]
with open(plist_path, "rb") as fh:
    plist = plistlib.load(fh)
assert plist.get("CFBundleShortVersionString") == expected_ver, f"Unexpected version: {plist.get('CFBundleShortVersionString')}"
assert plist.get("CFBundleVersion") == "160", f"Unexpected build: {plist.get('CFBundleVersion')}"
assert plist.get("NSAppTransportSecurity", {}).get("NSAllowsLocalNetworking") is True, "Missing NSAllowsLocalNetworking"
assert "UILaunchScreen" in plist, "Missing UILaunchScreen"
assert "UISupportedInterfaceOrientations" in plist, "Missing UISupportedInterfaceOrientations"
print("Verified built Info.plist:", plist.get("CFBundleIdentifier"), plist.get("CFBundleShortVersionString"))
PY

# Free ad-hoc codesign (installable via TrollStore, AltStore, SideStore, Sideloadly, or Xcode free Apple ID).
xattr -cr "$app_bundle"
codesign --force --deep --timestamp=none --sign - "$app_bundle"
codesign --verify --deep --strict --verbose=2 "$app_bundle"

ditto "$app_bundle" ".build/Payload/CAVEQIS.app"
ipa_out="$(pwd)/dist/CAVEQIS-${version}-ios.ipa"
(
    cd .build
    zip -qry "$ipa_out" Payload
)

echo "Built iOS IPA: $ipa_out"
