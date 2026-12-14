<img src="static/caveqis.png" alt="CAVEQIS logo" width="80" height="80">

# CAVEQIS

An offline mathematics toolbox for symbolic and numerical calculations, equation solving, and interactive graphing. CAVEQIS runs on Windows, Linux, macOS, Android, and iOS without an account.

[Downloads](#downloads) · [Documentation](#documentation) · [Report an issue](https://github.com/fengyundn/caveqis/issues)

[![Latest release](https://img.shields.io/github/v/release/fengyundn/caveqis?label=release)](https://github.com/fengyundn/caveqis/releases/latest)

<img src="docs/images/graphing.webp" alt="CAVEQIS 2.0.0 Liquid Glass graphing workspace with trigonometric curves, parameter sliders, expression editor, and reordered math keypad" width="960">

## Downloads

Download an installer from the [CAVEQIS 2.0.0 release](https://github.com/fengyundn/caveqis/releases/tag/v2.0.0).

| Platform | Installer |
| --- | --- |
| Windows 10 and 11 (x64) | [Download Windows installer](https://github.com/fengyundn/caveqis/releases/download/v2.0.0/CAVEQIS-Setup-2.0.0-win-x64.exe) |
| Linux (amd64) | [`.deb`](https://github.com/fengyundn/caveqis/releases/download/v2.0.0/CAVEQIS-2.0.0-linux-amd64.deb) · [`.AppImage`](https://github.com/fengyundn/caveqis/releases/download/v2.0.0/CAVEQIS-2.0.0-linux-x86_64.AppImage) |
| Linux (arm64) | [`.deb`](https://github.com/fengyundn/caveqis/releases/download/v2.0.0/CAVEQIS-2.0.0-linux-arm64.deb) · [`.AppImage`](https://github.com/fengyundn/caveqis/releases/download/v2.0.0/CAVEQIS-2.0.0-linux-arm64.AppImage) |
| macOS 12+ (Apple Silicon, ad-hoc signed) | [Download macOS `.dmg`](https://github.com/fengyundn/caveqis/releases/download/v2.0.0/CAVEQIS-2.0.0-macos-arm64.dmg) |
| Android 7+ (arm64-v8a) | [Download Android arm64 `.apk`](https://github.com/fengyundn/caveqis/releases/download/v2.0.0/CAVEQIS-2.0.0-android-arm64-v8a.apk) |
| Android 7+ (x86_64) | [Download Android x86_64 `.apk`](https://github.com/fengyundn/caveqis/releases/download/v2.0.0/CAVEQIS-2.0.0-android-x86_64.apk) |
| iOS 15 or later (arm64, ad-hoc signed) | [Download iOS `.ipa`](https://github.com/fengyundn/caveqis/releases/download/v2.0.0/CAVEQIS-2.0.0-ios.ipa) |

Verify your download with [SHA256SUMS.txt](https://github.com/fengyundn/caveqis/releases/download/v2.0.0/SHA256SUMS.txt).

## Overview

- **Symbolic and numerical calculations.** Evaluate exact expressions (including degree/arcminute/arcsecond `° ′ ″` angles), simplify or factor algebra, chain calculations with `Ans` or one-click **Use in input**, inspect live KaTeX previews and collapsible key intermediate steps, work with matrices (in text or visual grid mode) and determinants, and compute derivatives, integrals, limits, and series. Choose 0–50 decimal places for approximations, and browse, search, pin, or export/import up to 50 local history entries.
- **Equation solving.** Solve single-variable equations, systems of equations, and selected matrix, differential, and integral equations. Enter equations and unknowns in separate fields.
- **Interactive graphing.** Plot functions, implicit relations, inequalities, parametric curves, polar curves, and statistical charts. Click an intersection to see its coordinates, adjust parameters with sliders (with `0.5× / 1× / 2×` auto-play speed, bounce/loop mode, and custom min/max/step bounds) directly alongside the coordinate plane on every platform, and export plots as PNGs.
- **Everyday utilities & Liquid Glass UI.** Convert units and calculate date differences, switch between English and Simplified Chinese, choose Light, Dark, or System Liquid Glass themes (with a **Reduce transparency** option in Settings), and check for stable or **Pre-Release** updates with scrollable release notes and one-click platform installer downloads.

On Windows and macOS, closing the window sends CAVEQIS to the background; on Linux, closing the window exits directly by default (configurable under **Settings → When closing**). On Android, the system Back action follows the same setting. Desktop editions automatically bind a free local loopback port on launch, SymPy pre-warms in the background on startup for rapid first calculations, and mobile editions default keypad inputs to no-popup mode (`inputmode="none"`) with an on-demand **System keyboard** toggle, a one-tap **Hide / Show keypad** collapse button, a compact digit strip (`1–9 0 .`), and reordered math keys (`+ − × ÷ = ( )` first).

Connect an AI client to the 12 built-in local MCP tools (symbolic math, calculus, matrices, unit conversion, date calculation, and graphing — with explicit schemas, field-level validation errors, background SymPy warmup, concurrent queueing, and English-first output with optional `lang: "en" | "zh"`) using the [MCP configuration guide](docs/mcp.md). A browser edition can run locally or on a server. CAVEQIS uses SymPy for symbolic computation and KaTeX for formula rendering.

## Installing

- **Windows.** Run the `.exe` and open **CAVEQIS** from the Start menu. The installer is unsigned, so Windows may show an unknown-publisher prompt.
- **Linux.** On Debian/Ubuntu (`amd64` or `arm64`), run `sudo apt install ./CAVEQIS-2.0.0-linux-amd64.deb` (or `arm64`). On other distributions, `chmod +x CAVEQIS-2.0.0-linux-*.AppImage` and run the AppImage directly.
- **macOS.** Open `CAVEQIS-2.0.0-macos-arm64.dmg` and drag **CAVEQIS** into **Applications**. The bundle uses free ad-hoc signing (`codesign -s -`, not notarized). On first launch, double-click once, then open **System Settings → Privacy & Security** and choose **Open Anyway**.
- **Android.** Download `CAVEQIS-2.0.0-android-arm64-v8a.apk` for almost all modern Android phones and tablets (or `CAVEQIS-2.0.0-android-x86_64.apk` for x86-64 emulators/tablets). Both APKs use the same release signing certificate so existing users can upgrade in place. If Android prompts you, allow app installation from the browser or file manager you used to open the file.
- **iOS.** The `.ipa` is ad-hoc signed with offline SymPy bundled inside. Sideload it onto iPhone or iPad via **SideStore** (recommended with iOS Shortcuts for automatic 7-day refresh), **AltStore**, **Sideloadly**, **TrollStore** (on supported iOS versions), or Xcode (Personal Team).

## Run from source

With Python 3.10 or newer, run these commands from the repository root.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
```

On Linux, use `.venv/bin/python` in the last two commands. Open the local app at `http://127.0.0.1:8765/`.

### Docker

Run the published Linux (`amd64` / `arm64`) browser image (`2.0.0`). [Docker Hub](https://hub.docker.com/r/fengyundn/caveqis/tags)

```sh
docker run --rm -p 127.0.0.1:8765:8765 fengyundn/caveqis:2.0.0
```

To build from this checkout, run `docker build -t caveqis .` and use `caveqis` as the image name. Open `http://127.0.0.1:8765/` in your browser. The [deployment templates](deploy/) cover Nginx reverse proxying and a systemd service.

### Build the Windows installer

On Windows x64, use PowerShell 7, Python 3.14.10 or newer (x64), and Node.js 22.12 or newer with npm.

```powershell
.\desktop\build-windows.ps1
```

The installer is written to `desktop/dist/`. If the Windows Python launcher cannot find Python 3.14, pass its executable path with `-PythonExe`.

## Documentation

Open the in-app guide for input syntax and worked examples. The [detailed user and deployment guide](docs/user-guide.zh-CN.md) is available in Simplified Chinese.

## Reporting issues

When opening an [issue](https://github.com/fengyundn/caveqis/issues), include the CAVEQIS version, your operating system, and the exact expression or steps that reproduce the problem. For graphing issues, include the expressions and any parameter values or axis limits that matter.

## Development

Install the Python requirements in your virtual environment and run `python -m unittest discover -s tests` with that environment active. For frontend checks, run `npm ci --ignore-scripts` and then `npm test` from the repository root.

## Free Use & No-Fee Notice

CAVEQIS is provided free of charge for personal, educational, research, and commercial use. However, **charging fees for, selling, reselling, or paid distribution of this software or any derivative work in any form is strictly prohibited.**
