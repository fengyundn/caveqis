# CAVEQIS MCP

CAVEQIS 2.7.0 exposes its local math, unit conversion, date calculation, 2D/3D graphing, analytic geometry, function table, statistics, number theory, and live window control engine to MCP clients. Calculations run on the device. If the client uses a hosted AI model, the client may send inputs and results to that model.

## Windows, Linux, and macOS

Add a **stdio** server in your MCP client. Use the full path to the installed engine as the command and pass `--mcp` as its only argument. The client starts the engine.

| Platform | Engine path |
| --- | --- |
| Windows | `<CAVEQIS installation folder>\resources\engine\caveqis-engine.exe` |
| Linux | `/opt/CAVEQIS/resources/engine/caveqis-engine` |
| macOS | `/Applications/CAVEQIS.app/Contents/Resources/engine/caveqis-engine` |

An example for clients that accept JSON configuration:

```json
{
  "mcpServers": {
    "caveqis": {
      "command": "/opt/CAVEQIS/resources/engine/caveqis-engine",
      "args": ["--mcp"]
    }
  }
}
```

Use a doubled backslash in a Windows JSON path. From a source checkout, the equivalent is `python caveqis_mcp.py` after installing the Python dependencies.

## Android and iOS

1. Open **Settings** in CAVEQIS and turn on **Enable local MCP**.
2. Select **Copy MCP configuration**. Set your AI client's transport to **Streamable HTTP**, and paste the URL and the `Authorization` header from the configuration.
3. Connect from a native client on the same device. On Android, an ongoing notification keeps local MCP active while you switch to another app (turn off the switch, tap Stop in the notification, or swipe CAVEQIS away to stop). On iOS, due to system background limits, local MCP runs while CAVEQIS is in the foreground or iPad Split View. Each session uses a new random port and bearer token.

The server listens on `127.0.0.1` with a randomly assigned port. Treat the bearer token as a credential. A client that only accepts cloud-hosted MCP endpoints cannot reach this address.

## On-Demand Loading & Live App Control

CAVEQIS 2.7.0 uses **dual-layer lazy loading** so agents stay fast and lean:

1. **On-demand tool discovery (default):** `tools/list` exposes only **4 lightweight entry tools** (`search_tools`, `describe_tool`, `call_tool`, `app_control`) instead of dumping all 17 full schemas into every prompt. Pass `--all-tools` (or set `CAVEQIS_MCP_ALL_TOOLS=1`) if a legacy client requires the flat 17-tool list upfront. Direct calls to any of the 17 tool names are always accepted.
2. **On-demand backend loading:** SymPy is never imported at startup. Utility, unit conversion, date, geometry, statistics, prime factorization, graph preparation, and live-app calls execute immediately without SymPy overhead; SymPy loads lazily only when a symbolic math tool is called.
3. **Live App Control (`app_control`):** When CAVEQIS is open on the same machine, it publishes a user-private loopback bridge (`~/.caveqis/live-bridge.json`) protected by a per-session random bearer token. Agents can call `app_control` to switch views, enter an expression and run it live in the UI, plot 2D/3D graphs (with optional per-row `styles`), or draw Geometry constructions (including constrained gliders, arcs, tangents, algebraic points, and `geoSliders`) directly in the open window. If CAVEQIS is closed, `app_control` falls back offline and still returns the computed result or importable document.

## Capability Catalog (17 Tools)

CAVEQIS 2.7.0 provides 17 schema-validated MCP tools (default English output with optional `"lang": "zh"` or `"en"`, percent `%` syntax support, concurrent request queueing, and field-level parameter validation diagnostics):

| Tool | Example arguments | Result |
| --- | --- | --- |
| `app_control` | `{"action":"plot_graph","mode":"3d","expressions":["z=sin(sqrt(x^2+y^2))"]}` | Drive the open CAVEQIS window live (calculate, plot 2D/3D graph, draw geometry, navigate, get state) |
| `calculate` | `{"expression":"100 + 20%","decimalPlaces":6}` | General exact & numerical calculation across all CAVEQIS categories |
| `evaluate_expression` | `{"expression":"(x^2-1)/(x-1)","operation":"cancel"}` | Evaluate, simplify, expand, factor, cancel, or simplify trigonometry |
| `solve` | `{"expression":"x+y=3\nx-y=1","variables":"x,y"}` | Solve scalar equations, systems, numeric roots, ODEs, Volterra integral or matrix equations |
| `calculus` | `{"operation":"definite","expression":"sin(x)","variables":"x","lower":"0","upper":"pi"}` | Derivatives, partials, gradients, Hessians, integrals, limits, Taylor/Laurent series, summations |
| `matrix` | `{"operation":"eigen","matrixA":"2,1\n1,2"}` | Matrix arithmetic, inverse, rank, trace, RREF, eigenvalues/eigenvectors, LU, Hadamard |
| `determinant` | `{"operation":"det","matrixA":"a,2\n3,a"}` | Determinants, minors, cofactors, row/column expansions, and determinant expressions |
| `solve_matrix_equation` | `{"equation":"A*X=B","unknown":"X","matrices":{"A":"1,2\n0,1","B":"2\n3"}}` | Solve symbolic matrix product equations (`A*X*B=D`, `ABC=D`, etc.) |
| `batch_calculate` | `{"items":[{"expression":"2^10"},{"expression":"200*15%"}]}` | Run up to 12 calculations in one call within a shared 12-second time budget |
| `convert_units` | `{"category":"temperature","value":100,"fromUnit":"°C","toUnit":"°F"}` | Offline conversion across 12 physical unit categories |
| `date_calculate` | `{"mode":"difference","fromDate":"2024-01-01","toDate":"2025-01-01"}` | Calendar date difference or add/subtract years, months, and days (1601–9999) |
| `prepare_graph` | `{"mode":"3d","expressions":["z=sin(sqrt(x^2+y^2))"],"title":"Wave"}` | Version 2 2D/3D graph JSON accepted by CAVEQIS graph import |
| `geometry_calculate` | `{"operation":"triangle","pointA":[0,0],"pointB":[3,0],"pointC":[0,4]}` | 2D/3D distance, line, plane, triangle, circle, sphere, intersections, and transforms |
| `prepare_geometry` | `{"objects":[{"id":"p1","type":"point","x":0,"y":0,"label":"A"}]}` | Validated `caveqis-geometry` JSON accepted by the Geometry workspace import |
| `evaluate_table` | `{"expressions":["x^2","2*x+1"],"xValues":["-1","0","pi/2"]}` | Evaluate 1–8 functions `f(x)` or surfaces `f(x, y)` at custom inputs or ranges |
| `statistics_number_theory` | `{"operation":"descriptive","values":[2,4,4,4,5,5,7,9]}` | Descriptive stats, linear regression, distributions, combinatorics, primes, GCD/LCM, modular math, base conversion |
| `list_capabilities` | `{"section":"all"}` | Inspect all 16 tools, operations, unit symbols, and syntax examples |

Exact values are preserved whenever possible. `decimalPlaces` controls approximations and accepts an integer from 0 through 50.
