/* Textbook-grade recursive math-to-LaTeX preview renderer for CAVEQIS. */
(function (root) {
  "use strict";

  const SUPERSCRIPT_MAP = {
    "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
    "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
    "⁺": "+", "⁻": "-",
  };

  const GREEK_MAP = {
    pi: "\\pi", π: "\\pi", 圆周率: "\\pi",
    theta: "\\theta", θ: "\\theta",
    alpha: "\\alpha", α: "\\alpha",
    beta: "\\beta", β: "\\beta",
    gamma: "\\gamma", γ: "\\gamma",
    delta: "\\delta", δ: "\\delta",
    epsilon: "\\varepsilon", ε: "\\varepsilon",
    lambda: "\\lambda", λ: "\\lambda",
    mu: "\\mu", μ: "\\mu",
    sigma: "\\sigma", σ: "\\sigma",
    phi: "\\varphi", φ: "\\varphi",
    omega: "\\omega", ω: "\\omega",
    oo: "\\infty", inf: "\\infty", 无穷: "\\infty", 无穷大: "\\infty", 正无穷: "\\infty",
    Ans: "\\mathrm{Ans}", ans: "\\mathrm{Ans}",
  };

  const FUNC_ALIASES = {
    平方根: "sqrt", 根号: "sqrt", 开方: "sqrt", 方根: "root",
    指数: "exp", 自然对数: "ln", 对数: "log", 常用对数: "log10",
    正弦: "sin", 余弦: "cos", 正切: "tan", 余切: "cot",
    正割: "sec", 余割: "csc", 反正弦: "asin", 反余弦: "acos", 反正切: "atan",
    双曲正弦: "sinh", 双曲余弦: "cosh", 双曲正切: "tanh",
    绝对值: "abs", 阶乘: "factorial", 符号: "sign", 向下取整: "floor", 向上取整: "ceil",
    共轭: "conjugate", 实部: "re", 虚部: "im",
    积分: "integrate", 求导: "diff", 导数: "diff", 极限: "limit", 代入: "at",
    lim: "limit", 求和: "sum", 连乘: "prod", 级数: "series", 级数展开: "series",
    行列式: "det", 全微分: "totaldiff", 截断级数: "trunc",
  };

  const KNOWN_FUNCS = new Set([
    "sin", "cos", "tan", "cot", "sec", "csc",
    "asin", "acos", "atan", "atan2", "arcsin", "arccos", "arctan",
    "sinh", "cosh", "tanh", "sech", "csch", "coth",
    "asinh", "acosh", "atanh",
    "sqrt", "root", "realroot", "cbrt",
    "exp", "ln", "log", "log10",
    "abs", "Abs", "sign", "floor", "ceil", "ceiling",
    "factorial", "gamma", "erf", "conjugate", "re", "im",
    "integrate", "diff", "partial", "limit", "at", "sum", "prod",
    "series", "trunc", "det", "totaldiff", "matrix",
  ]);

  const STD_LATEX_FUNCS = {
    sin: "\\sin", cos: "\\cos", tan: "\\tan", cot: "\\cot", sec: "\\sec", csc: "\\csc",
    asin: "\\arcsin", acos: "\\arccos", atan: "\\arctan",
    arcsin: "\\arcsin", arccos: "\\arccos", arctan: "\\arctan",
    sinh: "\\sinh", cosh: "\\cosh", tanh: "\\tanh", coth: "\\coth",
    ln: "\\ln", log: "\\log", det: "\\det",
  };

  function normalizePreviewText(raw) {
    let text = String(raw || "");
    text = text.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+/g, m => "^(" + [...m].map(ch => SUPERSCRIPT_MAP[ch] || ch).join("") + ")");
    text = text.normalize("NFKC");
    text = text.replace(/′′/g, "″");
    text = text
      .replace(/[×✕·⋅∗]/g, "*")
      .replace(/[÷∕⁄]/g, "/")
      .replace(/[−–—]/g, "-")
      .replace(/、|﹑/g, ",")
      .replace(/【|〔/g, "[")
      .replace(/】|〕/g, "]")
      .replace(/∞/g, "oo")
      .replace(/≤/g, "<=")
      .replace(/≥/g, ">=")
      .replace(/≠/g, "!=")
      .replace(/\*\*/g, "^")
      .replace(/(?<=\d)。(?=\d)/g, ".");
    text = text
      .replace(/∫(?=\s*[([{])/g, "integrate")
      .replace(/∂(?=\s*[([{])/g, "partial")
      .replace(/[∑Σ](?=\s*[([{])/g, "sum")
      .replace(/∏(?=\s*[([{])/g, "prod")
      .replace(/√(?=\s*[([{])/g, "sqrt");
    return text.trim();
  }

  function tokenize(src) {
    const tokens = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      const rest = src.slice(i);
      const cmp = /^(<=|>=|!=|==)/.exec(rest);
      if (cmp) {
        tokens.push({ type: "cmp", value: cmp[1] === "==" ? "=" : cmp[1] });
        i += cmp[1].length;
        continue;
      }
      if ("=<>".includes(ch)) {
        tokens.push({ type: "cmp", value: ch });
        i++;
        continue;
      }
      const num = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest);
      if (num) {
        tokens.push({ type: "number", value: num[0] });
        i += num[0].length;
        continue;
      }
      if (ch === "□") {
        tokens.push({ type: "slot", value: "□" });
        i++;
        continue;
      }
      if (ch === "'" || ch === '"') {
        const quote = ch;
        let j = i + 1;
        while (j < src.length && src[j] !== quote) j++;
        tokens.push({ type: "string", value: src.slice(i + 1, j) });
        i = j < src.length ? j + 1 : src.length;
        continue;
      }
      const ident = /^[\p{L}][\p{L}\p{N}_]*/u.exec(rest);
      if (ident) {
        tokens.push({ type: "ident", value: ident[0] });
        i += ident[0].length;
        continue;
      }
      if ("+-*/^(),[]{};%!°′″".includes(ch)) {
        tokens.push({ type: ch, value: ch });
        i++;
        continue;
      }
      // Preserve unknown symbol safely as text
      tokens.push({ type: "raw", value: ch });
      i++;
    }
    return tokens;
  }

  function escapeLatexText(text) {
    return String(text || "").replace(/[\\{}#$%&_^~]/g, ch => {
      if (ch === "\\") return "\\textbackslash{}";
      if (ch === "^") return "\\textasciicircum{}";
      if (ch === "~") return "\\textasciitilde{}";
      return "\\" + ch;
    });
  }

  function formatIdentifier(name) {
    if (Object.hasOwn(GREEK_MAP, name)) return GREEK_MAP[name];
    if (/^[a-zA-Z]$/.test(name)) return name;
    if (name.includes("_")) {
      const idx = name.indexOf("_");
      const base = name.slice(0, idx);
      const sub = name.slice(idx + 1);
      const baseLatex = Object.hasOwn(GREEK_MAP, base) ? GREEK_MAP[base]
        : (/^[a-zA-Z]$/.test(base) ? base : `\\mathrm{${escapeLatexText(base)}}`);
      return `${baseLatex}_{${escapeLatexText(sub)}}`;
    }
    if (/^[a-zA-Z]+(\d+)$/.test(name)) {
      const m = /^([a-zA-Z]+)(\d+)$/.exec(name);
      const base = Object.hasOwn(GREEK_MAP, m[1]) ? GREEK_MAP[m[1]]
        : (m[1].length === 1 ? m[1] : `\\mathrm{${escapeLatexText(m[1])}}`);
      return `${base}_{${m[2]}}`;
    }
    return `\\mathrm{${escapeLatexText(name)}}`;
  }

  function needsMulParen(node) {
    return node && (node.kind === "add" || node.kind === "sub" || node.kind === "cmp");
  }

  function needsPowParen(node) {
    if (!node) return false;
    return !["number", "ident", "slot", "group", "abs", "sqrt", "matrix"].includes(node.kind);
  }

  function parseAst(src) {
    const tokens = tokenize(src);
    if (!tokens.length) return null;
    let pos = 0;
    const peek = (offset = 0) => tokens[pos + offset];
    const next = () => tokens[pos++];
    const match = (type) => (peek()?.type === type ? next() : null);

    function isFuncIdent(tok) {
      if (!tok || tok.type !== "ident") return false;
      const mapped = FUNC_ALIASES[tok.value] || tok.value;
      if (KNOWN_FUNCS.has(mapped)) return true;
      return ["f", "g", "h", "y", "u", "v", "F", "G"].includes(tok.value);
    }

    function parseComparison() {
      let left = parseAddSub();
      while (peek()?.type === "cmp") {
        const op = next().value;
        const right = parseAddSub();
        left = { kind: "cmp", op, left, right };
      }
      return left;
    }

    function parseAddSub() {
      let left = parseMulDiv();
      while (peek()?.type === "+" || peek()?.type === "-") {
        const op = next().type;
        const right = parseMulDiv();
        left = { kind: op === "+" ? "add" : "sub", left, right };
      }
      return left;
    }

    function canImplicitMul(tok) {
      if (!tok) return false;
      return tok.type === "ident" || tok.type === "number" || tok.type === "(" || tok.type === "[" || tok.type === "slot";
    }

    function parseMulDiv() {
      let left = parseUnary();
      while (true) {
        if (match("*")) {
          left = { kind: "mul", explicit: true, left, right: parseUnary() };
        } else if (match("/")) {
          left = { kind: "div", left, right: parseUnary() };
        } else if (canImplicitMul(peek())) {
          left = { kind: "mul", explicit: false, left, right: parseUnary() };
        } else {
          break;
        }
      }
      return left;
    }

    function parseUnary() {
      if (match("+")) return { kind: "pos", operand: parseUnary() };
      if (match("-")) return { kind: "neg", operand: parseUnary() };
      return parsePower();
    }

    function parsePower() {
      let base = parsePostfix();
      if (match("^")) {
        const exp = parseUnary();
        return { kind: "pow", base, exp };
      }
      return base;
    }

    function parsePostfix() {
      let node = parseAtom();
      while (true) {
        const t = peek()?.type;
        if (t === "%" || t === "!" || t === "°" || t === "′" || t === "″") {
          next();
          node = { kind: "postfix", op: t, operand: node };
        } else {
          break;
        }
      }
      return node;
    }

    function parseArgList(closeType) {
      const args = [];
      if (peek()?.type === closeType) {
        next();
        return args;
      }
      while (pos < tokens.length) {
        if (peek()?.type === ",") {
          args.push({ kind: "slot" });
          next();
          if (peek()?.type === closeType) {
            args.push({ kind: "slot" });
            break;
          }
          continue;
        }
        if (peek()?.type === closeType) break;
        args.push(parseComparison());
        if (match(",")) {
          if (peek()?.type === closeType) {
            args.push({ kind: "slot" });
            break;
          }
        } else {
          break;
        }
      }
      match(closeType);
      return args;
    }

    function parseAtom() {
      const tok = peek();
      if (!tok) return { kind: "slot" };
      if (tok.type === "number") { next(); return { kind: "number", value: tok.value }; }
      if (tok.type === "slot") { next(); return { kind: "slot" }; }
      if (tok.type === "string") { next(); return { kind: "string", value: tok.value }; }
      if (tok.type === "raw") { next(); return { kind: "raw", value: tok.value }; }
      if (tok.type === "ident") {
        next();
        const canonical = FUNC_ALIASES[tok.value] || tok.value;
        if (peek()?.type === "(" && isFuncIdent(tok)) {
          next();
          const args = parseArgList(")");
          return { kind: "call", name: canonical, rawName: tok.value, args };
        }
        return { kind: "ident", value: tok.value };
      }
      if (tok.type === "(" || tok.type === "{" || tok.type === "[") {
        const open = next().type;
        const close = open === "(" ? ")" : open === "[" ? "]" : "}";
        if (open === "[") {
          const items = parseArgList(close);
          if (items.length > 1) return { kind: "list", items };
          if (items.length === 1) return { kind: "group", open, close, inner: items[0] };
          return { kind: "list", items: [] };
        }
        if (peek()?.type === close) {
          next();
          return { kind: "group", open, close, inner: { kind: "slot" } };
        }
        const inner = parseComparison();
        match(close);
        return { kind: "group", open, close, inner };
      }
      next();
      return { kind: "raw", value: tok.value };
    }

    const ast = parseComparison();
    if (pos < tokens.length) {
      // Fallback: join remaining tokens gracefully
      const restNodes = [ast];
      while (pos < tokens.length) {
        if (match(",") || match(";")) continue;
        restNodes.push(parseComparison());
      }
      return restNodes.length > 1 ? { kind: "seq", items: restNodes } : ast;
    }
    return ast;
  }

  function unwrapGroup(node) {
    return node?.kind === "group" && node.open === "(" ? node.inner : node;
  }

  function extractDetRows(args) {
    if (!args.length) return null;
    const toRow = (node) => {
      if (!node) return null;
      if (node.kind === "list") return node.items;
      if (node.kind === "group" && node.open === "[") return [node.inner];
      return [node];
    };
    if (args.length === 1 && args[0]?.kind === "list" && args[0].items.every(x => x.kind === "list")) {
      return args[0].items.map(r => r.items);
    }
    const rows = args.map(toRow);
    if (rows.every(r => Array.isArray(r) && r.length > 0)) return rows;
    return null;
  }

  function astToLatex(node) {
    if (!node) return "\\square";
    switch (node.kind) {
      case "slot":
        return "\\square";
      case "number": {
        if (/[eE]/.test(node.value)) {
          const [mant, exp] = node.value.split(/[eE]/);
          return `${mant} \\times 10^{${exp.replace(/^\+/, "")}}`;
        }
        return node.value;
      }
      case "string":
        return `\\text{${escapeLatexText(node.value)}}`;
      case "raw":
        return escapeLatexText(node.value);
      case "ident":
        return formatIdentifier(node.value);
      case "group": {
        const inner = astToLatex(node.inner);
        if (node.open === "[") return `\\left[${inner}\\right]`;
        if (node.open === "{") return `\\left\\{${inner}\\right\\}`;
        return `\\left(${inner}\\right)`;
      }
      case "list":
        return `\\left[${node.items.map(astToLatex).join(", ")}\\right]`;
      case "seq":
        return node.items.map(astToLatex).join(",\\; ");
      case "pos":
        return `+${astToLatex(node.operand)}`;
      case "neg": {
        const inner = astToLatex(node.operand);
        return needsMulParen(node.operand) ? `-\\left(${inner}\\right)` : `-${inner}`;
      }
      case "add":
        return `${astToLatex(node.left)} + ${astToLatex(node.right)}`;
      case "sub": {
        const right = astToLatex(node.right);
        const wrappedRight = (node.right.kind === "add" || node.right.kind === "sub") ? `\\left(${right}\\right)` : right;
        return `${astToLatex(node.left)} - ${wrappedRight}`;
      }
      case "mul": {
        const l = needsMulParen(node.left) ? `\\left(${astToLatex(node.left)}\\right)` : astToLatex(node.left);
        const r = needsMulParen(node.right) ? `\\left(${astToLatex(node.right)}\\right)` : astToLatex(node.right);
        if (!node.explicit) {
          const leftNum = node.left.kind === "number";
          const rightNum = node.right.kind === "number";
          if (leftNum && rightNum) return `${l} \\cdot ${r}`;
          return `${l}\\,${r}`;
        }
        return `${l} \\cdot ${r}`;
      }
      case "div": {
        const num = astToLatex(unwrapGroup(node.left));
        const den = astToLatex(unwrapGroup(node.right));
        return `\\frac{${num}}{${den}}`;
      }
      case "pow": {
        const baseInner = astToLatex(node.base);
        const base = needsPowParen(node.base) ? `\\left(${baseInner}\\right)` : baseInner;
        const exp = astToLatex(unwrapGroup(node.exp));
        return `${base}^{${exp}}`;
      }
      case "postfix": {
        const inner = astToLatex(node.operand);
        const base = needsMulParen(node.operand) ? `\\left(${inner}\\right)` : inner;
        if (node.op === "%") return `${base}\\%`;
        if (node.op === "!") return `${base}!`;
        if (node.op === "°") return `${base}^{\\circ}`;
        if (node.op === "′") return `${base}'`;
        if (node.op === "″") return `${base}''`;
        return base;
      }
      case "cmp": {
        const map = { "=": "=", "<": "<", ">": ">", "<=": "\\le", ">=": "\\ge", "!=": "\\ne" };
        return `${astToLatex(node.left)} ${map[node.op] || node.op} ${astToLatex(node.right)}`;
      }
      case "call":
        return callToLatex(node);
      default:
        return "";
    }
  }

  function callToLatex(node) {
    const name = node.name;
    const args = node.args || [];
    const arg = (i, fallback = "\\square") => (args[i] ? astToLatex(unwrapGroup(args[i])) : fallback);

    if (name === "sqrt") return `\\sqrt{${arg(0)}}`;
    if (name === "cbrt") return `\\sqrt[3]{${arg(0)}}`;
    if (name === "root" || name === "realroot") return `\\sqrt[${arg(1, "n")}]{${arg(0)}}`;
    if (name === "abs" || name === "Abs") return `\\left|${arg(0)}\\right|`;
    if (name === "floor") return `\\left\\lfloor ${arg(0)} \\right\\rfloor`;
    if (name === "ceil" || name === "ceiling") return `\\left\\lceil ${arg(0)} \\right\\rceil`;
    if (name === "conjugate") return `\\overline{${arg(0)}}`;
    if (name === "exp") return `e^{${arg(0)}}`;
    if (name === "log10") return `\\log_{10}\\left(${arg(0)}\\right)`;
    if (name === "log" && args.length >= 2) return `\\log_{${arg(1)}}\\left(${arg(0)}\\right)`;
    if (name === "factorial") {
      const inner = args[0];
      if (inner && ["number", "ident", "slot"].includes(inner.kind)) return `${astToLatex(inner)}!`;
      return `\\left(${arg(0)}\\right)!`;
    }
    if (name === "integrate") {
      const integrand = arg(0);
      const variable = arg(1, "x");
      const wrapped = args[0] && (args[0].kind === "add" || args[0].kind === "sub") ? `\\left(${integrand}\\right)` : integrand;
      if (args.length >= 4) {
        return `\\int_{${arg(2)}}^{${arg(3)}} ${wrapped}\\,d${variable}`;
      }
      return `\\int ${wrapped}\\,d${variable}`;
    }
    if (name === "sum") {
      const body = arg(0);
      const variable = arg(1, "n");
      const lower = arg(2, "1");
      const upper = arg(3, "\\infty");
      return `\\sum_{${variable}=${lower}}^{${upper}} ${body}`;
    }
    if (name === "prod") {
      const body = arg(0);
      const variable = arg(1, "k");
      const lower = arg(2, "1");
      const upper = arg(3, "n");
      return `\\prod_{${variable}=${lower}}^{${upper}} ${body}`;
    }
    if (name === "limit") {
      const body = arg(0);
      const variable = arg(1, "x");
      const point = arg(2, "0");
      let dir = "";
      if (args[3]) {
        const rawDir = args[3].kind === "string" ? args[3].value : astToLatex(args[3]);
        if (rawDir === "+" || rawDir === "+") dir = "^{+}";
        else if (rawDir === "-") dir = "^{-}";
      }
      return `\\lim_{${variable} \\to ${point}${dir}} ${body}`;
    }
    if (name === "diff" || name === "partial") {
      const sym = name === "partial" ? "\\partial" : "d";
      const body = arg(0);
      const variable = arg(1, "x");
      const order = args[2] ? arg(2) : "";
      const num = order && order !== "1" ? `${sym}^{${order}}` : sym;
      const den = order && order !== "1" ? `${sym}${variable}^{${order}}` : `${sym}${variable}`;
      return `\\frac{${num}}{${den}}\\left(${body}\\right)`;
    }
    if (name === "totaldiff") {
      const body = arg(0);
      const vars = args.slice(1).map(a => astToLatex(unwrapGroup(a)));
      if (!vars.length) return `d\\left(${body}\\right)`;
      return `d\\left(${body}\\right) = ` + vars.map(v => `\\frac{\\partial}{\\partial ${v}}\\left(${body}\\right)\\,d${v}`).join(" + ");
    }
    if (name === "at") {
      return `\\left. ${arg(0)} \\right|_{${arg(1, "x")}=${arg(2, "0")}}`;
    }
    if (name === "series" || name === "trunc") {
      const body = arg(0);
      const variable = arg(1, "x");
      const point = arg(2, "0");
      const order = arg(3, "6");
      const tag = name === "trunc" ? "P" : "T";
      return `${tag}_{${order}}\\left(${body};\\, ${variable}=${point}\\right)`;
    }
    if (name === "det") {
      const rows = extractDetRows(args);
      if (rows) {
        const body = rows.map(row => row.map(cell => astToLatex(unwrapGroup(cell))).join(" & ")).join(" \\\\ ");
        return `\\begin{vmatrix} ${body} \\end{vmatrix}`;
      }
      return `\\det\\left(${args.map(astToLatex).join(", ")}\\right)`;
    }
    if (Object.hasOwn(STD_LATEX_FUNCS, name)) {
      return `${STD_LATEX_FUNCS[name]}\\left(${args.map(a => astToLatex(unwrapGroup(a))).join(", ")}\\right)`;
    }
    if (["f", "g", "h", "y", "u", "v", "F", "G"].includes(node.rawName)) {
      return `${node.rawName}\\left(${args.map(a => astToLatex(unwrapGroup(a))).join(", ")}\\right)`;
    }
    return `\\operatorname{${escapeLatexText(name)}}\\left(${args.map(a => astToLatex(unwrapGroup(a))).join(", ")}\\right)`;
  }

  function expressionToPreviewLatex(raw) {
    const cleaned = String(raw || "").trim();
    if (!cleaned || cleaned.length > 800) return "";
    const lines = cleaned.split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean)
      .filter(line => !/^\s*(vars|variables|unknowns|guess|guesses|domain|digits|precision|assume|未知数|变量|初值|数域|精度|假设)\s*:/iu.test(line));
    if (!lines.length) return "";
    const rendered = lines.slice(0, 6).map(line => {
      const norm = normalizePreviewText(line);
      if (!norm) return "";
      const ast = parseAst(norm);
      return ast ? astToLatex(ast) : "";
    }).filter(Boolean);
    if (!rendered.length) return "";
    if (rendered.length === 1) return rendered[0];
    return `\\begin{aligned} ${rendered.join(" \\\\ ")} \\end{aligned}`;
  }

  function splitTopLevelPreview(text, seps) {
    const parts = [];
    let depth = 0, start = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
      else if (depth === 0 && seps.includes(ch)) {
        parts.push(text.slice(start, i).trim());
        start = i + 1;
      }
    }
    parts.push(text.slice(start).trim());
    return parts;
  }

  function matrixTextToLatex(raw, env = "bmatrix") {
    let text = String(raw || "").normalize("NFKC").replace(/[【〔]/g, "[").replace(/[】〕]/g, "]").replaceAll("、", ",").trim();
    if (!text) return "";
    // If user typed a full det(...) expression inside a determinant box, render it via the recursive AST parser
    if (/^(?:det|行列式)\s*[([{]/iu.test(text)) {
      const astLatex = expressionToPreviewLatex(text);
      if (env === "bmatrix" && astLatex.startsWith("\\begin{vmatrix}")) {
        return astLatex.replace("\\begin{vmatrix}", "\\begin{bmatrix}").replace("\\end{vmatrix}", "\\end{bmatrix}");
      }
      return astLatex;
    }
    if (text.startsWith("[[") && text.endsWith("]]")) text = text.slice(2, -2).replace(/\]\s*,\s*\[/g, "\n");
    else if (text.startsWith("[") && text.endsWith("]")) text = text.slice(1, -1);
    const rawRows = splitTopLevelPreview(text, ";；\n").filter(Boolean);
    const rows = rawRows.map(r => {
      const cleaned = r.startsWith("[") && r.endsWith("]") ? r.slice(1, -1).trim() : r;
      return splitTopLevelPreview(cleaned, ",，\t");
    });
    if (!rows.length || rows.length > 8) return "";
    const cols = Math.max(...rows.map(r => r.length));
    if (!cols || cols > 8) return "";
    const body = rows.map(row => {
      const padded = Array.from({ length: cols }, (_, i) => {
        const cell = row[i] || "";
        if (!cell) return "\\square";
        return expressionToPreviewLatex(cell) || escapeLatexText(cell);
      });
      return padded.join(" & ");
    }).join(" \\\\ ");
    return `\\begin{${env}} ${body} \\end{${env}}`;
  }

  function exprOrSlot(raw) {
    const t = String(raw || "").trim();
    return t ? (expressionToPreviewLatex(t) || escapeLatexText(t)) : "\\square";
  }

  function varOrDefault(raw, fallback = "x") {
    const t = String(raw || "").trim();
    return t ? formatIdentifier(normalizePreviewText(t)) : fallback;
  }

  function formToPreviewLatex(category, data, matrixEquationDraft) {
    if (!data) return "";
    const op = data.operation || "";
    const exprRaw = String(data.expression || "").trim();

    if (category === "integral") {
      if (op === "formula") return expressionToPreviewLatex(exprRaw);
      if (op === "indefinite") {
        if (!exprRaw) return "";
        const v = varOrDefault(data.variables, "x");
        return `\\int ${exprOrSlot(exprRaw)}\\,d${v}`;
      }
      if (op === "definite") {
        if (!exprRaw && !String(data.lower || "").trim() && !String(data.upper || "").trim()) return "";
        const v = varOrDefault(data.variables, "x");
        return `\\int_{${exprOrSlot(data.lower)}}^{${exprOrSlot(data.upper)}} ${exprOrSlot(exprRaw)}\\,d${v}`;
      }
      if (op === "multiple") {
        const boundLines = String(data.bounds || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 3);
        if (!exprRaw && !boundLines.length) return "";
        const parsedBounds = boundLines.map(line => {
          const parts = line.split(/[,，]/).map(s => s.trim());
          return { v: varOrDefault(parts[0], "x"), lo: exprOrSlot(parts[1]), hi: exprOrSlot(parts[2]) };
        });
        if (!parsedBounds.length) return `\\iint ${exprOrSlot(exprRaw)}\\,dx\\,dy`;
        // bounds are innermost-first; textbook display shows outermost-first
        const integrals = [...parsedBounds].reverse().map(b => `\\int_{${b.lo}}^{${b.hi}}`).join("\\,");
        const diffs = parsedBounds.map(b => `d${b.v}`).join("\\,");
        return `${integrals} ${exprOrSlot(exprRaw)}\\,${diffs}`;
      }
    }

    if (category === "derivative") {
      if (op === "formula") return expressionToPreviewLatex(exprRaw);
      if (!exprRaw) return "";
      const f = exprOrSlot(exprRaw);
      const subsRaw = String(data.substitutions || "").trim();
      const subsSuffix = subsRaw ? `\\Big|_{${expressionToPreviewLatex(subsRaw.replace(/,/g, ",\\; ")) || escapeLatexText(subsRaw)}}` : "";
      if (op === "differentiate") {
        const v = varOrDefault(data.variables, "x");
        const ord = String(data.order || "1").trim();
        const isOne = !ord || ord === "1";
        const diffOp = isOne ? `\\frac{d}{d${v}}` : `\\frac{d^{${escapeLatexText(ord)}}}{d${v}^{${escapeLatexText(ord)}}}`;
        return `${diffOp}\\left(${f}\\right)${subsSuffix}`;
      }
      if (op === "partial") {
        const specs = String(data.variables || "x:1").split(/[,，]/).map(s => s.trim()).filter(Boolean).map(spec => {
          const [v, n] = spec.split(":").map(s => s.trim());
          const order = Math.max(1, Number(n) || 1);
          return { v: varOrDefault(v, "x"), order };
        });
        const total = specs.reduce((acc, s) => acc + s.order, 0);
        const num = total > 1 ? `\\partial^{${total}}` : "\\partial";
        const den = specs.map(s => (s.order > 1 ? `\\partial ${s.v}^{${s.order}}` : `\\partial ${s.v}`)).join("\\,");
        return `\\frac{${num}}{${den}}\\left(${f}\\right)${subsSuffix}`;
      }
      if (op === "differential") {
        const vars = String(data.variables || "x,y").split(/[,，]/).map(s => s.trim()).filter(Boolean).map(v => varOrDefault(v));
        return `d\\left(${f}\\right) = ` + vars.map(v => `\\frac{\\partial f}{\\partial ${v}}\\,d${v}`).join(" + ");
      }
      if (op === "gradient") {
        const vars = String(data.variables || "x,y").split(/[,，]/).map(s => s.trim()).filter(Boolean).map(v => varOrDefault(v));
        return `\\nabla_{(${vars.join(", ")})}\\left(${f}\\right)${subsSuffix}`;
      }
      if (op === "hessian") {
        const vars = String(data.variables || "x,y").split(/[,，]/).map(s => s.trim()).filter(Boolean).map(v => varOrDefault(v));
        return `H_{(${vars.join(", ")})}\\left(${f}\\right)${subsSuffix}`;
      }
    }

    if (category === "analysis") {
      if (op === "formula") return expressionToPreviewLatex(exprRaw);
      if (!exprRaw) return "";
      const v = varOrDefault(data.variables, "x");
      const pt = exprOrSlot(data.point);
      const dir = data.direction === "+" ? "^{+}" : data.direction === "-" ? "^{-}" : "";
      return `\\lim_{${v} \\to ${pt}${dir}} ${exprOrSlot(exprRaw)}`;
    }

    if (category === "series") {
      if (op === "formula") return expressionToPreviewLatex(exprRaw);
      if (!exprRaw) return "";
      const v = varOrDefault(data.variables, op === "summation" ? "n" : "x");
      if (op === "summation") {
        return `\\sum_{${v}=${exprOrSlot(data.lower)}}^{${exprOrSlot(data.upper)}} ${exprOrSlot(exprRaw)}`;
      }
      const pt = exprOrSlot(data.point);
      const ord = escapeLatexText(String(data.order || "6").trim() || "6");
      return `T_{${ord}}\\left(${exprOrSlot(exprRaw)};\\, ${v} = ${pt}\\right)`;
    }

    if (category === "determinant") {
      if (op === "formula") return expressionToPreviewLatex(exprRaw);
      const matA = matrixTextToLatex(data.matrixA, op === "det" ? "vmatrix" : "bmatrix");
      if (!matA) return "";
      const matB = matrixTextToLatex(data.matrixB, "bmatrix");
      const k = exprOrSlot(data.scalar);
      const n = escapeLatexText(String(data.power || "2").trim() || "2");
      const r = escapeLatexText(String(data.row || "1").trim() || "1");
      const c = escapeLatexText(String(data.column || "1").trim() || "1");
      switch (op) {
        case "det": return matA;
        case "minor": return `M_{${r},${c}}\\!\\left(${matA}\\right)`;
        case "cofactor": return `A_{${r},${c}}\\!\\left(${matA}\\right)`;
        case "expand_row": return `\\det\\!\\left(${matA}\\right)_{R_{${r}}}`;
        case "expand_column": return `\\det\\!\\left(${matA}\\right)_{C_{${c}}}`;
        case "transpose": return `\\det\\!\\left(${matA}^{T}\\right)`;
        case "product": return matB ? `\\det\\!\\left(${matA} \\cdot ${matB}\\right)` : `\\det\\!\\left(${matA} \\cdot B\\right)`;
        case "scale": return `\\det\\!\\left(${k} \\cdot ${matA}\\right)`;
        case "power": return `\\det\\!\\left(${matA}^{${n}}\\right)`;
        case "inverse": return `\\det\\!\\left(${matA}^{-1}\\right)`;
        default: return matA;
      }
    }

    if (category === "matrix") {
      return "";
    }

    if (category === "equations") {
      if (op === "equation_matrix") return "";
      if (!exprRaw) return "";
      const lines = exprRaw.split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean)
        .filter(line => !/^\s*(vars|variables|unknowns|guess|guesses|domain|digits|precision|assume|未知数|变量|初值|数域|精度|假设)\s*:/iu.test(line));
      if (!lines.length) return "";
      const rendered = lines.slice(0, 6).map(l => expressionToPreviewLatex(l)).filter(Boolean);
      if (rendered.length > 1) return `\\begin{cases} ${rendered.join(" \\\\ ")} \\end{cases}`;
      return rendered[0] || "";
    }

    return expressionToPreviewLatex(exprRaw);
  }

  const api = {
    expressionToPreviewLatex,
    formToPreviewLatex,
    matrixTextToLatex,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.formulaPreview = api;
})(typeof window === "undefined" ? globalThis : window);
