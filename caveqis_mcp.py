"""CAVEQIS MCP tools and the authenticated, opt-in mobile transport."""

import calendar
from datetime import date, timedelta
import json
import math
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from urllib.parse import urlsplit
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import BoundedSemaphore, Lock, Thread
from time import monotonic, sleep

# Lazy-loaded calculation engine (SymPy is ONLY imported when a symbolic tool is actually called).
MAX_REQUEST_BYTES = 24 * 1024
MAX_RESULT_BYTES = 128 * 1024
_CALC_MODULE = None
_CALC_LOCK = Lock()


def _calc_mod():
    global _CALC_MODULE
    if _CALC_MODULE is None:
        with _CALC_LOCK:
            if _CALC_MODULE is None:
                import calculation as calc_module
                _CALC_MODULE = calc_module
    return _CALC_MODULE


VERSION = "2.8.0"
PROTOCOLS = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")
MAX_MESSAGE = MAX_REQUEST_BYTES + 4096
MCP_INSTRUCTIONS = (
    "CAVEQIS MCP provides offline symbolic/numerical math (SymPy), unit/date utilities, "
    "2D/3D graphing, analytic geometry, and live CAVEQIS desktop window control (foreground or background tray).\n"
    "Find tools with search_tools (English/Chinese keywords, domain, or risk), inspect schemas with describe_tool "
    "(name or names=[...]), and run them via call_tool.\n"
    "Listed directly in on-demand mode: search_tools, describe_tool, call_tool, app_control, caveqis_batch.\n"
    "Batch multi-step math or UI workflows in one round trip with caveqis_batch "
    "(supports dry_run schema validation and $bind references between steps).\n"
    "Live UI calls (app_control) work while CAVEQIS is minimized/in the background tray, and automatically "
    "launch CAVEQIS when CAVEQIS_AUTO_LAUNCH=1 (default).\n"
    "Errors include typed kind and hint fields; read them and fix the call instead of retrying unchanged."
)


def _env_bool(name, default):
    raw = os.environ.get(name)
    if raw is None or not str(raw).strip():
        return default
    val = str(raw).strip().lower()
    if val in ("1", "true", "yes", "on"):
        return True
    if val in ("0", "false", "no", "off"):
        return False
    return default


def _is_on_demand_mode(all_tools=None):
    if all_tools is not None:
        return not bool(all_tools)
    if _env_bool("CAVEQIS_MCP_ALL_TOOLS", False):
        return False
    return _env_bool("CAVEQIS_MCP_ON_DEMAND", True)


def _is_auto_launch_enabled(override=None):
    if isinstance(override, bool):
        return override
    return _env_bool("CAVEQIS_AUTO_LAUNCH", True)


def _is_auto_launch_background():
    return _env_bool("CAVEQIS_AUTO_LAUNCH_BACKGROUND", False)


def _auto_launch_timeout():
    raw = os.environ.get("CAVEQIS_AUTO_LAUNCH_TIMEOUT", "").strip()
    if not raw:
        return 15.0
    try:
        return min(30.0, max(3.0, float(raw)))
    except ValueError:
        return 15.0

TEXT = {"type": "string"}
DECIMALS = {"type": "integer", "minimum": 0, "maximum": 50}
ASSUMPTION = {"enum": ["complex", "real", "positive"]}
ANGLE = {"enum": ["rad", "deg"]}
LANG = {"enum": ["en", "zh"], "description": "Output language for labels, steps, notes, and errors (default: 'en')."}
FINITE_NUMBER = {"type": "number", "minimum": -1e15, "maximum": 1e15}
BOOL = {"type": "boolean"}

CATEGORIES = (
    "calculate", "determinant", "matrix", "integral",
    "derivative", "analysis", "series", "equations",
)
CATEGORY_OPERATIONS = {
    "calculate": ["evaluate", "simplify", "expand", "factor", "cancel", "trigsimp"],
    "determinant": ["det", "minor", "cofactor", "expand_row", "expand_column", "transpose", "product", "scale", "power", "inverse", "formula"],
    "matrix": ["add", "subtract", "multiply", "divide", "scale", "power", "inverse", "transpose", "adjoint", "rank", "trace", "rref", "eigen", "charpoly", "nullspace", "lu", "hadamard"],
    "integral": ["indefinite", "definite", "multiple", "formula"],
    "derivative": ["differentiate", "partial", "differential", "gradient", "hessian", "formula"],
    "analysis": ["limit", "formula"],
    "series": ["series", "summation", "formula"],
    "equations": ["equation_auto", "equation_solve", "equation_linear", "equation_system", "equation_numeric", "equation_ode", "equation_integral", "equation_matrix"],
}

MATH_INPUT = {
    "category": {
        "enum": list(CATEGORIES),
        "description": "Calculation category (default: 'calculate'). Allowed: calculate, determinant, matrix, integral, derivative, analysis, series, equations.",
    },
    "operation": {
        "type": "string",
        "description": "Operation within category (e.g. evaluate/simplify/expand/factor/cancel/trigsimp, det/minor/cofactor, multiply/inverse/rref/eigen/lu, differentiate/partial/gradient/hessian, indefinite/definite/multiple, limit/series/summation, equation_auto/equation_solve/equation_ode). Call list_capabilities(section='operations') for the full map.",
    },
    "expression": {"type": "string", "description": "Math expression or newline-separated equations."},
    "variables": {"type": "string", "description": "Variable(s), e.g. 'x', 'x, y', or 'x:2,y:1' for mixed partials."},
    "substitutions": {"type": "string", "description": "Optional substitutions, e.g. 'x=2, y=3'."},
    "matrixA": {"type": "string", "description": "Matrix A: comma-separated entries, newline or semicolon-separated rows (max 8x8)."},
    "matrixB": {"type": "string", "description": "Matrix B for binary matrix/determinant operations."},
    "matrixEquation": {"type": "string", "description": "JSON string for equation_matrix (prefer solve_matrix_equation tool)."},
    "bounds": {"type": "string", "description": "Multiple integral bounds: 1-3 lines of 'var,lower,upper' innermost first."},
    "lower": {"type": "string", "description": "Lower bound for definite integral or summation."},
    "upper": {"type": "string", "description": "Upper bound for definite integral or summation (supports 'oo')."},
    "point": {"type": "string", "description": "Limit or series expansion point."},
    "direction": {"enum": ["+-", "-", "+"], "description": "Limit direction ('+-', '+', or '-')."},
    "order": {"type": "string", "description": "Derivative or series expansion order."},
    "scalar": {"type": "string", "description": "Scalar multiplier k."},
    "power": {"type": "string", "description": "Matrix exponent n (-20 to 20)."},
    "row": {"type": "string", "description": "1-based row index for determinant minor/cofactor/expansion."},
    "column": {"type": "string", "description": "1-based column index for determinant minor/cofactor/expansion."},
    "angle": ANGLE,
    "assumption": ASSUMPTION,
    "decimalPlaces": DECIMALS,
    "lang": LANG,
}

EVALUATE_INPUT = {
    "expression": TEXT,
    "operation": {"enum": ["evaluate", "simplify", "expand", "factor", "cancel", "trigsimp"]},
    "angle": ANGLE,
    "assumption": ASSUMPTION,
    "decimalPlaces": DECIMALS,
    "lang": LANG,
}

EQUATION_INPUT = {
    "expression": TEXT, "variables": TEXT, "guesses": TEXT,
    "domain": {"enum": ["real", "complex"]}, "decimalPlaces": DECIMALS,
    "mode": {"enum": ["auto", "solve", "linear", "system", "numeric", "ode", "integral", "matrix"]},
    "matrixEquation": TEXT,
    "lang": LANG,
}

CALCULUS_OPS = (
    "differentiate", "partial", "differential", "gradient", "hessian",
    "indefinite", "definite", "multiple",
    "limit", "series", "summation",
)
CALCULUS_CATEGORY = {
    "differentiate": "derivative", "partial": "derivative", "differential": "derivative",
    "gradient": "derivative", "hessian": "derivative",
    "indefinite": "integral", "definite": "integral", "multiple": "integral",
    "limit": "analysis",
    "series": "series", "summation": "series",
}
CALCULUS_INPUT = {
    "operation": {"enum": list(CALCULUS_OPS)},
    "expression": TEXT,
    "variables": TEXT,
    "order": TEXT,
    "lower": TEXT,
    "upper": TEXT,
    "bounds": TEXT,
    "point": TEXT,
    "direction": {"enum": ["+-", "-", "+"]},
    "substitutions": TEXT,
    "assumption": ASSUMPTION,
    "decimalPlaces": DECIMALS,
    "lang": LANG,
}

MATRIX_OPS = (
    "add", "subtract", "multiply", "divide", "scale", "power", "inverse",
    "transpose", "adjoint", "rank", "trace", "rref", "eigen", "charpoly",
    "nullspace", "lu", "hadamard",
)
MATRIX_INPUT = {
    "operation": {"enum": list(MATRIX_OPS)},
    "matrixA": TEXT,
    "matrixB": TEXT,
    "scalar": TEXT,
    "power": TEXT,
    "assumption": ASSUMPTION,
    "decimalPlaces": DECIMALS,
    "lang": LANG,
}

DETERMINANT_OPS = (
    "det", "minor", "cofactor", "expand_row", "expand_column",
    "transpose", "product", "scale", "power", "inverse", "formula",
)
DETERMINANT_INPUT = {
    "operation": {"enum": list(DETERMINANT_OPS)},
    "matrixA": TEXT,
    "matrixB": TEXT,
    "expression": TEXT,
    "scalar": TEXT,
    "power": TEXT,
    "row": TEXT,
    "column": TEXT,
    "assumption": ASSUMPTION,
    "decimalPlaces": DECIMALS,
    "lang": LANG,
}

MATRIX_EQUATION_INPUT = {
    "equation": {"type": "string", "maxLength": 120},
    "unknown": {"type": "string", "maxLength": 4},
    "matrices": {
        "type": "object",
        "additionalProperties": {"type": "string", "maxLength": 4096},
        "maxProperties": 16,
    },
    "assumption": ASSUMPTION,
    "decimalPlaces": DECIMALS,
    "lang": LANG,
}

BATCH_ITEM_SCHEMA = {
    "type": "object",
    "properties": MATH_INPUT,
    "required": [],
    "additionalProperties": False,
}
BATCH_INPUT = {
    "items": {
        "type": "array",
        "items": BATCH_ITEM_SCHEMA,
        "minItems": 1,
        "maxItems": 12,
    },
    "lang": LANG,
}

GRAPH_ROW_STYLE = {
    "type": "object",
    "properties": {
        "color": {"type": "string", "maxLength": 16},
        "lineStyle": {"enum": ["solid", "dashed", "dotted"]},
        "lineWidth": {"type": "number", "minimum": 1, "maximum": 6},
        "opacity": {"type": "number", "minimum": 0.15, "maximum": 1},
    },
    "required": [],
    "additionalProperties": False,
}

GRAPH_INPUT = {
    "expressions": {
        "type": "array",
        "items": {"type": "string", "maxLength": 300},
        "minItems": 1,
        "maxItems": 16,
    },
    "styles": {
        "type": "array",
        "items": GRAPH_ROW_STYLE,
        "minItems": 0,
        "maxItems": 16,
        "description": "Optional per-expression curve style (color, lineStyle, lineWidth, opacity).",
    },
    "title": {"type": "string", "maxLength": 60},
    "sliders": {
        "type": "object",
        "additionalProperties": {"type": "number", "minimum": -1e6, "maximum": 1e6},
        "maxProperties": 24,
    },
    "view": {
        "type": "object",
        "properties": {
            "x": {"type": "number", "minimum": -1e8, "maximum": 1e8},
            "y": {"type": "number", "minimum": -1e8, "maximum": 1e8},
            "span": {"type": "number", "minimum": 1e-4, "maximum": 1e7},
            "xSpan": {"type": "number", "minimum": 0, "maximum": 1e7},
            "ySpan": {"type": "number", "minimum": 0, "maximum": 1e7},
        },
        "required": [],
        "additionalProperties": False,
    },
    "settings": {
        "type": "object",
        "properties": {
            "tMin": {"type": "number", "minimum": -1e5, "maximum": 1e5},
            "tMax": {"type": "number", "minimum": -1e5, "maximum": 1e5},
            "thetaMin": {"type": "number", "minimum": -1e5, "maximum": 1e5},
            "thetaMax": {"type": "number", "minimum": -1e5, "maximum": 1e5},
        },
        "required": [],
        "additionalProperties": False,
    },
    "options": {
        "type": "object",
        "properties": {"grid": BOOL, "intersections": BOOL, "trace": BOOL},
        "required": [],
        "additionalProperties": False,
    },
    "mode": {"enum": ["2d", "3d"], "description": "Graph dimension mode ('2d' or '3d', default: '2d')."},
    "view3d": {
        "type": "object",
        "properties": {
            "yaw": {"type": "number", "minimum": -100, "maximum": 100},
            "pitch": {"type": "number", "minimum": -1.45, "maximum": 1.45},
            "range": {"type": "number", "minimum": 0.5, "maximum": 10000},
            "zoom": {"type": "number", "minimum": 0.35, "maximum": 4},
            "wireframe": BOOL,
            "extrude2d": BOOL,
        },
        "required": [],
        "additionalProperties": False,
    },
}

POINT_COORDS = {
    "type": "array",
    "items": FINITE_NUMBER,
    "minItems": 2,
    "maxItems": 3,
}

GEOMETRY_OPS = (
    "distance", "line", "plane", "triangle", "circle", "sphere", "intersection", "transform",
)
GEOMETRY_INPUT = {
    "operation": {"enum": list(GEOMETRY_OPS), "description": "Analytic geometry operation (2D or 3D)."},
    "pointA": POINT_COORDS,
    "pointB": POINT_COORDS,
    "pointC": POINT_COORDS,
    "pointD": POINT_COORDS,
    "center": POINT_COORDS,
    "centerB": POINT_COORDS,
    "radius": {"type": "number", "minimum": 0, "maximum": 1e12},
    "radiusB": {"type": "number", "minimum": 0, "maximum": 1e12},
    "points": {
        "type": "array",
        "items": POINT_COORDS,
        "minItems": 1,
        "maxItems": 64,
    },
    "transform": {"enum": ["reflect", "rotate", "translate", "dilate"]},
    "angleDeg": {"type": "number", "minimum": -36000, "maximum": 36000},
    "factor": {"type": "number", "minimum": -1e6, "maximum": 1e6},
    "vector": POINT_COORDS,
    "decimalPlaces": DECIMALS,
}

PREPARE_GEOMETRY_OBJ = {
    "type": "object",
    "properties": {
        "id": {"type": "string", "maxLength": 40},
        "type": {"enum": [
            "point", "point_on", "expr_point", "midpoint", "segment", "line", "ray", "vector",
            "circle", "arc", "compass", "polygon", "perpendicular", "parallel", "tangent",
            "perp_bisector", "angle_bisector", "intersect", "distance", "angle",
            "reflect", "rotate", "translate", "dilate",
        ]},
        "label": {"type": "string", "maxLength": 40},
        "color": {"type": "string", "maxLength": 24},
        "visible": BOOL,
        "dashed": BOOL,
        "showLabel": BOOL,
        "x": FINITE_NUMBER,
        "y": FINITE_NUMBER,
        "t": FINITE_NUMBER,
        "a": {"type": "string", "maxLength": 40},
        "b": {"type": "string", "maxLength": 40},
        "c": {"type": "string", "maxLength": 40},
        "p": {"type": "string", "maxLength": 40},
        "v": {"type": "string", "maxLength": 40},
        "r1": {"type": "string", "maxLength": 40},
        "r2": {"type": "string", "maxLength": 40},
        "ref": {"type": "string", "maxLength": 40},
        "host": {"type": "string", "maxLength": 40},
        "circle": {"type": "string", "maxLength": 40},
        "target": {"type": "string", "maxLength": 40},
        "axis": {"type": "string", "maxLength": 40},
        "center": {"type": "string", "maxLength": 40},
        "vec": {"type": "string", "maxLength": 40},
        "xExpr": {"type": "string", "maxLength": 120},
        "yExpr": {"type": "string", "maxLength": 120},
        "branch": {"type": "integer", "minimum": 0, "maximum": 1},
        "angleDeg": {"type": "number", "minimum": -36000, "maximum": 36000},
        "factor": {"type": "number", "minimum": -1e6, "maximum": 1e6},
        "points": {"type": "array", "items": {"type": "string", "maxLength": 40}, "minItems": 3, "maxItems": 32},
    },
    "required": ["id", "type"],
    "additionalProperties": False,
}

PREPARE_GEOMETRY_SLIDER = {
    "type": "object",
    "properties": {
        "name": {"type": "string", "maxLength": 16},
        "value": FINITE_NUMBER,
        "min": FINITE_NUMBER,
        "max": FINITE_NUMBER,
        "step": {"type": "number", "minimum": 0.0001, "maximum": 1000},
    },
    "required": ["name", "value"],
    "additionalProperties": False,
}

PREPARE_GEOMETRY_INPUT = {
    "objects": {
        "type": "array",
        "items": PREPARE_GEOMETRY_OBJ,
        "minItems": 1,
        "maxItems": 100,
    },
    "sliders": {
        "type": "array",
        "items": PREPARE_GEOMETRY_SLIDER,
        "minItems": 0,
        "maxItems": 12,
        "description": "Optional embedded parameter sliders driving algebraic points in Geometry.",
    },
    "view": {
        "type": "object",
        "properties": {
            "cx": FINITE_NUMBER,
            "cy": FINITE_NUMBER,
            "scale": {"type": "number", "minimum": 12, "maximum": 300},
        },
        "required": [],
        "additionalProperties": False,
    },
}

TABLE_INPUT = {
    "expressions": {
        "type": "array",
        "items": {"type": "string", "maxLength": 400},
        "minItems": 1,
        "maxItems": 8,
    },
    "variable": {"type": "string", "maxLength": 24},
    "secondVariable": {"type": "string", "maxLength": 24},
    "xValues": {
        "type": "array",
        "items": {"type": "string", "maxLength": 64},
        "minItems": 1,
        "maxItems": 100,
    },
    "yValues": {
        "type": "array",
        "items": {"type": "string", "maxLength": 64},
        "minItems": 1,
        "maxItems": 100,
    },
    "start": FINITE_NUMBER,
    "step": {"type": "number", "minimum": 1e-12, "maximum": 1e12},
    "count": {"type": "integer", "minimum": 1, "maximum": 100},
    "substitutions": {"type": "string", "maxLength": 400},
    "angle": ANGLE,
    "decimalPlaces": DECIMALS,
}

STATS_NT_OPS = (
    "descriptive", "regression", "distribution", "combinatorics",
    "prime_factors", "gcd_lcm", "modular", "base_convert",
)
STATS_NT_INPUT = {
    "operation": {"enum": list(STATS_NT_OPS)},
    "values": {"type": "array", "items": FINITE_NUMBER, "minItems": 1, "maxItems": 500},
    "xValues": {"type": "array", "items": FINITE_NUMBER, "minItems": 2, "maxItems": 500},
    "yValues": {"type": "array", "items": FINITE_NUMBER, "minItems": 2, "maxItems": 500},
    "distribution": {"enum": ["normal", "binomial", "poisson"]},
    "x": FINITE_NUMBER,
    "mean": FINITE_NUMBER,
    "sigma": {"type": "number", "minimum": 1e-12, "maximum": 1e12},
    "n": {"type": "integer", "minimum": -1000000000000, "maximum": 1000000000000},
    "k": {"type": "integer", "minimum": 0, "maximum": 100000},
    "p": {"type": "number", "minimum": 0, "maximum": 1},
    "rate": {"type": "number", "minimum": 0, "maximum": 1e6},
    "a": {"type": "integer", "minimum": -1000000000000, "maximum": 1000000000000},
    "b": {"type": "integer", "minimum": -1000000, "maximum": 1000000000000},
    "modulus": {"type": "integer", "minimum": 2, "maximum": 1000000000000},
    "value": {"type": "string", "maxLength": 128},
    "fromBase": {"type": "integer", "minimum": 2, "maximum": 36},
    "toBase": {"type": "integer", "minimum": 2, "maximum": 36},
    "decimalPlaces": DECIMALS,
}

_DATA_PREFIXES = (
    ("k", "Ki"), ("M", "Mi"), ("G", "Gi"), ("T", "Ti"),
    ("P", "Pi"), ("E", "Ei"), ("Z", "Zi"), ("Y", "Yi"),
)
_DATA_UNITS = {"bit": 1 / 8, "nibble": 0.5, "B": 1.0}
for _idx, (_dec, _bin) in enumerate(_DATA_PREFIXES):
    _si = 1000.0 ** (_idx + 1)
    _iec = 1024.0 ** (_idx + 1)
    _DATA_UNITS[_dec + "bit"] = _si / 8.0
    _DATA_UNITS[_bin + "bit"] = _iec / 8.0
    _DATA_UNITS[_dec + "B"] = _si
    _DATA_UNITS[_bin + "B"] = _iec

UNIT_TABLE = {
    "volume": {
        "mL": 0.001, "cm³": 0.001, "L": 1.0, "m³": 1000.0,
        "tsp US": 3.785411784 / 768, "tbsp US": 3.785411784 / 256,
        "fl oz US": 3.785411784 / 128, "cup US": 3.785411784 / 16,
        "pt US": 3.785411784 / 8, "qt US": 3.785411784 / 4, "gal US": 3.785411784,
        "in³": (0.0254 ** 3) * 1000, "ft³": (0.3048 ** 3) * 1000, "yd³": (0.9144 ** 3) * 1000,
        "tsp UK": 4.54609 / 768, "tbsp UK": 4.54609 / 256,
        "fl oz UK": 4.54609 / 160, "pt UK": 4.54609 / 8, "qt UK": 4.54609 / 4, "gal UK": 4.54609,
    },
    "length": {
        "Å": 1e-10, "nm": 1e-9, "µm": 1e-6, "mm": 0.001, "cm": 0.01, "m": 1.0, "km": 1000.0,
        "in": 0.0254, "ft": 0.3048, "yd": 0.9144, "mi": 1609.344, "nmi": 1852.0,
    },
    "mass": {
        "ct": 0.0002, "mg": 1e-6, "cg": 1e-5, "dg": 0.0001, "g": 0.001, "dag": 0.01, "hg": 0.1,
        "kg": 1.0, "t": 1000.0, "oz": 0.028349523125, "lb": 0.45359237, "st": 6.35029318,
        "ton US": 907.18474, "ton UK": 1016.0469088,
    },
    "temperature": {"°C": 1.0, "°F": 1.0, "K": 1.0},
    "energy": {
        "eV": 1.602176634e-19, "J": 1.0, "kJ": 1000.0, "cal": 4.184, "kcal": 4184.0,
        "ft·lb": 1.3558179483314004, "BTU": 1055.05585262, "kWh": 3600000.0,
    },
    "area": {
        "mm²": 1e-6, "cm²": 1e-4, "m²": 1.0, "ha": 10000.0, "km²": 1e6,
        "in²": 0.0254 ** 2, "ft²": 0.3048 ** 2, "yd²": 0.9144 ** 2,
        "ac": 4046.8564224, "mi²": 1609.344 ** 2, "坪": 400.0 / 121.0,
    },
    "speed": {
        "cm/s": 0.01, "m/s": 1.0, "km/h": 1000.0 / 3600.0, "ft/s": 0.3048,
        "mph": 1609.344 / 3600.0, "kn": 1852.0 / 3600.0, "Mach": 340.3,
    },
    "time": {
        "µs": 1e-6, "ms": 0.001, "s": 1.0, "min": 60.0, "h": 3600.0,
        "d": 86400.0, "wk": 604800.0, "yr": 31557600.0,
    },
    "power": {
        "W": 1.0, "kW": 1000.0, "hp": 745.6998715822702,
        "ft·lb/min": 1.3558179483314004 / 60.0, "BTU/min": 1055.05585262 / 60.0,
    },
    "data": _DATA_UNITS,
    "pressure": {
        "atm": 101325.0, "bar": 100000.0, "kPa": 1000.0,
        "mmHg": 133.322387415, "Pa": 1.0, "psi": 6894.757293168,
    },
    "angle": {"°": 1.0, "rad": 180.0 / math.pi, "gon": 0.9},
}
_UNIT_ALIASES = {
    "c": "°C", "degc": "°C", "celsius": "°C",
    "f": "°F", "degf": "°F", "fahrenheit": "°F",
    "kelvin": "K",
    "deg": "°", "degree": "°", "degrees": "°",
    "radian": "rad", "radians": "rad", "grad": "gon", "gradian": "gon",
    "um": "µm", "us": "µs", "angstrom": "Å",
    "cm3": "cm³", "m3": "m³", "in3": "in³", "ft3": "ft³", "yd3": "yd³",
    "mm2": "mm²", "cm2": "cm²", "m2": "m²", "km2": "km²", "in2": "in²", "ft2": "ft²", "yd2": "yd²", "mi2": "mi²",
    "mps": "m/s", "kmh": "km/h", "kph": "km/h", "knot": "kn", "knots": "kn", "mach": "Mach",
    "ft-lb": "ft·lb", "ftlb": "ft·lb",
}

UNIT_INPUT = {
    "category": {"enum": list(UNIT_TABLE.keys())},
    "value": FINITE_NUMBER,
    "fromUnit": {"type": "string", "maxLength": 24},
    "toUnit": {"type": "string", "maxLength": 24},
    "decimalPlaces": DECIMALS,
}

DATE_INPUT = {
    "mode": {"enum": ["difference", "offset"]},
    "fromDate": {"type": "string", "maxLength": 16},
    "toDate": {"type": "string", "maxLength": 16},
    "startDate": {"type": "string", "maxLength": 16},
    "direction": {"enum": ["add", "subtract"]},
    "years": {"type": "integer", "minimum": 0, "maximum": 9999},
    "months": {"type": "integer", "minimum": 0, "maximum": 120000},
    "days": {"type": "integer", "minimum": 0, "maximum": 3650000},
}

CAPABILITIES_INPUT = {
    "section": {"enum": ["all", "tools", "operations", "units", "syntax"]},
}


def tool(name, description, properties, required=(), read_only=True):
    return {
        "name": name, "description": description,
        "inputSchema": {"type": "object", "properties": properties,
                        "required": list(required), "additionalProperties": False},
        "annotations": {"readOnlyHint": bool(read_only), "destructiveHint": False,
                        "idempotentHint": bool(read_only), "openWorldHint": False},
    }


APP_CONTROL_INPUT = {
    "action": {
        "enum": ["calculate", "plot_graph", "draw_geometry", "navigate", "get_state", "show", "hide"],
        "description": "Live UI action to run inside CAVEQIS (works in foreground or background tray; auto-launches CAVEQIS if closed when CAVEQIS_AUTO_LAUNCH=1).",
    },
    "page": {
        "enum": ["calculate", "equations", "date", "converter", "graph", "geometry", "settings"],
        "description": "Target page for action='navigate'.",
    },
    "category": {"enum": list(CATEGORIES)},
    "operation": {"type": "string", "maxLength": 64},
    "expression": {"type": "string", "maxLength": 4096},
    "variables": {"type": "string", "maxLength": 200},
    "lower": {"type": "string", "maxLength": 120},
    "upper": {"type": "string", "maxLength": 120},
    "bounds": {"type": "string", "maxLength": 400},
    "point": {"type": "string", "maxLength": 120},
    "direction": {"enum": ["+-", "-", "+"]},
    "order": {"type": "string", "maxLength": 24},
    "matrixA": {"type": "string", "maxLength": 4096},
    "matrixB": {"type": "string", "maxLength": 4096},
    "scalar": {"type": "string", "maxLength": 120},
    "power": {"type": "string", "maxLength": 24},
    "angle": ANGLE,
    "assumption": ASSUMPTION,
    "decimalPlaces": DECIMALS,
    "lang": LANG,
    "run": {"type": "boolean", "description": "When action='calculate', execute calculation immediately (default: true)."},
    "mode": {"enum": ["2d", "3d"], "description": "Graph dimension mode for action='plot_graph'."},
    "expressions": {
        "type": "array",
        "items": {"type": "string", "maxLength": 300},
        "minItems": 1,
        "maxItems": 16,
    },
    "styles": GRAPH_INPUT["styles"],
    "sliders": {
        "type": "object",
        "additionalProperties": {"type": "number", "minimum": -1e6, "maximum": 1e6},
        "maxProperties": 24,
    },
    "geoSliders": PREPARE_GEOMETRY_INPUT["sliders"],
    "view": {
        "type": "object",
        "additionalProperties": FINITE_NUMBER,
        "maxProperties": 8,
    },
    "view3d": GRAPH_INPUT["view3d"],
    "title": {"type": "string", "maxLength": 60},
    "objects": PREPARE_GEOMETRY_INPUT["objects"],
    "replace": {"type": "boolean", "description": "Replace existing graph/geometry contents (default: true)."},
    "autoLaunch": {"type": "boolean", "description": "Override CAVEQIS_AUTO_LAUNCH env var for this call (default: env CAVEQIS_AUTO_LAUNCH, true)."},
}

BATCH_STEP_SCHEMA = {
    "type": "object",
    "properties": {
        "tool": {"type": "string", "maxLength": 64, "description": "Target CAVEQIS tool name (cannot be caveqis_batch)."},
        "args": {"type": "object", "additionalProperties": True, "maxProperties": 32, "description": "Tool arguments; string values may reference earlier bound results as '$name' or '$name.field' ('$$' for literal '$')."},
        "bind": {"type": "string", "maxLength": 48, "description": "Optional binding name for this step's structuredContent result."},
    },
    "required": ["tool"],
    "additionalProperties": False,
}

CAVEQIS_BATCH_INPUT = {
    "steps": {
        "type": "array",
        "items": BATCH_STEP_SCHEMA,
        "minItems": 1,
        "maxItems": 20,
        "description": "Ordered list of tool calls executed in ONE round trip.",
    },
    "dry_run": {"type": "boolean", "description": "Validate every step against its real schema and execute nothing (default: false)."},
    "on_error": {"enum": ["stop", "continue"], "description": "'stop' (default) halts at the first failing step; 'continue' executes all remaining steps."},
    "verbose": {"type": "boolean", "description": "Return each step's full structuredContent (default: true; false returns compact summaries)."},
}

SEARCH_TOOLS_INPUT = {
    "query": {"type": "string", "maxLength": 120, "description": "Keyword(s) in English or Chinese to match tool names, domains, or descriptions (e.g. 'integral', '3d', '几何', 'matrix', 'unit', 'stats')."},
    "domain": {
        "enum": ["all", "app", "math", "calculus", "linear_algebra", "graph", "geometry", "utility", "statistics"],
        "description": "Optional domain filter (default: 'all').",
    },
    "risk": {
        "enum": ["any", "read", "write"],
        "description": "Filter by side-effect risk: 'any' (default), 'read' (pure offline math/query), or 'write' (live app UI control / batch).",
    },
    "limit": {
        "type": "integer",
        "minimum": 1,
        "maximum": 25,
        "description": "Maximum number of tool hits to return (default: 8, max: 25).",
    },
}

DESCRIBE_TOOL_INPUT = {
    "name": {"type": "string", "maxLength": 64, "description": "Single tool name to inspect."},
    "names": {
        "type": "array",
        "items": {"type": "string", "maxLength": 64},
        "minItems": 1,
        "maxItems": 16,
        "description": "Up to 16 tool names to inspect at once.",
    },
}


def _build_call_tool_input(tool_names):
    return {
        "name": {"enum": list(tool_names), "description": "Name of the CAVEQIS capability tool to invoke."},
        "arguments": {"type": "object", "additionalProperties": True, "maxProperties": 32, "description": "Arguments object matching describe_tool(name) schema."},
    }


TOOLS = [
    tool("calculate", "Evaluate exact or numerical expressions, matrices, derivatives, integrals, limits and series using CAVEQIS request fields.", MATH_INPUT),
    tool("evaluate_expression", "Evaluate, simplify, expand, factor, cancel rational expressions, or simplify trigonometry with optional rad/deg angle mode.", EVALUATE_INPUT, ["expression"]),
    tool("solve", "Solve one equation or multiple equations separated by newlines (auto, exact, linear, nonlinear system, numeric, ODE, Volterra integral, or matrix).", EQUATION_INPUT, ["expression"]),
    tool("calculus", "Compute derivatives, partial derivatives, total differentials, gradients, Hessians, indefinite/definite/multiple integrals, limits, Taylor/Laurent series, and summations.", CALCULUS_INPUT, ["operation", "expression"]),
    tool("matrix", "Perform exact or numerical matrix algebra (add, subtract, multiply, divide, scale, power, inverse, transpose, adjoint, rank, trace, rref, eigen, charpoly, nullspace, LU, Hadamard).", MATRIX_INPUT, ["operation", "matrixA"]),
    tool("determinant", "Compute determinants, minors, cofactors, row/column expansions, determinant identities, or determinant expressions.", DETERMINANT_INPUT, ["operation"]),
    tool("solve_matrix_equation", "Solve symbolic matrix product equations such as A*X*B=D or ABC=D for a single unknown matrix.", MATRIX_EQUATION_INPUT, ["equation", "unknown", "matrices"]),
    tool("batch_calculate", "Run up to 12 independent CAVEQIS calculations in one call within a shared 12-second time budget.", BATCH_INPUT, ["items"]),
    tool("convert_units", "Convert values offline across 12 physical unit categories (volume, length, mass, temperature, energy, area, speed, time, power, data, pressure, angle).", UNIT_INPUT, ["category", "value", "fromUnit", "toUnit"]),
    tool("date_calculate", "Calculate the exact calendar difference between two ISO dates (1601-01-01 to 9999-12-31) or add/subtract years, months, and days from a date.", DATE_INPUT, ["mode"]),
    tool("prepare_graph", "Create a version 2 graph document (2D or 3D) that can be imported into CAVEQIS, with expressions and optional title, mode, sliders, viewport, 3D view, ranges, and display options.", GRAPH_INPUT, ["expressions"]),
    tool("geometry_calculate", "Compute 2D and 3D analytic geometry: distances, midpoints, line/plane equations, triangle properties (angles, area, centroid, circumcenter, incenter), circles, spheres, intersections, and geometric transformations.", GEOMETRY_INPUT, ["operation"]),
    tool("prepare_geometry", "Create a validated caveqis-geometry JSON document with dynamic points, lines, circles, polygons, constructions, measurements, and transforms ready to import into the Geometry workspace.", PREPARE_GEOMETRY_INPUT, ["objects"]),
    tool("evaluate_table", "Evaluate 1 to 8 symbolic functions f(x) or surfaces f(x, y) over custom input values or a numeric range, returning exact and decimal table rows.", TABLE_INPUT, ["expressions"]),
    tool("statistics_number_theory", "Compute descriptive statistics, linear regression, normal/binomial/Poisson distributions, combinatorics (nPr/nCr/factorial), prime factorization, GCD/LCM, modular arithmetic, and base conversions.", STATS_NT_INPUT, ["operation"]),
    tool("app_control", "Control CAVEQIS desktop window live over the authenticated local bridge (foreground or background tray; auto-launches app when closed): calculate, plot 2D/3D graphs, draw Geometry shapes, switch tabs, show/hide window, or read state.", APP_CONTROL_INPUT, ["action"], read_only=False),
    tool("caveqis_batch", "Execute an ordered list of CAVEQIS tool calls in ONE round trip with optional dry_run validation and $bind result chaining.", CAVEQIS_BATCH_INPUT, ["steps"], read_only=False),
    tool("list_capabilities", "Inspect all supported CAVEQIS MCP tools, math operations, unit symbols, and syntax examples.", CAPABILITIES_INPUT),
]

TOOL_DOMAINS = {
    "app_control": "app",
    "caveqis_batch": "app",
    "calculate": "math",
    "evaluate_expression": "math",
    "solve": "math",
    "batch_calculate": "math",
    "calculus": "calculus",
    "matrix": "linear_algebra",
    "determinant": "linear_algebra",
    "solve_matrix_equation": "linear_algebra",
    "prepare_graph": "graph",
    "evaluate_table": "graph",
    "geometry_calculate": "geometry",
    "prepare_geometry": "geometry",
    "convert_units": "utility",
    "date_calculate": "utility",
    "list_capabilities": "utility",
    "statistics_number_theory": "statistics",
}

TOOL_RISK = {
    "app_control": "write",
    "caveqis_batch": "write",
}

TOOL_KEYWORDS = {
    "calculate": "计算 运算 表达式 通用 math eval",
    "evaluate_expression": "化简 展开 因式分解 三角 表达式 simplify expand factor",
    "solve": "方程 求解 方程组 微分方程 数值解 ode root equation",
    "calculus": "微积分 求导 偏导 积分 定积分 多重积分 极限 级数 求和 diff integrate limit series sum",
    "matrix": "矩阵 线性代数 特征值 逆矩阵 秩 迹 行最简 linear algebra eigen inverse rref",
    "determinant": "行列式 余子式 代数余子式 det cofactor minor",
    "solve_matrix_equation": "矩阵方程 axb matrix equation",
    "batch_calculate": "批量 计算 多表达式 batch math",
    "convert_units": "单位 换算 转换 长度 质量 温度 面积 体积 速度 数据 unit convert",
    "date_calculate": "日期 天数 相差 加减 date calendar",
    "prepare_graph": "图表 函数 图像 绘图 曲线 曲面 2d 3d 滑块 plot graph curve surface",
    "geometry_calculate": "几何 解析几何 距离 三角形 圆 球 平面 交点 变换 geometry triangle circle plane",
    "prepare_geometry": "几何画板 构图 点 线段 直线 圆 多边形 垂线 切线 滑块 geometry canvas draw",
    "evaluate_table": "数值表 函数表 自变量 因变量 table values",
    "statistics_number_theory": "统计 回归 分布 排列组合 质因数 最大公约数 模运算 进制 stats prime gcd base",
    "app_control": "窗口 控制 软件 实时 画图 绘制 显示 隐藏 后台 启动 live ui window plot draw show hide",
    "caveqis_batch": "批处理 批量 多步 组合 联动 预览 batch pipeline dry_run",
    "list_capabilities": "能力 列表 文档 语法 帮助 capabilities help syntax",
}

TOOL_BY_NAME = {item["name"]: item for item in TOOLS}

ENTRY_TOOLS = [
    tool("search_tools", "On-demand discovery: search CAVEQIS tools by keyword (English/Chinese), domain, or risk without loading all schemas upfront.", SEARCH_TOOLS_INPUT),
    tool("describe_tool", "On-demand schema loader: fetch full inputSchema, risk, and domain for 1 to 16 CAVEQIS tools by name.", DESCRIBE_TOOL_INPUT),
    tool("call_tool", "Invoke any CAVEQIS capability tool on demand by name and arguments (discover names with search_tools).", _build_call_tool_input(TOOL_BY_NAME.keys()), ["name", "arguments"], read_only=False),
    TOOL_BY_NAME["app_control"],
    TOOL_BY_NAME["caveqis_batch"],
]
ENTRY_TOOL_BY_NAME = {item["name"]: item for item in ENTRY_TOOLS}


def tool_result(outcome, is_error=False):
    text = json.dumps(outcome, ensure_ascii=False, allow_nan=False)
    if len(text.encode("utf-8")) > MAX_RESULT_BYTES:
        return tool_result({"ok": False, "error": "The result exceeds the response size limit."}, True)
    return {"content": [{"type": "text", "text": text}], "structuredContent": outcome, "isError": is_error}


def _describe_invalid(name, value, schema):
    if "enum" in schema:
        if value not in schema["enum"]:
            allowed = ", ".join(map(str, schema["enum"]))
            return f"Invalid '{name}': {value!r}. Allowed values: {allowed}."
        return None
    kind = schema.get("type")
    if kind == "string":
        if not isinstance(value, str):
            return f"Field '{name}' must be a string."
        limit = schema.get("maxLength", MAX_REQUEST_BYTES)
        if len(value) > limit:
            return f"Field '{name}' exceeds maximum length ({limit})."
        return None
    if kind == "integer":
        if type(value) is not int or not (schema["minimum"] <= value <= schema["maximum"]):
            return f"Field '{name}' must be an integer between {schema['minimum']} and {schema['maximum']}."
        return None
    if kind == "number":
        if type(value) not in (int, float) or not math.isfinite(value):
            return f"Field '{name}' must be a finite number."
        if ("minimum" in schema and value < schema["minimum"]) or ("maximum" in schema and value > schema["maximum"]):
            return f"Field '{name}' must be between {schema.get('minimum')} and {schema.get('maximum')}."
        return None
    if kind == "boolean":
        return None if type(value) is bool else f"Field '{name}' must be a boolean."
    if kind == "array":
        if not isinstance(value, list):
            return f"Field '{name}' must be an array."
        min_items = schema.get("minItems", 0)
        if not (min_items <= len(value) <= schema["maxItems"]):
            return f"Field '{name}' must contain between {min_items} and {schema['maxItems']} items."
        for idx, entry in enumerate(value):
            err = _describe_invalid(f"{name}[{idx}]", entry, schema["items"])
            if err:
                return err
        return None
    if kind == "object":
        if not isinstance(value, dict):
            return f"Field '{name}' must be an object."
        if "maxProperties" in schema and len(value) > schema["maxProperties"]:
            return f"Field '{name}' exceeds maximum property count ({schema['maxProperties']})."
        props = schema.get("properties")
        additional = schema.get("additionalProperties", False)
        if props is not None:
            for req in schema.get("required", ()):
                if req not in value:
                    return f"Missing required field '{name}.{req}'."
            for k, v in value.items():
                if not isinstance(k, str):
                    return f"Object keys in '{name}' must be strings."
                if k in props:
                    err = _describe_invalid(f"{name}.{k}", v, props[k])
                    if err:
                        return err
                elif isinstance(additional, dict):
                    err = _describe_invalid(f"{name}.{k}", v, additional)
                    if err:
                        return err
                else:
                    allowed = ", ".join(props.keys())
                    return f"Unknown field '{name}.{k}'. Allowed fields: {allowed}."
            return None
        if isinstance(additional, dict):
            for k, v in value.items():
                if not isinstance(k, str) or len(k) > 64:
                    return f"Keys in '{name}' must be strings of at most 64 characters."
                err = _describe_invalid(f"{name}.{k}", v, additional)
                if err:
                    return err
            return None
        if additional is True:
            for k in value.keys():
                if not isinstance(k, str) or len(k) > 64:
                    return f"Keys in '{name}' must be strings of at most 64 characters."
            return None
        return f"Invalid object schema for '{name}'."
    return f"Invalid value for '{name}'."


def valid_argument(value, schema):
    return _describe_invalid("argument", value, schema) is None


def _resolve_unit(category, raw_unit):
    units = UNIT_TABLE[category]
    text = raw_unit.strip()
    if text in units:
        return text
    alias = _UNIT_ALIASES.get(text.lower())
    if alias and alias in units:
        return alias
    for candidate in units:
        if candidate.lower() == text.lower():
            return candidate
    return None


def _run_convert_units(arguments):
    category = arguments["category"]
    value = float(arguments["value"])
    from_unit = _resolve_unit(category, arguments["fromUnit"])
    to_unit = _resolve_unit(category, arguments["toUnit"])
    if from_unit is None or to_unit is None:
        return tool_result({
            "ok": False,
            "error": f"Unsupported unit for {category}. Supported units: {', '.join(UNIT_TABLE[category].keys())}",
        }, True)
    if category == "temperature":
        if from_unit == "°F":
            celsius = (value - 32.0) * (5.0 / 9.0)
        elif from_unit == "K":
            celsius = value - 273.15
        else:
            celsius = value
        if to_unit == "°F":
            converted = celsius * (9.0 / 5.0) + 32.0
        elif to_unit == "K":
            converted = celsius + 273.15
        else:
            converted = celsius
    else:
        factors = UNIT_TABLE[category]
        converted = value if from_unit == to_unit else value * (factors[from_unit] / factors[to_unit])
    if not math.isfinite(converted):
        return tool_result({"ok": False, "error": "The converted value is out of range."}, True)
    decimals = arguments.get("decimalPlaces")
    formatted = f"{converted:.{decimals}f}" if decimals is not None else f"{converted:.12g}"
    return tool_result({
        "ok": True,
        "category": category,
        "input": value,
        "fromUnit": from_unit,
        "toUnit": to_unit,
        "result": converted,
        "formatted": formatted,
    })


def _parse_iso_date(raw):
    try:
        parsed = date.fromisoformat(raw.strip())
    except ValueError:
        return None
    if parsed.year < 1601 or parsed.year > 9999:
        return None
    return parsed


def _calendar_breakdown(start: date, end: date):
    if start > end:
        start, end = end, start
    years = end.year - start.year
    months = end.month - start.month
    days = end.day - start.day
    if days < 0:
        months -= 1
        prev_month = end.month - 1 or 12
        prev_year = end.year - (1 if end.month == 1 else 0)
        days += calendar.monthrange(prev_year, prev_month)[1]
    if months < 0:
        years -= 1
        months += 12
    return years, months, days


def _add_calendar_offset(base: date, sign: int, years: int, months: int, days: int):
    total_months = (base.year * 12 + (base.month - 1)) + sign * (years * 12 + months)
    target_year, month_zero = divmod(total_months, 12)
    target_month = month_zero + 1
    if target_year < 1601 or target_year > 9999:
        return None
    last_day = calendar.monthrange(target_year, target_month)[1]
    anchored = date(target_year, target_month, min(base.day, last_day))
    try:
        result = anchored + timedelta(days=sign * days)
    except OverflowError:
        return None
    if result.year < 1601 or result.year > 9999:
        return None
    return result


def _run_date_calculate(arguments):
    mode = arguments["mode"]
    if mode == "difference":
        from_raw = arguments.get("fromDate")
        to_raw = arguments.get("toDate")
        if not from_raw or not to_raw:
            raise ValueError
        d1 = _parse_iso_date(from_raw)
        d2 = _parse_iso_date(to_raw)
        if d1 is None or d2 is None:
            return tool_result({"ok": False, "error": "Dates must be valid ISO dates (YYYY-MM-DD) between 1601-01-01 and 9999-12-31."}, True)
        delta_days = (d2 - d1).days
        abs_days = abs(delta_days)
        years, months, days = _calendar_breakdown(d1, d2)
        weeks, rem_days = divmod(abs_days, 7)
        return tool_result({
            "ok": True,
            "mode": "difference",
            "fromDate": d1.isoformat(),
            "toDate": d2.isoformat(),
            "signedDays": delta_days,
            "totalDays": abs_days,
            "weeks": weeks,
            "remainingDays": rem_days,
            "breakdown": {"years": years, "months": months, "days": days},
        })
    start_raw = arguments.get("startDate")
    if not start_raw:
        raise ValueError
    base = _parse_iso_date(start_raw)
    if base is None:
        return tool_result({"ok": False, "error": "startDate must be a valid ISO date (YYYY-MM-DD) between 1601-01-01 and 9999-12-31."}, True)
    direction = arguments.get("direction", "add")
    sign = 1 if direction == "add" else -1
    target = _add_calendar_offset(
        base,
        sign,
        arguments.get("years", 0),
        arguments.get("months", 0),
        arguments.get("days", 0),
    )
    if target is None:
        return tool_result({"ok": False, "error": "The resulting date is outside the supported range, 1601-01-01 to 9999-12-31."}, True)
    return tool_result({
        "ok": True,
        "mode": "offset",
        "startDate": base.isoformat(),
        "direction": direction,
        "resultDate": target.isoformat(),
        "weekday": target.strftime("%A"),
        "isoWeekday": target.isoweekday(),
        "dayOfYear": target.timetuple().tm_yday,
        "isLeapYear": calendar.isleap(target.year),
    })


def _round_num(value, places=6):
    if not isinstance(value, (int, float)) or not math.isfinite(value):
        return None
    if abs(value) < 1e-12:
        return 0.0
    return round(float(value), min(12, max(0, int(places))))


def _point_vec(pt, dim=None):
    vec = [float(x) for x in pt]
    if dim == 3 and len(vec) == 2:
        vec.append(0.0)
    return vec


def _run_geometry_calculate(arguments):
    op = arguments["operation"]
    places = arguments.get("decimalPlaces", 6)
    r = lambda v: _round_num(v, places)

    if op == "distance":
        if "pointA" not in arguments or "pointB" not in arguments:
            raise ValueError("geometry_calculate(operation='distance') requires pointA and pointB.")
        dim = max(len(arguments["pointA"]), len(arguments["pointB"]))
        a, b = _point_vec(arguments["pointA"], dim), _point_vec(arguments["pointB"], dim)
        diff = [b[i] - a[i] for i in range(dim)]
        dist = math.sqrt(sum(d * d for d in diff))
        mid = [(a[i] + b[i]) / 2.0 for i in range(dim)]
        return tool_result({
            "ok": True, "operation": op, "dimension": dim,
            "distance": r(dist), "midpoint": [r(x) for x in mid],
            "vector": [r(x) for x in diff],
        })

    if op == "line":
        if "pointA" not in arguments or "pointB" not in arguments:
            raise ValueError("geometry_calculate(operation='line') requires pointA and pointB.")
        dim = max(len(arguments["pointA"]), len(arguments["pointB"]))
        a, b = _point_vec(arguments["pointA"], dim), _point_vec(arguments["pointB"], dim)
        diff = [b[i] - a[i] for i in range(dim)]
        length = math.sqrt(sum(d * d for d in diff))
        if length < 1e-12:
            return tool_result({"ok": False, "error": "pointA and pointB must be distinct."}, True)
        mid = [(a[i] + b[i]) / 2.0 for i in range(dim)]
        if dim == 2:
            # ax + by + c = 0
            ca, cb = -(b[1] - a[1]), (b[0] - a[0])
            cc = -(ca * a[0] + cb * a[1])
            slope = None if abs(diff[0]) < 1e-12 else r(diff[1] / diff[0])
            y_int = None if slope is None else r(a[1] - (diff[1] / diff[0]) * a[0])
            return tool_result({
                "ok": True, "operation": op, "dimension": 2,
                "length": r(length), "midpoint": [r(x) for x in mid],
                "slope": slope, "yIntercept": y_int,
                "standardForm": {"a": r(ca), "b": r(cb), "c": r(cc)},
                "equation": f"{r(ca)}*x + {r(cb)}*y + {r(cc)} = 0",
            })
        return tool_result({
            "ok": True, "operation": op, "dimension": 3,
            "length": r(length), "midpoint": [r(x) for x in mid],
            "direction": [r(x) for x in diff],
            "parametric": [f"{r(a[i])} + {r(diff[i])}*t" for i in range(3)],
        })

    if op == "plane":
        for req in ("pointA", "pointB", "pointC"):
            if req not in arguments:
                raise ValueError("geometry_calculate(operation='plane') requires pointA, pointB, and pointC.")
        a, b, c = (_point_vec(arguments[k], 3) for k in ("pointA", "pointB", "pointC"))
        u = [b[i] - a[i] for i in range(3)]
        v = [c[i] - a[i] for i in range(3)]
        n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
        norm = math.sqrt(sum(x * x for x in n))
        if norm < 1e-12:
            return tool_result({"ok": False, "error": "Points are collinear and do not define a unique plane."}, True)
        d = sum(n[i] * a[i] for i in range(3))
        return tool_result({
            "ok": True, "operation": op, "normal": [r(x) for x in n],
            "unitNormal": [r(x / norm) for x in n],
            "d": r(d), "distanceFromOrigin": r(abs(d) / norm),
            "equation": f"{r(n[0])}*x + {r(n[1])}*y + {r(n[2])}*z = {r(d)}",
        })

    if op == "triangle":
        for req in ("pointA", "pointB", "pointC"):
            if req not in arguments:
                raise ValueError("geometry_calculate(operation='triangle') requires pointA, pointB, and pointC.")
        dim = max(len(arguments["pointA"]), len(arguments["pointB"]), len(arguments["pointC"]))
        a, b, c = (_point_vec(arguments[k], dim) for k in ("pointA", "pointB", "pointC"))
        dist = lambda p, q: math.sqrt(sum((p[i] - q[i]) ** 2 for i in range(dim)))
        la, lb, lc = dist(b, c), dist(a, c), dist(a, b)
        if min(la, lb, lc) < 1e-12:
            return tool_result({"ok": False, "error": "Triangle vertices must be distinct."}, True)
        s_semi = (la + lb + lc) / 2.0
        area_sq = max(0.0, s_semi * (s_semi - la) * (s_semi - lb) * (s_semi - lc))
        area = math.sqrt(area_sq)
        if area < 1e-12:
            return tool_result({"ok": False, "error": "Triangle vertices are collinear."}, True)
        clamp = lambda v: max(-1.0, min(1.0, v))
        ang_a = math.degrees(math.acos(clamp((lb * lb + lc * lc - la * la) / (2 * lb * lc))))
        ang_b = math.degrees(math.acos(clamp((la * la + lc * lc - lb * lb) / (2 * la * lc))))
        ang_c = 180.0 - ang_a - ang_b
        centroid = [(a[i] + b[i] + c[i]) / 3.0 for i in range(dim)]
        perim = la + lb + lc
        incenter = [(la * a[i] + lb * b[i] + lc * c[i]) / perim for i in range(dim)]
        inradius = area / s_semi
        circumradius = (la * lb * lc) / (4.0 * area)
        out = {
            "ok": True, "operation": op, "dimension": dim,
            "sides": {"a": r(la), "b": r(lb), "c": r(lc)},
            "anglesDeg": {"A": r(ang_a), "B": r(ang_b), "C": r(ang_c)},
            "perimeter": r(perim), "area": r(area),
            "centroid": [r(x) for x in centroid],
            "incenter": [r(x) for x in incenter], "inradius": r(inradius),
            "circumradius": r(circumradius),
        }
        if dim == 2:
            det = 2.0 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]))
            if abs(det) > 1e-12:
                a2, b2, c2 = a[0] ** 2 + a[1] ** 2, b[0] ** 2 + b[1] ** 2, c[0] ** 2 + c[1] ** 2
                ux = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / det
                uy = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / det
                out["circumcenter"] = [r(ux), r(uy)]
        return tool_result(out)

    if op == "circle":
        if "center" in arguments and "radius" in arguments:
            cx, cy = _point_vec(arguments["center"])[:2]
            rad = float(arguments["radius"])
        elif all(k in arguments for k in ("pointA", "pointB", "pointC")):
            a, b, c = (_point_vec(arguments[k])[:2] for k in ("pointA", "pointB", "pointC"))
            det = 2.0 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]))
            if abs(det) < 1e-12:
                return tool_result({"ok": False, "error": "Points are collinear; no unique circle exists."}, True)
            a2, b2, c2 = a[0] ** 2 + a[1] ** 2, b[0] ** 2 + b[1] ** 2, c[0] ** 2 + c[1] ** 2
            cx = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / det
            cy = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / det
            rad = math.hypot(a[0] - cx, a[1] - cy)
        else:
            raise ValueError("geometry_calculate(operation='circle') requires (center and radius) or (pointA, pointB, pointC).")
        return tool_result({
            "ok": True, "operation": op,
            "center": [r(cx), r(cy)], "radius": r(rad),
            "diameter": r(2 * rad), "circumference": r(2 * math.pi * rad),
            "area": r(math.pi * rad * rad),
            "equation": f"(x - {r(cx)})^2 + (y - {r(cy)})^2 = {r(rad * rad)}",
        })

    if op == "sphere":
        if "center" not in arguments or "radius" not in arguments:
            raise ValueError("geometry_calculate(operation='sphere') requires center and radius.")
        cx, cy, cz = _point_vec(arguments["center"], 3)
        rad = float(arguments["radius"])
        return tool_result({
            "ok": True, "operation": op,
            "center": [r(cx), r(cy), r(cz)], "radius": r(rad),
            "surfaceArea": r(4 * math.pi * rad * rad),
            "volume": r((4.0 / 3.0) * math.pi * rad ** 3),
            "equation": f"(x - {r(cx)})^2 + (y - {r(cy)})^2 + (z - {r(cz)})^2 = {r(rad * rad)}",
        })

    if op == "intersection":
        # Support line-line (pointA-pointB vs pointC-pointD), line-circle (pointA-pointB vs center/radius), or circle-circle (center/radius vs centerB/radiusB)
        if all(k in arguments for k in ("center", "radius", "centerB", "radiusB")):
            c1, c2 = _point_vec(arguments["center"])[:2], _point_vec(arguments["centerB"])[:2]
            r1, r2 = float(arguments["radius"]), float(arguments["radiusB"])
            dx, dy = c2[0] - c1[0], c2[1] - c1[1]
            d = math.hypot(dx, dy)
            if d < 1e-12 or d > r1 + r2 + 1e-9 or d < abs(r1 - r2) - 1e-9:
                return tool_result({"ok": True, "operation": op, "kind": "circle-circle", "intersections": []})
            a = (r1 * r1 - r2 * r2 + d * d) / (2 * d)
            h = math.sqrt(max(0.0, r1 * r1 - a * a))
            xm, ym = c1[0] + a * dx / d, c1[1] + a * dy / d
            pts = [[r(xm), r(ym)]] if h < 1e-9 else [[r(xm - h * dy / d), r(ym + h * dx / d)], [r(xm + h * dy / d), r(ym - h * dx / d)]]
            return tool_result({"ok": True, "operation": op, "kind": "circle-circle", "intersections": pts})
        if all(k in arguments for k in ("pointA", "pointB", "center", "radius")):
            p1, p2 = _point_vec(arguments["pointA"])[:2], _point_vec(arguments["pointB"])[:2]
            cx, cy = _point_vec(arguments["center"])[:2]
            rad = float(arguments["radius"])
            dx, dy = p2[0] - p1[0], p2[1] - p1[1]
            length = math.hypot(dx, dy)
            if length < 1e-12:
                return tool_result({"ok": False, "error": "Line points must be distinct."}, True)
            a, b = -dy / length, dx / length
            c = -(a * p1[0] + b * p1[1])
            dist = a * cx + b * cy + c
            d2 = rad * rad - dist * dist
            if d2 < -1e-9:
                return tool_result({"ok": True, "operation": op, "kind": "line-circle", "intersections": []})
            fx, fy = cx - a * dist, cy - b * dist
            h = math.sqrt(max(0.0, d2))
            pts = [[r(fx), r(fy)]] if h < 1e-9 else [[r(fx - b * h), r(fy + a * h)], [r(fx + b * h), r(fy - a * h)]]
            return tool_result({"ok": True, "operation": op, "kind": "line-circle", "intersections": pts})
        if all(k in arguments for k in ("pointA", "pointB", "pointC", "pointD")):
            p1, p2 = _point_vec(arguments["pointA"])[:2], _point_vec(arguments["pointB"])[:2]
            p3, p4 = _point_vec(arguments["pointC"])[:2], _point_vec(arguments["pointD"])[:2]
            a1, b1 = p2[1] - p1[1], p1[0] - p2[0]
            c1 = a1 * p1[0] + b1 * p1[1]
            a2, b2 = p4[1] - p3[1], p3[0] - p4[0]
            c2 = a2 * p3[0] + b2 * p3[1]
            det = a1 * b2 - a2 * b1
            if abs(det) < 1e-12:
                return tool_result({"ok": True, "operation": op, "kind": "line-line", "intersections": [], "note": "Lines are parallel or coincident."})
            return tool_result({"ok": True, "operation": op, "kind": "line-line", "intersections": [[r((b2 * c1 - b1 * c2) / det), r((a1 * c2 - a2 * c1) / det)]]})
        raise ValueError("geometry_calculate(operation='intersection') requires (pointA..pointD), (pointA, pointB, center, radius), or (center, radius, centerB, radiusB).")

    if op == "transform":
        if "points" not in arguments or "transform" not in arguments:
            raise ValueError("geometry_calculate(operation='transform') requires points and transform.")
        kind = arguments["transform"]
        pts = [list(map(float, p)) for p in arguments["points"]]
        transformed = []
        if kind == "translate":
            if "vector" not in arguments:
                raise ValueError("transform='translate' requires vector.")
            vec = list(map(float, arguments["vector"]))
            for p in pts:
                dim = max(len(p), len(vec))
                pv, vv = _point_vec(p, dim), _point_vec(vec, dim)
                transformed.append([r(pv[i] + vv[i]) for i in range(dim)])
        elif kind == "dilate":
            if "factor" not in arguments:
                raise ValueError("transform='dilate' requires factor.")
            k = float(arguments["factor"])
            center = list(map(float, arguments.get("center", [0.0, 0.0])))
            for p in pts:
                dim = max(len(p), len(center))
                pv, cv = _point_vec(p, dim), _point_vec(center, dim)
                transformed.append([r(cv[i] + (pv[i] - cv[i]) * k) for i in range(dim)])
        elif kind == "rotate":
            if "angleDeg" not in arguments:
                raise ValueError("transform='rotate' requires angleDeg.")
            rad = math.radians(float(arguments["angleDeg"]))
            cs, sn = math.cos(rad), math.sin(rad)
            cx, cy = _point_vec(arguments.get("center", [0.0, 0.0]))[:2]
            for p in pts:
                dx, dy = p[0] - cx, p[1] - cy
                out_p = [r(cx + dx * cs - dy * sn), r(cy + dx * sn + dy * cs)]
                if len(p) == 3:
                    out_p.append(r(p[2]))
                transformed.append(out_p)
        elif kind == "reflect":
            if "pointA" not in arguments or "pointB" not in arguments:
                raise ValueError("transform='reflect' requires mirror line pointA and pointB.")
            p1, p2 = _point_vec(arguments["pointA"])[:2], _point_vec(arguments["pointB"])[:2]
            dx, dy = p2[0] - p1[0], p2[1] - p1[1]
            length = math.hypot(dx, dy)
            if length < 1e-12:
                return tool_result({"ok": False, "error": "Mirror line pointA and pointB must be distinct."}, True)
            a, b = -dy / length, dx / length
            c = -(a * p1[0] + b * p1[1])
            for p in pts:
                d = a * p[0] + b * p[1] + c
                out_p = [r(p[0] - 2 * a * d), r(p[1] - 2 * b * d)]
                if len(p) == 3:
                    out_p.append(r(p[2]))
                transformed.append(out_p)
        return tool_result({"ok": True, "operation": op, "transform": kind, "points": transformed})

    raise ValueError(f"Unsupported geometry operation: {op}")


def _run_prepare_geometry(arguments):
    objects = []
    for idx, raw in enumerate(arguments["objects"]):
        obj = dict(raw)
        obj.setdefault("visible", True)
        obj.setdefault("color", "#4f46e5")
        obj.setdefault("label", obj["id"])
        if obj["type"] == "point" and ("x" not in obj or "y" not in obj):
            raise ValueError(f"objects[{idx}] of type 'point' requires numeric x and y.")
        objects.append(obj)
    view = {"cx": 0, "cy": 0, "scale": 52}
    if "view" in arguments:
        view.update(arguments["view"])
    doc_out = {
        "ok": True,
        "format": "caveqis-geometry",
        "version": 1,
        "view": view,
        "objects": objects,
    }
    if "sliders" in arguments:
        doc_out["sliders"] = [dict(s) for s in arguments["sliders"]]
    return tool_result(doc_out)


def _run_evaluate_table(arguments):
    import sympy as sp
    from engine import InputError, Parser

    exprs_raw = [e.strip() for e in arguments["expressions"]]
    if not all(exprs_raw):
        raise ValueError("Each expression in 'expressions' must be non-empty.")
    var1_name = arguments.get("variable", "x").strip() or "x"
    var2_name = arguments.get("secondVariable", "y").strip() or "y"
    degrees = arguments.get("angle", "rad") == "deg"
    places = arguments.get("decimalPlaces", 6)

    parser = Parser(assumption="real", degrees=degrees)
    parsed_exprs = []
    for raw in exprs_raw:
        # Strip leading "y =" or "z =" if supplied
        cleaned = raw
        if "=" in cleaned:
            lhs, rhs = cleaned.split("=", 1)
            if lhs.strip() in ("y", "z", "f(x)", "f(x,y)", "f(x, y)"):
                cleaned = rhs.strip()
        try:
            parsed_exprs.append(parser.parse(cleaned))
        except InputError as exc:
            return tool_result({"ok": False, "error": f"Failed to parse '{raw}': {exc}"}, True)

    extra_subs = {}
    if arguments.get("substitutions"):
        for piece in arguments["substitutions"].split(","):
            if "=" in piece:
                k, v = piece.split("=", 1)
                extra_subs[parser.symbol(k.strip())] = parser.parse(v.strip())

    has_y = "yValues" in arguments
    if "xValues" in arguments:
        x_specs = arguments["xValues"]
        try:
            x_vals = [parser.parse(item) for item in x_specs]
        except InputError as exc:
            return tool_result({"ok": False, "error": f"Invalid xValues entry: {exc}"}, True)
        y_vals = None
        if has_y:
            if len(arguments["yValues"]) != len(x_vals):
                raise ValueError("yValues must have the same length as xValues.")
            try:
                y_vals = [parser.parse(item) for item in arguments["yValues"]]
            except InputError as exc:
                return tool_result({"ok": False, "error": f"Invalid yValues entry: {exc}"}, True)
    else:
        if "start" not in arguments or "step" not in arguments:
            raise ValueError("evaluate_table requires either xValues or (start and step).")
        start = float(arguments["start"])
        step = float(arguments["step"])
        count = int(arguments.get("count", 7))
        x_vals = [sp.Rational(str(round(start + i * step, 12))) for i in range(count)]
        y_vals = None

    sym1 = parser.symbol(var1_name)
    sym2 = parser.symbol(var2_name) if has_y else None
    rows = []
    for idx, xv in enumerate(x_vals):
        subs_map = dict(extra_subs)
        subs_map[sym1] = xv
        row_obj = {"x": str(xv)}
        try:
            xf = float(xv.evalf())
            if math.isfinite(xf):
                row_obj["xNumeric"] = _round_num(xf, places)
        except Exception:
            pass
        if has_y and y_vals is not None:
            yv = y_vals[idx]
            subs_map[sym2] = yv
            row_obj["y"] = str(yv)
            try:
                yf = float(yv.evalf())
                if math.isfinite(yf):
                    row_obj["yNumeric"] = _round_num(yf, places)
            except Exception:
                pass
        outputs = []
        for expr in parsed_exprs:
            try:
                val = sp.simplify(expr.subs(subs_map))
                num_val = None
                if val.is_number:
                    try:
                        fv = float(val.evalf(places + 6))
                        if math.isfinite(fv):
                            num_val = _round_num(fv, places)
                    except Exception:
                        num_val = None
                outputs.append({"exact": str(val), "decimal": num_val})
            except Exception:
                outputs.append({"exact": None, "decimal": None})
        row_obj["values"] = outputs
        rows.append(row_obj)

    return tool_result({
        "ok": True,
        "expressions": exprs_raw,
        "variable": var1_name,
        **({"secondVariable": var2_name} if has_y else {}),
        "rowCount": len(rows),
        "rows": rows,
    })


def _quantile(sorted_vals, p):
    idx = (len(sorted_vals) - 1) * p
    lo = math.floor(idx)
    hi = math.ceil(idx)
    w = idx - lo
    return sorted_vals[lo] * (1 - w) + sorted_vals[hi] * w


def _run_statistics_number_theory(arguments):
    op = arguments["operation"]
    places = arguments.get("decimalPlaces", 6)
    r = lambda v: _round_num(v, places)

    if op == "descriptive":
        if "values" not in arguments:
            raise ValueError("statistics_number_theory(operation='descriptive') requires values.")
        vals = [float(v) for v in arguments["values"]]
        n = len(vals)
        sv = sorted(vals)
        total = sum(vals)
        mean = total / n
        var_pop = sum((v - mean) ** 2 for v in vals) / n
        var_samp = sum((v - mean) ** 2 for v in vals) / (n - 1) if n > 1 else None
        q1, med, q3 = _quantile(sv, 0.25), _quantile(sv, 0.5), _quantile(sv, 0.75)
        return tool_result({
            "ok": True, "operation": op, "count": n, "sum": r(total),
            "mean": r(mean), "median": r(med), "min": r(sv[0]), "max": r(sv[-1]),
            "range": r(sv[-1] - sv[0]),
            "q1": r(q1), "q3": r(q3), "iqr": r(q3 - q1),
            "populationVariance": r(var_pop), "populationStdev": r(math.sqrt(var_pop)),
            "sampleVariance": r(var_samp) if var_samp is not None else None,
            "sampleStdev": r(math.sqrt(var_samp)) if var_samp is not None else None,
        })

    if op == "regression":
        if "xValues" not in arguments or "yValues" not in arguments:
            raise ValueError("statistics_number_theory(operation='regression') requires xValues and yValues.")
        xs, ys = [float(v) for v in arguments["xValues"]], [float(v) for v in arguments["yValues"]]
        if len(xs) != len(ys):
            raise ValueError("xValues and yValues must have the same length.")
        n = len(xs)
        mx, my = sum(xs) / n, sum(ys) / n
        sxx = sum((x - mx) ** 2 for x in xs)
        syy = sum((y - my) ** 2 for y in ys)
        sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
        if sxx < 1e-15:
            return tool_result({"ok": False, "error": "xValues have zero variance; linear regression is undefined."}, True)
        slope = sxy / sxx
        intercept = my - slope * mx
        corr = sxy / math.sqrt(sxx * syy) if syy > 1e-15 else 1.0
        return tool_result({
            "ok": True, "operation": op, "count": n,
            "slope": r(slope), "intercept": r(intercept),
            "r": r(corr), "rSquared": r(corr * corr),
            "equation": f"y = {r(slope)}*x + {r(intercept)}",
        })

    if op == "distribution":
        dist = arguments.get("distribution")
        if not dist or "x" not in arguments:
            raise ValueError("statistics_number_theory(operation='distribution') requires distribution and x.")
        x = float(arguments["x"])
        if dist == "normal":
            mu = float(arguments.get("mean", 0.0))
            sigma = float(arguments.get("sigma", 1.0))
            z = (x - mu) / sigma
            pdf = math.exp(-0.5 * z * z) / (sigma * math.sqrt(2.0 * math.pi))
            cdf = 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))
            return tool_result({"ok": True, "operation": op, "distribution": dist, "x": r(x), "mean": r(mu), "sigma": r(sigma), "pdf": r(pdf), "cdf": r(cdf)})
        if dist == "binomial":
            if "n" not in arguments or "p" not in arguments:
                raise ValueError("binomial distribution requires n and p.")
            n = int(arguments["n"])
            p = float(arguments["p"])
            k = int(round(x))
            if n < 0 or n > 1000 or abs(x - k) > 1e-9:
                return tool_result({"ok": False, "error": "Binomial distribution requires integer 0 <= n <= 1000 and integer x."}, True)
            pmf = math.comb(n, k) * (p ** k) * ((1.0 - p) ** (n - k)) if 0 <= k <= n else 0.0
            cdf = sum(math.comb(n, i) * (p ** i) * ((1.0 - p) ** (n - i)) for i in range(0, min(n, k) + 1)) if k >= 0 else 0.0
            return tool_result({"ok": True, "operation": op, "distribution": dist, "n": n, "p": r(p), "k": k, "pmf": r(pmf), "cdf": r(min(1.0, cdf))})
        if dist == "poisson":
            if "rate" not in arguments:
                raise ValueError("poisson distribution requires rate.")
            lam = float(arguments["rate"])
            k = int(round(x))
            if k < 0 or k > 1000 or abs(x - k) > 1e-9:
                return tool_result({"ok": False, "error": "Poisson distribution requires integer 0 <= x <= 1000."}, True)
            pmf = math.exp(-lam) if k == 0 else math.exp(k * math.log(lam) - lam - math.lgamma(k + 1)) if lam > 0 else (1.0 if k == 0 else 0.0)
            cdf = sum((math.exp(-lam) if i == 0 else math.exp(i * math.log(lam) - lam - math.lgamma(i + 1)) if lam > 0 else 0.0) for i in range(0, k + 1))
            return tool_result({"ok": True, "operation": op, "distribution": dist, "rate": r(lam), "k": k, "pmf": r(pmf), "cdf": r(min(1.0, cdf))})

    if op == "combinatorics":
        if "n" not in arguments:
            raise ValueError("statistics_number_theory(operation='combinatorics') requires n.")
        n = int(arguments["n"])
        if n < 0 or n > 1000:
            return tool_result({"ok": False, "error": "n must be an integer between 0 and 1000."}, True)
        out = {"ok": True, "operation": op, "n": n, "factorial": str(math.factorial(n))}
        if "k" in arguments:
            k = int(arguments["k"])
            if 0 <= k <= n:
                out["k"] = k
                out["nPr"] = str(math.perm(n, k))
                out["nCr"] = str(math.comb(n, k))
            else:
                out["k"] = k
                out["nPr"] = "0"
                out["nCr"] = "0"
        return tool_result(out)

    if op == "prime_factors":
        if "n" not in arguments:
            raise ValueError("statistics_number_theory(operation='prime_factors') requires integer n.")
        n = int(arguments["n"])
        if abs(n) < 2:
            return tool_result({"ok": True, "operation": op, "n": n, "isPrime": False, "factors": {}})
        # Pure-Python factorization (zero SymPy startup cost, fast for |n| <= 1e12).
        rem = abs(n)
        factors = {}
        for p in (2, 3):
            cnt = 0
            while rem % p == 0:
                rem //= p
                cnt += 1
            if cnt:
                factors[str(p)] = cnt
        d = 5
        while d * d <= rem:
            for step in (d, d + 2):
                if rem % step == 0:
                    cnt = 0
                    while rem % step == 0:
                        rem //= step
                        cnt += 1
                    factors[str(step)] = cnt
            d += 6
        if rem > 1:
            factors[str(rem)] = factors.get(str(rem), 0) + 1
        divisors_count = 1
        for e in factors.values():
            divisors_count *= (e + 1)
        is_prime = n > 1 and len(factors) == 1 and next(iter(factors.values())) == 1
        return tool_result({
            "ok": True, "operation": op, "n": n,
            "isPrime": is_prime,
            "factors": factors,
            "divisorCount": divisors_count,
        })

    if op == "gcd_lcm":
        if "values" not in arguments:
            raise ValueError("statistics_number_theory(operation='gcd_lcm') requires integer values.")
        ints = [int(v) for v in arguments["values"]]
        if any(abs(v - float(raw)) > 1e-9 for v, raw in zip(ints, arguments["values"])):
            return tool_result({"ok": False, "error": "All values for gcd_lcm must be integers."}, True)
        g = math.gcd(*ints)
        l = math.lcm(*ints)
        return tool_result({"ok": True, "operation": op, "values": ints, "gcd": g, "lcm": l})

    if op == "modular":
        if "a" not in arguments or "modulus" not in arguments:
            raise ValueError("statistics_number_theory(operation='modular') requires a and modulus.")
        a, m = int(arguments["a"]), int(arguments["modulus"])
        b = int(arguments.get("b", 1))
        out = {"ok": True, "operation": op, "a": a, "b": b, "modulus": m, "aModM": a % m}
        if b >= 0:
            out["powMod"] = pow(a, b, m)
        else:
            if math.gcd(a, m) != 1:
                return tool_result({"ok": False, "error": f"{a} has no modular inverse modulo {m}."}, True)
            out["powMod"] = pow(a, b, m)
        out["modularInverse"] = pow(a, -1, m) if math.gcd(a, m) == 1 else None
        return tool_result(out)

    if op == "base_convert":
        if "value" not in arguments or "fromBase" not in arguments or "toBase" not in arguments:
            raise ValueError("statistics_number_theory(operation='base_convert') requires value, fromBase, and toBase.")
        raw_val = arguments["value"].strip()
        fb, tb = int(arguments["fromBase"]), int(arguments["toBase"])
        try:
            num = int(raw_val, fb)
        except ValueError:
            return tool_result({"ok": False, "error": f"'{raw_val}' is not a valid base-{fb} integer."}, True)
        digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
        sign = "-" if num < 0 else ""
        mag = abs(num)
        if mag == 0:
            converted = "0"
        else:
            buf = []
            while mag > 0:
                mag, rem = divmod(mag, tb)
                buf.append(digits[rem])
            converted = sign + "".join(reversed(buf))
        return tool_result({"ok": True, "operation": op, "input": raw_val, "fromBase": fb, "toBase": tb, "decimal": str(num), "result": converted})

    raise ValueError(f"Unsupported statistics_number_theory operation: {op}")


def _run_list_capabilities(arguments):
    section = arguments.get("section", "all")
    payload = {"ok": True, "version": VERSION}
    if section in ("all", "tools"):
        payload["tools"] = [{"name": item["name"], "description": item["description"]} for item in TOOLS]
    if section in ("all", "operations"):
        payload["categories"] = CATEGORY_OPERATIONS
        payload["operations"] = {
            "evaluate_expression": ["evaluate", "simplify", "expand", "factor", "cancel", "trigsimp"],
            "solve": ["auto", "solve", "linear", "system", "numeric", "ode", "integral", "matrix"],
            "calculus": list(CALCULUS_OPS),
            "matrix": list(MATRIX_OPS),
            "determinant": list(DETERMINANT_OPS),
            "date_calculate": ["difference", "offset"],
            "geometry_calculate": list(GEOMETRY_OPS),
            "statistics_number_theory": list(STATS_NT_OPS),
        }
    if section in ("all", "units"):
        payload["units"] = {cat: list(units.keys()) for cat, units in UNIT_TABLE.items()}
    if section in ("all", "syntax"):
        payload["syntax"] = {
            "powers": "x^2 or x**2",
            "percent": "50% = 0.5, 200*15% = 30, 100+20% = 100.2",
            "roots": "sqrt(x), root(x, 3)",
            "logarithms": "ln(x), log(x, a), log10(x)",
            "calculus": "diff(f, x, n), integrate(f, x, a, b), limit(f, x, a), series(f, x, a, n), sum(a(n), n, 1, oo)",
            "matrices": "Comma-separated entries, newline or semicolon-separated rows (max 8x8)",
            "equations": "One equation per line; pass unknowns in variables (e.g. 'x, y' or 'y(x)')",
            "graph3d": "z = sin(sqrt(x^2+y^2)), (cos(t), sin(t), t/2), x^2+y^2+z^2=9, vector((1,2,3))",
        }
    return tool_result(payload)


_auto_launch_lock = Lock()
_BIND_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,47}$")
_BIND_REF_RE = re.compile(r"^\$([A-Za-z_][A-Za-z0-9_]{0,47})(?:\.([A-Za-z0-9_.-]+))?$")


def _default_live_bridge_path():
    override = os.environ.get("CAVEQIS_LIVE_BRIDGE_FILE", "").strip()
    if override:
        return Path(override)
    return Path.home() / ".caveqis" / "live-bridge.json"


def _read_bridge_descriptor():
    path = _default_live_bridge_path()
    if not path.is_file():
        return None, "app_not_running"
    try:
        info = json.loads(path.read_text(encoding="utf-8"))
        base_url = str(info.get("url", "")).rstrip("/")
        token = str(info.get("token", ""))
        parsed = urlsplit(base_url)
        if parsed.scheme != "http" or parsed.hostname not in ("127.0.0.1", "localhost") or not parsed.port or not token:
            return None, "invalid_bridge_descriptor"
        return (base_url, token), None
    except Exception:
        return None, "invalid_bridge_descriptor"


def _check_live_bridge_status(timeout=1.5):
    desc, err = _read_bridge_descriptor()
    if err or not desc:
        return {"connected": False, "active": False, "reason": err or "app_not_running"}
    base_url, token = desc
    try:
        req = urllib.request.Request(
            f"{base_url}/api/live/status",
            headers={"Authorization": f"Bearer {token}"},
            method="GET",
        )
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(req, timeout=timeout) as resp:
            reply = json.loads(resp.read().decode("utf-8"))
        return {"connected": True, "active": bool(reply.get("active")), **reply}
    except Exception:
        return {"connected": False, "active": False, "reason": "bridge_unreachable"}


def _find_caveqis_executable():
    explicit = os.environ.get("CAVEQIS_APP_PATH", "").strip()
    if explicit:
        candidate = Path(explicit).expanduser()
        if candidate.is_file():
            return candidate
        return None

    candidates = []
    exe_path = Path(sys.executable).resolve()
    if getattr(sys, "frozen", False) or exe_path.stem.lower() == "caveqis-engine":
        if os.name == "nt":
            if len(exe_path.parents) >= 3:
                candidates.append(exe_path.parents[2] / "CAVEQIS.exe")
        elif sys.platform == "darwin":
            if len(exe_path.parents) >= 3:
                candidates.append(exe_path.parents[2] / "MacOS" / "CAVEQIS")
        else:
            if len(exe_path.parents) >= 3:
                candidates.append(exe_path.parents[2] / "caveqis")

    if os.name == "nt":
        local_app = os.environ.get("LOCALAPPDATA", "")
        prog_files = os.environ.get("ProgramFiles", "")
        candidates.extend([
            Path(r"D:\CAVEQIS\CAVEQIS.exe"),
            Path(local_app) / "Programs" / "CAVEQIS" / "CAVEQIS.exe" if local_app else Path(),
            Path(prog_files) / "CAVEQIS" / "CAVEQIS.exe" if prog_files else Path(),
        ])
    elif sys.platform == "darwin":
        candidates.extend([
            Path("/Applications/CAVEQIS.app/Contents/MacOS/CAVEQIS"),
            Path.home() / "Applications" / "CAVEQIS.app" / "Contents" / "MacOS" / "CAVEQIS",
        ])
    else:
        found = shutil.which("caveqis")
        if found:
            candidates.append(Path(found))
        candidates.extend([
            Path("/opt/CAVEQIS/caveqis"),
            Path("/usr/bin/caveqis"),
        ])

    for cand in candidates:
        try:
            if str(cand) and cand.is_file():
                return cand
        except OSError:
            continue
    return None


def _ensure_live_bridge():
    """Launch CAVEQIS desktop app (if needed) and wait until its live bridge client is active."""
    with _auto_launch_lock:
        status = _check_live_bridge_status(timeout=1.2)
        if status.get("active"):
            return {"ok": True, "launched": False}

        exe = _find_caveqis_executable()
        if exe is None:
            return {
                "ok": False,
                "launched": False,
                "reason": "executable_not_found",
                "hint": "Set CAVEQIS_APP_PATH to the CAVEQIS executable, or start CAVEQIS manually.",
            }

        cmd = [str(exe)]
        if _is_auto_launch_background():
            cmd.append("--background")

        popen_kwargs = {
            "stdin": subprocess.DEVNULL,
            "stdout": subprocess.DEVNULL,
            "stderr": subprocess.DEVNULL,
            "close_fds": True,
        }
        if os.name == "nt":
            popen_kwargs["creationflags"] = (
                getattr(subprocess, "DETACHED_PROCESS", 0x00000008)
                | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200)
            )
        else:
            popen_kwargs["start_new_session"] = True

        try:
            subprocess.Popen(cmd, **popen_kwargs)
        except OSError as exc:
            return {
                "ok": False,
                "launched": False,
                "reason": "launch_failed",
                "error": str(exc),
                "hint": "Verify CAVEQIS_APP_PATH points to an executable CAVEQIS binary.",
            }

        deadline = monotonic() + _auto_launch_timeout()
        while monotonic() < deadline:
            sleep(0.25)
            st = _check_live_bridge_status(timeout=1.2)
            if st.get("active"):
                return {"ok": True, "launched": True, "executable": str(exe)}

        return {
            "ok": False,
            "launched": True,
            "executable": str(exe),
            "reason": "launch_timeout",
            "hint": "CAVEQIS started but did not become ready in time; retry once it finishes loading or raise CAVEQIS_AUTO_LAUNCH_TIMEOUT.",
        }


def _send_live_bridge_once(action, payload, wait_seconds=5.0):
    desc, err = _read_bridge_descriptor()
    if err or not desc:
        return {"connected": False, "reason": err or "app_not_running"}
    base_url, token = desc
    try:
        body = json.dumps({"action": action, "payload": payload, "waitSeconds": wait_seconds}, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(
            f"{base_url}/api/live/command",
            data=body,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {token}",
            },
            method="POST",
        )
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(req, timeout=max(2.0, wait_seconds + 1.5)) as resp:
            reply = json.loads(resp.read().decode("utf-8"))
        return {"connected": True, **reply}
    except Exception:
        return {"connected": False, "reason": "bridge_unreachable"}


def _send_live_bridge_command(action, payload, wait_seconds=5.0, auto_launch=None):
    """Send an authenticated command to a running local CAVEQIS window (auto-launching if enabled)."""
    result = _send_live_bridge_once(action, payload, wait_seconds=wait_seconds)
    if result.get("delivered"):
        return result

    allow_launch = _is_auto_launch_enabled(auto_launch)
    if not allow_launch:
        return {
            **result,
            "autoLaunch": False,
            "hint": "Start CAVEQIS desktop app or enable CAVEQIS_AUTO_LAUNCH=1 to auto-launch on demand.",
        }

    if result.get("reason") in ("app_not_running", "bridge_unreachable", "invalid_bridge_descriptor", "no_active_client"):
        launch = _ensure_live_bridge()
        if launch.get("ok"):
            retried = _send_live_bridge_once(action, payload, wait_seconds=wait_seconds)
            retried["autoLaunch"] = True
            retried["autoLaunched"] = bool(launch.get("launched"))
            return retried
        return {
            **result,
            "autoLaunch": True,
            "autoLaunched": bool(launch.get("launched")),
            "launchReason": launch.get("reason"),
            "hint": launch.get("hint", "Start CAVEQIS desktop app and retry."),
        }
    return result


def _run_search_tools(arguments):
    query = str(arguments.get("query", "")).strip().lower()
    domain = arguments.get("domain", "all")
    risk = arguments.get("risk", "any")
    limit = int(arguments.get("limit", 8))
    matches = []
    filtered_by_risk = 0
    for item in TOOLS:
        name = item["name"]
        t_domain = TOOL_DOMAINS.get(name, "utility")
        t_risk = TOOL_RISK.get(name, "read")
        if domain != "all" and t_domain != domain:
            continue
        keywords = TOOL_KEYWORDS.get(name, "")
        haystack = f"{name} {t_domain} {t_risk} {item['description']} {keywords}".lower()
        if query and not all(tok in haystack for tok in query.split()):
            continue
        if risk != "any" and t_risk != risk:
            filtered_by_risk += 1
            continue
        matches.append({
            "name": name,
            "domain": t_domain,
            "risk": t_risk,
            "description": item["description"],
        })
    limited = matches[:limit]
    return tool_result({
        "ok": True,
        "mode": "on_demand" if _is_on_demand_mode() else "all_tools",
        "totalAvailable": len(TOOLS),
        "matched": len(matches),
        "returned": len(limited),
        **({"filteredByRisk": filtered_by_risk} if filtered_by_risk else {}),
        "tools": limited,
        "hint": "Call describe_tool(name=... or names=[...]) for exact schema, then invoke via call_tool or caveqis_batch.",
    })


def _run_describe_tool(arguments):
    names = []
    if "name" in arguments:
        names.append(arguments["name"])
    if "names" in arguments:
        names.extend(arguments["names"])
    if not names:
        raise ValueError("describe_tool requires 'name' or 'names'.")
    described = []
    missing = []
    for n in dict.fromkeys(names):
        spec = TOOL_BY_NAME.get(n) or ENTRY_TOOL_BY_NAME.get(n)
        if spec:
            described.append({
                "name": spec["name"],
                "domain": TOOL_DOMAINS.get(spec["name"], "meta"),
                "risk": TOOL_RISK.get(spec["name"], "read"),
                "description": spec["description"],
                "inputSchema": spec["inputSchema"],
            })
        else:
            missing.append(n)
    if not described:
        available = ", ".join(TOOL_BY_NAME.keys())
        raise ValueError(f"Unknown tool(s): {', '.join(missing)}. Available: {available}.")
    return tool_result({"ok": True, "tools": described, **({"unknown": missing} if missing else {})})


def _live_app_unavailable(action, bridge):
    launch_reason = bridge.get("launchReason")
    reason = launch_reason or bridge.get("reason") or "app_not_running"
    kind = "launch_failed" if launch_reason else "app_not_running"
    error_msg = (
        f"Could not auto-launch CAVEQIS for app_control(action='{action}'): {launch_reason}."
        if launch_reason
        else f"CAVEQIS is not running for app_control(action='{action}') ({reason})."
    )
    hint = bridge.get("hint") or "Enable CAVEQIS_AUTO_LAUNCH=1 (default) or start CAVEQIS desktop app and retry."
    return tool_result({
        "ok": False,
        "action": action,
        "appliedToApp": False,
        "kind": kind,
        "error": error_msg,
        "hint": hint,
        "bridge": bridge,
    }, is_error=True)


def _run_app_control(arguments):
    action = arguments["action"]
    auto_launch = arguments.get("autoLaunch")
    if action in ("show", "hide"):
        bridge = _send_live_bridge_command(action, {}, wait_seconds=3.0, auto_launch=auto_launch)
        if not bridge.get("delivered"):
            return _live_app_unavailable(action, bridge)
        return tool_result({
            "ok": True,
            "action": action,
            "appliedToApp": True,
            "state": (bridge.get("ack") or {}).get("state"),
            "bridge": bridge,
        })

    if action == "navigate":
        page = arguments.get("page")
        if not page:
            raise ValueError("app_control(action='navigate') requires 'page'.")
        bridge = _send_live_bridge_command("navigate", {"page": page}, wait_seconds=3.0, auto_launch=auto_launch)
        if not bridge.get("delivered"):
            return _live_app_unavailable(action, bridge)
        return tool_result({
            "ok": True,
            "action": action,
            "page": page,
            "appliedToApp": True,
            "state": (bridge.get("ack") or {}).get("state"),
            "bridge": bridge,
        })

    if action == "get_state":
        bridge = _send_live_bridge_command("get_state", {}, wait_seconds=3.0, auto_launch=auto_launch)
        if not bridge.get("delivered"):
            return _live_app_unavailable(action, bridge)
        return tool_result({
            "ok": True,
            "action": action,
            "appliedToApp": True,
            "state": (bridge.get("ack") or {}).get("state"),
            "bridge": bridge,
        })

    if action == "plot_graph":
        if "expressions" not in arguments:
            raise ValueError("app_control(action='plot_graph') requires 'expressions'.")
        rows = [v.strip() for v in arguments["expressions"]]
        if not all(rows):
            raise ValueError("Each expression in 'expressions' must be non-empty.")
        styles = arguments.get("styles") or []
        doc_rows = []
        for idx, v in enumerate(rows):
            row_entry = {"text": v, "visible": True}
            if idx < len(styles) and isinstance(styles[idx], dict) and styles[idx]:
                row_entry["style"] = dict(styles[idx])
            doc_rows.append(row_entry)
        doc = {
            "version": 2,
            "mode": arguments.get("mode", "2d"),
            "rows": doc_rows,
            "sliders": dict(arguments.get("sliders", {})),
            "view": {"x": 0, "y": 0, "span": 13, "xSpan": 0, "ySpan": 0, **(arguments.get("view") or {})},
            "settings": {"tMin": 0, "tMax": math.tau, "thetaMin": 0, "thetaMax": math.tau},
            "options": {"grid": True, "intersections": True, "trace": True},
        }
        if "view3d" in arguments:
            doc["view3d"] = dict(arguments["view3d"])
        if "title" in arguments:
            doc["title"] = arguments["title"].strip()
        bridge = _send_live_bridge_command(
            "plot_graph",
            {"document": doc, "replace": arguments.get("replace", True)},
            wait_seconds=4.0,
            auto_launch=auto_launch,
        )
        if not bridge.get("delivered"):
            return _live_app_unavailable(action, bridge)
        return tool_result({
            "ok": True,
            "action": action,
            "appliedToApp": True,
            "document": doc,
            "state": (bridge.get("ack") or {}).get("state"),
            "bridge": bridge,
        })

    if action == "draw_geometry":
        if "objects" not in arguments:
            raise ValueError("app_control(action='draw_geometry') requires 'objects'.")
        prep_args = {"objects": arguments["objects"]}
        if "view" in arguments:
            prep_args["view"] = arguments["view"]
        if "geoSliders" in arguments:
            prep_args["sliders"] = arguments["geoSliders"]
        prep = _run_prepare_geometry(prep_args)
        doc = prep["structuredContent"]
        bridge = _send_live_bridge_command(
            "draw_geometry",
            {"document": doc, "replace": arguments.get("replace", True)},
            wait_seconds=4.0,
            auto_launch=auto_launch,
        )
        if not bridge.get("delivered"):
            return _live_app_unavailable(action, bridge)
        return tool_result({
            "ok": True,
            "action": action,
            "appliedToApp": True,
            "document": doc,
            "state": (bridge.get("ack") or {}).get("state"),
            "bridge": bridge,
        })

    if action == "calculate":
        calc_fields = {}
        for k in ("category", "operation", "expression", "variables", "lower", "upper", "bounds",
                  "point", "direction", "order", "matrixA", "matrixB", "scalar", "power",
                  "angle", "assumption", "decimalPlaces", "lang"):
            if k in arguments:
                calc_fields[k] = arguments[k]
        calc_fields.setdefault("category", "calculate")
        calc_fields.setdefault("lang", "en")
        run_now = arguments.get("run", True)
        bridge = _send_live_bridge_command(
            "calculate",
            {"fields": calc_fields, "run": run_now},
            wait_seconds=8.0,
            auto_launch=auto_launch,
        )
        if not bridge.get("delivered"):
            return _live_app_unavailable(action, bridge)
        ack_result = (bridge.get("ack") or {}).get("result")
        return tool_result({
            "ok": bool(ack_result.get("ok", True)) if isinstance(ack_result, dict) else True,
            "action": action,
            "appliedToApp": True,
            "fields": calc_fields,
            "result": ack_result,
            "state": (bridge.get("ack") or {}).get("state"),
            "bridge": bridge,
        })

    raise ValueError(f"Unsupported app_control action: {action}")


def _validate_tool_arguments(tool_name, schema, arguments):
    properties = schema["properties"]
    for req in schema["required"]:
        if req not in arguments:
            raise ValueError(f"Missing required parameter '{req}' for tool '{tool_name}'.")
    for key, value in arguments.items():
        if key not in properties:
            allowed = ", ".join(properties.keys())
            raise ValueError(f"Unknown parameter '{key}' for tool '{tool_name}'. Allowed parameters: {allowed}.")
        err = _describe_invalid(key, value, properties[key])
        if err:
            raise ValueError(err)


def _lookup_bound_value(bindings, name, dotted_path):
    if name not in bindings:
        raise ValueError(f"Unknown batch binding '${name}'. Define bind='{name}' on an earlier step first.")
    current = bindings[name]
    if not dotted_path:
        return current
    for part in dotted_path.split("."):
        if isinstance(current, dict):
            if part not in current:
                raise ValueError(f"Field '{part}' not found in binding '${name}.{dotted_path}'.")
            current = current[part]
        elif isinstance(current, list):
            if not part.isdigit():
                raise ValueError(f"List index '{part}' must be a non-negative integer in '${name}.{dotted_path}'.")
            idx = int(part)
            if idx < 0 or idx >= len(current):
                raise ValueError(f"List index {idx} out of range in '${name}.{dotted_path}'.")
            current = current[idx]
        else:
            raise ValueError(f"Cannot traverse '{part}' on scalar value in '${name}.{dotted_path}'.")
    return current


def _resolve_batch_value(value, bindings, depth=0):
    if depth > 8:
        raise ValueError("Batch argument nesting exceeds maximum depth (8).")
    if isinstance(value, str):
        if value.startswith("$$"):
            return "$" + value[2:]
        match = _BIND_REF_RE.match(value)
        if match:
            return _lookup_bound_value(bindings, match.group(1), match.group(2))
        return value
    if isinstance(value, list):
        return [_resolve_batch_value(item, bindings, depth + 1) for item in value]
    if isinstance(value, dict):
        return {k: _resolve_batch_value(v, bindings, depth + 1) for k, v in value.items()}
    return value


def _contains_binding_ref(value, depth=0):
    if depth > 8:
        return False
    if isinstance(value, str):
        return bool(not value.startswith("$$") and _BIND_REF_RE.match(value))
    if isinstance(value, list):
        return any(_contains_binding_ref(v, depth + 1) for v in value)
    if isinstance(value, dict):
        return any(_contains_binding_ref(v, depth + 1) for v in value.values())
    return False


def _run_caveqis_batch(arguments):
    steps = arguments["steps"]
    dry_run = bool(arguments.get("dry_run", False))
    on_error = arguments.get("on_error", "stop")
    verbose = bool(arguments.get("verbose", True))

    planned_bindings = set()
    validated_steps = []
    for idx, step in enumerate(steps):
        target = step["tool"]
        if target in ("caveqis_batch", "call_tool"):
            raise ValueError(f"steps[{idx}].tool cannot be '{target}'; invoke the target capability tool directly.")
        definition = TOOL_BY_NAME.get(target) or ENTRY_TOOL_BY_NAME.get(target)
        if not definition:
            available = ", ".join(TOOL_BY_NAME.keys())
            raise ValueError(f"steps[{idx}]: unknown tool {target!r}. Available tools: {available}.")
        raw_args = step.get("args")
        if raw_args is None:
            raw_args = {}
        if not isinstance(raw_args, dict):
            raise ValueError(f"steps[{idx}].args must be a JSON object.")
        bind_name = step.get("bind")
        if bind_name is not None and not _BIND_NAME_RE.match(bind_name):
            raise ValueError(f"steps[{idx}].bind {bind_name!r} must match [A-Za-z_][A-Za-z0-9_]*.")
        if not _contains_binding_ref(raw_args):
            _validate_tool_arguments(target, definition["inputSchema"], raw_args)
        else:
            # Verify any referenced bindings were declared by earlier steps.
            def _check_refs(val, d=0):
                if d > 8:
                    return
                if isinstance(val, str) and not val.startswith("$$"):
                    m = _BIND_REF_RE.match(val)
                    if m and m.group(1) not in planned_bindings:
                        raise ValueError(f"steps[{idx}]: references '${m.group(1)}' before it is bound by an earlier step.")
                elif isinstance(val, list):
                    for it in val:
                        _check_refs(it, d + 1)
                elif isinstance(val, dict):
                    for it in val.values():
                        _check_refs(it, d + 1)
            _check_refs(raw_args)
        if bind_name:
            planned_bindings.add(bind_name)
        validated_steps.append({"index": idx, "tool": target, "args": raw_args, "bind": bind_name})

    if dry_run:
        return tool_result({
            "ok": True,
            "dry_run": True,
            "stepCount": len(validated_steps),
            "steps": [{"index": s["index"], "tool": s["tool"], "bind": s["bind"], "valid": True} for s in validated_steps],
            "hint": "All steps passed schema validation. Re-run with dry_run=false to execute.",
        })

    bindings = {}
    results = []
    any_error = False
    for step in validated_steps:
        idx = step["index"]
        target = step["tool"]
        bind_name = step["bind"]
        try:
            resolved_args = _resolve_batch_value(step["args"], bindings)
            outcome = call_tool({"name": target, "arguments": resolved_args})
            structured = outcome.get("structuredContent")
            step_ok = not bool(outcome.get("isError"))
            if bind_name and structured is not None:
                bindings[bind_name] = structured
            entry = {"index": idx, "tool": target, "ok": step_ok}
            if bind_name:
                entry["bind"] = bind_name
            if verbose:
                entry["result"] = structured
            else:
                entry["summary"] = (
                    structured.get("items", [{}])[0].get("text")
                    if isinstance(structured, dict) and isinstance(structured.get("items"), list) and structured["items"]
                    else (structured.get("result") if isinstance(structured, dict) and "result" in structured else step_ok)
                )
            results.append(entry)
            if not step_ok:
                any_error = True
                if on_error == "stop":
                    break
        except ValueError as exc:
            any_error = True
            results.append({
                "index": idx,
                "tool": target,
                "ok": False,
                "kind": "validation_error",
                "error": str(exc),
                "hint": f"Inspect describe_tool(name='{target}') and fix steps[{idx}].args.",
            })
            if on_error == "stop":
                break
        except Exception as exc:
            any_error = True
            results.append({
                "index": idx,
                "tool": target,
                "ok": False,
                "kind": "execution_error",
                "error": str(exc),
                "hint": "Check step inputs and retry after fixing the failing step.",
            })
            if on_error == "stop":
                break

    return tool_result({
        "ok": not any_error,
        "completed": len(results),
        "total": len(validated_steps),
        "results": results,
    }, is_error=any_error)


def call_tool(params):
    tool_name = params.get("name")
    arguments = params.get("arguments", {})
    if not isinstance(arguments, dict):
        raise ValueError("Tool 'arguments' must be a JSON object.")

    # Handle meta on-demand entry tools first (zero SymPy overhead)
    if tool_name in ("search_tools", "describe_tool", "call_tool"):
        meta_def = ENTRY_TOOL_BY_NAME[tool_name]
        _validate_tool_arguments(tool_name, meta_def["inputSchema"], arguments)
        if tool_name == "search_tools":
            return _run_search_tools(arguments)
        if tool_name == "describe_tool":
            return _run_describe_tool(arguments)
        return call_tool({"name": arguments["name"], "arguments": arguments["arguments"]})

    definition = TOOL_BY_NAME.get(tool_name)
    if not definition:
        available = ", ".join(TOOL_BY_NAME.keys())
        raise ValueError(f"Unknown tool {tool_name!r}. Available tools: {available}.")
    _validate_tool_arguments(tool_name, definition["inputSchema"], arguments)

    name = definition["name"]
    if name == "app_control":
        return _run_app_control(arguments)
    if name == "caveqis_batch":
        return _run_caveqis_batch(arguments)
    if name == "prepare_graph":
        rows = [value.strip() for value in arguments["expressions"]]
        if not all(rows):
            raise ValueError("Each expression in 'expressions' must be non-empty string.")
        view = {"x": 0, "y": 0, "span": 13, "xSpan": 0, "ySpan": 0}
        if "view" in arguments:
            view.update(arguments["view"])
        settings = {"tMin": 0, "tMax": math.tau, "thetaMin": 0, "thetaMax": math.tau}
        if "settings" in arguments:
            settings.update(arguments["settings"])
        if settings["tMin"] >= settings["tMax"] or settings["thetaMin"] >= settings["thetaMax"]:
            raise ValueError("In 'settings', tMin must be < tMax and thetaMin must be < thetaMax.")
        options = {"grid": True, "intersections": True, "trace": True}
        if "options" in arguments:
            options.update(arguments["options"])
        styles = arguments.get("styles") or []
        doc_rows = []
        for idx, value in enumerate(rows):
            row_entry = {"text": value, "visible": True}
            if idx < len(styles) and isinstance(styles[idx], dict) and styles[idx]:
                row_entry["style"] = dict(styles[idx])
            doc_rows.append(row_entry)
        document = {
            "version": 2,
            "rows": doc_rows,
            "sliders": dict(arguments.get("sliders", {})),
            "view": view,
            "settings": settings,
            "options": options,
        }
        if "mode" in arguments:
            document["mode"] = arguments["mode"]
        if "view3d" in arguments:
            document["view3d"] = dict(arguments["view3d"])
        if "title" in arguments:
            document["title"] = arguments["title"].strip()
        return tool_result(document)

    if name == "geometry_calculate":
        return _run_geometry_calculate(arguments)
    if name == "prepare_geometry":
        return _run_prepare_geometry(arguments)
    if name == "evaluate_table":
        return _run_evaluate_table(arguments)
    if name == "statistics_number_theory":
        return _run_statistics_number_theory(arguments)
    if name == "convert_units":
        return _run_convert_units(arguments)
    if name == "date_calculate":
        return _run_date_calculate(arguments)
    if name == "list_capabilities":
        return _run_list_capabilities(arguments)

    calc = _calc_mod()
    if name == "batch_calculate":
        batch_lang = arguments.get("lang", "en")
        deadline = monotonic() + 12.0
        results = []
        any_error = False
        for idx, item in enumerate(arguments["items"]):
            payload_item = dict(item)
            payload_item.setdefault("lang", batch_lang)
            if not calc.valid_calculation(payload_item):
                raise ValueError(f"Invalid calculation object at items[{idx}].")
            remaining = deadline - monotonic()
            if remaining <= 0.05:
                outcome = calc.localize_outcome(
                    {"ok": False, "error": "计算超过 12 秒已停止，请减小问题规模或简化表达式。"},
                    payload_item["lang"],
                )
            else:
                outcome = calc.compute_bounded(payload_item, seconds=remaining, wait_timeout=min(remaining, 10.0))
            if not outcome.get("ok"):
                any_error = True
            results.append(outcome)
        return tool_result({"ok": not any_error, "count": len(results), "results": results}, any_error)

    data = dict(arguments)
    data.setdefault("lang", "en")
    if name == "evaluate_expression":
        data["category"] = "calculate"
        data.setdefault("operation", "evaluate")
    elif name == "solve":
        data.update(category="equations", operation="equation_" + data.pop("mode", "auto"))
    elif name == "calculus":
        op = data["operation"]
        data["category"] = CALCULUS_CATEGORY[op]
    elif name == "matrix":
        data["category"] = "matrix"
    elif name == "determinant":
        data["category"] = "determinant"
    elif name == "solve_matrix_equation":
        payload_obj = {
            "equation": data.pop("equation"),
            "unknown": data.pop("unknown"),
            "matrices": data.pop("matrices"),
        }
        encoded = json.dumps(payload_obj, ensure_ascii=False)
        if len(encoded.encode("utf-8")) > MAX_REQUEST_BYTES:
            raise ValueError("Encoded matrix equation exceeds the 24 KB limit.")
        data["category"] = "equations"
        data["operation"] = "equation_matrix"
        data["matrixEquation"] = encoded

    if not calc.valid_calculation(data):
        raise ValueError("Invalid calculation fields.")
    outcome = calc.compute_bounded(data, wait_timeout=10.0)
    return tool_result(outcome, not outcome["ok"])


def error(code, message, request_id=None, data=None):
    err = {"code": code, "message": message}
    if data is not None:
        err["data"] = data
    return {"jsonrpc": "2.0", "id": request_id, "error": err}


def _classify_value_error(detail):
    low = detail.lower()
    if low.startswith("unknown tool"):
        return "unknown_tool", "Call search_tools(query=...) to discover valid tool names."
    if "unknown parameter" in low or "missing required" in low or "invalid" in low or "must be" in low:
        return "validation_error", "Call describe_tool(name=...) to inspect the exact schema and fix the parameters."
    return "validation_error", "Review the error message and fix the call arguments instead of retrying unchanged."


def dispatch(raw, all_tools=None):
    on_demand = _is_on_demand_mode(all_tools)
    try:
        message = json.loads(raw.decode("utf-8"))
    except (ValueError, RecursionError):
        return error(-32700, "Parse error", data={"kind": "parse_error", "hint": "Send valid UTF-8 JSON-RPC 2.0."})
    if not isinstance(message, dict) or message.get("jsonrpc") != "2.0" or not isinstance(message.get("method"), str):
        return error(-32600, "Invalid request", data={"kind": "invalid_request", "hint": "Include jsonrpc='2.0' and string method."})
    if "id" not in message:
        return None
    request_id = message["id"]
    if type(request_id) not in (str, int):
        return error(-32600, "Invalid request", data={"kind": "invalid_request", "hint": "Request id must be a string or integer."})
    method = message["method"]
    params = message.get("params", {})
    if not isinstance(params, dict):
        return error(-32602, "Invalid parameters", request_id, data={"kind": "validation_error", "hint": "params must be a JSON object."})
    try:
        if method == "initialize":
            version = params.get("protocolVersion")
            outcome = {
                "protocolVersion": version if version in PROTOCOLS else PROTOCOLS[0],
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "CAVEQIS", "version": VERSION},
                "instructions": MCP_INSTRUCTIONS,
            }
        elif method == "ping":
            outcome = {}
        elif method == "tools/list":
            outcome = {"tools": ENTRY_TOOLS if on_demand else TOOLS}
        elif method == "tools/call":
            outcome = call_tool(params)
        else:
            return error(-32601, "Method not found", request_id, data={"kind": "method_not_found", "hint": "Supported methods: initialize, ping, tools/list, tools/call."})
    except ValueError as exc:
        detail = str(exc).strip() or "Invalid parameters"
        kind, hint = _classify_value_error(detail)
        return error(-32602, detail, request_id, data={"kind": kind, "hint": hint})
    except (ArithmeticError, RecursionError):
        return error(-32602, "Invalid parameters", request_id, data={"kind": "math_domain_error", "hint": "Reduce expression size or check arithmetic domain."})
    return {"jsonrpc": "2.0", "id": request_id, "result": outcome}


def encode(value):
    return json.dumps(value, allow_nan=False).encode("utf-8")


def stdio(all_tools=None):
    # Strictly lazy-loaded: SymPy is NOT imported until a symbolic tool is invoked.
    if all_tools is None:
        if "--all-tools" in sys.argv[1:]:
            all_tools = True
        elif "--on-demand" in sys.argv[1:]:
            all_tools = False
    source, destination = sys.stdin.buffer, sys.stdout.buffer
    while raw := source.readline(MAX_MESSAGE + 1):
        if len(raw) > MAX_MESSAGE:
            while raw and not raw.endswith(b"\n"):
                raw = source.readline(MAX_MESSAGE + 1)
            response = error(-32600, "Request exceeds the size limit")
        else:
            response = dispatch(raw, all_tools=all_tools)
        if response is not None:
            destination.write(encode(response) + b"\n")
            destination.flush()


class _MCPHandler(BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(4)
        super().setup()

    def log_message(self, _format, *_args):
        pass  # Request or bearer token data never reaches the app logs.

    def reply(self, status, payload=None):
        body = encode(payload) if payload is not None else b""
        self.send_response(status)
        if body:
            self.send_header("Content-Type", "application/json")
        if status == 401:
            self.send_header("WWW-Authenticate", "Bearer")
        if status == 405:
            self.send_header("Allow", "POST")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def authorized(self):
        if self.path != "/mcp":
            self.reply(404)
            return False
        if self.headers.get_all("Host") != [self.server.authority] or self.headers.get_all("Origin"):
            self.reply(403)
            return False
        provided = self.headers.get_all("Authorization") or []
        if len(provided) != 1 or not secrets.compare_digest(provided[0].encode("latin-1"), self.server.authorization):
            self.reply(401)
            return False
        return True

    def do_GET(self):
        if self.authorized():
            self.reply(405)

    do_DELETE = do_GET
    do_OPTIONS = do_GET

    def do_POST(self):
        if not self.authorized():
            return
        version = self.headers.get("MCP-Protocol-Version")
        if version and version not in PROTOCOLS[:3]:
            self.reply(400)
            return
        length = self.headers.get_all("Content-Length") or []
        if (self.headers.get_all("Transfer-Encoding") or len(length) != 1 or not length[0].isascii()
                or not length[0].isdigit() or len(length[0]) > 7):
            self.reply(400)
            return
        size = int(length[0])
        if size > MAX_MESSAGE:
            self.reply(413)
            return
        if self.headers.get_content_type() != "application/json":
            self.reply(415)
            return
        body = self.rfile.read(size)
        if len(body) != size:
            self.reply(400)
            return
        response = dispatch(body)
        self.reply(202 if response is None else 200, response)


class _MobileServer(ThreadingHTTPServer):
    request_queue_size = 4
    daemon_threads = True

    def __init__(self):
        super().__init__(("127.0.0.1", 0), _MCPHandler)
        self.token = secrets.token_urlsafe(32)
        self.authorization = ("Bearer " + self.token).encode("ascii")
        self.authority = f"127.0.0.1:{self.server_port}"
        self.slots = BoundedSemaphore(4)

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()

    def handle_error(self, _request, _client_address):
        pass


_mobile = None
_mobile_lock = Lock()


def mobile_configuration(enabled):
    global _mobile
    with _mobile_lock:
        if not enabled:
            if _mobile is not None:
                _mobile.shutdown()
                _mobile.server_close()
                _mobile = None
            return '{"enabled":false}'
        if _mobile is None:
            try:
                _mobile = _MobileServer()
            except OSError:
                return '{"enabled":false,"error":true}'
            Thread(target=_mobile.serve_forever, kwargs={"poll_interval": 0.1}, daemon=True).start()
        return json.dumps({"enabled": True, "url": f"http://{_mobile.authority}/mcp",
                           "headers": {"Authorization": "Bearer " + _mobile.token}})


if __name__ == "__main__":
    stdio()
