"""CAVEQIS MCP tools and the authenticated, opt-in mobile transport."""

import calendar
from datetime import date, timedelta
import json
import math
import secrets
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import BoundedSemaphore, Lock, Thread
from time import monotonic

from calculation import MAX_REQUEST_BYTES, MAX_RESULT_BYTES, compute_bounded, localize_outcome, valid_calculation, warmup_engine

VERSION = "2.0.0"
PROTOCOLS = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")
MAX_MESSAGE = MAX_REQUEST_BYTES + 4096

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

GRAPH_INPUT = {
    "expressions": {
        "type": "array",
        "items": {"type": "string", "maxLength": 300},
        "minItems": 1,
        "maxItems": 16,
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


def tool(name, description, properties, required=()):
    return {
        "name": name, "description": description,
        "inputSchema": {"type": "object", "properties": properties,
                        "required": list(required), "additionalProperties": False},
        "annotations": {"readOnlyHint": True, "destructiveHint": False,
                        "idempotentHint": True, "openWorldHint": False},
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
    tool("prepare_graph", "Create a version 2 graph document that can be imported into CAVEQIS, with expressions and optional title, parameter sliders, viewport, ranges, and display options.", GRAPH_INPUT, ["expressions"]),
    tool("list_capabilities", "Inspect all supported CAVEQIS MCP tools, math operations, unit symbols, and syntax examples.", CAPABILITIES_INPUT),
]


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
        if not (schema["minItems"] <= len(value) <= schema["maxItems"]):
            return f"Field '{name}' must contain between {schema['minItems']} and {schema['maxItems']} items."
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
        }
    if section in ("all", "units"):
        payload["units"] = {cat: list(units.keys()) for cat, units in UNIT_TABLE.items()}
    if section in ("all", "syntax"):
        payload["syntax"] = {
            "powers": "x^2 or x**2",
            "roots": "sqrt(x), root(x, 3)",
            "logarithms": "ln(x), log(x, a), log10(x)",
            "calculus": "diff(f, x, n), integrate(f, x, a, b), limit(f, x, a), series(f, x, a, n), sum(a(n), n, 1, oo)",
            "matrices": "Comma-separated entries, newline or semicolon-separated rows (max 8x8)",
            "equations": "One equation per line; pass unknowns in variables (e.g. 'x, y' or 'y(x)')",
        }
    return tool_result(payload)


def call_tool(params):
    tool_name = params.get("name")
    definition = next((item for item in TOOLS if item["name"] == tool_name), None)
    arguments = params.get("arguments", {})
    if not definition:
        available = ", ".join(item["name"] for item in TOOLS)
        raise ValueError(f"Unknown tool {tool_name!r}. Available tools: {available}.")
    if not isinstance(arguments, dict):
        raise ValueError("Tool 'arguments' must be a JSON object.")
    schema = definition["inputSchema"]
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

    name = definition["name"]
    if name == "prepare_graph":
        rows = [value.strip() for value in arguments["expressions"]]
        if not all(rows):
            raise ValueError("Each expression in 'expressions' must be a non-empty string.")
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
        document = {
            "version": 2,
            "rows": [{"text": value, "visible": True} for value in rows],
            "sliders": dict(arguments.get("sliders", {})),
            "view": view,
            "settings": settings,
            "options": options,
        }
        if "title" in arguments:
            document["title"] = arguments["title"].strip()
        return tool_result(document)

    if name == "convert_units":
        return _run_convert_units(arguments)
    if name == "date_calculate":
        return _run_date_calculate(arguments)
    if name == "list_capabilities":
        return _run_list_capabilities(arguments)
    if name == "batch_calculate":
        batch_lang = arguments.get("lang", "en")
        deadline = monotonic() + 12.0
        results = []
        any_error = False
        for idx, item in enumerate(arguments["items"]):
            payload_item = dict(item)
            payload_item.setdefault("lang", batch_lang)
            if not valid_calculation(payload_item):
                raise ValueError(f"Invalid calculation object at items[{idx}].")
            remaining = deadline - monotonic()
            if remaining <= 0.05:
                outcome = localize_outcome(
                    {"ok": False, "error": "计算超过 12 秒已停止，请减小问题规模或简化表达式。"},
                    payload_item["lang"],
                )
            else:
                outcome = compute_bounded(payload_item, seconds=remaining, wait_timeout=min(remaining, 10.0))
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

    if not valid_calculation(data):
        raise ValueError("Invalid calculation fields.")
    outcome = compute_bounded(data, wait_timeout=10.0)
    return tool_result(outcome, not outcome["ok"])


def error(code, message, request_id=None):
    return {"jsonrpc": "2.0", "id": request_id, "error": {"code": code, "message": message}}


def dispatch(raw):
    try:
        message = json.loads(raw.decode("utf-8"))
    except (ValueError, RecursionError):
        return error(-32700, "Parse error")
    if not isinstance(message, dict) or message.get("jsonrpc") != "2.0" or not isinstance(message.get("method"), str):
        return error(-32600, "Invalid request")
    if "id" not in message:
        return None
    request_id = message["id"]
    if type(request_id) not in (str, int):
        return error(-32600, "Invalid request")
    method = message["method"]
    params = message.get("params", {})
    if not isinstance(params, dict):
        return error(-32602, "Invalid parameters", request_id)
    try:
        if method == "initialize":
            version = params.get("protocolVersion")
            outcome = {"protocolVersion": version if version in PROTOCOLS else PROTOCOLS[0],
                       "capabilities": {"tools": {}}, "serverInfo": {"name": "CAVEQIS", "version": VERSION}}
        elif method == "ping":
            outcome = {}
        elif method == "tools/list":
            outcome = {"tools": TOOLS}
        elif method == "tools/call":
            outcome = call_tool(params)
        else:
            return error(-32601, "Method not found", request_id)
    except ValueError as exc:
        detail = str(exc).strip()
        return error(-32602, detail if detail else "Invalid parameters", request_id)
    except (ArithmeticError, RecursionError):
        return error(-32602, "Invalid parameters", request_id)
    return {"jsonrpc": "2.0", "id": request_id, "result": outcome}


def encode(value):
    return json.dumps(value, allow_nan=False).encode("utf-8")


def stdio():
    # Pre-warm SymPy in a silent daemon thread so the first Agent math call is fast.
    Thread(target=warmup_engine, daemon=True, name="caveqis-mcp-warmup").start()
    source, destination = sys.stdin.buffer, sys.stdout.buffer
    while raw := source.readline(MAX_MESSAGE + 1):
        if len(raw) > MAX_MESSAGE:
            while raw and not raw.endswith(b"\n"):
                raw = source.readline(MAX_MESSAGE + 1)
            response = error(-32600, "Request exceeds the size limit")
        else:
            response = dispatch(raw)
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
