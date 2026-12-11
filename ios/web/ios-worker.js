"use strict";

/* Offline Pyodide + SymPy + MCP worker for CAVEQIS on iOS. */
let pyodideReady = null;

async function bootEngine() {
  const base = new URL(".", self.location.href).href;
  importScripts(base + "pyodide/pyodide.js");
  const pyodide = await loadPyodide({ indexURL: base + "pyodide/" });
  await pyodide.loadPackage([
    base + "pyodide/mpmath-1.3.0-py3-none-any.whl",
    base + "pyodide/sympy-1.14.0-py3-none-any.whl",
  ]);

  const files = ["calculation.py", "engine.py", "equation_solver.py", "caveqis_mcp.py"];
  for (const name of files) {
    const resp = await fetch(base + "python/" + name);
    if (!resp.ok) throw new Error("Failed to load " + name);
    pyodide.FS.writeFile("/home/pyodide/" + name, await resp.text());
  }

  pyodide.runPython(`
import json, sys
if "/home/pyodide" not in sys.path:
    sys.path.insert(0, "/home/pyodide")
import calculation
import caveqis_mcp
calculation.warmup_engine()

def _dispatch_mcp_text(raw_text):
    outcome = caveqis_mcp.dispatch(raw_text.encode("utf-8"))
    if outcome is None:
        return json.dumps({"status": 202, "body": ""})
    return json.dumps({"status": 200, "body": json.dumps(outcome, ensure_ascii=False, allow_nan=False)})
`);
  return pyodide;
}

function getEngine() {
  if (!pyodideReady) {
    pyodideReady = bootEngine().catch((error) => {
      pyodideReady = null;
      throw error;
    });
  }
  return pyodideReady;
}

self.addEventListener("message", async (event) => {
  const { id, type, payload } = event.data || {};
  if (type === "health") {
    try {
      await getEngine();
      self.postMessage({ id, type: "health", ok: true });
    } catch (error) {
      self.postMessage({ id, type: "health", ok: false, error: String(error) });
    }
    return;
  }
  if (type === "mcp") {
    try {
      const pyodide = await getEngine();
      const dispatchText = pyodide.globals.get("_dispatch_mcp_text");
      const output = dispatchText(String(payload ?? ""));
      self.postMessage({ id, type: "mcp", payload: String(output) });
    } catch {
      const errBody = JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "Internal error" } });
      self.postMessage({ id, type: "mcp", payload: JSON.stringify({ status: 500, body: errBody }) });
    }
    return;
  }
  if (type === "calculate") {
    try {
      const pyodide = await getEngine();
      const calculateJson = pyodide.globals.get("calculation").calculate_json;
      const output = calculateJson(payload);
      self.postMessage({ id, type: "result", payload: String(output) });
    } catch (error) {
      const fallback = JSON.stringify({
        ok: false,
        error: "此问题暂时无法完成计算，请缩小规模或改写表达式。",
      });
      self.postMessage({ id, type: "result", payload: fallback, detail: String(error) });
    }
  }
});
