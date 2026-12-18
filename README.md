<img src="static/caveqis.png" alt="CAVEQIS logo" width="80" height="80">

# CAVEQIS

An offline mathematics toolbox for symbolic and numerical calculations, equation solving, interactive 2D & WebGL 3D graphing, and dynamic Euclidean geometry. CAVEQIS runs on Windows, Linux, macOS, Android, and iOS without an account.

[Downloads](#downloads) · [Documentation](#documentation) · [Report an issue](https://github.com/fengyundn/caveqis/issues)

[![Latest release](https://img.shields.io/github/v/release/fengyundn/caveqis?label=release)](https://github.com/fengyundn/caveqis/releases/latest)

<img src="docs/images/graphing-v2.7.0.png" alt="CAVEQIS 2.8.0 Liquid Glass WebGL 3D graphing workspace with intersecting surfaces, 16-gear parameter slider, inline KaTeX previews, and standalone Geometry tab" width="960">

## Downloads

Download an installer from the [CAVEQIS 2.8.0 release](https://github.com/fengyundn/caveqis/releases/tag/v2.8.0).

| Platform | Installer |
| --- | --- |
| Windows 10 and 11 (x64) | [Download Windows installer](https://github.com/fengyundn/caveqis/releases/download/v2.8.0/CAVEQIS-Setup-2.8.0-win-x64.exe) |
| Linux (amd64) | [`.deb`](https://github.com/fengyundn/caveqis/releases/download/v2.8.0/CAVEQIS-2.8.0-linux-amd64.deb) · [`.AppImage`](https://github.com/fengyundn/caveqis/releases/download/v2.8.0/CAVEQIS-2.8.0-linux-x86_64.AppImage) |
| Linux (arm64) | [`.deb`](https://github.com/fengyundn/caveqis/releases/download/v2.8.0/CAVEQIS-2.8.0-linux-arm64.deb) · [`.AppImage`](https://github.com/fengyundn/caveqis/releases/download/v2.8.0/CAVEQIS-2.8.0-linux-arm64.AppImage) |
| macOS 12+ (Apple Silicon, ad-hoc signed) | [Download macOS `.dmg`](https://github.com/fengyundn/caveqis/releases/download/v2.8.0/CAVEQIS-2.8.0-macos-arm64.dmg) |
| Android 7+ (arm64-v8a) | [Download Android arm64 `.apk`](https://github.com/fengyundn/caveqis/releases/download/v2.8.0/CAVEQIS-2.8.0-android-arm64-v8a.apk) |
| Android 7+ (x86_64) | [Download Android x86_64 `.apk`](https://github.com/fengyundn/caveqis/releases/download/v2.8.0/CAVEQIS-2.8.0-android-x86_64.apk) |
| iOS 15 or later (arm64, ad-hoc signed) | [Download iOS `.ipa`](https://github.com/fengyundn/caveqis/releases/download/v2.8.0/CAVEQIS-2.8.0-ios.ipa) |

Verify your download with [SHA256SUMS.txt](https://github.com/fengyundn/caveqis/releases/download/v2.8.0/SHA256SUMS.txt).

## Overview

- **Symbolic and numerical calculations.** Evaluate exact expressions—including percent `%` arithmetic and degree/arcminute/arcsecond `° ′ ″` angles—simplify or factor algebra, chain results with `Ans` or one-click **Use in input**, switch between **Visual** formula mode (with clickable `□` slots and `Tab` jumping) and **Text** mode, view textbook KaTeX previews and collapsible key intermediate steps, pinpoint syntax errors by exact column with one-click jump, work with matrices (text or visual grid mode) and determinants, and compute derivatives, integrals, limits, and series. Choose 0–50 decimal places and browse, search, pin, or export/import up to 50 local history entries.
- **Equation solving.** Solve single-variable equations, linear/nonlinear systems, and selected matrix, differential, and integral equations with separate input fields for equations and unknowns.
- **2D & WebGL 3D interactive graphing.** Plot explicit functions, implicit relations, `< > ≤ ≥` inequalities, parametric and polar curves, list curve families (`k = [1...4]`), and statistical charts—or switch to **Extend to 3D** for hardware-accelerated offline WebGL 3D surfaces, parametric/implicit surfaces, 3D inequalities, curves, vectors, and hover coordinate picking (with automatic Canvas 2D fallback). Customize per-curve color, line style (solid/dashed/dotted), width, and opacity; drag parameterized points `(a, b)` directly on the canvas; control parameter sliders across **16 speed gears (`0.05×`–`20×`)**; edit custom function value tables, plot points onto the 2D canvas, and run one-click **Linear** or **Quadratic** regression fits with $R^2$.
- **Dynamic Euclidean geometry.** Explore a dedicated **Geometry** workspace with points (intersection snapping), **point-on-object gliders** (constrained to segments, lines, rays, or circles), segments, lines, rays, vectors, circles, **arcs**, compass, polygons, midpoints, perpendiculars, parallels, **tangents**, bisectors, intersections, live distance/angle/area measurements, geometric transforms (reflect, rotate, translate, dilate), per-object style and label editing, embedded parameter sliders with algebraic expression points, Undo/Redo, and PNG/JSON export/import.
- **Cross-platform Liquid Glass UI & utilities.** Convert units across 12 categories and calculate calendar dates, switch between English and Simplified Chinese, choose Light, Dark, or System Liquid Glass themes (with a **Reduce transparency** toggle), and check for stable or **Pre-Release** updates with scrollable release notes. On desktop and web, graphing and geometry canvases remain anchored in normal document flow instead of following scroll; on Android and iOS, canvases fill the full screen behind a collapsible/draggable bottom drawer with a docked keypad. Desktop builds feature a collapsible math keypad and 3-stage long-press backspace (`⌫`).

On Windows and macOS, closing the window sends CAVEQIS to the background; on Linux, closing the window exits directly by default (configurable under **Settings → When closing**). On Android, the system Back action follows the same setting. Desktop and iOS editions persist language, theme, and workspace preferences reliably across restarts (binding a preferred loopback port with native preference storage fallback), GUI builds pre-warm SymPy in the background at startup for rapid first calculations, and mobile editions keep virtual keypad inputs popup-free (`inputmode="none"`) with an on-demand **System keyboard** toggle.

## MCP Integration (AI Agents)

Connect an AI agent to CAVEQIS's **18 built-in local MCP tools** using stdio (`caveqis-engine --mcp`) on desktop or Streamable HTTP on Android/iOS. CAVEQIS uses **dual-layer lazy loading** (SymPy is never imported until a symbolic tool runs) and supports **foreground & background tray live window control** plus **automatic app launch** when CAVEQIS is closed. See the full [MCP configuration guide](docs/mcp.md).

```json
{
  "mcpServers": {
    "caveqis": {
      "command": "D:\\CAVEQIS\\resources\\engine\\caveqis-engine.exe",
      "args": ["--mcp"],
      "env": {
        "CAVEQIS_MCP_ON_DEMAND": "1",
        "CAVEQIS_AUTO_LAUNCH": "1",
        "CAVEQIS_AUTO_LAUNCH_BACKGROUND": "0"
      }
    }
  }
}
```

### MCP Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `CAVEQIS_MCP_ON_DEMAND` | `1` | On-demand tool loading. When `1` (default), `tools/list` exposes only **5 lightweight entry tools** (`search_tools`, `describe_tool`, `call_tool`, `app_control`, `caveqis_batch`) plus `initialize` instructions. Set to `0` (or pass `--all-tools`) to expose all 18 capability tools upfront. |
| `CAVEQIS_AUTO_LAUNCH` | `1` | Automatically launch the CAVEQIS desktop app when a live UI tool (`app_control`) is called while CAVEQIS is closed. Set to `0` to disable auto-launch and return a typed `app_not_running` error instead. |
| `CAVEQIS_AUTO_LAUNCH_BACKGROUND` | `0` | When `1`, auto-launched CAVEQIS starts silently into the system tray (`--background`) instead of showing the main window. |
| `CAVEQIS_APP_PATH` | *(auto)* | Optional explicit path to `CAVEQIS.exe`, `CAVEQIS.app/Contents/MacOS/CAVEQIS`, or `caveqis` if installed in a custom directory. |
| `CAVEQIS_AUTO_LAUNCH_TIMEOUT` | `15` | Maximum seconds (`3`–`30`) to wait for an auto-launched CAVEQIS window to become ready. |
| `CAVEQIS_MCP_ALL_TOOLS` | `0` | Legacy compatibility alias; setting `1` is equivalent to `CAVEQIS_MCP_ON_DEMAND=0`. |

### Key MCP Capabilities

- **On-demand discovery & invocation:** `search_tools` (supports English & Chinese keywords, `domain`, `risk`, `limit`), `describe_tool` (load 1–16 full schemas on demand), and `call_tool`.
- **Multi-step batching (`caveqis_batch`):** Execute 1–20 ordered math and UI steps in a single round trip with `dry_run` schema validation and `$bind` / `$bind.field` result chaining.
- **Foreground & background live window control (`app_control`):** Enter and run calculations, plot 2D/3D graphs (with styles and sliders), construct Geometry diagrams, navigate pages, read app state, or `show`/`hide` the window—continuing to work seamlessly even when CAVEQIS is minimized to the background tray.
- **18 offline math & utility tools:** Symbolic/numeric evaluation, equation & ODE solving, calculus, matrices & determinants, matrix equations, batch math, 2D/3D graph & geometry preparation, function tables, statistics & number theory, 12-category unit conversion, and calendar date math. CAVEQIS uses SymPy for symbolic computation and KaTeX for formula rendering.

## Installing

- **Windows.** Run the `.exe` and open **CAVEQIS** from the Start menu. The installer is unsigned, so Windows may show an unknown-publisher prompt.
- **Linux.** On Debian/Ubuntu (`amd64` or `arm64`), run `sudo apt install ./CAVEQIS-2.8.0-linux-amd64.deb` (or `arm64`). On other distributions, `chmod +x CAVEQIS-2.8.0-linux-*.AppImage` and run the AppImage directly.
- **macOS.** Open `CAVEQIS-2.8.0-macos-arm64.dmg` and drag **CAVEQIS** into **Applications**. The bundle uses free ad-hoc signing (`codesign -s -`, not notarized). On first launch, double-click once, then open **System Settings → Privacy & Security** and choose **Open Anyway**.
- **Android.** Download `CAVEQIS-2.8.0-android-arm64-v8a.apk` for almost all modern Android phones and tablets (or `CAVEQIS-2.8.0-android-x86_64.apk` for x86-64 emulators/tablets). Both APKs use the same release signing certificate so existing users can upgrade in place. If Android prompts you, allow app installation from the browser or file manager you used to open the file.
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

Run the published Linux (`amd64` / `arm64`) browser image (`2.8.0`). [Docker Hub](https://hub.docker.com/r/fengyundn/caveqis/tags)

```sh
docker run --rm -p 127.0.0.1:8765:8765 fengyundn/caveqis:2.8.0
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
