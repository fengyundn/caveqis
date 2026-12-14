# CAVEQIS MCP

CAVEQIS 2.0.0 exposes its local math, unit conversion, date calculation, and graphing engine to MCP clients. Calculations run on the device. If the client uses a hosted AI model, the client may send inputs and results to that model.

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

## Tools

CAVEQIS 2.0.0 provides 12 read-only, schema-validated MCP tools (default English output with optional `"lang": "zh"` or `"en"`, background SymPy warmup in stdio mode, concurrent request queueing, and field-level parameter validation diagnostics):

| Tool | Example arguments | Result |
| --- | --- | --- |
| `calculate` | `{"expression":"1/3+2/5","decimalPlaces":6}` | General exact & numerical calculation across all CAVEQIS categories |
| `evaluate_expression` | `{"expression":"(x^2-1)/(x-1)","operation":"cancel"}` | Evaluate, simplify, expand, factor, cancel, or simplify trigonometry |
| `solve` | `{"expression":"x+y=3\nx-y=1","variables":"x,y"}` | Solve scalar equations, systems, numeric roots, ODEs, Volterra integral or matrix equations |
| `calculus` | `{"operation":"definite","expression":"sin(x)","variables":"x","lower":"0","upper":"pi"}` | Derivatives, partials, gradients, Hessians, integrals, limits, Taylor/Laurent series, summations |
| `matrix` | `{"operation":"eigen","matrixA":"2,1\n1,2"}` | Matrix arithmetic, inverse, rank, trace, RREF, eigenvalues/eigenvectors, LU, Hadamard |
| `determinant` | `{"operation":"det","matrixA":"a,2\n3,a"}` | Determinants, minors, cofactors, row/column expansions, and determinant expressions |
| `solve_matrix_equation` | `{"equation":"A*X=B","unknown":"X","matrices":{"A":"1,2\n0,1","B":"2\n3"}}` | Solve symbolic matrix product equations (`A*X*B=D`, `ABC=D`, etc.) |
| `batch_calculate` | `{"items":[{"expression":"2^10"},{"expression":"sin(pi/6)"}]}` | Run up to 12 calculations in one call within a shared 12-second time budget |
| `convert_units` | `{"category":"temperature","value":100,"fromUnit":"°C","toUnit":"°F"}` | Offline conversion across 12 physical unit categories |
| `date_calculate` | `{"mode":"difference","fromDate":"2024-01-01","toDate":"2025-01-01"}` | Calendar date difference or add/subtract years, months, and days (1601–9999) |
| `prepare_graph` | `{"expressions":["y=a*sin(b*x)"],"sliders":{"a":2,"b":1},"title":"Wave"}` | Version 2 graph JSON accepted by CAVEQIS graph import |
| `list_capabilities` | `{"section":"all"}` | Inspect all supported tools, operations, unit symbols, and syntax examples |

Exact values are preserved whenever possible. `decimalPlaces` controls approximations and accepts an integer from 0 through 50.
