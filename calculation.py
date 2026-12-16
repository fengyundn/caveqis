"""Shared calculation result handling, localization, and bounded execution."""

import ctypes
import json
import platform
import re
import sys
import threading
from threading import Lock
from time import monotonic, perf_counter

MAX_REQUEST_BYTES = 24 * 1024
MAX_RESULT_BYTES = 256 * 1024
_mobile_engine = Lock()
_USE_ASYNC_WATCHDOG = (
    platform.python_implementation() == "CPython"
    and sys.platform != "emscripten"
    and hasattr(ctypes, "pythonapi")
    and hasattr(ctypes.pythonapi, "PyThreadState_SetAsyncExc")
)


class _DeadlineExceeded(BaseException):
    """Escape a calculation's broad error handler when its deadline expires."""


_EN_EXACT = {
    # Labels & steps
    "计算结果": "Calculation result",
    "度分秒": "Degrees, minutes, seconds (DMS)",
    "积分结果": "Integral result",
    "微分 / 导数结果": "Derivative result",
    "极限结果": "Limit result",
    "级数求和": "Series sum",
    "级数展开": "Series expansion",
    "截断级数": "Truncated series",
    "符号表达式结果": "Symbolic result",
    "导数": "Derivative",
    "梯度 ∇f": "Gradient ∇f",
    "Hessian 矩阵": "Hessian matrix",
    "全微分 df": "Total differential df",
    "代入后的结果": "Result after substitution",
    "不定积分": "Indefinite integral",
    "定积分": "Definite integral",
    "多重积分": "Multiple integral",
    "双侧极限": "Two-sided limit",
    "左极限": "Left-hand limit",
    "右极限": "Right-hand limit",
    "极限": "Limit",
    "按行展开": "Expand along a row",
    "按列展开": "Expand along a column",
    "行最简形": "Reduced row echelon form",
    "逐元素乘积": "Elementwise product",
    "A · B⁻¹（右除）": "A · B⁻¹ (right division)",
    "Aᴴ（共轭转置）": "Aᴴ (conjugate transpose)",
    "对应特征向量": "Eigenvector",
    "特征多项式 det(λI − A)": "Characteristic polynomial det(λI − A)",
    "等式判断": "Equality check",
    "解集": "Solution set",
    "线性方程组解集": "Linear system solution set",
    "非线性方程组解集（顺序对应未知数）": "Nonlinear system solutions in unknown order",
    "微分方程特解": "Particular ODE solution",
    "微分方程通解": "General ODE solution",
    "积分方程解": "Integral equation solution",
    "矩阵方程解": "Matrix equation solutions",
    # Step labels
    "原表达式": "Original expression",
    "代入后表达式": "After substitution",
    "化简结果": "Simplified result",
    "展开结果": "Expanded form",
    "因式分解结果": "Factored form",
    "约分结果": "Cancelled rational form",
    "三角化简结果": "Trigonometric simplification",
    "原函数": "Original function",
    "被积函数": "Integrand",
    "原函数 F(x)": "Antiderivative F(x)",
    "牛顿-莱布尼茨公式 F(b) − F(a)": "Fundamental theorem F(b) − F(a)",
    "标准形式 f(x) = 0": "Standard form f(x) = 0",
    "二次方程判别式 Δ = b² − 4ac": "Quadratic discriminant Δ = b² − 4ac",
    "因式分解": "Factored form",
    "增广矩阵 [A | b]": "Augmented matrix [A | b]",
    "增广矩阵行最简形": "RREF of [A | b]",
    "特征多项式": "Characteristic polynomial",
    "行列式检验 det(A)": "Determinant check det(A)",
    "行列式性质": "Determinant identity",
    "矩阵行变换": "Row reduction",
    "导出的常微分方程": "Derived ODE",
    "自动导出的初始条件": "Derived initial conditions",
    "初始条件": "Initial conditions",
    "克罗内克线性化 (A ⊗ Bᵀ) vec(X) = vec(D)": "Kronecker linearization (A ⊗ Bᵀ) vec(X) = vec(D)",
    # Notes
    "C 为任意积分常数。": "C is an arbitrary constant of integration.",
    "C 为任意积分常数；在被积函数连续的区间上理解此结果。": "C is an arbitrary constant of integration on each interval where the integrand is continuous.",
    "当前三角函数输入为角度；反三角函数结果也以度表示。": "Trigonometric inputs and inverse trigonometric outputs are in degrees.",
    "微积分中的三角函数统一采用弧度制。": "Trigonometric functions use radians in calculus.",
    "dx、dy 等表示对应变量的微分。": "dx and dy denote differentials of x and y.",
    "矩阵右除定义为 A·B⁻¹；矩阵乘法通常不满足交换律。": "Right division is A·B⁻¹. Matrix multiplication depends on order.",
    "零空间只有零向量，维数为 0。": "The null space contains only the zero vector and has dimension zero.",
    "分解满足 P·A = L·U。": "The decomposition satisfies P·A = L·U.",
    "含参数矩阵的结果按一般参数条件计算；特殊参数取值可能改变秩、可逆性或解的数量。": "Results assume generic parameter values. Special values may change rank, invertibility, or the number of solutions.",
    "尚未完整求出解析结果，保留未求出的运算符号；这不表示结果为零。": "The engine left part of the expression unevaluated.",
    "未求出完整解析解，结果保留了积分符号；这不表示积分为零。可尝试改写表达式、设置变量假设或填写具体积分限。": "The engine left an integral unevaluated. Try rewriting it, setting variable assumptions, or supplying bounds.",
    "积分可能发散或在当前定义域无有限值，请检查奇点与积分区间。": "The integral may diverge. Check for singularities and verify the integration interval.",
    "结果不是有限值，请检查收敛性、奇点或定义域。": "The result is not finite. Check convergence, singularities, and the domain.",
    "该级数可能发散或不存在有限和，请检查求和区间与参数。": "The series may diverge. Check its bounds and parameters.",
    "该级数出现振荡，未得到单一有限和。": "The series oscillates without a single finite sum.",
    "左右极限不相同，双侧极限不存在。": "The left and right limits differ, so the two-sided limit does not exist.",
    "上下限填整数可求有限和；上限填 oo 或 ∞ 可求无穷级数。参数条件以结果中显示的条件为准。": "Use integer bounds for a finite sum or oo/∞ as the upper bound for an infinite sum. Parameter conditions appear in the result.",
    "结果无定义或为复无穷，请检查输入的定义域。": "The result is undefined or complex infinity. Check the input domain.",
    "等式恒成立，没有待求未知数。": "The equality holds identically and has no unknowns to solve for.",
    "等式不成立，没有待求未知数。": "The equality does not hold and has no unknowns to solve for.",
    "方程组无解。": "The system has no solution.",
    "在所选数域内无解。": "No solution in the selected domain.",
    "有无穷多解，保留的未知数为自由参数。": "Infinitely many solutions. The remaining unknowns are free parameters.",
    "存在自由变量，方程组有无穷多解；保留的未知数为自由参数。": "Infinitely many solutions. The remaining unknowns are free parameters.",
    "未求出完整显式解，保留条件解集。": "A complete explicit solution was unavailable. The conditional set is shown.",
    "非线性方程组按复数域求解；超越方程可能返回条件或参数解。": "Nonlinear systems are solved over the complex numbers. Transcendental equations may return conditional or parametric solutions.",
    "数值求根只返回初值附近的一组近似解，不代表全部解。": "The numerical solver returns approximate roots near the starting values.",
    "C1、C2 等为任意常数；可在同一输入框另起一行加入 y(0)=1 这样的初始条件。": "C1, C2 and similar symbols are arbitrary constants. Add initial conditions such as y(0)=1 on separate lines.",
    "当前求解对象是单函数常微分方程；返回隐式解或特殊函数也是可能的。": "The ODE solver handles a single unknown function and may return an implicit solution or special functions.",
    "此解已回代原积分方程核对；目前支持可通过至多三次求导消去积分的单函数 Volterra 型方程。": "The solution was verified against the original integral equation (Volterra equations reducible in up to three differentiations).",
    "矩阵方程无解。": "The matrix equation has no solution.",
    "矩阵方程有无穷多解，解中的 τ 为自由参数。": "The matrix equation has infinitely many solutions. The τ terms are free parameters.",
    # Errors
    "请求格式须为 JSON 对象。": "Request payload must be a JSON object.",
    "未知的工具类型。": "Unknown category. Allowed categories: calculate, determinant, matrix, integral, derivative, analysis, series, equations.",
    "未知的科学计算操作。": "Unknown calculate operation. Allowed: evaluate, simplify, expand, factor, cancel, trigsimp.",
    "未知的行列式操作。": "Unknown determinant operation.",
    "未知的矩阵操作。": "Unknown matrix operation.",
    "未知的微分操作。": "Unknown derivative operation.",
    "未知的积分操作。": "Unknown integral operation.",
    "未知的极限方向。": "Unknown limit direction. Allowed: +-, +, -.",
    "未知的极限 / 级数操作。": "Unknown analysis/series operation. Allowed: limit, series, summation.",
    "未知的方程求解操作。": "Unknown equation solving mode.",
    "请先填写表达式。": "Enter an expression first.",
    "度分秒格式有误，请使用如 30°、30°15′、30°15′36″ 的写法。": "Invalid DMS format. Use forms such as 30°, 30°15′, or 30°15′36″.",
    "度分秒符号须紧跟在数字、变量或括号表达式后，例如 30°15′36″。": "Place °, ′, or ″ directly after a number, variable, or parenthesized expression.",
    "每个方程只能有一个等号。": "Use at most one equals sign per equation.",
    "请填写 1～10 个方程，每行一个。": "Enter 1 to 10 equations, one per line.",
    "表达式格式有误，请检查括号、运算符和函数写法。": "Syntax error: check parentheses, operators, and function names.",
    "括号不匹配：请让 ()、[]、{} 成对，并按正确顺序嵌套。": "Mismatched brackets: ensure (), [], and {} are properly paired and nested.",
    "缺少右括号：请检查 ()、[]、{} 是否完整配对。": "Missing closing bracket.",
    "除数不能为零。": "Division by zero is undefined.",
    "零不能取负次幂。": "Zero cannot be raised to a negative power.",
    "不支持此函数或参数，请参照输入帮助。": "Unsupported function or arguments.",
    "输入仅接受数学表达式，不支持属性、下标、代码或字符串。": "Only mathematical expressions are accepted.",
    "矩阵大小须为 1×1～8×8。": "Matrix dimensions must be between 1×1 and 8×8.",
    "行列式要求方阵。": "Determinant requires a square matrix.",
    "乘积行列式要求两个同阶方阵。": "Determinant of a product requires two square matrices of the same size.",
    "A、B 的行数和列数须分别相同。": "Matrices A and B must have the same dimensions.",
    "A 的列数须等于 B 的行数。": "The number of columns of A must match the number of rows of B.",
    "矩阵不可逆，行列式为零。": "The matrix is singular (determinant is zero) and not invertible.",
    "该操作要求方阵。矩阵右除要求 B 为可逆方阵。": "This operation requires a square matrix. For right division, B must be invertible.",
    "矩阵每行的列数必须相同。元素用逗号分隔，行用换行或分号分隔。": "Every row must have the same number of columns. Separate entries with commas and rows with newlines or semicolons.",
    "矩阵不能包含空元素。": "Matrix cannot contain empty entries.",
    "特征值与特征向量计算目前限于 5×5 及以下。": "Eigenvalue/eigenvector calculation is limited to 5×5 or smaller matrices.",
    "未知数数量须等于 A 的列数。": "The number of unknowns must match the number of columns in A.",
    "求解 AX=B 时，A 与 B 的行数须相同。": "For AX = B, A and B must have the same number of rows.",
    "此处 B 请输入一列常数向量。": "B must be a single column vector.",
    "未知数不能同时作为 A、B 中的系数参数。": "Unknowns cannot also appear as coefficients in A or B.",
    "请填写矩阵方程并指定未知矩阵。": "Enter a matrix equation and specify the unknown matrix.",
    "请从方程中选择一个未知矩阵。": "Choose one unknown matrix from the equation.",
    "矩阵方程用单个英文字母命名矩阵。请填写 A*X*B=D 或 AXB=D 这样的乘积等式。": "Use single English letters for matrices, e.g. A*X*B=D or AXB=D.",
    "矩阵方程每侧最多使用 9 个因子。": "Use at most 9 matrix factors on each side.",
    "未知矩阵在方程中须只出现一次。可以重复使用其他已知矩阵。": "The unknown matrix must appear exactly once.",
    "矩阵方程中的元素须有定义且有限。": "Matrix entries must be defined and finite.",
    "矩阵乘积的相邻因子尺寸不匹配。": "Dimensions of adjacent matrix factors do not match.",
    "矩阵方程两边尺寸不匹配。请检查未知矩阵两侧因子和等号另一边的尺寸。": "The dimensions on the two sides of the matrix equation do not match.",
    "最多设置 6 组求导变量。": "Use at most 6 differentiation variable groups.",
    "求导格式为 x:2,y:1，表示先对 x 求二阶导，再对 y 求一阶导。": "Use format x:2,y:1 to differentiate twice with respect to x then once with respect to y.",
    "总求导阶数不能超过 12。": "Total differentiation order cannot exceed 12.",
    "多重积分限填 1～3 行，每行为 变量,下限,上限；按从内到外排列。": "Multiple integral bounds require 1 to 3 lines of 'variable,lower,upper' from innermost to outermost.",
    "多重积分的变量不能重复。": "Multiple integral variables must be distinct.",
    "积分上下限不能包含本层积分变量。": "Integration bounds cannot contain the current integration variable.",
    "外层积分限不能包含已经在内层积分掉的变量。": "Outer bounds cannot reference variables already integrated out.",
    "趋近点或展开点不能含有当前变量。": "Limit or expansion point cannot contain the active variable.",
    "检测到非线性项，请改用符号求根或非线性方程组模式。": "Nonlinear terms detected. Use symbolic or nonlinear system solver mode.",
    "当前初值未能找到满足精度的根，请更换初值。": "No root was found near the starting values. Try different initial guesses.",
    "当前表达式不满足此操作的条件，或暂时无法求解；请检查尺寸、参数、定义域或更换计算方式。": "The expression does not satisfy this operation's conditions or could not be solved; check dimensions, parameters, domain, or mode.",
    "此问题暂时无法完成计算，请缩小规模或改写表达式。": "Unable to complete this calculation; try reducing complexity or rewriting the expression.",
    "当前有计算正在进行，请稍后重试。": "Another calculation is currently running; please try again shortly.",
    "计算超过 12 秒已停止，请减小问题规模或简化表达式。": "The calculation exceeded the 12-second time limit; try simplifying the input.",
    "结果过长，请减小问题规模。": "Result is too large; reduce the problem size.",
    "结果过长，请减少矩阵规模或表达式复杂度。": "Result is too large; reduce matrix size or expression complexity.",
    "输入须为不超过 14000 字符的数学表达式或方程。": "Input must be a mathematical expression or equation of at most 14,000 characters.",
    "单变量符号求根接受一个方程和一个未知数；多元方程请选择自动或方程组求解。": "Single-variable solve expects one equation and one unknown; use auto or system mode for multiple unknowns.",
    "初值数量须与未知数数量一致；可另起一行填写 guess: 1,1。": "Provide one starting value per unknown (e.g. guess: 1,1).",
    "数值初值须为具体数值。": "Starting values must be numeric.",
    "数值求根前请将系数参数替换为具体数值。": "Substitute numeric values for parameters before numerical root finding.",
    "方程中的级数展开仍含余项。请使用级数求和，或用 trunc 显式取截断表达式。": "The equation contains a series Big-O remainder. Use sum or trunc.",
    "方程含有无定义或无穷值，请检查积分收敛性、极限与定义域。": "The equation contains an undefined or infinite value.",
    "表达式计算请填写一个算式；代入可另起一行写 x=2，求方程组请选择方程求解。": "Provide one expression (with optional substitutions like x=2 on additional lines), or use equation solving.",
    "计算超出资源限制，请简化表达式或缩小矩阵。": "The calculation exceeded resource limits; simplify the expression or use a smaller matrix.",
    "计算较频繁，请稍后再试（每分钟最多 40 次）。": "Rate limit reached; please try again shortly (max 40 per minute).",
    "输入内容超过 24 KB，请拆分计算。": "Input exceeds 24 KB; split into smaller calculations.",
}

_EN_PATTERNS = (
    (re.compile(r"^请填写矩阵 ([A-Za-z])。$"), lambda m: f"Enter matrix {m.group(1)}."),
    (re.compile(r"^矩阵 ([A-Za-z]) 输入有误。(.+)$"), lambda m: f"Invalid matrix {m.group(1)}. {localize_text(m.group(2), 'en', 'error')}"),
    (re.compile(r"^积分限第 (\d+) 行的第一项须为积分变量"), lambda m: f"Row {m.group(1)} of bounds must start with the integration variable (e.g. y,0,1)."),
    (re.compile(r"^所求未知数：(.+?)。"), lambda m: f"Unknowns: {m.group(1)}. Specify vars: x to distinguish parameters."),
    (re.compile(r"^主元列（从 1 开始）：(.*)$"), lambda m: f"Pivot columns (1-based): {'none' if m.group(1) == '无' else m.group(1).replace('、', ', ')}"),
    (re.compile(r"^零空间基向量 (\d+)$"), lambda m: f"Null-space basis vector {m.group(1)}"),
    (re.compile(r"^特征值（代数重数 (\d+)）$"), lambda m: f"Eigenvalue (algebraic multiplicity {m.group(1)})"),
    (re.compile(r"^展开到 (\d+) 次幂附近"), lambda m: f"Expanded through degree {m.group(1)} with Big-O remainder; Laurent or fractional powers may appear."),
    (re.compile(r"^计算超过 ([\d.]+) 秒"), lambda m: f"The calculation exceeded {m.group(1)} seconds. Try simplifying the input."),
    (re.compile(r"^(.+?)须为 ([-\d]+)～([-\d]+) 的整数。$"), lambda m: f"{_EN_EXACT.get(m.group(1), m.group(1))} must be an integer from {m.group(2)} to {m.group(3)}."),
    (re.compile(r"^第 (\d+) 阶导数 \(对 ([^)]+)\)$"), lambda m: f"Derivative step {m.group(1)} (d/d{m.group(2)})"),
    (re.compile(r"^偏导数 ∂f/∂(.+)$"), lambda m: f"Partial derivative ∂f/∂{m.group(1)}"),
    (re.compile(r"^第 (\d+) 层积分 \(对 ([^)]+)\)$"), lambda m: f"Iterated integral layer {m.group(1)} (d{m.group(2)})"),
    (re.compile(r"^行变换步骤 (\d+)：(.+)$"), lambda m: f"Row operation {m.group(1)}: {m.group(2)}"),
    (re.compile(r"^交换第 (\d+) 行与第 (\d+) 行$"), lambda m: f"Swap R{m.group(1)} ↔ R{m.group(2)}"),
    (re.compile(r"^第 (\d+) 行乘以 (.+)$"), lambda m: f"R{m.group(1)} ← ({m.group(2)})·R{m.group(1)}"),
    (re.compile(r"^第 (\d+) 行消去第 (\d+) 行主元$"), lambda m: f"Eliminate column using R{m.group(2)} on R{m.group(1)}"),
    (re.compile(r"^第 (\d+) 列括号「(.+?)」不匹配："), lambda m: f"Mismatched bracket '{m.group(2)}' at column {m.group(1)}: pair (), [], and {{}} in order."),
    (re.compile(r"^第 (\d+) 列缺少与「(.+?)」配对的右括号："), lambda m: f"Unclosed bracket '{m.group(2)}' at column {m.group(1)}: check matching (), [], and {{}}."),
    (re.compile(r"^表达式第 (\d+) 列「(.+?)」附近存在语法错误"), lambda m: f"Syntax error near '{m.group(2)}' at column {m.group(1)}: check brackets, operators, and functions."),
    (re.compile(r"^表达式第 (\d+) 列附近存在语法错误"), lambda m: f"Syntax error near column {m.group(1)}: check brackets, operators, and functions."),
)


def localize_text(text, lang="en", kind="label"):
    if not text or lang != "en" or not isinstance(text, str):
        return text
    direct = _EN_EXACT.get(text)
    if direct is not None:
        return direct
    for pattern, formatter in _EN_PATTERNS:
        match = pattern.match(text)
        if match:
            return formatter(match)
    return text


def localize_outcome(outcome, lang="en"):
    if lang != "en" or not isinstance(outcome, dict):
        return outcome
    localized = dict(outcome)
    if "error" in localized:
        localized["error"] = localize_text(localized["error"], "en", "error")
    if isinstance(localized.get("items"), list):
        localized["items"] = [
            {**item, "label": localize_text(item.get("label", ""), "en", "label")}
            if isinstance(item, dict) else item
            for item in localized["items"]
        ]
    if isinstance(localized.get("notes"), list):
        localized["notes"] = [localize_text(note, "en", "note") for note in localized["notes"]]
    if isinstance(localized.get("steps"), list):
        localized["steps"] = [
            {
                **step,
                "label": localize_text(step.get("label", ""), "en", "label"),
                **(
                    {"text": localize_text(step["text"], "en", "note")}
                    if isinstance(step.get("text"), str) else {}
                ),
            }
            if isinstance(step, dict) else step
            for step in localized["steps"]
        ]
    return localized


def clear_sympy_cache():
    """Clear SymPy's internal memoization cache to bound long-lived worker memory."""
    try:
        from sympy.core.cache import clear_cache
        clear_cache()
    except Exception:
        pass


def warmup_engine():
    """Pre-import SymPy and prime the parser/evaluator so the first calculation is fast."""
    from engine import compute

    try:
        compute({"category": "calculate", "operation": "evaluate", "expression": "1+1"})
    except Exception:
        pass
    finally:
        clear_sympy_cache()
    return True


def compute_result(data):
    from engine import InputError, compute

    lang = data.get("lang") if isinstance(data, dict) else None
    try:
        outcome = {"ok": True, **compute(data)}
    except InputError as error:
        outcome = {"ok": False, "error": str(error)}
        if getattr(error, "column", None) is not None:
            detail = {"column": int(error.column)}
            if getattr(error, "token", None):
                detail["token"] = str(error.token)
            if getattr(error, "source", None):
                detail["source"] = str(error.source)[:240]
            outcome["error_detail"] = detail
    except (ValueError, TypeError, NotImplementedError, ZeroDivisionError) as error:
        message = str(error).lower()
        if "invert" in message or "det == 0" in message:
            hint = "矩阵不可逆，行列式为零。"
        elif "nonlinear" in message:
            hint = "检测到非线性项，请改用符号求根或非线性方程组模式。"
        elif "could not find root" in message:
            hint = "当前初值未能找到满足精度的根，请更换初值。"
        else:
            hint = "当前表达式不满足此操作的条件，或暂时无法求解；请检查尺寸、参数、定义域或更换计算方式。"
        outcome = {"ok": False, "error": hint}
    except Exception:
        outcome = {"ok": False, "error": "此问题暂时无法完成计算，请缩小规模或改写表达式。"}
    return localize_outcome(outcome, lang) if lang == "en" else outcome


def _run_with_async_deadline(data, seconds):
    """Enforce a time limit on CPython without sys.settrace interpreter slowdown."""
    target_tid = threading.get_ident()
    finished = threading.Event()
    timed_out = threading.Event()

    def watchdog():
        if finished.wait(timeout=max(0.05, float(seconds))):
            return
        timed_out.set()
        while not finished.is_set():
            res = ctypes.pythonapi.PyThreadState_SetAsyncExc(
                ctypes.c_ulong(target_tid),
                ctypes.py_object(_DeadlineExceeded),
            )
            if res > 1:
                ctypes.pythonapi.PyThreadState_SetAsyncExc(ctypes.c_ulong(target_tid), None)
                break
            if finished.wait(timeout=0.05):
                break

    watcher = threading.Thread(target=watchdog, daemon=True, name="caveqis-deadline")
    watcher.start()
    try:
        return compute_result(data)
    except _DeadlineExceeded:
        lang = data.get("lang") if isinstance(data, dict) else None
        return localize_outcome(
            {"ok": False, "error": "计算超过 12 秒已停止，请减小问题规模或简化表达式。"},
            lang,
        ) if lang == "en" else {"ok": False, "error": "计算超过 12 秒已停止，请减小问题规模或简化表达式。"}
    finally:
        finished.set()
        watcher.join(timeout=0.2)
        if timed_out.is_set():
            # Drain any pending late async exception before returning.
            try:
                pass
            except _DeadlineExceeded:
                pass


def _run_with_trace_deadline(data, seconds):
    """Portable fallback for Pyodide / non-CPython runtimes."""
    previous = sys.gettrace()
    deadline = monotonic() + seconds
    events = 0

    def watch(_frame, _event, _argument):
        nonlocal events
        events += 1
        if events % 1024 == 0 and monotonic() >= deadline:
            raise _DeadlineExceeded
        return watch

    try:
        sys.settrace(watch)
        return compute_result(data)
    except _DeadlineExceeded:
        lang = data.get("lang") if isinstance(data, dict) else None
        msg = {"ok": False, "error": "计算超过 12 秒已停止，请减小问题规模或简化表达式。"}
        return localize_outcome(msg, lang) if lang == "en" else msg
    finally:
        sys.settrace(previous)


def compute_bounded(data, seconds=12, wait_timeout=0.0):
    """Time-limit embedded Python, optionally queueing briefly when busy."""
    if wait_timeout and wait_timeout > 0:
        acquired = _mobile_engine.acquire(timeout=wait_timeout)
    else:
        acquired = _mobile_engine.acquire(blocking=False)
    if not acquired:
        lang = data.get("lang") if isinstance(data, dict) else None
        msg = {"ok": False, "error": "当前有计算正在进行，请稍后重试。"}
        return localize_outcome(msg, lang) if lang == "en" else msg
    try:
        if _USE_ASYNC_WATCHDOG:
            return _run_with_async_deadline(data, seconds)
        return _run_with_trace_deadline(data, seconds)
    finally:
        clear_sympy_cache()
        _mobile_engine.release()


def valid_calculation(data):
    return isinstance(data, dict) and len(data) <= 24 and all(
        isinstance(value, (str, int, float, bool)) for value in data.values()
    )


def calculate_json(payload):
    started = perf_counter()
    try:
        data = json.loads(payload) if len(payload.encode("utf-8")) <= MAX_REQUEST_BYTES else None
    except (ValueError, RecursionError):
        data = None
    if valid_calculation(data):
        outcome = compute_bounded(data)
        outcome["elapsed_ms"] = max(1, round((perf_counter() - started) * 1000))
    else:
        outcome = {"ok": False, "error": "请求格式须为 JSON 对象。"}
    encoded = json.dumps(outcome, ensure_ascii=False, allow_nan=False)
    if len(encoded.encode("utf-8")) > MAX_RESULT_BYTES:
        return json.dumps({"ok": False, "error": "结果过长，请减小问题规模。"}, ensure_ascii=False)
    return encoded
