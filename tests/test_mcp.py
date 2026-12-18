"""Verify tool results and the MCP transports used by packaged apps."""

import http.client
import json
from pathlib import Path
import subprocess
import sys
import unittest
from urllib.parse import urlsplit

from caveqis_mcp import dispatch, mobile_configuration


def request(method, params=None, identifier=1):
    message = {"jsonrpc": "2.0", "method": method}
    if identifier is not None:
        message["id"] = identifier
    if params is not None:
        message["params"] = params
    return json.dumps(message).encode("utf-8")


def call(name, /, **arguments):
    return dispatch(request("tools/call", {"name": name, "arguments": arguments}))


class ToolTests(unittest.TestCase):
    def test_exact_and_decimal(self):
        result = call("calculate", expression="1/3+2/5", decimalPlaces=6)["result"]
        self.assertFalse(result["isError"])
        item = result["structuredContent"]["items"][0]
        self.assertEqual((item["text"], item["approx"]), ("11/15", "0.733333"))

    def test_equation_and_graph_document(self):
        result = call("solve", expression="x^2=4", variables="x")["result"]["structuredContent"]
        self.assertTrue(result["ok"])
        self.assertIn("-2", result["items"][0]["text"])
        graph = call("prepare_graph", expressions=["y=a*x", "y=x^2"])["result"]["structuredContent"]
        self.assertEqual(graph["version"], 2)
        self.assertEqual(graph["rows"], [{"text": "y=a*x", "visible": True}, {"text": "y=x^2", "visible": True}])

    def test_schema_rejects_invalid_decimal_places(self):
        for value in (-1, 51, 4.5, True, "4"):
            with self.subTest(value=value):
                result = call("calculate", expression="pi", decimalPlaces=value)
                self.assertEqual(result["error"]["code"], -32602)

    def test_stdio_entry_and_initialization(self):
        program = Path(__file__).resolve().parents[1] / "caveqis_mcp.py"
        messages = [
            request("initialize", {"protocolVersion": "2025-11-25"}),
            request("notifications/initialized", identifier=None),
            request("tools/list", identifier=2),
        ]
        result = subprocess.run(
            [sys.executable, str(program)], input=b"\n".join(messages) + b"\n",
            capture_output=True, check=True, timeout=20,
        )
        initialized, listed = [json.loads(line) for line in result.stdout.splitlines()]
        self.assertEqual(result.stderr, b"")
        self.assertEqual(initialized["result"]["serverInfo"]["version"], "2.8.0")
        self.assertEqual(initialized["result"]["protocolVersion"], "2025-11-25")
        self.assertIn("search_tools", initialized["result"].get("instructions", ""))
        self.assertIn("caveqis_batch", initialized["result"].get("instructions", ""))
        # Default stdio mode exposes 5 lightweight on-demand entry tools (AutoCAD MCP paradigm).
        self.assertEqual(
            {entry["name"] for entry in listed["result"]["tools"]},
            {"search_tools", "describe_tool", "call_tool", "app_control", "caveqis_batch"},
        )
        # --all-tools (or CAVEQIS_MCP_ON_DEMAND=0) exposes the full 18-tool catalog.
        full_run = subprocess.run(
            [sys.executable, str(program), "--all-tools"], input=b"\n".join(messages) + b"\n",
            capture_output=True, check=True, timeout=20,
        )
        _, full_listed = [json.loads(line) for line in full_run.stdout.splitlines()]
        expected_tools = {
            "calculate", "evaluate_expression", "solve", "calculus", "matrix",
            "determinant", "solve_matrix_equation", "batch_calculate",
            "convert_units", "date_calculate", "prepare_graph",
            "geometry_calculate", "prepare_geometry", "evaluate_table",
            "statistics_number_theory", "app_control", "caveqis_batch", "list_capabilities",
        }
        self.assertEqual({entry["name"] for entry in full_listed["result"]["tools"]}, expected_tools)

    def test_enriched_math_tools(self):
        ev = call("evaluate_expression", expression="(x^2-1)/(x-1)", operation="cancel")["result"]["structuredContent"]
        self.assertTrue(ev["ok"])
        self.assertEqual(ev["items"][0]["text"], "x + 1")

        calc = call("calculus", operation="definite", expression="sin(x)", variables="x", lower="0", upper="pi")["result"]["structuredContent"]
        self.assertTrue(calc["ok"])
        self.assertEqual(calc["items"][0]["text"], "2")

        mat = call("matrix", operation="trace", matrixA="1,2\n3,4")["result"]["structuredContent"]
        self.assertTrue(mat["ok"])
        self.assertEqual(mat["items"][0]["text"], "5")

        det = call("determinant", operation="det", matrixA="a,2\n3,a")["result"]["structuredContent"]
        self.assertTrue(det["ok"])
        self.assertIn("a**2 - 6", det["items"][0]["text"])

        meq = call("solve_matrix_equation", equation="A*X=B", unknown="X",
                   matrices={"A": "1,0\n0,2", "B": "3\n4"})["result"]["structuredContent"]
        self.assertTrue(meq["ok"])
        self.assertIn("3", meq["items"][0]["text"])

        batch = call("batch_calculate", items=[
            {"category": "calculate", "operation": "evaluate", "expression": "2^10"},
            {"category": "calculate", "operation": "evaluate", "expression": "sqrt(9)"},
        ])["result"]["structuredContent"]
        self.assertTrue(batch["ok"])
        self.assertEqual(batch["count"], 2)
        self.assertEqual(batch["results"][0]["items"][0]["text"], "1024")
        self.assertEqual(batch["results"][1]["items"][0]["text"], "3")

    def test_units_date_graph_and_capabilities_tools(self):
        temp = call("convert_units", category="temperature", value=100, fromUnit="C", toUnit="F")["result"]["structuredContent"]
        self.assertTrue(temp["ok"])
        self.assertAlmostEqual(temp["result"], 212.0, places=6)

        data_conv = call("convert_units", category="data", value=2, fromUnit="GiB", toUnit="MiB")["result"]["structuredContent"]
        self.assertTrue(data_conv["ok"])
        self.assertAlmostEqual(data_conv["result"], 2048.0, places=6)

        diff = call("date_calculate", mode="difference", fromDate="2024-02-28", toDate="2024-03-01")["result"]["structuredContent"]
        self.assertTrue(diff["ok"])
        self.assertEqual(diff["totalDays"], 2)

        offset = call("date_calculate", mode="offset", startDate="2024-01-31", direction="add", months=1)["result"]["structuredContent"]
        self.assertTrue(offset["ok"])
        self.assertEqual(offset["resultDate"], "2024-02-29")

        graph = call("prepare_graph", expressions=["y=a*sin(x)"], title="Wave", sliders={"a": 2.5},
                     view={"x": 0, "y": 0, "span": 10})["result"]["structuredContent"]
        self.assertEqual(graph["title"], "Wave")
        self.assertEqual(graph["sliders"], {"a": 2.5})
        self.assertEqual(graph["view"]["span"], 10)

        caps = call("list_capabilities", section="all")["result"]["structuredContent"]
        self.assertTrue(caps["ok"])
        self.assertEqual(caps["version"], "2.8.0")
        self.assertIn("temperature", caps["units"])
        self.assertIn("calculate", caps["categories"])
        self.assertEqual(len(caps["tools"]), 18)

    def test_v2_english_defaults_steps_and_field_errors(self):
        # Default MCP output is English with optional lang="zh" and key intermediate steps.
        en_res = call("solve", expression="x^2 - 5*x + 6 = 0", variables="x")["result"]["structuredContent"]
        self.assertTrue(en_res["ok"])
        self.assertEqual(en_res["items"][0]["label"], "Solution set")
        self.assertTrue(en_res.get("steps"))
        self.assertEqual(en_res["steps"][0]["label"], "Standard form f(x) = 0")

        zh_res = call("solve", expression="x^2 - 5*x + 6 = 0", variables="x", lang="zh")["result"]["structuredContent"]
        self.assertEqual(zh_res["items"][0]["label"], "解集")

        # Field-level validation diagnostic names the invalid field and allowed enum values.
        bad_cat = call("calculate", category="basic", expression="1+1")
        self.assertEqual(bad_cat["error"]["code"], -32602)
        self.assertIn("category", bad_cat["error"]["message"])
        self.assertIn("calculate", bad_cat["error"]["message"])

        bad_mode = call("solve", expression="x=1", mode="exact")
        self.assertEqual(bad_mode["error"]["code"], -32602)
        self.assertIn("mode", bad_mode["error"]["message"])
        self.assertIn("solve", bad_mode["error"]["message"])

        # Schema exposes explicit category enum on calculate tool via --all-tools or describe_tool.
        described = call("describe_tool", name="calculate")["result"]["structuredContent"]["tools"]
        calc_tool = described[0]
        self.assertIn("calculate", calc_tool["inputSchema"]["properties"]["category"]["enum"])

    def test_v270_pinpoint_errors_and_new_graph_geometry_schemas(self):
        # Pinpoint syntax error carries column & token metadata
        err_calc = call("evaluate_expression", expression="sin(x))")["result"]["structuredContent"]
        self.assertFalse(err_calc["ok"])
        self.assertIn("error_detail", err_calc)
        self.assertEqual(err_calc["error_detail"]["column"], 7)
        self.assertEqual(err_calc["error_detail"]["token"], ")")

        # prepare_graph supports per-row styles and list curve families
        styled = call(
            "prepare_graph",
            expressions=["k = [1...4]", "y = k*x"],
            styles=[{}, {"color": "#ef4444", "lineStyle": "dashed", "lineWidth": 3, "opacity": 0.85}],
        )["result"]["structuredContent"]
        self.assertEqual(styled["rows"][1]["style"]["lineStyle"], "dashed")
        self.assertEqual(styled["rows"][1]["style"]["color"], "#ef4444")

        # prepare_geometry supports point_on, arc, tangent, expr_point, dashed, showLabel, and sliders
        geo = call(
            "prepare_geometry",
            sliders=[{"name": "a", "value": 1.0, "min": -6, "max": 6, "step": 0.1}],
            objects=[
                {"id": "o1", "type": "point", "x": 0, "y": 0, "label": "O"},
                {"id": "r1", "type": "point", "x": 2, "y": 0, "label": "R"},
                {"id": "c1", "type": "circle", "c": "o1", "p": "r1"},
                {"id": "g1", "type": "point_on", "host": "c1", "t": 1.0, "label": "P"},
                {"id": "t1", "type": "tangent", "circle": "c1", "p": "g1", "dashed": True, "showLabel": False},
                {"id": "arc1", "type": "arc", "c": "o1", "a": "r1", "b": "g1"},
                {"id": "ep1", "type": "expr_point", "xExpr": "3*cos(a)", "yExpr": "3*sin(a)"},
            ],
        )["result"]["structuredContent"]
        self.assertTrue(geo["ok"])
        self.assertEqual(len(geo["sliders"]), 1)
        self.assertEqual(geo["objects"][4]["dashed"], True)
        self.assertEqual(geo["objects"][4]["showLabel"], False)


class MobileTransportTests(unittest.TestCase):
    def test_authentication_and_token_rotation(self):
        configuration = json.loads(mobile_configuration(True))
        self.addCleanup(mobile_configuration, False)
        url = urlsplit(configuration["url"])
        self.assertEqual(url.hostname, "127.0.0.1")
        client = http.client.HTTPConnection(url.hostname, url.port, timeout=4)
        self.addCleanup(client.close)
        headers = {"Content-Type": "application/json", **configuration["headers"]}
        body = request("tools/list")

        def post(message, **options):
            client.request("POST", url.path, body, {**message, **options})
            result = client.getresponse()
            return result.status, result.read()

        self.assertEqual(post({"Content-Type": "application/json"})[0], 401)
        self.assertEqual(post(headers, Origin="https://example.test")[0], 403)
        self.assertEqual(post(headers, Host="example.test")[0], 403)
        status, result = post(headers)
        self.assertEqual(status, 200)
        self.assertEqual(len(json.loads(result)["result"]["tools"]), 5)
        client.request("GET", url.path, headers=headers)
        result = client.getresponse()
        self.assertEqual(result.status, 405)
        result.read()
        self.assertEqual(json.loads(mobile_configuration(False)), {"enabled": False})
        updated = json.loads(mobile_configuration(True))
        self.assertNotEqual(updated["headers"]["Authorization"], headers["Authorization"])


if __name__ == "__main__":
    unittest.main()
