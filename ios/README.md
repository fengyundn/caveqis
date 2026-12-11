# CAVEQIS for iOS

The iOS app mirrors the Android mobile interface (including stacked coordinate plane + parameter sliders so graph changes are visible in real time) and runs SymPy 1.14 + mpmath 1.3 completely offline using a bundled Pyodide WebAssembly runtime inside a local loopback `WKWebView`.

## Build

Requires macOS with Xcode 15+, `xcodegen`, Python 3 with Pillow (`pip install pillow`), and `curl`.

```sh
bash ios/build-ios.sh
```

The ad-hoc signed IPA is written to `ios/dist/CAVEQIS-1.7.0-ios.ipa`.

## Installing (Free Signing)

Because CAVEQIS uses free ad-hoc signing (no paid Apple Developer certificate), install the `.ipa` on iPhone or iPad using any of:
- **SideStore** (recommended for free auto-refresh): After one-time initial setup with a computer, SideStore refreshes the 7-day signature directly on-device via local loopback VPN (StosVPN / WireGuard), and can be automated with an iOS Shortcuts automation (e.g., daily while charging on Wi-Fi).
- **AltStore** / **Sideloadly**: Automatically refreshes the 7-day signature over Wi-Fi whenever your computer running AltServer/Sideloadly is on the same network.
- **TrollStore**: Permanent installation with no 7-day expiration on supported iOS versions.
- **Xcode**: Open `ios/CAVEQIS.xcodeproj`, pick your Personal Team, and run on your device.
