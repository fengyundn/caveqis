"""Unit tests for CAVEQIS v2.7.0 features: percent operator, lazy MCP, expanded tools, and authenticated live app bridge."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import unittest

from calculation import compute_result
from caveqis_mcp import dispatch


def mcp_call(name, /, **arguments):
    payload = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": arguments}}
    return dispatch(json.dumps(payload).encode("utf-8"))


class PercentOperatorTests(unittest.TestCase):
    def eval_expr(self, expr):
        out = compute_result({"category": "calculate", "operation": "evaluate", "expression": expr, "decimalPlaces": 6})
        self.assertTrue(out["ok"], msg=f"Failed for {expr}: {out}")
        return out["items"][0]["text"]

    def test_percent_arithmetic_and_precedence(self):
        self.assertEqual(self.eval_expr("50%"), "1/2")
        self.assertEqual(self.eval_expr("200 * 15%"), "30")
        self.assertEqual(self.eval_expr("100 + 20%"), "501/5")
        self.assertEqual(self.eval_expr("100 / 50%"), "200")
        self.assertEqual(self.eval_expr("-50%"), "-1/2")
        self.assertEqual(self.eval_expr("(10 + 40)%"), "1/2")
        self.assertEqual(self.eval_expr("50%%"), "1/200")
        self.assertEqual(self.eval_expr("50%x"), "x/2")
        self.assertEqual(self.eval_expr("2^50%"), "sqrt(2)")

    def test_percent_invalid_rejected(self):
        out = compute_result({"category": "calculate", "operation": "evaluate", "expression": "%50", "decimalPlaces": 6})
        self.assertFalse(out["ok"])


class LazyMcpAndExpandedToolsTests(unittest.TestCase):
    def test_non_sympy_tools_never_import_sympy(self):
        """Verify backend lazy loading: searching, describing, unit conversion, geometry & prime factors never import SymPy."""
        script = """
import json, sys
from caveqis_mcp import dispatch
def req(method, params=None):
    return dispatch(json.dumps({"jsonrpc":"2.0","id":1,"method":method,"params":params or {}}).encode())
r1 = req("tools/list")
assert len(r1["result"]["tools"]) == 5
r2 = req("tools/call", {"name":"search_tools","arguments":{"query":"geometry"}})
assert r2["result"]["structuredContent"]["matched"] >= 2
r3 = req("tools/call", {"name":"describe_tool","arguments":{"name":"convert_units"}})
assert r3["result"]["structuredContent"]["tools"][0]["name"] == "convert_units"
r4 = req("tools/call", {"name":"call_tool","arguments":{"name":"convert_units","arguments":{"category":"length","value":2,"fromUnit":"km","toUnit":"m"}}})
assert r4["result"]["structuredContent"]["result"] == 2000.0
r5 = req("tools/call", {"name":"call_tool","arguments":{"name":"statistics_number_theory","arguments":{"operation":"prime_factors","n":360}}})
assert r5["result"]["structuredContent"]["factors"] == {"2":3,"3":2,"5":1}
assert "sympy" not in sys.modules, "SymPy was eagerly imported!"
print("LAZY_OK")
"""
        proc = subprocess.run(
            [sys.executable, "-c", script],
            cwd=str(Path(__file__).resolve().parents[1]),
            capture_output=True, text=True, check=True, timeout=15,
        )
        self.assertIn("LAZY_OK", proc.stdout)

    def test_on_demand_discovery_and_call_tool_meta(self):
        search = mcp_call("search_tools", domain="geometry")["result"]["structuredContent"]
        self.assertTrue(search["ok"])
        names = {t["name"] for t in search["tools"]}
        self.assertEqual(names, {"geometry_calculate", "prepare_geometry"})

        desc = mcp_call("describe_tool", names=["geometry_calculate", "app_control"])["result"]["structuredContent"]
        self.assertEqual(len(desc["tools"]), 2)

        routed = mcp_call("call_tool", name="evaluate_expression", arguments={"expression": "100 + 20%"})["result"]["structuredContent"]
        self.assertTrue(routed["ok"])
        self.assertEqual(routed["items"][0]["text"], "501/5")

    def test_prepare_graph_3d(self):
        res = mcp_call(
            "prepare_graph",
            mode="3d",
            expressions=["z = sin(sqrt(x^2 + y^2))", "x^2 + y^2 + z^2 <= 9"],
            view3d={"yaw": 0.8, "pitch": 0.5, "range": 6, "wireframe": True},
        )["result"]["structuredContent"]
        self.assertEqual(res["mode"], "3d")
        self.assertEqual(res["view3d"]["range"], 6)

    def test_geometry_calculate_all_ops(self):
        d = mcp_call("geometry_calculate", operation="distance", pointA=[0, 0, 0], pointB=[3, 4, 12])["result"]["structuredContent"]
        self.assertTrue(d["ok"])
        self.assertAlmostEqual(d["distance"], 13.0)

        tri = mcp_call("geometry_calculate", operation="triangle", pointA=[0, 0], pointB=[3, 0], pointC=[0, 4])["result"]["structuredContent"]
        self.assertTrue(tri["ok"])
        self.assertAlmostEqual(tri["area"], 6.0)
        self.assertAlmostEqual(tri["perimeter"], 12.0)
        self.assertAlmostEqual(tri["anglesDeg"]["A"], 90.0)
        self.assertEqual(tri["circumcenter"], [1.5, 2.0])

        plane = mcp_call("geometry_calculate", operation="plane", pointA=[1, 0, 0], pointB=[0, 1, 0], pointC=[0, 0, 1])["result"]["structuredContent"]
        self.assertTrue(plane["ok"])
        self.assertEqual(plane["normal"], [1.0, 1.0, 1.0])

        inter = mcp_call("geometry_calculate", operation="intersection", pointA=[0, 0], pointB=[2, 2], pointC=[0, 2], pointD=[2, 0])["result"]["structuredContent"]
        self.assertEqual(inter["intersections"], [[1.0, 1.0]])

        rot = mcp_call("geometry_calculate", operation="transform", transform="rotate", points=[[1, 0]], center=[0, 0], angleDeg=90)["result"]["structuredContent"]
        self.assertEqual(rot["points"], [[0.0, 1.0]])

        ref = mcp_call("geometry_calculate", operation="transform", transform="reflect", points=[[3, 2]], pointA=[0, 0], pointB=[0, 5])["result"]["structuredContent"]
        self.assertEqual(ref["points"], [[-3.0, 2.0]])

    def test_prepare_geometry(self):
        doc = mcp_call("prepare_geometry", objects=[
            {"id": "p1", "type": "point", "x": 0, "y": 0, "label": "A"},
            {"id": "p2", "type": "point", "x": 4, "y": 0, "label": "B"},
            {"id": "s1", "type": "segment", "a": "p1", "b": "p2"},
        ])["result"]["structuredContent"]
        self.assertTrue(doc["ok"])
        self.assertEqual(doc["format"], "caveqis-geometry")
        self.assertEqual(len(doc["objects"]), 3)

    def test_evaluate_table_2d_and_3d(self):
        t2d = mcp_call("evaluate_table", expressions=["x^2", "2*x + 50%"], xValues=["-1", "0", "2"])["result"]["structuredContent"]
        self.assertTrue(t2d["ok"])
        self.assertEqual(t2d["rowCount"], 3)
        self.assertEqual(t2d["rows"][2]["values"][0]["exact"], "4")
        self.assertEqual(t2d["rows"][2]["values"][1]["exact"], "9/2")

        t3d = mcp_call("evaluate_table", expressions=["z = x^2 + y^2"], xValues=["1", "3"], yValues=["2", "4"])["result"]["structuredContent"]
        self.assertTrue(t3d["ok"])
        self.assertEqual(t3d["rows"][1]["values"][0]["exact"], "25")

    def test_statistics_and_number_theory(self):
        desc = mcp_call("statistics_number_theory", operation="descriptive", values=[2, 4, 4, 4, 5, 5, 7, 9])["result"]["structuredContent"]
        self.assertAlmostEqual(desc["mean"], 5.0)
        self.assertAlmostEqual(desc["populationStdev"], 2.0)

        reg = mcp_call("statistics_number_theory", operation="regression", xValues=[1, 2, 3, 4], yValues=[3, 5, 7, 9])["result"]["structuredContent"]
        self.assertAlmostEqual(reg["slope"], 2.0)
        self.assertAlmostEqual(reg["intercept"], 1.0)
        self.assertAlmostEqual(reg["rSquared"], 1.0)

        dist = mcp_call("statistics_number_theory", operation="distribution", distribution="normal", x=0, mean=0, sigma=1)["result"]["structuredContent"]
        self.assertAlmostEqual(dist["cdf"], 0.5)

        pf = mcp_call("statistics_number_theory", operation="prime_factors", n=360)["result"]["structuredContent"]
        self.assertEqual(pf["factors"], {"2": 3, "3": 2, "5": 1})

        mod = mcp_call("statistics_number_theory", operation="modular", a=3, b=4, modulus=7)["result"]["structuredContent"]
        self.assertEqual(mod["powMod"], 4)
        self.assertEqual(mod["modularInverse"], 5)

        base = mcp_call("statistics_number_theory", operation="base_convert", value="FF", fromBase=16, toBase=2)["result"]["structuredContent"]
        self.assertEqual(base["result"], "11111111")

    def test_live_app_bridge_security_and_end_to_end(self):
        import app as web_app

        # 1. Security: missing/wrong auth returns 401; Origin header returns 403 (anti-CSRF)
        client = web_app.app.test_client()
        r_unauth = client.post("/api/live/command", json={"action": "navigate", "payload": {"page": "graph"}})
        self.assertEqual(r_unauth.status_code, 401)
        r_status_unauth = client.get("/api/live/status")
        self.assertEqual(r_status_unauth.status_code, 401)
        r_status_ok = client.get("/api/live/status", headers={"Authorization": f"Bearer {web_app._LIVE_BRIDGE_TOKEN}"})
        self.assertEqual(r_status_ok.status_code, 200)
        self.assertTrue(r_status_ok.get_json()["ok"])
        r_csrf = client.post(
            "/api/live/command",
            json={"action": "navigate", "payload": {"page": "graph"}},
            headers={"Authorization": f"Bearer {web_app._LIVE_BRIDGE_TOKEN}", "Origin": "https://evil.example"},
        )
        self.assertEqual(r_csrf.status_code, 403)

        # 2. When app is closed and auto-launch disabled, app_control returns typed error (no offline fallback)
        with tempfile.TemporaryDirectory() as tmpdir:
            missing_bridge = os.path.join(tmpdir, "nonexistent-bridge.json")
            old_env = os.environ.get("CAVEQIS_LIVE_BRIDGE_FILE")
            old_auto = os.environ.get("CAVEQIS_AUTO_LAUNCH")
            os.environ["CAVEQIS_LIVE_BRIDGE_FILE"] = missing_bridge
            os.environ["CAVEQIS_AUTO_LAUNCH"] = "0"
            try:
                stopped_call = mcp_call("app_control", action="calculate", expression="50% + 1")["result"]
                self.assertTrue(stopped_call["isError"])
                offline = stopped_call["structuredContent"]
                self.assertFalse(offline["ok"])
                self.assertFalse(offline["appliedToApp"])
                self.assertEqual(offline["kind"], "app_not_running")
                self.assertEqual(offline["bridge"]["autoLaunch"], False)
            finally:
                if old_env is None:
                    os.environ.pop("CAVEQIS_LIVE_BRIDGE_FILE", None)
                else:
                    os.environ["CAVEQIS_LIVE_BRIDGE_FILE"] = old_env
                if old_auto is None:
                    os.environ.pop("CAVEQIS_AUTO_LAUNCH", None)
                else:
                    os.environ["CAVEQIS_AUTO_LAUNCH"] = old_auto

        # 3. Live end-to-end delivery over loopback Waitress server + simulated UI poller
        from waitress import create_server
        with tempfile.TemporaryDirectory() as tmpdir:
            bridge_file = os.path.join(tmpdir, "live-bridge.json")
            old_env = os.environ.get("CAVEQIS_LIVE_BRIDGE_FILE")
            os.environ["CAVEQIS_LIVE_BRIDGE_FILE"] = bridge_file
            server = create_server(web_app.app, host="127.0.0.1", port=0, threads=4)
            port = server.effective_port
            web_app.register_live_bridge("127.0.0.1", port)
            t_srv = threading.Thread(target=server.run, daemon=True)
            t_srv.start()
            stop_poll = threading.Event()
            received = []

            def fake_ui_poller():
                import urllib.request
                opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
                while not stop_poll.is_set():
                    try:
                        with opener.open(f"http://127.0.0.1:{port}/api/live/poll", timeout=2) as resp:
                            data = json.loads(resp.read().decode("utf-8"))
                        for cmd in data.get("commands", []):
                            received.append(cmd)
                            ack_body = json.dumps({
                                "id": cmd["id"], "ok": True,
                                "state": {"view": "graph", "graphMode": "3d", "graphRows": ["z = x^2 + y^2"]},
                            }).encode("utf-8")
                            ack_req = urllib.request.Request(
                                f"http://127.0.0.1:{port}/api/live/ack",
                                data=ack_body, headers={"Content-Type": "application/json"}, method="POST",
                            )
                            with opener.open(ack_req, timeout=2):
                                pass
                    except Exception:
                        pass
                    time.sleep(0.08)

            t_ui = threading.Thread(target=fake_ui_poller, daemon=True)
            t_ui.start()
            try:
                time.sleep(0.2)
                live_res = mcp_call(
                    "app_control",
                    action="plot_graph",
                    mode="3d",
                    expressions=["z = x^2 + y^2"],
                )["result"]["structuredContent"]
                self.assertTrue(live_res["ok"])
                self.assertTrue(live_res["appliedToApp"])
                self.assertTrue(live_res["bridge"]["acknowledged"])
                self.assertEqual(len(received), 1)
                self.assertEqual(received[0]["action"], "plot_graph")
            finally:
                stop_poll.set()
                server.close()
                web_app.unregister_live_bridge()
                if old_env is None:
                    os.environ.pop("CAVEQIS_LIVE_BRIDGE_FILE", None)
                else:
                    os.environ["CAVEQIS_LIVE_BRIDGE_FILE"] = old_env

    def test_v280_on_demand_toggle_batch_typed_errors_and_auto_launch(self):
        # 1. CAVEQIS_MCP_ON_DEMAND env toggle (default 1 = 5 entry tools; 0 = all 18 tools)
        old_od = os.environ.get("CAVEQIS_MCP_ON_DEMAND")
        try:
            os.environ["CAVEQIS_MCP_ON_DEMAND"] = "1"
            od_list = dispatch(json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}).encode("utf-8"))
            self.assertEqual(len(od_list["result"]["tools"]), 5)
            os.environ["CAVEQIS_MCP_ON_DEMAND"] = "0"
            full_list = dispatch(json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}).encode("utf-8"))
            self.assertEqual(len(full_list["result"]["tools"]), 18)
        finally:
            if old_od is None:
                os.environ.pop("CAVEQIS_MCP_ON_DEMAND", None)
            else:
                os.environ["CAVEQIS_MCP_ON_DEMAND"] = old_od

        # 2. Chinese keyword & risk/limit search_tools
        zh_search = mcp_call("search_tools", query="几何", limit=5)["result"]["structuredContent"]
        self.assertTrue(zh_search["ok"])
        self.assertIn("prepare_geometry", {t["name"] for t in zh_search["tools"]})
        write_only = mcp_call("search_tools", risk="write")["result"]["structuredContent"]
        self.assertEqual({t["name"] for t in write_only["tools"]}, {"app_control", "caveqis_batch"})

        # 3. Typed error kind + hint
        bad = mcp_call("nonexistent_tool_xyz")
        self.assertEqual(bad["error"]["code"], -32602)
        self.assertEqual(bad["error"]["data"]["kind"], "unknown_tool")
        self.assertIn("search_tools", bad["error"]["data"]["hint"])

        # 4. caveqis_batch dry_run, $bind chaining, and $$ literal escape
        dry = mcp_call(
            "caveqis_batch",
            dry_run=True,
            steps=[
                {"tool": "convert_units", "args": {"category": "length", "value": 3, "fromUnit": "km", "toUnit": "m"}, "bind": "dist"},
                {"tool": "convert_units", "args": {"category": "length", "value": "$dist.result", "fromUnit": "m", "toUnit": "cm"}},
            ],
        )["result"]["structuredContent"]
        self.assertTrue(dry["ok"])
        self.assertTrue(dry["dry_run"])
        self.assertEqual(dry["stepCount"], 2)

        run_batch = mcp_call(
            "caveqis_batch",
            steps=[
                {"tool": "convert_units", "args": {"category": "length", "value": 3, "fromUnit": "km", "toUnit": "m"}, "bind": "dist"},
                {"tool": "convert_units", "args": {"category": "length", "value": "$dist.result", "fromUnit": "m", "toUnit": "cm"}},
                {"tool": "prepare_graph", "args": {"expressions": ["y = x^2"], "title": "$$Literal"}},
            ],
        )["result"]["structuredContent"]
        self.assertTrue(run_batch["ok"])
        self.assertEqual(run_batch["completed"], 3)
        self.assertAlmostEqual(run_batch["results"][1]["result"]["result"], 300000.0)
        self.assertEqual(run_batch["results"][2]["result"]["title"], "$Literal")

        # 5. Auto-launch invokes _ensure_live_bridge when CAVEQIS_AUTO_LAUNCH=1
        from unittest import mock
        import caveqis_mcp
        with tempfile.TemporaryDirectory() as tmpdir:
            missing_bridge = os.path.join(tmpdir, "missing.json")
            with mock.patch.dict(os.environ, {"CAVEQIS_LIVE_BRIDGE_FILE": missing_bridge, "CAVEQIS_AUTO_LAUNCH": "1"}):
                with mock.patch.object(
                    caveqis_mcp, "_ensure_live_bridge",
                    return_value={"ok": False, "launched": False, "reason": "executable_not_found", "hint": "Set CAVEQIS_APP_PATH"},
                ) as mocked_launch:
                    res = mcp_call("app_control", action="show")["result"]["structuredContent"]
                    self.assertFalse(res["ok"])
                    self.assertEqual(res["kind"], "launch_failed")
                    self.assertEqual(res["bridge"]["launchReason"], "executable_not_found")
                    mocked_launch.assert_called_once()


if __name__ == "__main__":
    unittest.main()
