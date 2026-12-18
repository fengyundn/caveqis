"use strict";

const APP_VERSION = "2.8.0";
const REPO_URL = "https://github.com/fengyundn/caveqis";
const ISSUES_URL = "https://github.com/fengyundn/caveqis/issues";
const RELEASES_URL = "https://github.com/fengyundn/caveqis/releases";
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const validDecimalPlaces = value => /^[0-9]{1,2}$/.test(value) && Number(value) <= 50;
const storage = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) {
    try {
      const raw = JSON.stringify(value);
      localStorage.setItem(key, raw);
      window.CaveqisDesktop?.setStorageItem?.(key, raw);
      window.CaveqisPlatform?.setStorageItem?.(key, raw);
    } catch { /* Private mode or full storage. */ }
  },
};
let decimalPlaces = String(storage.get("caveqis-decimal-places", "6"));
if (!validDecimalPlaces(decimalPlaces)) decimalPlaces = "6";

const tools = {
  calculate: {
    name: "科学计算", art: "f(x)",
    operations: [["evaluate","表达式计算"],["simplify","符号化简"],["expand","展开"],["factor","因式分解"],["cancel","分式约分"],["trigsimp","三角化简"]],
    defaults: {expression:"", operation:"evaluate", angle:"rad"},
  },
  determinant: {
    name:"行列式", art:"| A |",
    operations:[["det","计算行列式"],["minor","余子式"],["cofactor","代数余子式"],["expand_row","按行展开"],["expand_column","按列展开"],["transpose","转置的行列式"],["product","乘积的行列式"],["scale","数乘的行列式"],["power","矩阵幂的行列式"],["inverse","逆矩阵的行列式"],["formula","行列式表达式"]],
    defaults:{operation:"det",matrixA:"",matrixB:"",expression:"",scalar:"2",power:"2",row:"1",column:"1"},
  },
  matrix: {
    name:"矩阵", art:"[ A ]",
    operations:[["add","A + B"],["subtract","A − B"],["multiply","A × B"],["divide","A · B⁻¹"],["scale","数乘"],["power","矩阵幂"],["inverse","逆矩阵"],["transpose","转置"],["adjoint","共轭转置"],["rank","秩"],["trace","迹"],["rref","行最简形"],["eigen","特征分析"],["charpoly","特征多项式"],["nullspace","零空间"],["lu","LU 分解"],["hadamard","逐元素乘"]],
    defaults:{operation:"multiply",matrixA:"",matrixB:"",scalar:"2",power:"2"},
  },
  integral:{
    name:"积分", art:"∫ f dx",
    operations:[["indefinite","不定积分"],["definite","定积分"],["multiple","多重积分"],["formula","符号表达式计算（∫）"]],
    defaults:{operation:"indefinite",expression:"",variables:"x",lower:"0",upper:"1",bounds:""},
  },
  derivative:{
    name:"微分与求导", art:"∂f / ∂x",
    operations:[["differentiate","普通 / 高阶导数"],["partial","混合偏导"],["differential","全微分"],["gradient","梯度"],["hessian","Hessian 矩阵"],["formula","符号表达式计算（∂）"]],
    defaults:{operation:"differentiate",expression:"",variables:"x",order:"1",substitutions:""},
  },
  analysis:{
    name:"极限", art:"lim f(x)",
    operations:[["limit","函数极限"],["formula","极限表达式"]],
    defaults:{operation:"limit",expression:"",variables:"x",point:"0",direction:"+-"},
  },
  series:{
    name:"级数", art:"∑ aₙ",
    operations:[["series","级数展开（Taylor / Laurent）"],["summation","级数求和（有限 / 无穷）"],["formula","级数表达式"]],
    defaults:{operation:"series",expression:"",variables:"x",point:"0",order:"6",lower:"1",upper:"10"},
  },
  equations:{
    name:"方程", art:"Ax = b",
    operations:[["equation_auto","自动求解"],["equation_solve","单变量符号求根"],["equation_linear","线性方程组"],["equation_system","非线性方程组"],["equation_numeric","数值求根"],["equation_matrix","矩阵方程"],["equation_ode","常微分方程"],["equation_integral","积分方程（Volterra 型）"]],
    defaults:{operation:"equation_auto",expression:"",variables:"",guesses:""},
  },
};

function currentExamples() {
  const groups = calculationExamples[category];
  const operation = drafts[category].operation;
  const withOperation = (key, examples) => examples.map(example => ({...example, data: {...example.data, operation:key}}));
  const selected = withOperation(operation, groups[operation]);
  const related = Object.keys(groups).filter(key => key !== operation).map(key => [key,groups[key]])
    .flatMap(([key, examples]) => withOperation(key, examples));
  return [...selected, ...related].slice(0, Math.max(3, selected.length));
}

function separateEquationFields(data) {
  data.expression = String(data.expression || "").split(/\r?\n/).filter(line => {
    const match = /^\s*(vars|variables|unknowns|未知数|变量|guess|guesses|初值)\s*:\s*(\S.*?)\s*$/iu.exec(line);
    if (!match) return true;
    const key = /^(guess|guesses|初值)$/iu.test(match[1]) ? "guesses" : "variables";
    data[key] ||= match[2];
    return false;
  }).join("\n");
  return data;
}

function migrateEntry(entry) {
  if (!entry?.data) return entry;
  const data = {...entry.data};
  let destination = entry.category;
  if (entry.category === "equations" || String(data.operation).startsWith("equation_")) {
    destination = "equations";
    if (!String(data.operation).startsWith("equation_")) data.operation = "equation_" + (data.operation || "auto");
    if (data.equations) {
      data.expression = data.domain ? data.equations + "\ndomain: " + data.domain : data.equations;
    }
  } else if (destination === "calculate" && data.substitutions) {
    const lines = [data.expression, data.substitutions];
    if (data.precision && String(data.precision) !== "12") lines.push("digits: " + data.precision);
    if (data.assumption && data.assumption !== "complex") lines.push("assume: " + data.assumption);
    data.expression = lines.join("\n");
    delete data.substitutions;
  } else if (destination === "matrix" && data.operation === "det") {
    destination = "determinant";
  } else if (destination === "matrix" && data.operation === "solve") {
    destination = "equations";
    data.operation = "equation_matrix";
    data.matrixEquation = JSON.stringify({equation:"A*X=B", unknown:"X", matrices:{A:data.matrixA, B:data.matrixB}});
  } else if (destination === "analysis") {
    const label = entry.result?.items?.[0]?.label || "";
    const seriesOperation = ["series","summation"].includes(data.operation);
    const seriesFormula = data.operation === "formula" && (/^(级数|截断级数)/u.test(label) || /^\s*(?:sum|series|trunc|[∑Σ]|求和|级数|截断级数)/u.test(data.expression || ""));
    if (seriesOperation || seriesFormula) destination = "series";
  }
  if (destination === "equations") {
    if (!tools.equations.operations.some(([value]) => value === data.operation)) data.operation = "equation_auto";
    separateEquationFields(data);
    for (const key of ["equations","domain","substitutions"]) delete data[key];
  }
  data.category = destination;
  return {...entry, category: destination, data, pinned: Boolean(entry.pinned)};
}

const MAX_HISTORY = 50;
function trimHistory(entries) {
  const pinned = entries.filter(item => item.pinned);
  const regular = entries.filter(item => !item.pinned);
  const keep = new Set([...pinned.slice(0, MAX_HISTORY), ...regular.slice(0, Math.max(0, MAX_HISTORY - pinned.length))]);
  return entries.filter(item => keep.has(item)).slice(0, MAX_HISTORY);
}

const initialRoute = location.hash.slice(1);
let category = Object.hasOwn(tools, initialRoute) ? initialRoute : "calculate";
let utilityPage = null;
let lastCalculation = category === "equations" ? "calculate" : category;
const drafts = Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, {...tool.defaults}]));
let matrixEquationDraft = {equation:"", unknown:"", matrices:{}};
let history = storage.get("shuyan-history-v1", []);
if (!Array.isArray(history)) history = [];
history = trimHistory(history.map(migrateEntry).filter(entry => entry && Object.hasOwn(tools, entry.category) && entry.data && Array.isArray(entry.result?.items)));
let latestResult = null;
let lastAnswerText = String(storage.get("caveqis-last-ans", "") || "");
const matrixGridMode = { A: false, B: false };
let desktopKeypadCollapsed = Boolean(storage.get("caveqis-desktop-keypad-collapsed", false));
let visualFormulaMode = Boolean(storage.get("caveqis-visual-formula-mode", false));
let busy = false;
let revision = 0;
let toastTimer;
let serviceState = "connecting";

function toast(message) {
  $("#toast").textContent = tr(message);
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("#toast").hidden = true, 2200);
}
function closeNavigation() {
  $("#sidebar").classList.remove("open");
  $("#mobile-menu").setAttribute("aria-expanded","false");
}
function math(element, latex, displayMode=false) {
  if (window.katex) {
    try { window.katex.render(latex, element, {displayMode, throwOnError:false, trust:false, strict:"ignore", maxExpand:800, maxSize:40}); return; } catch { /* Text fallback. */ }
  }
  element.textContent = latex;
}
function input(name, label, value="", options={}) {
  return `<div class="field"><label class="field-label" for="${name}">${escapeHTML(tr(label))}</label><input id="${name}" name="${name}" value="${escapeHTML(value)}" type="text" ${options.type==="number" ? 'inputmode="numeric"' : ""} class="mono" placeholder="${escapeHTML(options.placeholder || "")}" autocomplete="off" spellcheck="false"></div>`;
}
function select(name,label,values,value) {
  return `<div class="field"><label class="field-label" for="${name}">${tr(label)}</label><select id="${name}" name="${name}">${values.map(([key,text])=>`<option value="${key}" ${key===value ? "selected" : ""}>${tr(text)}</option>`).join("")}</select></div>`;
}
function expressionToPreviewLatex(raw) {
  if (window.formulaPreview?.expressionToPreviewLatex) {
    return window.formulaPreview.expressionToPreviewLatex(raw);
  }
  return String(raw || "").trim();
}

function collectPreviewData() {
  const data = { ...drafts[category] };
  const form = $("#calculation-form");
  if (form) {
    for (const [name, value] of new FormData(form)) {
      if (name !== "calculation-type" && !name.startsWith("matrix-equation")) data[name] = value;
    }
  }
  if ($("#matrix-equation")) {
    matrixEquationDraft.equation = $("#matrix-equation").value;
  }
  return data;
}

function updateLiveMathPreview() {
  const preview = $("#expression-preview");
  const data = collectPreviewData();
  const latex = window.formulaPreview?.formToPreviewLatex
    ? window.formulaPreview.formToPreviewLatex(category, data, matrixEquationDraft)
    : expressionToPreviewLatex(data.expression || "");
  updateVisualFormulaStage(latex);
  if (!preview) return;
  if (!latex || (visualFormulaMode && $("#expression-visual-stage"))) {
    preview.hidden = true;
    preview.textContent = "";
    return;
  }
  preview.hidden = false;
  let mathEl = preview.querySelector(".live-preview-math");
  if (!mathEl) {
    preview.innerHTML = `<span class="live-preview-tag">${escapeHTML(tr("公式预览"))}</span><div class="live-preview-math"></div>`;
    mathEl = preview.querySelector(".live-preview-math");
  }
  math(mathEl, latex, true);
}

function findFormulaSlots(value) {
  const slots = [];
  const str = String(value || "");
  for (let i = 0; i < str.length; i++) {
    if (str[i] === "□") slots.push({ index: i, length: 1, label: `#${slots.length + 1}` });
  }
  return slots;
}

function jumpToFormulaSlot(field, reverse = false) {
  if (!field) return false;
  const slots = findFormulaSlots(field.value);
  if (!slots.length) return false;
  const pos = field.selectionEnd ?? 0;
  let nextSlot;
  if (reverse) {
    const start = field.selectionStart ?? 0;
    nextSlot = [...slots].reverse().find(s => s.index < start) || slots[slots.length - 1];
  } else {
    nextSlot = slots.find(s => s.index >= pos) || slots[0];
  }
  mathInput.focusVirtualInput(field);
  field.setSelectionRange(nextSlot.index, nextSlot.index + nextSlot.length);
  return true;
}

function updateVisualFormulaStage(latex) {
  const stage = $("#expression-visual-stage");
  if (!stage) return;
  const expr = $("#expression");
  const mathBox = stage.querySelector(".visual-formula-render");
  const slotsBox = stage.querySelector(".visual-formula-slots");
  if (mathBox) {
    if (latex) math(mathBox, latex, true);
    else mathBox.innerHTML = `<span class="visual-formula-placeholder">${escapeHTML(tr("输入表达式，实时排版预览"))}</span>`;
  }
  if (slotsBox && expr) {
    const slots = findFormulaSlots(expr.value);
    if (!slots.length) {
      slotsBox.hidden = true;
      slotsBox.innerHTML = "";
    } else {
      slotsBox.hidden = false;
      slotsBox.innerHTML = `<span class="visual-slot-hint">${escapeHTML(tr("空槽位 (Tab 跳转)"))}:</span>` +
        slots.map((slot, idx) => `<button type="button" class="small-chip visual-slot-chip" data-select-slot="${slot.index}" data-slot-target="expression">□ ${idx + 1}</button>`).join("");
    }
  }
}

function parseMatrixText(raw) {
  let text = String(raw || "").normalize("NFKC").replace(/[【〔]/g,"[").replace(/[】〕]/g,"]").replaceAll("、",",").trim();
  if (!text) return [["", ""], ["", ""]];
  if (text.startsWith("[[") && text.endsWith("]]")) text = text.slice(2, -2).replace(/\]\s*,\s*\[/g, "\n");
  else if (text.startsWith("[") && text.endsWith("]")) text = text.slice(1, -1);
  const rows = text.split(/[;；\n]+/).map(r => r.trim()).filter(Boolean).map(r => r.split(/[,，\t]+/).map(c => c.trim()));
  if (!rows.length) return [["", ""], ["", ""]];
  const rCount = Math.min(8, Math.max(1, rows.length));
  const cCount = Math.min(8, Math.max(1, ...rows.map(r => r.length)));
  return Array.from({length: rCount}, (_, r) => Array.from({length: cCount}, (_, c) => rows[r]?.[c] ?? "0"));
}

function renderMatrixGrid(letter) {
  const textarea = $("#matrix" + letter);
  const host = $("#matrix-grid-" + letter);
  if (!textarea || !host) return;
  const enabled = Boolean(matrixGridMode[letter]);
  textarea.hidden = enabled;
  host.hidden = !enabled;
  const toggleBtn = document.querySelector(`[data-matrix-grid-toggle="${letter}"]`);
  if (toggleBtn) {
    toggleBtn.textContent = tr(enabled ? "文本模式" : "表格模式");
    toggleBtn.setAttribute("aria-pressed", String(enabled));
  }
  if (!enabled) return;
  const data = parseMatrixText(textarea.value);
  const rows = data.length, cols = data[0].length;
  host.innerHTML = `<div class="matrix-grid-bar">
      <div class="matrix-dim-ctrl"><span>${tr("行")}</span><button type="button" class="small-chip" data-grid-dim="${letter}" data-dim="rows" data-delta="-1" ${rows <= 1 ? "disabled" : ""}>−</button><strong>${rows}</strong><button type="button" class="small-chip" data-grid-dim="${letter}" data-dim="rows" data-delta="1" ${rows >= 8 ? "disabled" : ""}>+</button></div>
      <div class="matrix-dim-ctrl"><span>${tr("列")}</span><button type="button" class="small-chip" data-grid-dim="${letter}" data-dim="cols" data-delta="-1" ${cols <= 1 ? "disabled" : ""}>−</button><strong>${cols}</strong><button type="button" class="small-chip" data-grid-dim="${letter}" data-dim="cols" data-delta="1" ${cols >= 8 ? "disabled" : ""}>+</button></div>
    </div>
    <div class="matrix-grid-cells" style="grid-template-columns:repeat(${cols},minmax(0,1fr))" data-grid-letter="${letter}">
      ${data.map((row, r) => row.map((cell, c) => `<input type="text" class="matrix-grid-cell mono" data-r="${r}" data-c="${c}" value="${escapeHTML(cell)}" autocomplete="off" spellcheck="false" aria-label="${letter}[${r+1},${c+1}]">`).join("")).join("")}
    </div>`;
}

function syncMatrixTextareaFromGrid(letter) {
  const textarea = $("#matrix" + letter);
  const grid = document.querySelector(`.matrix-grid-cells[data-grid-letter="${letter}"]`);
  if (!textarea || !grid) return;
  const cells = [...grid.querySelectorAll(".matrix-grid-cell")];
  const maxR = Math.max(0, ...cells.map(el => Number(el.dataset.r)));
  const maxC = Math.max(0, ...cells.map(el => Number(el.dataset.c)));
  const rows = Array.from({length: maxR + 1}, () => Array(maxC + 1).fill("0"));
  for (const el of cells) rows[Number(el.dataset.r)][Number(el.dataset.c)] = el.value.trim() || "0";
  textarea.value = rows.map(r => r.join(", ")).join("\n");
  updateMatrixSizes();
  updateLiveMathPreview();
}

function expression(d, label, example) {
  const angle = category === "calculate" ? `<span class="angle-switch" aria-label="${tr("三角函数角度单位")}">${["rad","deg"].map(unit=>`<button type="button" data-angle="${unit}" class="${d.angle===unit ? "active" : ""}" aria-pressed="${d.angle===unit}">${unit.toUpperCase()}</button>`).join("")}</span>` : "";
  const visualBar = visualFormulaMode
    ? `<div id="expression-visual-stage" class="visual-formula-stage">
        <div class="visual-formula-render" title="${escapeHTML(tr("点击定位到公式输入"))}"></div>
        <div class="visual-formula-slots" hidden></div>
      </div>`
    : "";
  return `<div class="field"><div class="field-label"><label id="expression-label" for="expression">${tr(label)}</label><span class="formula-heading-actions">${angle}<button type="button" class="text-button visual-mode-toggle${visualFormulaMode ? " active" : ""}" id="toggle-visual-formula" aria-pressed="${visualFormulaMode}">${tr(visualFormulaMode ? "源码模式" : "可视公式")}</button><button type="button" class="text-button" data-formula-builder="expression">${tr("插入公式模板")}</button></span></div>${visualBar}<textarea id="expression" name="expression" class="expression-input${visualFormulaMode ? " is-visual-companion" : ""}" placeholder="${escapeHTML(example)}" rows="${category === "equations" ? 5 : (visualFormulaMode ? 2 : 3)}" spellcheck="false" autocomplete="off">${escapeHTML(d.expression)}</textarea></div>`;
}
function keypad(target, kind="math", compact=false) {
  const common = [["+","+"],["−","-"],["×","*"],["÷","/"],["=","="],["(","("],[")",")"],["%","%"],["x²","^2"],["xʸ","^"],["√","sqrt()"],["|x|","abs()"],["π","pi"],["e","e"],["exp","exp()"],["ln","ln()"],["logₐ","log(,2)"],["sin","sin()"],["cos","cos()"],["tan","tan()"],["∞","oo"],["I","I"],["x","x"],["y","y"],["z","z"],["Ans","Ans"]];
  const extra = [["ⁿ√","root(,3)"],["[","["],["]","]"],["{","{"],["}","}"],["asin","asin()"],["acos","acos()"],["atan","atan()"],["atan2","atan2(,1)"],["sinh","sinh()"],["cosh","cosh()"],["tanh","tanh()"],["sec","sec()"],["csc","csc()"],["cot","cot()"],["asinh","asinh()"],["acosh","acosh()"],["atanh","atanh()"],["n!","factorial()"],["log₁₀","log10()"],["gamma","gamma()"],["erf","erf()"],["floor","floor()"],["ceil","ceil()"],["conj","conjugate()"],["sign","sign()"],["re","re()"],["im","im()"]];
  const names = ["x","y","z","a","b","c","u","v","w","α","β","θ"].map(letter=>[letter,letter]);
  if (category==="equations") extra.push(["at","at(,x,0)"],["f(x)","f()"],["y(x)","y()"]);
  const structure = [["°","°"],["′","′"],["″","″"],[",",","],[";",";"]];
  if (["matrixA","matrixB","bounds"].includes(target) || target.startsWith("matrix-equation-") || (["calculate","equations"].includes(category) && target==="expression")) structure.push(["换行","\n"]);
  structure.push(["( )","()"],["[ ]","[]"],["{ }","{}"]);
  const buttons = (entries) => entries.map(([label,value])=>`<button type="button" data-insert="${escapeHTML(value)}" data-target="${target}" aria-label="${tr("插入")} ${escapeHTML(tr(label))}" title="${escapeHTML(value)}" class="${value.includes("(") && value !== "(" && value !== "()" ? "accent-key" : ""}">${escapeHTML(tr(label))}</button>`).join("");
  const digits = ["1","2","3","4","5","6","7","8","9","0","−"].map(v=>[v,v==="−" ? "-" : v]);
  const compactDigits = ["1","2","3","4","5","6","7","8","9","0","."].map(v=>[v,v]);
  let visible = kind === "integer" ? digits : kind === "symbol" || kind === "variables" ? names : common;
  let more = kind === "math" ? extra : [];
  if (compact && kind === "math") { visible = common.slice(0,8); more = [...common.slice(8),...extra]; }
  const fieldLabel = document.querySelector(`label[for="${target}"]`).textContent.trim();
  const backspace = `<button type="button" data-edit="backspace" data-target="${target}" aria-label="${tr("退格")}">⌫</button>`;
  const options = kind === "math" ? `<details class="more-math"><summary>${tr("更多函数与符号")}</summary><div class="keypad">${buttons(more)}</div></details>` : "";
  const hasOperators = target === "expression";
  const mobileDigits = kind === "math" ? `<div class="mobile-digit-strip" role="group" aria-label="${tr("数字键盘")}">${buttons(compactDigits)}</div>` : "";
  const isMobile = mathInput.isMobileKeypadMode(document);
  const startCollapsed = !isMobile && kind === "math" && desktopKeypadCollapsed;
  const collapseLabel = tr(startCollapsed ? "展开键盘" : "隐藏键盘");
  const kbdBar = isMobile
    ? `<div class="mobile-kbd-bar"><button type="button" class="mobile-kbd-toggle" data-system-keyboard="${target}" aria-pressed="false" title="${tr("切换系统键盘")}"><span aria-hidden="true">⌨</span><span>${tr("系统键盘")}</span></button><button type="button" class="mobile-kbd-toggle mobile-kbd-collapse" data-keypad-collapse="${target}" aria-expanded="true" title="${tr("隐藏键盘")}"><span aria-hidden="true">▾</span><span>${tr("隐藏键盘")}</span></button></div>`
    : (kind === "math" ? `<div class="desktop-kbd-bar"><button type="button" class="desktop-kbd-collapse" data-keypad-collapse="${target}" aria-expanded="${!startCollapsed}" title="${escapeHTML(collapseLabel)}"><span aria-hidden="true">${startCollapsed ? "▸" : "▾"}</span><span>${escapeHTML(collapseLabel)}</span></button></div>` : "");
  return `<div class="math-keypad${startCollapsed ? " is-collapsed" : ""}" data-for="${target}" role="group" aria-label="${escapeHTML(fieldLabel)} ${tr("输入按钮")}">${kbdBar}<div class="math-keypad-body">${hasOperators ? operatorButtons(target) : ""}${mobileDigits}<div class="keypad">${buttons(visible)}</div><div class="keypad-structure">${kind === "math" ? buttons(structure) : ""}${backspace}</div>${options}</div></div>`;
}
function operatorTemplates() {
  const d=drafts[category];
  const candidate=String(d.variables || "x").normalize("NFKC").trim();
  const variable=/^[\p{L}][\p{L}\p{N}_]{0,23}$/u.test(candidate) ? candidate : "x";
  const index=d.operation==="summation" ? variable : "n";
  const presets={
    integral:[["∫",`∫(,${variable})`,"不定积分"],["∫ₐᵇ",`∫(,${variable},${d.lower || "0"},${d.upper || "1"})`,"定积分"]],
    derivative:[["d/dx",`diff(,${variable})`,"一阶导数"],["∂",`∂(,${variable})`,"偏导数"],["∂²",`∂(,${variable},2)`,"二阶偏导数"],["df","totaldiff(,x,y)","全微分"]],
    analysis:[["lim",`lim(,${variable},${d.point || "0"})`,"极限"]],
    series:[["∑",`∑(,${index},${d.lower || "1"},${d.upper || "10"})`,"有限级数求和"],["∑∞",`∑(,${index},${d.lower || "1"},oo)`,"无穷级数求和"],["Tₙ",`series(,${variable},${d.point || "0"},${d.order || "6"})`,"级数展开"]],
  };
  if (category === "equations") {
    return [
      ["∫", "∫(,t,0,x)", "定积分"],
      ...presets.derivative,
      ...presets.analysis,
      ...presets.series.filter(([label]) => label !== "Tₙ"),
      ["Tₙ", "trunc(,x,0,6)", "截断级数"],
      ["det", "det([□,2],[3,4])", "行列式"],
    ];
  }
  return presets[category] || [];
}
function operatorButtons(target) {
  const presets=operatorTemplates();
  if (!presets.length) return "";
  return `<div class="operator-buttons" role="group" aria-label="${tr("常用运算符")}">${presets.map(([label,value,title])=>`<button type="button" class="operator-button" data-formula="true" data-operator="${escapeHTML(label)}" data-target="${target}" data-insert="${escapeHTML(value)}" aria-label="${tr("插入")} ${label}" title="${tr(title)}"><span>${label}</span><small>${tr(title)}</small></button>`).join("")}</div>`;
}
function installKeypads(root = $("#tool-fields")) {
  for (const field of root.querySelectorAll("input, textarea")) {
    let kind = field.inputMode === "numeric" ? "integer" : "math";
    if (kind === "integer" && document.documentElement.classList.contains("mobile-app")) continue;
    if (field.name === "variables") {
      kind = ["integral","analysis","series"].includes(category) || (category==="derivative" && drafts[category].operation==="differentiate") ? "symbol" : "variables";
    }
    mathInput.configureVirtualInput(field);
    const markup = keypad(field.id,kind,["lower","upper","point","scalar","guesses"].includes(field.id));
    field.insertAdjacentHTML("afterend", field.dataset.matrixFactor
      ? `<details class="matrix-factor-keys"><summary>${tr("输入按钮")}</summary>${markup}</details>` : markup);
  }
}
function operations(d) {
  const operation = select("operation", category === "equations" ? "求解方式" : "具体运算", tools[category].operations,d.operation);
  if (category === "equations") return operation;
  const types = Object.entries(tools).filter(([key]) => key !== "equations").map(([key, tool]) => [key,tool.name]);
  return `<div class="field-grid operation-selects">${select("calculation-type","运算类别",types,category)}${operation}</div>`;
}
function collect() {
  const data = {...drafts[category]};
  if ($("#matrix-equation")) collectMatrixEquation();
  for (const [name,value] of new FormData($("#calculation-form"))) if (name !== "calculation-type" && !name.startsWith("matrix-equation")) data[name] = value;
  if (validDecimalPlaces(data.decimalPlaces)) {
    decimalPlaces = data.decimalPlaces;
    storage.set("caveqis-decimal-places",decimalPlaces);
  }
  delete data.precision;
  if (category==="calculate") { delete data.substitutions; data.assumption="complex"; }
  drafts[category] = data;
  if (category === "equations" && data.operation === "equation_matrix") {
    const {equation, unknown, matrices} = matrixEquationDraft;
    const names = matrixEquationNames(equation);
    const selected = Object.fromEntries(names.filter(name => name !== unknown).map(name => [name, matrices[name] || ""]));
    return {category, operation:data.operation, decimalPlaces:data.decimalPlaces, assumption:data.assumption,
      matrixEquation:JSON.stringify({equation, unknown, matrices:selected})};
  }
  const request={...data,category};
  if (category==="equations" && data.operation!=="equation_numeric") delete request.guesses;
  return request;
}

function validateDecimalPlaces() {
  const field = $("#precision");
  const valid = validDecimalPlaces(field.value);
  field.setCustomValidity(valid ? "" : tr("小数位数须为 0～50 的整数。"));
  if (valid) field.removeAttribute("aria-invalid");
  else field.setAttribute("aria-invalid","true");
  return valid;
}

function resetResult() {
  latestResult = null;
  $("#copy-result").hidden = true;
  $("#send-result-graph").hidden = true;
  const useBtn = $("#use-result-input");
  if (useBtn) useBtn.hidden = true;
  $("#elapsed").textContent = "";
  $("#result-content").innerHTML = `<div class="empty-result"><p>${tr("在这里查看结果")}</p></div>`;
}
function matrixEquationNames(equation) {
  const sides = equation.normalize("NFKC").replace(/[×✕·⋅∗]/g,"*").replace(/\s+/g,"").split("=");
  if (sides.length !== 2 || sides.some(side => !/^[A-Za-z]+(?:\*[A-Za-z]+)*$/.test(side))) return [];
  const products = sides.map(side => side.replaceAll("*",""));
  return products.some(side => side.length > 9) ? [] : [...products.join("")];
}
function collectMatrixEquation() {
  matrixEquationDraft.equation = $("#matrix-equation").value;
  if ($("#matrix-equation-unknown")) matrixEquationDraft.unknown = $("#matrix-equation-unknown").value;
  for (const field of $$("[data-matrix-factor]")) matrixEquationDraft.matrices[field.dataset.matrixFactor] = field.value;
}
function readMatrixEquation(payload) {
  try {
    const {equation, unknown, matrices} = JSON.parse(payload);
    if (typeof equation === "string" && typeof unknown === "string" && matrices && typeof matrices === "object") {
      return {equation, unknown, matrices};
    }
  } catch { /* A stale history entry may not have a matrix form. */ }
  return null;
}
function renderMatrixEquationDetails() {
  const container = $("#matrix-equation-details");
  const names = matrixEquationNames(matrixEquationDraft.equation);
  const unique = [...new Set(names)];
  const candidates = unique.filter(name => names.indexOf(name) === names.lastIndexOf(name));
  if (!names.length || !candidates.length) {
    container.innerHTML = `<p class="field-hint">${tr(names.length ? "未知矩阵须只出现一次。" : "每侧可使用 1～9 个矩阵。")}</p>`;
    return;
  }
  const options = [["","选择未知矩阵"], ...candidates.map(name => [name,name])];
  const unknown = candidates.includes(matrixEquationDraft.unknown) ? matrixEquationDraft.unknown : "";
  container.innerHTML = select("matrix-equation-unknown","未知矩阵",options,unknown);
  if (!unknown) return;
  container.innerHTML += `<p class="field-hint">${tr("填写其余已知矩阵，同行用逗号分列，每行一个矩阵行。")}</p><div class="matrix-equation-fields">${unique.filter(name => name !== unknown).map(name => {
    const id = "matrix-equation-" + name;
    return `<div class="field"><label class="field-label" for="${id}">${tr("矩阵")} ${name}</label><textarea id="${id}" name="${id}" data-matrix-factor="${name}" class="mono" rows="2" placeholder="1, 0&#10;0, 1" spellcheck="false">${escapeHTML(matrixEquationDraft.matrices[name])}</textarea></div>`;
  }).join("")}</div>`;
  installKeypads(container);
}
function renderFields() {
  const draft = drafts[category];
  const exampleData = currentExamples()[0].data;
  const example = category === "equations" ? separateEquationFields({...exampleData}) : exampleData;
  let html = operations(draft);
  const matrixEquation = category === "equations" && draft.operation === "equation_matrix";
  const determinant = category === "determinant";
  if (matrixEquation) {
    html += input("matrix-equation","矩阵方程",matrixEquationDraft.equation,{placeholder:example.expression});
    html += `<p class="field-hint">${tr("用单个字母表示矩阵，乘积可写成 A*X*B=D 或 AXB=D。")}</p><div id="matrix-equation-details"></div>`;
  } else if (category === "matrix" || (determinant && draft.operation !== "formula")) {
    const needsB = ["add","subtract","multiply","divide","hadamard","product"].includes(draft.operation);
    const letters = needsB ? ["A","B"] : ["A"];
    html += '<div class="matrix-fields ' + (needsB ? "" : "single") + '">' + letters.map(letter => {
      const id = "matrix" + letter;
      return `<div class="field"><label class="field-label" for="${id}"><span>${tr((determinant ? "行列式 " : "矩阵 ") + letter)} <span class="matrix-size" id="size-${letter}"></span></span></label>
        <textarea id="${id}" name="${id}" class="mono" rows="4" spellcheck="false" placeholder="${escapeHTML(example[id])}">${escapeHTML(draft[id])}</textarea>
        <div class="matrix-grid-editor" id="matrix-grid-${letter}" hidden></div>
        <div class="matrix-controls"><span>${tr("填入")}</span><button type="button" class="small-chip" data-template="2" data-matrix="${letter}">2×2</button><button type="button" class="small-chip" data-template="3" data-matrix="${letter}">3×3</button>
        <button type="button" class="small-chip" data-template="identity" data-matrix="${letter}">${tr("单位阵")}</button><button type="button" class="small-chip" data-matrix-grid-toggle="${letter}" aria-pressed="${Boolean(matrixGridMode[letter])}">${tr(matrixGridMode[letter] ? "文本模式" : "表格模式")}</button>${letter === "B" ? `<button type="button" id="swap-matrices" class="swap-button">${tr("交换 A / B")}</button>` : ""}</div></div>`;
    }).join("") + "</div>";
    if (draft.operation === "scale") html += input("scalar","数乘系数 k",draft.scalar,{placeholder:example.scalar});
    if (draft.operation === "power") html += input("power","矩阵幂次 n",draft.power,{type:"number",placeholder:example.power});
    if (["minor","cofactor","expand_row","expand_column"].includes(draft.operation)) {
      const row = draft.operation !== "expand_column" ? input("row","行号",draft.row,{type:"number",placeholder:example.row}) : "";
      const column = draft.operation !== "expand_row" ? input("column","列号",draft.column,{type:"number",placeholder:example.column}) : "";
      html += row && column ? `<div class="field-grid">${row}${column}</div>` : row || column;
    }
  } else {
    const label = category === "equations" ? "方程输入" : draft.operation === "formula" ? "符号表达式" :
      category === "integral" ? "被积函数 f" : category === "derivative" ? "函数 f" :
      draft.operation === "summation" ? "级数通项 a(n)" : "数学表达式";
    html += expression(draft, label, example.expression);
    if (category === "equations") {
      const functional = ["equation_ode","equation_integral"].includes(draft.operation);
      html += '<p class="field-hint">' + tr("每行输入一个方程。") + '</p>';
      html += input("variables", "求解的未知数", draft.variables,{placeholder:functional ? "y(x)" : "x, y"});
      html += '<p class="field-hint">' + tr("多个未知数用逗号分隔。未知函数可写为 y(x)。留空时自动识别。") + '</p>';
      if (draft.operation === "equation_numeric") {
        html += input("guesses","数值求根初值",draft.guesses,{placeholder:"1, 1"});
      }
    } else if (category === "integral" && draft.operation !== "formula") {
      if (draft.operation === "multiple") {
        html += `<div class="field"><label class="field-label" for="bounds">${tr("积分变量与上下限")}<span class="label-note">${tr("按内层到外层排列")}</span></label>
          <textarea id="bounds" name="bounds" class="mono" rows="3" spellcheck="false" aria-describedby="bounds-format" placeholder="${escapeHTML(example.bounds)}">${escapeHTML(draft.bounds)}</textarea>
          <p id="bounds-format" class="field-hint">${tr("每行依次填写积分变量、下限、上限，用逗号分隔。先写最内层积分。")}</p></div>`;
      } else {
        const variable = input("variables","积分变量",draft.variables,{placeholder:"x"});
        html += draft.operation === "definite" ? `<div class="field-grid three">${variable}${input("lower","积分下限",draft.lower)}${input("upper","积分上限",draft.upper)}</div>` : variable;
      }
    } else if (category === "derivative" && draft.operation !== "formula") {
      if (draft.operation === "differentiate") {
        html += `<div class="field-grid">${input("variables","求导变量",draft.variables)}${input("order","求导阶数",draft.order,{type:"number"})}</div>`;
      } else {
        const partial = draft.operation === "partial";
        html += input("variables",partial ? "混合偏导顺序" : "变量列表",draft.variables,{placeholder:partial ? "x:2,y:1" : "x,y"});
      }
      html += input("substitutions","在指定点处求值（可选）",draft.substitutions,{placeholder:example.substitutions});
    } else if (["analysis","series"].includes(category) && draft.operation !== "formula") {
      if (draft.operation === "summation") {
        html += input("variables","求和指标",draft.variables,{placeholder:"n"});
        html += `<div class="field-grid">${input("lower","求和下限",draft.lower,{placeholder:"1"})}${input("upper","求和上限",draft.upper,{placeholder:"10 / oo"})}</div>`;
      } else {
        const limit = draft.operation === "limit";
        html += `<div class="field-grid">${input("variables","变量",draft.variables)}${input("point",limit ? "趋近点" : "展开点",draft.point,{placeholder:"0 / oo"})}</div>`;
        html += limit ? select("direction","趋近方向",[["+-","双侧极限（比较左右极限）"],["-","左侧极限"],["+","右侧极限"]],draft.direction) : input("order","展开阶数（大 O 余项的阶数）",draft.order,{type:"number"});
      }
    }
  }
  if (category !== "matrix" && !matrixEquation) {
    html += `<div class="live-math-preview" id="expression-preview" aria-live="off" hidden></div>`;
  }
  $("#tool-fields").innerHTML = html;
  const science = category === "calculate";
  $("#input-card-heading").hidden = science;
  $("#assumption-setting").hidden = science;
  $("#assumption").disabled = science;
  $("#precision").value = decimalPlaces;
  validateDecimalPlaces();
  $("#assumption").value = draft.assumption || "complex";
  $("#input-card").setAttribute("aria-labelledby",science ? "expression-label" : "input-title");
  if (matrixEquation) renderMatrixEquationDetails();
  else installKeypads();
  for (const letter of ["A", "B"]) renderMatrixGrid(letter);
  updateMatrixSizes();
  updateLiveMathPreview();
  updateCalculateLabel();
}
function updateMatrixSizes() {
  for (const letter of ["A","B"]) {
    const input = $("#matrix"+letter), label = $("#size-"+letter);
    if (!input || !label) continue;
    let text = input.value.normalize("NFKC").replace(/[【〔]/g,"[").replace(/[】〕]/g,"]").replaceAll("、",",").trim();
    const detMatch = /^(?:det|行列式)\s*\(([\s\S]*)\)$/iu.exec(text);
    if (detMatch) {
      text = detMatch[1].trim().replace(/\]\s*,\s*\[/g, "\n");
      if (text.startsWith("[") && text.endsWith("]")) text = text.slice(1, -1);
    } else if (text.startsWith("[[")) {
      text = text.slice(2,-2).replace(/\]\s*,\s*\[/g,"\n");
    } else if (text.startsWith("[") && text.endsWith("]")) {
      text = text.slice(1,-1);
    }
    const rows = text.split(/[;；\n]+/).filter(r=>r.trim());
    const firstRow = (rows[0] || "").replace(/^\[|\]$/g, "").replace(/\([^()]*\)/g,"fn").trim();
    const cols = firstRow.split(/[,，\t]+|\s+/).filter(Boolean).length || 0;
    label.textContent = rows.length + " × " + cols;
  }
}
function renderSupport() {
  const examples = currentExamples();
  $("#examples").innerHTML = examples.map((example,index) => {
    const preview = !example.latex && (example.data.expression || example.data.matrixA);
    const label = example.label[language];
    const bounds = example.data.bounds ? `<span class="example-input-label">${tr("积分变量与上下限")}</span><code class="example-code">${escapeHTML(example.data.bounds)}</code>` : "";
    return `<button type="button" class="example-button" data-example="${index}"><span class="example-name">${escapeHTML(label)}<span aria-hidden="true">＋</span></span>${preview ? `<code class="example-code">${escapeHTML(preview)}</code>` : `<span class="example-formula" id="example-formula-${index}"></span>`}${bounds}</button>`;
  }).join("");
  examples.forEach((example,index) => { if (example.latex) math($("#example-formula-"+index),example.latex); });
  const tips = {
    calculate: [["幂运算","x^2 / x**2"],["平方根 / n 次根","sqrt(x) / root(x,n)"],["对数（底数为 a）","log(x,a)"]],
    determinant: [["分隔元素",bilingual("Comma or tab","逗号或 Tab")],["分隔行",bilingual("New line or semicolon","换行或分号")],["行列式表达式","det([1,2],[3,4])"],["行列号",bilingual("Start at 1","从 1 开始")]],
    matrix: [["分隔元素",bilingual("Comma or tab","逗号或 Tab")],["分隔行",bilingual("New line or semicolon","换行或分号")],["矩阵最大尺寸","8 × 8"]],
    integral: [["不定积分","∫(f,x)"],["定积分","∫(f,x,a,b)"],["无穷积分限","oo / -oo"],["多重积分顺序",tr("按内层到外层排列")]],
    derivative: [["n 阶导数","diff(f,x,n)"],["混合偏导","x:2,y:1"],["梯度 / 全微分变量","x,y,z"],["在点处求值","x=1"]],
    analysis: [["极限","lim(f,x,a)"],["极限方向","-1 / 1"],["趋近无穷","oo / -oo"]],
    series: [["级数展开","series(f,x,a,n)"],["有限 / 无穷上限",bilingual("Integer / oo","整数 / oo")],["求和符号","∑(a(n),n,1,oo)"]],
    equations: [["指定未知数","x, y"],["数值初值","1, 1"],["行列式","det([x,2],[3,4])"],["截断级数","trunc(f,x,0,6)"],["复数域","domain: complex"]],
  };
  const currentTips = category === "equations" && drafts.equations.operation === "equation_matrix"
    ? [["矩阵方程","ABC=D"],["矩阵乘积","A*X*B=D"],["未知矩阵",tr("出现一次")],["分隔行",tr("换行或分号")]]
    : tips[category];
  $("#syntax-tips").innerHTML = currentTips.map(([label,code]) => `<div class="syntax-row"><span>${tr(label)}</span><code>${escapeHTML(code)}</code></div>`).join("");
}
function renderHeading() {
  const equations = category === "equations";
  const utility = utilityPage && utilityViews[utilityPage];
  const section = utilityPage || (equations ? "equations" : "calculate");
  const title = tr(utility ? utility.name : equations ? "方程" : "计算");
  document.title = title + " · CAVEQIS";
  $$(".nav-item[data-category]").forEach(button => {
    const active = button.dataset.category === section;
    button.classList.toggle("active",active);
    if (active) button.setAttribute("aria-current","page");
    else button.removeAttribute("aria-current");
  });
  $("#page-title").textContent = title;
  $("#page-description").textContent = utility ? bilingual(...utility.description) : equations
    ? bilingual("Solve scalar and matrix equations.", "求解标量方程和矩阵方程。")
    : bilingual("Choose a calculation type and an operation.", "选择运算类别和具体运算。");
  $("#heading-formula").textContent = (utility || tools[category]).art;
  $("#breadcrumb-current").textContent = tr((utility || tools[category]).name);
  $("#math-workspace").hidden = Boolean(utility);
  $("#service-state").hidden = Boolean(utility);
  for (const name of Object.keys(utilityViews)) $(`#${name}-panel`).hidden = utilityPage !== name;
  window.CaveqisMobileSheet?.syncPage?.(utilityPage);
}
function switchCategory(next, save=true) {
  if (!Object.hasOwn(tools,next)) return;
  if (typeof stopAllGraphSliderAnimations === "function") stopAllGraphSliderAnimations(true);
  if (typeof stopGraph3DAutoRotate === "function") stopGraph3DAutoRotate();
  if (save && !utilityPage) collect();
  utilityPage = null;
  category = next;
  if (next !== "equations") lastCalculation = next;
  revision++;
  location.hash = next;
  renderHeading();
  closeNavigation();
  renderFields();
  renderSupport();
  resetResult();
}
function navigate(next, save=true) {
  if (!Object.hasOwn(utilityViews,next)) {
    switchCategory(next,save);
    return;
  }
  if (next !== "graph" && typeof stopAllGraphSliderAnimations === "function") stopAllGraphSliderAnimations(true);
  if (next !== "graph" && typeof stopGraph3DAutoRotate === "function") stopGraph3DAutoRotate();
  if (save && !utilityPage) collect();
  utilityPage = next;
  revision++;
  location.hash = next;
  renderHeading();
  closeNavigation();
  renderUtilityView(next);
  window.CaveqisMobileSheet?.syncPage?.(utilityPage);
}
function updateCalculateLabel() {
  $("#calculate-label").textContent = tr(busy ? "正在计算" : category === "equations" ? "开始求解" : "开始计算");
}
function renderServiceState() {
  const labels = {connecting:"连接计算服务中", ready:"计算服务已就绪", error:"计算服务未连接"};
  $("#service-state").classList.toggle("ready",serviceState === "ready");
  $("#service-state").classList.toggle("error",serviceState === "error");
  $("#service-label").textContent = tr(labels[serviceState]);
}
function renderGuide(section = $("#help-category").value || utilityPage || category) {
  const categories = [["common","通用符号"], ...Object.entries({...tools,...utilityViews}).filter(([key])=>Object.hasOwn(guideContent,key)).map(([key,tool])=>[key,tool.name])];
  if (!Object.hasOwn(guideContent,section)) section = "common";
  $("#help-category").innerHTML = categories.map(([key, name]) => `<option value="${key}">${escapeHTML(tr(name))}</option>`).join("");
  $("#help-category").value = section;
  $("#help-content").innerHTML = guideContent[section].map(({english,chinese,syntax,usageEn,usageZh}) =>
    `<section class="help-note"><h3>${escapeHTML(bilingual(english,chinese))}</h3><pre><code>${escapeHTML(syntax)}</code></pre><p>${escapeHTML(bilingual(usageEn,usageZh))}</p></section>`).join("");
}
function extractPrimaryAnswer(result) {
  const first = result?.ok && Array.isArray(result.items) ? result.items[0] : null;
  if (!first || typeof first.text !== "string") return "";
  if (first.matrix) return first.text;
  let cleaned = first.text.trim();
  if (cleaned.endsWith(" + C")) cleaned = cleaned.slice(0, -4).trim();
  if (/^\{.+\}$/.test(cleaned) || !cleaned || cleaned.length > 500) return "";
  return cleaned;
}

function renderResult(result) {
  latestResult = result;
  $("#result-card").setAttribute("aria-busy","false");
  $("#elapsed").textContent = result.elapsed_ms ? (result.elapsed_ms/1000).toFixed(2)+" s" : "";
  $("#copy-result").hidden = !result.ok;
  $("#send-result-graph").hidden = !graphResultRows(result).length;
  const primaryAns = extractPrimaryAnswer(result);
  const useBtn = $("#use-result-input");
  if (useBtn) useBtn.hidden = !primaryAns;
  if (result.ok && primaryAns && !result.items?.[0]?.matrix) {
    lastAnswerText = primaryAns;
    storage.set("caveqis-last-ans", lastAnswerText);
  }
  if (!result.ok) {
    let caretHtml = "";
    const detail = result.error_detail;
    if (detail && Number.isInteger(detail.column) && detail.column >= 1) {
      const src = String(detail.source || $("#expression")?.value || "");
      const idx = Math.min(Math.max(0, detail.column - 1), Math.max(0, src.length));
      const before = src.slice(Math.max(0, idx - 24), idx);
      const badChar = src.slice(idx, idx + Math.max(1, (detail.token || "").length));
      const after = src.slice(idx + badChar.length, idx + badChar.length + 24);
      const pad = " ".repeat(before.length);
      const colLabel = language === "zh" ? `第 ${detail.column} 列` : `col ${detail.column}`;
      caretHtml = `<button type="button" class="error-caret-box mono" data-jump-error-col="${detail.column}" title="${escapeHTML(tr("点击定位到出错位置"))}"><span class="error-caret-line">${escapeHTML(before)}<mark>${escapeHTML(badChar || " ")}</mark>${escapeHTML(after)}</span><span class="error-caret-ptr">${escapeHTML(pad)}^ ${escapeHTML(colLabel)}</span></button>`;
    }
    $("#result-content").innerHTML = `<div class="result-error"><strong>${tr("暂时无法完成这次计算")}</strong><br>${escapeHTML(resultText(result.error,"error"))}${caretHtml}</div>`;
    return;
  }
  const notes = [...new Set((result.notes || []).map(note => resultText(note,"note")))];
  const steps = Array.isArray(result.steps) ? result.steps.filter(step => step && (step.latex || step.text)) : [];
  const stepsHtml = steps.length
    ? `<details class="result-steps"><summary>${escapeHTML(tr("查看步骤"))} (${steps.length})</summary><ol class="result-steps-list">${steps.map((step, sIdx) => `<li class="result-step-item"><div class="result-step-label">${escapeHTML(resultText(step.label))}</div><div class="result-step-math" id="step-math-${sIdx}"></div></li>`).join("")}</ol></details>`
    : "";
  $("#result-content").innerHTML = result.items.map((item,index)=>`<div class="result-item"><div class="result-label">${escapeHTML(resultText(item.label))}</div><div class="math-output" id="output-${index}"></div>${item.approx ? `<div class="approx-result"><span>${tr("近似值")}</span><span id="approx-${index}"></span></div>` : ""}</div>`).join("") + stepsHtml + (notes.length ? `<div class="result-notes">${notes.map(note=>`<p>${escapeHTML(note)}</p>`).join("")}</div>` : "");
  result.items.forEach((item,index)=>{
    math($("#output-"+index),item.latex,true);
    if (item.approx) math($("#approx-"+index),item.approx_latex);
  });
  steps.forEach((step, sIdx) => {
    const el = $("#step-math-" + sIdx);
    if (!el) return;
    if (step.latex) math(el, step.latex, false);
    else el.textContent = resultText(step.text, "note");
  });
}
function summarize(data) {
  if (data.operation === "equation_matrix") {
    const form = readMatrixEquation(data.matrixEquation);
    return form ? `${form.equation} · ${tr("未知矩阵")} ${form.unknown}` : tr("矩阵方程");
  }
  if (data.category === "matrix" || (data.category === "determinant" && data.operation !== "formula")) {
    const tool = tools[data.category];
    return tr(tool.operations.find(([op])=>op===data.operation)?.[1] || tool.name) + " · [" + (data.matrixA || "").replaceAll("\n","; ") + "]";
  }
  return data.expression || tr("计算");
}
function renderHistory() {
  $("#history-count").textContent = history.length;
  const searchWrap = $("#history-search-wrap");
  const searchInput = $("#history-search");
  if (searchWrap) searchWrap.hidden = !history.length;
  const query = (searchInput?.value || "").trim().toLowerCase();
  const ordered = history
    .map((entry, index) => ({entry, index}))
    .sort((a, b) => Number(Boolean(b.entry.pinned)) - Number(Boolean(a.entry.pinned)) || a.index - b.index)
    .filter(({entry}) => {
      if (!query) return true;
      const summary = summarize({...entry.data, category: entry.category}).toLowerCase();
      const catZh = (tools[entry.category]?.name || "").toLowerCase();
      const catEn = tr(tools[entry.category]?.name || "").toLowerCase();
      const resultPreview = String(entry.result?.items?.[0]?.text || "").toLowerCase();
      return summary.includes(query) || catZh.includes(query) || catEn.includes(query) || resultPreview.includes(query);
    });
  if (!history.length) {
    $("#history-list").innerHTML = `<div class="history-empty">${tr("完成第一次计算后，在这里找回记录")}</div>`;
    return;
  }
  if (!ordered.length) {
    $("#history-list").innerHTML = `<div class="history-empty">${tr("未找到匹配的历史记录")}</div>`;
    return;
  }
  $("#history-list").innerHTML = ordered.map(({entry, index}) => {
    const pinned = Boolean(entry.pinned);
    const pinLabel = tr(pinned ? "取消置顶" : "置顶");
    const deleteLabel = tr("删除");
    return `<div class="history-item${pinned ? " is-pinned" : ""}"><button type="button" class="history-entry" data-history="${index}" title="${tr("恢复这次输入与结果")}"><span class="history-meta"><span>${tr(tools[entry.category].name)}</span><span>${new Date(entry.time).toLocaleTimeString(language === "zh" ? "zh-CN" : "en",{hour:"2-digit",minute:"2-digit"})}</span></span><span class="history-expression">${escapeHTML(summarize({...entry.data,category:entry.category}))}</span></button><div class="history-item-actions"><button type="button" class="history-action-btn${pinned ? " active" : ""}" data-history-pin="${index}" aria-pressed="${pinned}" aria-label="${pinLabel}" title="${pinLabel}">${pinned ? "★" : "☆"}</button><button type="button" class="history-action-btn danger" data-history-delete="${index}" aria-label="${deleteLabel}" title="${deleteLabel}">✕</button></div></div>`;
  }).join("");
}
function renderLoading() {
  $("#result-content").innerHTML = `<div class="loading-result"><div class="loader"></div>${tr("正在计算")}</div>`;
}
function platformRequest(url, options) {
  return window.CaveqisPlatform?.request(url, options) ?? fetch(url, options);
}
async function calculate(event) {
  event?.preventDefault();
  if (busy) return;
  if (!validateDecimalPlaces()) {
    $("#precision").reportValidity();
    return;
  }
  const data = collect();
  const payload = {...data};
  if (lastAnswerText) {
    const ansExpr = `(${lastAnswerText})`;
    for (const key of ["expression", "lower", "upper", "point", "substitutions", "scalar", "matrixA", "matrixB"]) {
      if (typeof payload[key] === "string" && /\bAns\b/i.test(payload[key])) {
        payload[key] = payload[key].replace(/\bAns\b/gi, ansExpr);
      }
    }
  }
  const requestRevision = revision;
  busy = true;
  $("#calculate-button").disabled = true;
  $("#calculate-button").classList.add("loading");
  updateCalculateLabel();
  latestResult = null;
  $("#copy-result").hidden = true;
  $("#send-result-graph").hidden = true;
  const useBtn = $("#use-result-input");
  if (useBtn) useBtn.hidden = true;
  $("#elapsed").textContent = "";
  $("#result-card").setAttribute("aria-busy","true");
  renderLoading();
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(),35000);
  try {
    const response = await platformRequest("api/calculate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:controller.signal});
    let result;
    try { result = await response.json(); } catch { throw new Error("计算服务响应异常，请确认服务已启动。"); }
    if (requestRevision === revision) renderResult(result);
    if (result.ok) {
      history.unshift({category:data.category,data,result,time:Date.now(),pinned:false});
      history = trimHistory(history);
      storage.set("shuyan-history-v1",history);
      renderHistory();
    }
  } catch (error) {
    if (requestRevision === revision) renderResult({ok:false,error:error.name === "AbortError" ? "请求等待时间过长，请确认计算服务状态后重试。" : "无法连接计算服务，请确认工具箱服务正在运行。"});
  } finally {
    clearTimeout(timer);
    busy = false;
    $("#calculate-button").disabled = false;
    $("#calculate-button").classList.remove("loading");
    updateCalculateLabel();
    $("#result-card").setAttribute("aria-busy","false");
  }
}

$("#calculation-form").addEventListener("submit",calculate);
$("#calculation-form").addEventListener("input",event=>{
  if (event.target.id === "precision") validateDecimalPlaces();
  if (event.target.classList?.contains("matrix-grid-cell")) {
    const grid = event.target.closest(".matrix-grid-cells");
    if (grid) syncMatrixTextareaFromGrid(grid.dataset.gridLetter);
    return;
  }
  if (event.target.id === "matrix-equation" && !event.isComposing) {
    collectMatrixEquation();
    renderMatrixEquationDetails();
    revision++;
    resetResult();
  } else if (["matrixA","matrixB"].includes(event.target.name)) updateMatrixSizes();
  updateLiveMathPreview();
});
$("#calculation-form").addEventListener("change",event=>{
  if (event.target.id === "matrix-equation-unknown") {
    collectMatrixEquation();
    renderMatrixEquationDetails();
    $("#matrix-equation-unknown").focus({preventScroll:true});
    revision++;
    resetResult();
  }
  if (event.target.id === "calculation-type") switchCategory(event.target.value);
  if (event.target.id === "operation") {
    const previous=drafts[category].operation;
    collect();
    const next=drafts[category].operation;
    if (category==="derivative" && previous!==next) drafts[category].variables=["gradient","hessian","differential"].includes(next) ? "x,y" : next==="partial" ? "x:1,y:1" : "x";
    if (category==="series" && previous!==next) {
      if (next==="summation") drafts.series.variables="n";
      else if (previous==="summation") drafts.series.variables="x";
    }
    revision++; renderFields(); renderSupport(); resetResult();
  }
  updateLiveMathPreview();
});
document.addEventListener("click",event=>{
  if (window.matchMedia("(max-width:680px)").matches && !event.target.closest("#sidebar,#mobile-menu")) closeNavigation();
  const categoryButton = event.target.closest("[data-category]");
  if (categoryButton) {
    const page = categoryButton.dataset.category;
    navigate(page === "calculate" ? lastCalculation : page);
  }
  const angleButton = event.target.closest("[data-angle]");
  if (angleButton) { collect(); drafts[category].angle=angleButton.dataset.angle; renderFields(); }
  const visualToggle = event.target.closest("#toggle-visual-formula");
  if (visualToggle) {
    collect();
    visualFormulaMode = !visualFormulaMode;
    storage.set("caveqis-visual-formula-mode", visualFormulaMode);
    renderFields();
    const expr = $("#expression");
    if (expr) mathInput.focusVirtualInput(expr);
    return;
  }
  const slotBtn = event.target.closest("[data-select-slot]");
  if (slotBtn) {
    const field = document.getElementById(slotBtn.dataset.slotTarget || "expression");
    const idx = Number(slotBtn.dataset.selectSlot);
    if (field && Number.isInteger(idx) && idx >= 0) {
      mathInput.focusVirtualInput(field);
      field.setSelectionRange(idx, Math.min(field.value.length, idx + 1));
    }
    return;
  }
  const jumpErr = event.target.closest("[data-jump-error-col]");
  if (jumpErr) {
    const col = Number(jumpErr.dataset.jumpErrorCol);
    const field = $("#expression") || $("#matrixA");
    if (field && Number.isInteger(col) && col >= 1) {
      const idx = Math.max(0, Math.min(field.value.length, col - 1));
      field.focus({preventScroll:true});
      field.setSelectionRange(idx, Math.min(field.value.length, idx + 1));
    }
    return;
  }
  if (event.target.closest(".visual-formula-render")) {
    const field = $("#expression");
    if (field && !jumpToFormulaSlot(field, false)) mathInput.focusVirtualInput(field);
    return;
  }
  const collapseBtn = event.target.closest("[data-keypad-collapse]");
  if (collapseBtn) {
    const pad = collapseBtn.closest(".math-keypad");
    if (pad) {
      const collapsed = pad.classList.toggle("is-collapsed");
      collapseBtn.setAttribute("aria-expanded", String(!collapsed));
      const label = tr(collapsed ? "展开键盘" : "隐藏键盘");
      collapseBtn.title = label;
      const spans = collapseBtn.querySelectorAll("span");
      if (spans[0]) spans[0].textContent = collapsed ? "▸" : "▾";
      if (spans[1]) spans[1].textContent = label;
      if (!mathInput.isMobileKeypadMode(document)) {
        desktopKeypadCollapsed = collapsed;
        storage.set("caveqis-desktop-keypad-collapsed", collapsed);
        for (const other of $$(".math-keypad")) {
          if (other === pad) continue;
          other.classList.toggle("is-collapsed", collapsed);
          const btn = other.querySelector("[data-keypad-collapse]");
          if (btn) {
            btn.setAttribute("aria-expanded", String(!collapsed));
            btn.title = label;
            const s = btn.querySelectorAll("span");
            if (s[0]) s[0].textContent = collapsed ? "▸" : "▾";
            if (s[1]) s[1].textContent = label;
          }
        }
      }
    }
    return;
  }
  const gridToggle = event.target.closest("[data-matrix-grid-toggle]");
  if (gridToggle) {
    const letter = gridToggle.dataset.matrixGridToggle;
    matrixGridMode[letter] = !matrixGridMode[letter];
    renderMatrixGrid(letter);
    return;
  }
  const dimBtn = event.target.closest("[data-grid-dim]");
  if (dimBtn) {
    const letter = dimBtn.dataset.gridDim;
    const dim = dimBtn.dataset.dim;
    const delta = Number(dimBtn.dataset.delta);
    const textarea = $("#matrix" + letter);
    if (textarea) {
      const data = parseMatrixText(textarea.value);
      let rows = data.length, cols = data[0].length;
      if (dim === "rows") rows = Math.min(8, Math.max(1, rows + delta));
      else cols = Math.min(8, Math.max(1, cols + delta));
      const resized = Array.from({length: rows}, (_, r) => Array.from({length: cols}, (_, c) => data[r]?.[c] ?? "0"));
      textarea.value = resized.map(r => r.join(", ")).join("\n");
      updateMatrixSizes();
      renderMatrixGrid(letter);
    }
    return;
  }
  const sysKbdButton = event.target.closest("[data-system-keyboard]");
  if (sysKbdButton) {
    const targetKey = sysKbdButton.dataset.systemKeyboard;
    const target = targetKey === "graph"
      ? document.querySelector("#graph-rows .is-active .graph-formula") || document.querySelector("#graph-rows .graph-formula")
      : document.getElementById(targetKey);
    if (target) {
      const nextEnabled = target.dataset.systemKeyboard !== "true";
      mathInput.setSystemKeyboard(target, nextEnabled, targetKey);
    }
    return;
  }
  const keyButton = event.target.closest("[data-insert]");
  const editButton = event.target.closest("[data-edit]");
  if (keyButton || editButton) {
    const button = keyButton || editButton;
    let target = document.getElementById(button.dataset.target);
    if (!target) return;
    mathInput.deactivateSystemKeyboard(target, target.id);
    let start = target.selectionStart, end = target.selectionEnd;
    let template=keyButton?.dataset.insert;
    if (button.dataset.formula==="true") {
      collect();
      template=operatorTemplates().find(([label])=>label===button.dataset.operator)[1];
    }
    const useFormula=button.dataset.formula==="true" && target.id === "expression" && category !== "equations";
    const switchFormula=useFormula && drafts[category].operation!=="formula";
    if (switchFormula && start===end && target.value.trim()) { start=0;end=target.value.length; }
    const next = keyButton ? mathInput.insertTemplate(target.value,start,end,template) : mathInput.backspace(target.value,start,end);
    if (switchFormula) {
      collect();
      drafts[category].operation="formula";
      drafts[category].expression=next.value;
      revision++;renderFields();renderSupport();resetResult();
      target=document.getElementById(button.dataset.target);
    }
    target.value = next.value;
    mathInput.focusVirtualInput(target);
    target.setSelectionRange(next.start,next.end);
    target.dispatchEvent(new Event("input",{bubbles:true}));
  }
  const exampleButton = event.target.closest("[data-example]");
  if (exampleButton) {
    collect();
    const example=currentExamples()[Number(exampleButton.dataset.example)];
    const {assumption, expression} = drafts[category];
    const {matrixEquation, ...values} = example.data;
    if (category === "equations") separateEquationFields(values);
    if (matrixEquation) {
      matrixEquationDraft = readMatrixEquation(matrixEquation);
      values.expression = expression;
    }
    drafts[category] = {...tools[category].defaults, assumption, ...values};
    revision++; renderFields(); renderSupport(); resetResult(); toast("示例已填入");
  }
  const templateButton = event.target.closest("[data-template]");
  if (templateButton) {
    const letter = templateButton.dataset.matrix;
    const target = $("#matrix"+letter);
    const identity = templateButton.dataset.template === "identity";
    const n = identity ? 3 : Number(templateButton.dataset.template);
    target.value = Array.from({length:n},(_,r)=>Array.from({length:n},(_,c)=>identity ? Number(r===c) : r*n+c+1).join(", ")).join("\n");
    updateMatrixSizes();
    renderMatrixGrid(letter);
    updateLiveMathPreview();
  }
  if (event.target.closest("#swap-matrices")) {
    const a=$("#matrixA"),b=$("#matrixB"),previous=a.value; a.value=b.value; b.value=previous; updateMatrixSizes();
    renderMatrixGrid("A"); renderMatrixGrid("B");
    updateLiveMathPreview();
  }
  const pinButton = event.target.closest("[data-history-pin]");
  if (pinButton) {
    const idx = Number(pinButton.dataset.historyPin);
    if (history[idx]) {
      history[idx].pinned = !history[idx].pinned;
      storage.set("shuyan-history-v1", history);
      renderHistory();
    }
    return;
  }
  const deleteHistoryButton = event.target.closest("[data-history-delete]");
  if (deleteHistoryButton) {
    const idx = Number(deleteHistoryButton.dataset.historyDelete);
    if (idx >= 0 && idx < history.length) {
      history.splice(idx, 1);
      storage.set("shuyan-history-v1", history);
      renderHistory();
      toast("已删除该条记录");
    }
    return;
  }
  const historyButton = event.target.closest("[data-history]");
  if (historyButton) {
    const entry = history[Number(historyButton.dataset.history)];
    if (!entry) return;
    collect();
    const {matrixEquation, ...values} = entry.data;
    if (matrixEquation) matrixEquationDraft = readMatrixEquation(matrixEquation) || {equation:"", unknown:"", matrices:{}};
    if (validDecimalPlaces(values.decimalPlaces)) {
      decimalPlaces = String(values.decimalPlaces);
      storage.set("caveqis-decimal-places",decimalPlaces);
    }
    drafts[entry.category] = {...tools[entry.category].defaults,...values};
    switchCategory(entry.category,false);
    renderResult(entry.result); toast("已恢复输入与计算结果");
  }
});
document.addEventListener("caveqis-clear-input", event => {
  const button = event.detail?.button || event.target?.closest?.("[data-edit='backspace']");
  if (!button || !button.dataset?.target) return;
  const target = document.getElementById(button.dataset.target);
  if (!target) return;
  mathInput.deactivateSystemKeyboard(target, target.id);
  target.value = "";
  mathInput.focusVirtualInput(target);
  target.setSelectionRange(0, 0);
  target.dispatchEvent(new Event("input", { bubbles: true }));
});
document.addEventListener("focusout", event => {
  const field = event.target;
  if (!field?.matches?.('[data-virtual-keypad="true"][data-system-keyboard="true"]')) return;
  if (event.relatedTarget?.closest?.("[data-system-keyboard]")) return;
  const targetKey = field.classList.contains("graph-formula") ? "graph" : field.id;
  mathInput.deactivateSystemKeyboard(field, targetKey);
});
$("#history-search")?.addEventListener("input", renderHistory);
$("#reset-form").addEventListener("click",()=>{
  const matrixMode = category === "equations" && drafts[category].operation === "equation_matrix";
  drafts[category] = {...tools[category].defaults};
  if (matrixMode) {
    drafts[category].operation = "equation_matrix";
    matrixEquationDraft = {equation:"", unknown:"", matrices:{}};
  }
  revision++; renderFields(); renderSupport(); resetResult();
});
$("#clear-history").addEventListener("click",()=>{history=[];storage.set("shuyan-history-v1",[]);if($("#history-search"))$("#history-search").value="";renderHistory();toast("历史记录已清空");});
$("#export-history")?.addEventListener("click",()=>{
  if (!history.length) { toast("暂无可导出的历史记录"); return; }
  const payload = JSON.stringify({format:"caveqis-history",version:1,exportedAt:new Date().toISOString(),entries:history},null,2);
  const blob = new Blob([payload],{type:"application/json"});
  if (window.CaveqisPlatform?.saveFile) {
    window.CaveqisPlatform.saveFile("caveqis-history.json", blob);
  } else {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = "caveqis-history.json"; link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  toast("历史记录已导出");
});
$("#import-history")?.addEventListener("click",()=>$("#import-history-file")?.click());
$("#import-history-file")?.addEventListener("change",async event=>{
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  try {
    if (file.size > 2 * 1024 * 1024) throw Error();
    const parsed = JSON.parse(await file.text());
    const rawEntries = parsed?.format === "caveqis-history" && Array.isArray(parsed.entries) ? parsed.entries : null;
    if (!rawEntries) throw Error();
    const valid = rawEntries.map(migrateEntry).filter(entry => entry && Object.hasOwn(tools, entry.category) && entry.data && Array.isArray(entry.result?.items));
    if (!valid.length) throw Error();
    const seen = new Set(history.map(e => `${e.time}|${e.category}|${JSON.stringify(e.data)}`));
    const merged = [...history];
    for (const item of valid) {
      const key = `${item.time}|${item.category}|${JSON.stringify(item.data)}`;
      if (!seen.has(key)) { seen.add(key); merged.push(item); }
    }
    history = trimHistory(merged);
    storage.set("shuyan-history-v1", history);
    renderHistory();
    toast("历史记录已导入");
  } catch {
    toast("无法读取此历史文件。请选择本工具箱导出的 JSON。");
  }
});
$("#use-result-input")?.addEventListener("click",()=>{
  const value = extractPrimaryAnswer(latestResult);
  if (!value) return;
  const isMatrix = Boolean(latestResult?.items?.[0]?.matrix);
  if (isMatrix && $("#matrixA")) {
    $("#matrixA").value = value;
    updateMatrixSizes();
    renderMatrixGrid("A");
    toast("已填入输入框");
    return;
  }
  const target = $("#expression");
  if (target) {
    target.value = value;
    target.dispatchEvent(new Event("input",{bubbles:true}));
    mathInput.focusVirtualInput(target);
    toast("已填入输入框");
  } else {
    drafts.calculate.expression = value;
    switchCategory("calculate");
    toast("已填入输入框");
  }
});
$("#copy-result").addEventListener("click",async()=>{
  if (!latestResult?.ok) return;
  const text=latestResult.items.map(item=>`${resultText(item.label)}: ${item.text}${item.approx ? "\n"+tr("近似值")+": "+item.approx : ""}`).join("\n\n") + (latestResult.notes?.length ? "\n\n"+latestResult.notes.map(note=>resultText(note,"note")).join("\n") : "");
  try {
    if (window.CaveqisPlatform) await window.CaveqisPlatform.copyText(text);
    else await navigator.clipboard.writeText(text);
    toast("计算结果已复制");
  }
  catch { const area=document.createElement("textarea");area.value=text;document.body.append(area);area.select();const copied=document.execCommand("copy");area.remove();toast(copied ? "计算结果已复制" : "浏览器限制了复制，请手动选择结果"); }
});
$("#send-result-graph").addEventListener("click",()=>sendResultToGraph(latestResult));
document.addEventListener("keydown",event=>{
  if (event.key==="Tab" && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const active = document.activeElement;
    if (active && (active.id === "expression" || active.classList?.contains("graph-formula")) && active.value.includes("□")) {
      if (jumpToFormulaSlot(active, event.shiftKey)) {
        event.preventDefault();
        return;
      }
    }
  }
  if ((event.ctrlKey||event.metaKey)&&event.key==="Enter"&&!$("#help-dialog").open&&!utilityPage) {event.preventDefault();calculate();}
  if (event.key==="Escape") closeNavigation();
});
const helpDialog = $("#help-dialog");
for (const selector of ["#help-sidebar","#help-syntax"]) $(selector).addEventListener("click",()=>{
  renderGuide(utilityPage || category);
  helpDialog.showModal();
  helpDialog.scrollTop = 0;
});
$("#help-category").addEventListener("change", event => {
  const select = event.target;
  renderGuide(select.value);
  helpDialog.scrollTop = 0;
});
$("#close-help").addEventListener("click",()=>$("#help-dialog").close());
$("#help-dialog").addEventListener("click",event=>{if(event.target===$("#help-dialog")){const r=event.target.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)event.target.close();}});

function isAllowedRepoUrl(rawUrl) {
  if (typeof rawUrl !== "string") return false;
  try {
    const parsed = new URL(rawUrl);
    const decodedPath = decodeURIComponent(parsed.pathname);
    if (parsed.protocol !== "https:" || parsed.hostname !== "github.com") return false;
    if (parsed.username || parsed.password || parsed.port) return false;
    if (decodedPath.split("/").includes("..") || decodedPath.includes("\\")) return false;
    return decodedPath === "/fengyundn/caveqis" || decodedPath.startsWith("/fengyundn/caveqis/");
  } catch {
    return false;
  }
}

function openExternalUrl(url) {
  if (!isAllowedRepoUrl(url)) return;
  if (window.CaveqisDesktop?.openExternal) {
    window.CaveqisDesktop.openExternal(url).catch(()=>{});
    return;
  }
  if (window.CaveqisPlatform?.openExternal) {
    window.CaveqisPlatform.openExternal(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

function compareSemver(a, b) {
  const parse = version => {
    const cleaned = String(version || "").trim().replace(/^v/i, "").split("+")[0];
    const dash = cleaned.indexOf("-");
    const coreStr = dash >= 0 ? cleaned.slice(0, dash) : cleaned;
    const preStr = dash >= 0 ? cleaned.slice(dash + 1) : "";
    const core = coreStr.split(".").map(part => Number.parseInt(part, 10) || 0);
    while (core.length < 3) core.push(0);
    const pre = preStr ? preStr.split(".").filter(Boolean) : [];
    return { core, pre };
  };
  const left = parse(a), right = parse(b);
  const coreLen = Math.max(left.core.length, right.core.length);
  for (let i = 0; i < coreLen; i++) {
    const diff = (left.core[i] || 0) - (right.core[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  if (!left.pre.length && !right.pre.length) return 0;
  if (!left.pre.length) return 1;
  if (!right.pre.length) return -1;
  const preLen = Math.max(left.pre.length, right.pre.length);
  for (let i = 0; i < preLen; i++) {
    if (i >= left.pre.length) return -1;
    if (i >= right.pre.length) return 1;
    const l = left.pre[i], r = right.pre[i];
    if (l === r) continue;
    const lNum = /^\d+$/.test(l), rNum = /^\d+$/.test(r);
    if (lNum && rNum) return Number(l) > Number(r) ? 1 : -1;
    if (lNum !== rNum) return lNum ? -1 : 1;
    return l > r ? 1 : -1;
  }
  return 0;
}

const updateDialog = $("#update-dialog");
const aboutDialog = $("#about-dialog");
const updatePrereleaseToggle = $("#update-prerelease");
let latestReleaseUrl = RELEASES_URL;
let latestDownloadUrl = "";
let updateCheckSeq = 0;
let includePrerelease = Boolean(storage.get("caveqis-check-prerelease", false));
if (updatePrereleaseToggle) updatePrereleaseToggle.checked = includePrerelease;

function renderPrivacyPolicy() {
  const container = $("#privacy-policy-content");
  if (!container) return;
  const sections = [
    [
      bilingual("Offline-First Local Processing", "本地离线计算"),
      bilingual(
        "All mathematical calculations, equation solving, graphing, unit conversions, and date calculations are executed locally on your device. CAVEQIS does not collect, track, or upload your expressions or personal information.",
        "所有数学运算、方程求解、交互绘图、单位换算与日期计算均在您的设备本地完成。CAVEQIS 不会收集、追踪或向第三方上传您的计算表达式或任何个人数据。"
      ),
    ],
    [
      bilingual("Local Storage Only", "仅限本地存储"),
      bilingual(
        "Preferences (theme, language, decimal precision), recent calculation history, and saved graphs are stored solely on your device and can be cleared at any time.",
        "外观主题、语言偏好、小数位数、最近计算记录及已保存图表仅存储在您设备的本地存储空间内，您可随时自行清除。"
      ),
    ],
    [
      bilingual("Manual Network Requests", "仅在手动触发时联网"),
      bilingual(
        "CAVEQIS makes no automatic background network requests. Network access occurs only when you manually tap Check for updates, Source code, or Feedback to reach GitHub.",
        "本软件不会在后台静默发起任何网络请求；仅当您主动点击“检查更新”、“源代码”或“反馈”时，才会访问 GitHub 发布接口或打开浏览器前往对应 GitHub 页面。"
      ),
    ],
    [
      bilingual("Local MCP Isolation", "本机 MCP 接口安全隔离"),
      bilingual(
        "When enabled, the local MCP interface communicates strictly over local STDIO or loopback (127.0.0.1) and never exposes your data to external networks.",
        "启用本机 MCP 接口时，通信仅限于本机 STDIO 或回环地址（127.0.0.1），不会向外网暴露任何数据。"
      ),
    ],
    [
      bilingual("Free Use & No-Fee Notice", "免费使用声明"),
      bilingual(
        "This software is provided free of charge and may be used for personal, educational, research, or commercial purposes; however, no organization or individual may charge fees for, sell, or distribute this software or any derivative work for payment in any form.",
        "本软件免费提供，允许用于个人学习、教学、科研及商业用途，但严禁任何组织或个人以任何形式对本软件及其衍生版本进行收费、售卖或付费分发。"
      ),
    ],
  ];
  container.innerHTML = sections.map(([heading, body]) =>
    `<div class="privacy-item"><h4>${escapeHTML(heading)}</h4><p>${escapeHTML(body)}</p></div>`
  ).join("");
}

function renderIosGuide() {
  const container = $("#ios-guide-content");
  if (!container) return;
  const sections = [
    {
      heading: bilingual("Why 7-Day Signing Refresh Is Needed", "一、为什么 iOS 版需要每 7 天续签"),
      body: bilingual(
        "CAVEQIS for iOS (.ipa) is distributed free outside the App Store. Apple requires apps sideloaded with a free personal Apple ID to be re-signed every 7 days, and an app cannot refresh itself. Refreshing only renews the signature and will not erase your local history or saved graphs.",
        "CAVEQIS 的 iOS 版（.ipa）免费分发、未上架 App Store。苹果规定使用免费个人 Apple ID 侧载的应用每 7 天需续签一次，且软件本身无法给自己续签。续签仅更新签名有效期，不会丢失本地计算历史和已保存图表。"
      ),
    },
    {
      heading: bilingual("Recommended: SideStore Setup (Computer Needed Only Once)", "二、推荐方案：使用 SideStore 手机端续签（仅首次需电脑）"),
      steps: [
        bilingual(
          "On a computer, install AltServer (Windows users should install the Apple website versions of iTunes and iCloud, not the Microsoft Store versions).",
          "在电脑上下载安装 AltServer（Windows 需安装苹果官网版 iTunes 和 iCloud，不要用微软商店版）。"
        ),
        bilingual(
          "Connect your iPhone/iPad via USB, use AltServer to install SideStore, and generate/import the pairing file by following the SideStore guide.",
          "用数据线连接 iPhone/iPad，通过 AltServer 将 SideStore 安装到手机，并按 SideStore 官网引导生成并导入配对文件（pairing file）。"
        ),
        bilingual(
          "On your device, go to Settings → General → VPN & Device Management to trust your Apple ID certificate, and enable Settings → Privacy & Security → Developer Mode if prompted.",
          "在手机进入「设置 → 通用 → VPN 与设备管理」信任你的 Apple ID 证书；若提示开启开发者模式，请在「设置 → 隐私与安全性 → 开发者模式」中打开。"
        ),
        bilingual(
          "Install StosVPN (or WireGuard with the SideStore config) from the App Store and turn on the local loopback VPN (it stays strictly on-device for signing).",
          "从 App Store 安装 StosVPN（或 WireGuard 并导入 SideStore 配置），开启本地回环 VPN（仅用于本机签名校验，不会转发外网流量）。"
        ),
        bilingual(
          "Download CAVEQIS-2.0.0-ios.ipa, open SideStore → My Apps → tap +, and select the .ipa file to install.",
          "下载 CAVEQIS-2.0.0-ios.ipa，打开 SideStore →「My Apps」→ 点左上角「+」，选中该 .ipa 文件完成安装。"
        ),
      ],
    },
    {
      heading: bilingual("Set Up Automatic Daily Refresh with iOS Shortcuts", "三、配置 iPhone 快捷指令实现全自动续签"),
      steps: [
        bilingual(
          "Open Apple's built-in Shortcuts app → Automation → tap + → choose Charger (When Is Connected) and select Run Immediately.",
          "打开 iPhone 自带的「快捷指令」App → 底部「自动化」→ 点右上角「+」→ 选择「充电器」（“已连接”时），并勾选「立即运行」。"
        ),
        bilingual(
          "Add an action to connect your local loopback VPN (StosVPN / WireGuard), then add the SideStore action “Refresh All Apps”.",
          "在执行操作中先添加打开本地回环 VPN（StosVPN / WireGuard），再添加 SideStore 的「Refresh All Apps（刷新所有应用）」操作。"
        ),
        bilingual(
          "From then on, whenever your iPhone charges on Wi-Fi, SideStore automatically renews CAVEQIS in the background before the 7-day limit expires.",
          "设置完成后，每天插电连 Wi-Fi 时手机会自动在后台续签 CAVEQIS，无需手动操作、基本不会过期。"
        ),
      ],
    },
    {
      heading: bilingual("Other Installation Options", "四、其他备选方式"),
      steps: [
        bilingual(
          "AltStore / Sideloadly: Keep AltServer or Sideloadly running on your Windows/Mac computer; apps refresh automatically over Wi-Fi whenever both devices share the same network.",
          "AltStore / Sideloadly：在常用电脑上保持 AltServer 或 Sideloadly 运行，电脑和手机处于同一 Wi-Fi 下即可自动后台续签。"
        ),
        bilingual(
          "TrollStore (Permanent, No 7-Day Limit): Only supported on iOS 15.0–16.6.1, 16.7 RC, and 17.0. Devices on iOS 17.0.1 or newer should use SideStore above.",
          "TrollStore（巨魔商店，永久免签）：仅支持 iOS 15.0–16.6.1、16.7 RC 和 17.0；iOS 17.0.1 及以上系统请直接使用上面的 SideStore 方案。"
        ),
      ],
    },
  ];
  container.innerHTML = sections.map(section => {
    const body = section.body ? `<p>${escapeHTML(section.body)}</p>` : "";
    const list = section.steps
      ? `<ol class="ios-guide-steps">${section.steps.map(step => `<li>${escapeHTML(step)}</li>`).join("")}</ol>`
      : "";
    return `<div class="privacy-item"><h4>${escapeHTML(section.heading)}</h4>${body}${list}</div>`;
  }).join("");
}

function detectUpdatePlatform() {
  const classes = document.documentElement.classList;
  if (classes.contains("ios-app")) return "ios";
  if (classes.contains("mobile-app")) return "android";
  if (classes.contains("win-app")) return "windows";
  if (classes.contains("mac-app")) return "macos";
  if (classes.contains("linux-app")) return "linux";
  const ua = navigator.userAgent || "";
  if (/Android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Windows/i.test(ua)) return "windows";
  if (/Macintosh|Mac OS X/i.test(ua)) return "macos";
  if (/Linux/i.test(ua)) return "linux";
  return "";
}

function defaultPlatformDownloadUrl(platform, tag) {
  const cleanTag = String(tag || "").trim();
  const ver = cleanTag.replace(/^v/i, "");
  if (!cleanTag || !ver) return "";
  const files = {
    windows: `CAVEQIS-Setup-${ver}-win-x64.exe`,
    linux: `CAVEQIS-${ver}-linux-amd64.deb`,
    macos: `CAVEQIS-${ver}-macos-arm64.dmg`,
    android: `CAVEQIS-${ver}-android-arm64-v8a.apk`,
    ios: `CAVEQIS-${ver}-ios.ipa`,
  };
  const file = files[platform];
  if (!file) return "";
  const url = `${RELEASES_URL}/download/${encodeURIComponent(cleanTag)}/${file}`;
  return isAllowedRepoUrl(url) ? url : "";
}

function resolvePlatformDownloadUrl(payload, latest) {
  if (isAllowedRepoUrl(payload?.downloadUrl)) return payload.downloadUrl;
  const platform = payload?.platform || detectUpdatePlatform();
  if (platform && isAllowedRepoUrl(payload?.assets?.[platform])) return payload.assets[platform];
  const tag = String(payload?.releaseTag || "").trim() || `v${latest}`;
  return defaultPlatformDownloadUrl(platform, tag);
}

let lastUpdatePayload = null;

function appendInlineMarkdown(parent, text) {
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\[([^\]]+)\]\((https:\/\/github\.com\/fengyundn\/caveqis[^\s)]*)\))/g;
  let lastIndex = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parent.append(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      const code = document.createElement("code");
      code.textContent = token.slice(1, -1);
      parent.append(code);
    } else if (token.startsWith("**") && token.endsWith("**")) {
      const strong = document.createElement("strong");
      strong.textContent = token.slice(2, -2);
      parent.append(strong);
    } else if (match[2] && match[3] && isAllowedRepoUrl(match[3])) {
      const link = document.createElement("button");
      link.type = "button";
      link.className = "update-inline-link";
      link.textContent = match[2];
      link.addEventListener("click", () => openExternalUrl(match[3]));
      parent.append(link);
    } else {
      parent.append(document.createTextNode(token));
    }
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < text.length) {
    parent.append(document.createTextNode(text.slice(lastIndex)));
  }
}

function renderReleaseNotes(container, markdown) {
  if (!container) return;
  container.replaceChildren();
  const raw = String(markdown || "").replace(/\r\n?/g, "\n").trim();
  if (!raw) {
    const empty = document.createElement("p");
    empty.className = "update-notes-empty";
    empty.textContent = tr("暂无详细更新说明，可前往 GitHub 发布页查看完整内容。");
    container.append(empty);
    return;
  }
  let list = null;
  let listTag = "";
  let inCodeFence = false;
  let codeLines = [];
  const flushList = () => {
    list = null;
    listTag = "";
  };
  const flushCode = () => {
    if (!codeLines.length) return;
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    code.textContent = codeLines.join("\n");
    pre.append(code);
    container.append(pre);
    codeLines = [];
  };
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) {
      flushList();
      if (inCodeFence) {
        flushCode();
        inCodeFence = false;
      } else {
        inCodeFence = true;
      }
      continue;
    }
    if (inCodeFence) {
      codeLines.push(line);
      continue;
    }
    if (!trimmed) {
      flushList();
      continue;
    }
    if (/^[-*_]{3,}$/.test(trimmed)) {
      flushList();
      container.append(document.createElement("hr"));
      continue;
    }
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushList();
      const heading = document.createElement("h4");
      heading.className = "update-notes-heading";
      appendInlineMarkdown(heading, headingMatch[2]);
      container.append(heading);
      continue;
    }
    const ulMatch = /^[-*+]\s+(.+)$/.exec(trimmed);
    const olMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (ulMatch || olMatch) {
      const tag = ulMatch ? "ul" : "ol";
      if (!list || listTag !== tag) {
        list = document.createElement(tag);
        listTag = tag;
        container.append(list);
      }
      const li = document.createElement("li");
      appendInlineMarkdown(li, (ulMatch || olMatch)[1]);
      list.append(li);
      continue;
    }
    flushList();
    const p = document.createElement("p");
    appendInlineMarkdown(p, trimmed);
    container.append(p);
  }
  if (inCodeFence) flushCode();
}

function setUpdateStatus(text, detail = "", releaseUrl = "", downloadUrl = "", options = {}) {
  const {
    hasUpdate = false,
    latestVersion = "",
    isPrerelease = false,
    releaseBody = "",
  } = options;
  const titleEl = $("#update-title");
  const versionSub = $("#update-version-subtitle");
  const modeSub = $("#update-mode-subtitle");
  const preBadge = $("#update-prerelease-badge");
  const statusCard = $("#update-status-card");
  const notesPanel = $("#update-notes-panel");
  const notesContent = $("#update-notes-content");
  const downloadButton = $("#update-download-latest");
  const cancelButton = $("#update-cancel");
  const openButton = $("#update-open-release");
  const actions = $("#update-actions");

  $("#update-status-text").textContent = text;
  $("#update-status-detail").textContent = detail;

  const safeDownload = isAllowedRepoUrl(downloadUrl) ? downloadUrl : "";
  const safeRelease = isAllowedRepoUrl(releaseUrl) ? releaseUrl : "";

  if (hasUpdate && latestVersion) {
    updateDialog?.classList.add("has-update");
    if (titleEl) {
      titleEl.textContent = bilingual(
        `New version found: v${latestVersion}`,
        `发现新版本：v${latestVersion}`
      );
    }
    if (preBadge) preBadge.hidden = !isPrerelease;
    if (versionSub) versionSub.hidden = true;
    if (modeSub) {
      modeSub.textContent = `${tr("本地更新")} · v${APP_VERSION} → v${latestVersion}`;
      modeSub.hidden = false;
    }
    if (statusCard) statusCard.hidden = true;
    if (notesPanel) {
      renderReleaseNotes(notesContent, releaseBody);
      notesPanel.hidden = false;
      const bodyScroll = $("#update-sheet-body");
      if (bodyScroll) bodyScroll.scrollTop = 0;
    }
  } else {
    updateDialog?.classList.remove("has-update");
    if (titleEl) titleEl.textContent = tr("检查更新");
    if (preBadge) preBadge.hidden = true;
    if (versionSub) versionSub.hidden = false;
    if (modeSub) modeSub.hidden = true;
    if (statusCard) statusCard.hidden = false;
    if (notesPanel) notesPanel.hidden = true;
  }

  if (downloadButton) {
    latestDownloadUrl = safeDownload;
    downloadButton.hidden = !safeDownload;
    downloadButton.textContent = tr("立即更新");
  }
  if (cancelButton) {
    cancelButton.hidden = !hasUpdate;
    cancelButton.textContent = tr("取消");
  }
  if (openButton) {
    if (safeRelease) {
      latestReleaseUrl = safeRelease;
      openButton.hidden = false;
      openButton.textContent = tr("前往发布页");
    } else {
      latestReleaseUrl = RELEASES_URL;
      openButton.hidden = true;
    }
  }
  if (actions) actions.hidden = !safeDownload && !safeRelease && !hasUpdate;
}

function renderUpdatePayload(payload) {
  if (!payload) {
    setUpdateStatus(tr("正在检查更新…"));
    return;
  }
  if (!payload.ok || !payload.latestVersion) {
    setUpdateStatus(tr("检查更新失败，请稍后重试或前往发布页查看。"), "", RELEASES_URL, "");
    return;
  }
  const latest = String(payload.latestVersion).replace(/^v/i, "");
  const releaseUrl = isAllowedRepoUrl(payload.releaseUrl) ? payload.releaseUrl : RELEASES_URL;
  const isPrerelease = Boolean(payload.prerelease) || latest.includes("-");
  if (compareSemver(latest, APP_VERSION) > 0) {
    const downloadUrl = resolvePlatformDownloadUrl(payload, latest) || releaseUrl;
    setUpdateStatus(
      bilingual(`New version found: v${latest}`, `发现新版本：v${latest}`),
      payload.releaseName ? `${payload.releaseName} (v${APP_VERSION} → v${latest})` : `v${APP_VERSION} → v${latest}`,
      releaseUrl,
      downloadUrl,
      {
        hasUpdate: true,
        latestVersion: latest,
        isPrerelease,
        releaseBody: payload.body || "",
      }
    );
  } else {
    const suffix = isPrerelease ? " (Pre-Release)" : "";
    setUpdateStatus(
      tr("当前已是最新版本。"),
      bilingual(`Latest version: v${latest}${suffix}`, `最新版本：v${latest}${suffix}`),
      releaseUrl,
      ""
    );
  }
}

async function checkForUpdates() {
  const seq = ++updateCheckSeq;
  lastUpdatePayload = null;
  const options = { prerelease: includePrerelease };
  setUpdateStatus(tr("正在检查更新…"));
  try {
    let payload;
    if (window.CaveqisDesktop?.checkUpdate) {
      payload = await window.CaveqisDesktop.checkUpdate(options);
    } else if (window.CaveqisPlatform?.checkUpdate) {
      payload = await window.CaveqisPlatform.checkUpdate(options);
    } else {
      const url = includePrerelease ? "api/check-update?prerelease=1" : "api/check-update";
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 16000);
      try {
        const response = await fetch(url, { signal: controller.signal });
        payload = await response.json();
      } finally {
        clearTimeout(timer);
      }
    }
    if (seq !== updateCheckSeq) return;
    if (!payload?.ok || !payload.latestVersion) throw new Error("unavailable");
    lastUpdatePayload = payload;
    renderUpdatePayload(payload);
  } catch {
    if (seq !== updateCheckSeq) return;
    lastUpdatePayload = { ok: false };
    renderUpdatePayload(lastUpdatePayload);
  }
}

for (const modal of [updateDialog, aboutDialog]) {
  modal?.addEventListener("click", event => {
    if (event.target === modal) {
      const r = modal.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) modal.close();
    }
  });
}

$("#check-update-sidebar")?.addEventListener("click", () => {
  closeNavigation();
  $("#update-current-version").textContent = "v" + APP_VERSION;
  if (updatePrereleaseToggle) updatePrereleaseToggle.checked = includePrerelease;
  updateDialog.showModal();
  checkForUpdates();
});
updatePrereleaseToggle?.addEventListener("change", event => {
  includePrerelease = Boolean(event.target.checked);
  storage.set("caveqis-check-prerelease", includePrerelease);
  if (updateDialog?.open) checkForUpdates();
});
$("#sidebar-version-github")?.addEventListener("click", () => openExternalUrl(REPO_URL));
$("#close-update")?.addEventListener("click", () => updateDialog.close());
$("#update-cancel")?.addEventListener("click", () => updateDialog.close());
$("#update-download-latest")?.addEventListener("click", () => openExternalUrl(latestDownloadUrl || latestReleaseUrl));
$("#update-open-release")?.addEventListener("click", () => openExternalUrl(latestReleaseUrl));

$("#about-sidebar")?.addEventListener("click", () => {
  closeNavigation();
  renderPrivacyPolicy();
  renderIosGuide();
  aboutDialog.showModal();
});
$("#close-about")?.addEventListener("click", () => aboutDialog.close());
$("#about-source")?.addEventListener("click", () => openExternalUrl(REPO_URL));
$("#about-feedback")?.addEventListener("click", () => openExternalUrl(ISSUES_URL));
$("#about-privacy")?.addEventListener("click", () => {
  const panel = $("#privacy-policy-panel");
  const nextHidden = !panel.hidden;
  panel.hidden = nextHidden;
  $("#about-privacy").setAttribute("aria-expanded", String(!nextHidden));
  if (!nextHidden) {
    renderPrivacyPolicy();
    const iosPanel = $("#ios-guide-panel");
    if (iosPanel) {
      iosPanel.hidden = true;
      $("#about-ios-guide")?.setAttribute("aria-expanded", "false");
    }
  }
});
$("#about-ios-guide")?.addEventListener("click", () => {
  const panel = $("#ios-guide-panel");
  const nextHidden = !panel.hidden;
  panel.hidden = nextHidden;
  $("#about-ios-guide").setAttribute("aria-expanded", String(!nextHidden));
  if (!nextHidden) {
    renderIosGuide();
    const privacyPanel = $("#privacy-policy-panel");
    if (privacyPanel) {
      privacyPanel.hidden = true;
      $("#about-privacy")?.setAttribute("aria-expanded", "false");
    }
  }
});
const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  const theme = $("#theme-select").value;
  const dark = theme === "dark" || theme === "system" &&
    (window.CaveqisPlatform?.isSystemDark?.() ?? systemTheme.matches);
  document.body.classList.toggle("dark",dark);
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.setAttribute("content", dark ? "#121622" : "#e7eeff");
  window.CaveqisPlatform?.setTheme?.(dark);
  if (utilityPage==="graph") { updateGraphSwatches(); scheduleGraphDraw(); }
  if (utilityPage==="geometry" && typeof drawGeometry === "function") drawGeometry();
}
$("#theme-select").addEventListener("change", event => {
  storage.set("shuyan-theme",event.target.value);
  applyTheme();
});
$("#startup-animation").addEventListener("change", event => {
  storage.set("caveqis-startup-animation",event.target.checked);
});
const reduceTransparencyToggle = $("#reduce-transparency");
function applyTransparencyPreference(enabled) {
  document.body.classList.toggle("reduce-transparency", Boolean(enabled));
  if (reduceTransparencyToggle) reduceTransparencyToggle.checked = Boolean(enabled);
}
reduceTransparencyToggle?.addEventListener("change", event => {
  storage.set("caveqis-reduce-transparency", event.target.checked);
  applyTransparencyPreference(event.target.checked);
});
const closeBehaviorSelect = $("#close-behavior");
function syncDesktopWindowOptions() {
  window.CaveqisDesktop?.setWindowOptions(closeBehaviorSelect.value,language).catch(()=>{});
}
function renderPlatformHints() {
  const isIOS = document.documentElement.classList.contains("ios-app");
  const isMobile = document.documentElement.classList.contains("mobile-app");
  const mobileKbd = mathInput.isMobileKeypadMode(document);
  const keyboardHint = $(".submit-row .keyboard-hint");
  if (keyboardHint) keyboardHint.hidden = isMobile;
  const graphSysKbd = $("#graph-system-keyboard");
  if (graphSysKbd) graphSysKbd.hidden = !mobileKbd;
  const iosGuideButton = $("#about-ios-guide");
  if (iosGuideButton) iosGuideButton.hidden = !isIOS;
  const iosGuidePanel = $("#ios-guide-panel");
  if (iosGuidePanel && !isIOS) iosGuidePanel.hidden = true;
  const closeHint = $("#close-behavior-hint");
  if (closeHint) {
    if (isIOS) {
      closeHint.textContent = tr("此选项在桌面端和 Android 生效；iOS 由系统手势管理退回后台或退出。");
      closeHint.hidden = false;
    } else if (!window.CaveqisDesktop && !window.CaveqisPlatform) {
      closeHint.textContent = tr("此选项在桌面端和 Android 客户端中生效，网页端由浏览器标签页控制。");
      closeHint.hidden = false;
    } else {
      closeHint.hidden = true;
    }
  }
  const mcpHint = $("#mcp-hint");
  if (mcpHint) {
    if (isIOS) {
      mcpHint.textContent = tr("仅供本机应用连接。受 iOS 后台限制，仅在前台或 iPad 分屏时保持运行。");
    } else if (isMobile) {
      mcpHint.textContent = tr("仅供本机应用连接；开启后可在切换应用时通过通知栏保活运行，关闭开关或划掉应用即停止。");
    }
  }
}
$("#close-behavior-row").hidden = false;
const defaultCloseBehavior = /\bLinux\b.*\bElectron\//.test(navigator.userAgent) ? "quit" : "background";
closeBehaviorSelect.value = storage.get("caveqis-close-behavior", defaultCloseBehavior) === "quit" ? "quit" : "background";
closeBehaviorSelect.addEventListener("change",()=>{
  storage.set("caveqis-close-behavior",closeBehaviorSelect.value);
  syncDesktopWindowOptions();
});
if (window.CaveqisPlatform?.configureMcp) {
  $("#mcp-mobile-settings").hidden = false;
  const toggle = $("#mcp-enable");
  let configuration;
  const showMcp = status => {
    configuration = status.enabled ? {url:status.url,headers:status.headers} : null;
    toggle.checked = Boolean(configuration);
    $("#mcp-details").hidden = !configuration;
    $("#mcp-url").textContent = configuration?.url || "";
    $("#mcp-status").textContent = status.error ? tr("MCP 服务无法启动。") : "";
  };
  toggle.addEventListener("change",async()=>{
    toggle.disabled = true;
    try { showMcp(await window.CaveqisPlatform.configureMcp(toggle.checked)); }
    catch { showMcp({enabled:false,error:true}); }
    finally { toggle.disabled = false; }
  });
  window.addEventListener("caveqis-mcp-status",event=>showMcp(event.detail));
  $("#mcp-copy").addEventListener("click",()=>{
    if (configuration) {
      window.CaveqisPlatform.copyText(JSON.stringify(configuration,null,2));
      toast("MCP 配置已复制");
    }
  });
}
systemTheme.addEventListener?.("change",applyTheme);
window.addEventListener("caveqis-system-theme",applyTheme);
$("#mobile-menu").addEventListener("click",()=>{const expanded=$("#sidebar").classList.toggle("open");$("#mobile-menu").setAttribute("aria-expanded",String(expanded));});
$("#sidebar-close").addEventListener("click",closeNavigation);
$("#language-select").addEventListener("change", event => {
  if (!utilityPage) collect();
  language = event.target.value;
  storage.set("shuyan-language",language);
  syncDesktopWindowOptions();
  localizeShell();
  renderPlatformHints();
  renderHeading(); renderHistory(); renderGuide(); renderPrivacyPolicy(); renderIosGuide(); renderServiceState();
  if (updateDialog?.open) renderUpdatePayload(lastUpdatePayload);
  else setUpdateStatus(tr("正在检查更新…"));
  $("#toast").hidden = true;
  if (utilityPage) {
    renderUtilityView(utilityPage);
    return;
  }
  renderFields(); renderSupport();
  if (latestResult) renderResult(latestResult);
  else if (busy && $("#result-card").getAttribute("aria-busy") === "true") renderLoading();
  else resetResult();
});
window.addEventListener("hashchange",()=>{
  const next = location.hash.slice(1) || "calculate";
  if (next !== (utilityPage || category)) navigate(next);
});
const savedTheme = storage.get("shuyan-theme","system");
$("#theme-select").value = ["system","light","dark"].includes(savedTheme) ? savedTheme : "system";
$("#startup-animation").checked = storage.get("caveqis-startup-animation",true) !== false;
const savedTransparency = storage.get("caveqis-reduce-transparency", null);
const initialReduceTransparency = savedTransparency === null
  ? Boolean(window.matchMedia?.("(prefers-reduced-transparency: reduce)").matches)
  : Boolean(savedTransparency);
applyTransparencyPreference(initialReduceTransparency);
applyTheme();
if (/\bLinux\b.*\bElectron\//.test(navigator.userAgent)) {
  document.documentElement.classList.add("linux-app", "desktop-app");
} else if (/\bMacintosh\b.*\bElectron\//.test(navigator.userAgent)) {
  document.documentElement.classList.add("mac-app", "desktop-app");
} else if (/\bWindows\b.*\bElectron\//.test(navigator.userAgent)) {
  document.documentElement.classList.add("win-app", "desktop-app");
} else if (window.CaveqisDesktop) {
  document.documentElement.classList.add("desktop-app");
}
language = storage.get("shuyan-language","en") === "zh" ? "zh" : "en";
syncDesktopWindowOptions();
localizeShell();
renderPlatformHints();
mathInput.installKeyPreviews(document);
if (!document.documentElement.classList.contains("mobile-app")) {
  $(".graph-chart-card")?.append($("#graph-parameters"));
} else {
  const graphKeyboard = $("#graph-keyboard");
  if (graphKeyboard) graphKeyboard.open = false;
}
renderPrivacyPolicy();
renderIosGuide();
navigate(Object.hasOwn(utilityViews,initialRoute) ? initialRoute : category,false);
renderHistory();
renderGuide();
renderServiceState();
let liveBridgeTimer = null;
let liveBridgeBusy = false;
let liveBridgeNeedsVisibleRedraw = false;

function scheduleVisibleCanvasRedraw() {
  if (!liveBridgeNeedsVisibleRedraw || document.hidden) return;
  liveBridgeNeedsVisibleRedraw = false;
  const repaint = () => {
    window.dispatchEvent(new Event("resize"));
    if (utilityPage === "graph" && typeof scheduleGraphDraw === "function") scheduleGraphDraw();
    if (utilityPage === "geometry" && typeof drawGeometry === "function") drawGeometry();
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => requestAnimationFrame(repaint));
  else setTimeout(repaint, 30);
}
window.addEventListener("caveqis-window-shown", scheduleVisibleCanvasRedraw);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) scheduleVisibleCanvasRedraw();
});

function captureLiveAppState() {
  return {
    version: APP_VERSION,
    view: utilityPage || category,
    category,
    operation: drafts[category]?.operation || "",
    expression: $("#expression")?.value ?? drafts[category]?.expression ?? "",
    graphMode: typeof graphMode === "string" ? graphMode : "2d",
    graphRows: typeof graphRows !== "undefined" && Array.isArray(graphRows) ? graphRows.map(r => r.text) : [],
    geometryCount: typeof geoObjects !== "undefined" && Array.isArray(geoObjects) ? geoObjects.length : 0,
    windowHidden: Boolean(document.hidden),
    latestResult: latestResult || null,
  };
}

async function handleLiveBridgeCommand(cmd) {
  const action = cmd?.action;
  const payload = cmd?.payload || {};
  let ok = true;
  let result = null;
  let errMsg = null;
  try {
    if (action === "show") {
      if (window.CaveqisDesktop?.setWindowVisibility) {
        await window.CaveqisDesktop.setWindowVisibility(true);
      }
      scheduleVisibleCanvasRedraw();
    } else if (action === "hide") {
      if (window.CaveqisDesktop?.setWindowVisibility) {
        await window.CaveqisDesktop.setWindowVisibility(false);
      }
    } else if (action === "navigate" && typeof payload.page === "string") {
      navigate(payload.page);
      if (document.hidden) liveBridgeNeedsVisibleRedraw = true;
      toast("已通过 MCP 切换页面");
    } else if (action === "plot_graph" && payload.document) {
      navigate("graph");
      const parsed = graphStateFrom(payload.document, false);
      if (parsed) {
        if (payload.replace === false && typeof graphSnapshot === "function") {
          const cur = graphSnapshot();
          parsed.rows = [...cur.rows.filter(r => r.text.trim()), ...parsed.rows].slice(0, graphRowLimit);
        }
        applyGraphState(parsed, true);
        if (document.hidden) liveBridgeNeedsVisibleRedraw = true;
        toast("已通过 MCP 绘制图表");
      } else {
        ok = false;
        errMsg = "Invalid graph document";
      }
    } else if (action === "draw_geometry" && payload.document) {
      navigate("geometry");
      if (typeof applyGeometryDocument === "function") {
        ok = applyGeometryDocument(payload.document, payload.replace !== false);
        if (ok) {
          if (document.hidden) liveBridgeNeedsVisibleRedraw = true;
          toast("已通过 MCP 更新几何画板");
        }
      } else {
        ok = false;
        errMsg = "Geometry module unavailable";
      }
    } else if (action === "calculate" && payload.fields) {
      const f = payload.fields;
      const targetCat = Object.hasOwn(tools, f.category) ? f.category : "calculate";
      switchCategory(targetCat, false);
      const nextDraft = { ...tools[targetCat].defaults };
      if (typeof f.operation === "string" && tools[targetCat].operations.some(([op]) => op === f.operation)) {
        nextDraft.operation = f.operation;
      }
      for (const k of ["expression", "variables", "lower", "upper", "bounds", "point", "direction", "order", "matrixA", "matrixB", "scalar", "power", "angle", "assumption"]) {
        if (f[k] !== undefined && f[k] !== null) nextDraft[k] = String(f[k]);
      }
      if (f.decimalPlaces !== undefined && validDecimalPlaces(String(f.decimalPlaces))) {
        decimalPlaces = String(f.decimalPlaces);
        storage.set("caveqis-decimal-places", decimalPlaces);
      }
      drafts[targetCat] = nextDraft;
      revision++;
      renderFields();
      renderSupport();
      resetResult();
      if (payload.run !== false) {
        await calculate();
        result = latestResult;
        ok = Boolean(latestResult?.ok);
      }
      toast("已通过 MCP 填入并计算");
    } else if (action === "get_state") {
      ok = true;
    } else {
      ok = false;
      errMsg = "Unsupported action";
    }
  } catch (e) {
    ok = false;
    errMsg = String(e?.message || e || "Live execution failed");
  }
  try {
    await platformRequest("api/live/ack", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: cmd.id, ok, state: captureLiveAppState(), result, error: errMsg }),
    });
  } catch { /* ignore ack failure */ }
}

async function pollLiveBridgeOnce() {
  if (liveBridgeBusy) return;
  liveBridgeBusy = true;
  try {
    const res = await platformRequest("api/live/poll");
    if (!res?.ok) return;
    const data = await res.json();
    if (data?.ok && Array.isArray(data.commands) && data.commands.length) {
      for (const cmd of data.commands) {
        await handleLiveBridgeCommand(cmd);
      }
    }
  } catch { /* ignore transient poll errors */ }
  finally { liveBridgeBusy = false; }
}

function startLiveBridgePoller() {
  if (liveBridgeTimer !== null) return;
  pollLiveBridgeOnce();
  liveBridgeTimer = setInterval(pollLiveBridgeOnce, 500);
}

function stopLiveBridgePoller() {
  if (liveBridgeTimer !== null) {
    clearInterval(liveBridgeTimer);
    liveBridgeTimer = null;
  }
}

platformRequest("api/health").then(r=>r.json()).then(data=>{
  if(!data.ok)throw new Error("unavailable");
  serviceState="ready";
  renderServiceState();
  if (data.liveBridge === true) {
    startLiveBridgePoller();
  }
}).catch(()=>{
  serviceState="error";
  renderServiceState();
});
