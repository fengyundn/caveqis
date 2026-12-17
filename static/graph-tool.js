"use strict";

const graphElement = id => document.getElementById(id);
const graphCanvas = graphElement("graph-canvas");
const graphCursorLayer = graphElement("graph-cursor-layer");
const graphDefaults = ["y = x² - 2","y = x + 1"];
const graphSettings = {...graphRangeDefaults};
const graphView = {...graphViewDefaults};
const graphSliderValues = {};
const graphSliderMeta = {};
const GRAPH_SLIDER_SPEEDS = [0.05, 0.1, 0.15, 0.2, 0.35, 0.5, 0.75, 1, 1.5, 2, 3.5, 5, 7.5, 10, 15, 20];
let graphMode = "2d";
const graphView3D = typeof graph3DViewDefaults === "object" ? {...graph3DViewDefaults} : {yaw:0.72,pitch:0.48,range:5,zoom:1,wireframe:true,extrude2d:false};
let graph3DAutoRotate = false, graph3DAutoFrame = null, graph3DAutoLast = 0;
let graphRows, graphCompiled, graphFrame, graphGeometry, graphViewport;
let graphSequence = 0, graphDrag = null, graphCursor = null;
let lastSliderKeys = "";
let graphActiveRow, graphKeyboardGroup = "basic", graphGalleryGroup = "all", graphBeforeLoad;
let graphSaveTimer, graphRefineTimer, graphMoving = false, graphTableValues = [], graphTableHeaders = [];
let graphTableEntries = [{x:"-2",y:"0"},{x:"-1",y:"0"},{x:"0",y:"0"},{x:"1",y:"0"},{x:"2",y:"0"}];
let graphTablePlotPoints = false;
let graphTableConnectPoints = false;
let graphStylePopoverRowId = null;
let graphDraggablePoints = [];
let graphPointDrag = null;
let graphCurveTraceDrag = false;
let graphLandmarks = [], graphLandmarkSelection = null;
let graphTitle = "";
const graphPointers = new Map();
const graphSliderAnimations = new Map();
let graphSliderAnimFrame = null;
let graphSliderAnimLast = 0;
const GRAPH_SLIDER_SWEEP_SECONDS = 4.5;

function makeGraphRow(text="", visible=true, style=undefined) {
  return {id:++graphSequence,text,visible,...(style ? {style:{...style}} : {})};
}

function graphRowColor(row, index, dark=document.body.classList.contains("dark")) {
  return row?.style?.color || graphColor(index, dark);
}

function graphRowLineDash(lineStyle) {
  if (lineStyle === "dashed") return [8, 6];
  if (lineStyle === "dotted") return [2.5, 5];
  return [];
}

function graphSnapshot() {
  return {
    version:graphStateVersion,title:graphTitle,mode:graphMode,
    rows:graphRows.map(({text,visible,style})=>({text,visible,...(style ? {style:{...style}} : {})})),sliders:{...graphSliderValues},view:{...graphView},view3d:{...graphView3D},
    settings:{...graphSettings},options:Object.fromEntries(["grid","intersections","trace"].map(key=>[key,graphElement("graph-"+key).checked])),
  };
}

function persistGraph() {
  clearTimeout(graphSaveTimer);
  storage.set("shuyan-graph-v1",graphSnapshot());
}

function graphScope() {
  const scope = Object.assign(Object.create(null),graphSliderValues);
  for (const [name,value] of graphCompiled.bindings) scope[name] = value;
  return scope;
}

function graphColor(index, dark=document.body.classList.contains("dark")) {
  const palette = dark ? graphDarkPalette : graphPalette;
  return palette[index%palette.length];
}

function syncGraphModeUI() {
  const is3D = graphMode === "3d";
  const btn2d = graphElement("graph-mode-2d");
  const btn3d = graphElement("graph-mode-3d");
  if (btn2d) {
    btn2d.classList.toggle("active", !is3D);
    btn2d.setAttribute("aria-pressed", String(!is3D));
  }
  if (btn3d) {
    btn3d.classList.toggle("active", is3D);
    btn3d.setAttribute("aria-pressed", String(is3D));
  }
  const titleSpan = graphElement("graph-chart-title")?.querySelector("[data-text]");
  if (titleSpan) titleSpan.textContent = tr(is3D ? "三维空间" : "坐标平面");
  const hint = graphElement("graph-navigation-hint");
  if (hint) hint.textContent = tr(is3D ? "拖动旋转视角，可用滚轮或双指缩放" : "拖动平移，可用滚轮或双指缩放");
  const controls3d = graphElement("graph-3d-controls");
  if (controls3d) controls3d.hidden = !is3D;
  const wf = graphElement("graph-3d-wireframe");
  if (wf) wf.setAttribute("aria-pressed", String(graphView3D.wireframe !== false));
  const ex = graphElement("graph-3d-extrude");
  if (ex) ex.setAttribute("aria-pressed", String(Boolean(graphView3D.extrude2d)));
  const ar = graphElement("graph-3d-autorotate");
  if (ar) ar.setAttribute("aria-pressed", String(Boolean(graph3DAutoRotate)));
  const cursorLayer = graphElement("graph-cursor-layer");
  if (cursorLayer) cursorLayer.hidden = is3D;
  const pointLabel = graphElement("graph-point-label");
  if (pointLabel && is3D) pointLabel.hidden = true;
  const landmarkField = graphElement("graph-landmark-field");
  if (landmarkField && is3D) landmarkField.hidden = true;
}

function stopGraph3DAutoRotate() {
  graph3DAutoRotate = false;
  if (graph3DAutoFrame !== null) {
    cancelAnimationFrame(graph3DAutoFrame);
    graph3DAutoFrame = null;
    graph3DAutoLast = 0;
  }
  const ar = graphElement("graph-3d-autorotate");
  if (ar) { ar.classList.remove("active"); ar.setAttribute("aria-pressed", "false"); }
}

function stepGraph3DAutoRotate(ts) {
  graph3DAutoFrame = null;
  if (!graph3DAutoRotate || graphMode !== "3d" || graphElement("graph-panel").hidden || document.hidden) {
    stopGraph3DAutoRotate();
    return;
  }
  const dt = graph3DAutoLast ? Math.min(0.08, (ts - graph3DAutoLast) / 1000) : 1 / 60;
  graph3DAutoLast = ts;
  graphView3D.yaw = (graphView3D.yaw + 0.55 * dt) % (Math.PI * 2);
  drawGraph();
  if (graph3DAutoRotate) graph3DAutoFrame = requestAnimationFrame(stepGraph3DAutoRotate);
}

function setGraphMode(nextMode) {
  const mode = nextMode === "3d" ? "3d" : "2d";
  if (graphMode === mode) { syncGraphModeUI(); return; }
  graphMode = mode;
  if (mode === "2d") stopGraph3DAutoRotate();
  if (mode === "3d") {
    graphKeyboardGroup = "space3d";
  } else if (graphKeyboardGroup === "space3d") {
    graphKeyboardGroup = "basic";
  }
  syncGraphModeUI();
  renderGraphKeyboard();
  renderGraphRows();
  compileGraph();
}

function renderGraphTool() {
  if (!graphRows) {
    const saved = graphStateFrom(storage.get("shuyan-graph-v1",{}));
    if (saved) setGraphState(saved);
    else graphRows = graphDefaults.map(text=>makeGraphRow(text));
  }
  const kbd = graphElement("graph-keyboard");
  if (kbd && !mathInput.isMobileKeypadMode(document)) {
    const collapsed = storage.get("caveqis-graph-keypad-collapsed", null);
    if (typeof collapsed === "boolean") kbd.open = !collapsed;
  }
  syncGraphModeUI();
  renderGraphRanges();
  renderGraphRows();
  renderGraphKeyboard();
  compileGraph();
}

function renderGraphRowStylePopover(row, index) {
  if (graphStylePopoverRowId !== row.id) return "";
  const curColor = graphRowColor(row, index);
  const lineStyle = row.style?.lineStyle || "solid";
  const lineWidth = row.style?.lineWidth ?? 2.35;
  const opacity = row.style?.opacity ?? 1;
  const swatches = ["#4f46e5","#0ea5e9","#10b981","#f59e0b","#ef4444","#ec4899","#8b5cf6","#14b8a6","#334155"];
  return `<div class="graph-style-popover" data-style-for="${row.id}">
    <div class="graph-style-swatches">
      ${swatches.map(c => `<button type="button" class="style-swatch${curColor.toLowerCase()===c ? " active" : ""}" style="background:${c}" data-style-color="${c}" aria-label="${c}"></button>`).join("")}
      <input type="color" class="style-color-input" data-style-color-input="${row.id}" value="${curColor.length===7 ? curColor : "#4f46e5"}" title="${escapeHTML(tr("自定义颜色"))}">
    </div>
    <div class="graph-style-lines" role="group" aria-label="${escapeHTML(tr("线型"))}">
      ${[["solid","实线","───"],["dashed","虚线","- - -"],["dotted","点线","····"]].map(([val,lbl,sym]) =>
        `<button type="button" class="small-chip${lineStyle===val ? " active" : ""}" data-style-line="${val}" title="${escapeHTML(tr(lbl))}">${sym}</button>`
      ).join("")}
    </div>
    <div class="graph-style-sliders">
      <label><span>${escapeHTML(tr("线宽"))}</span><input type="range" data-style-width="${row.id}" min="1.2" max="5.5" step="0.25" value="${lineWidth}"></label>
      <label><span>${escapeHTML(tr("透明度"))}</span><input type="range" data-style-opacity="${row.id}" min="0.2" max="1" step="0.05" value="${opacity}"></label>
    </div>
  </div>`;
}

function updateGraphRowPreviews() {
  if (!graphRows) return;
  graphRows.forEach((row, index) => {
    const previewEl = graphElement("graph-row-katex-" + row.id);
    if (!previewEl) return;
    const item = graphCompiled?.results?.[index];
    const trimmed = (row.text || "").trim();
    if (!trimmed || item?.error || !window.formulaPreview?.expressionToPreviewLatex) {
      previewEl.hidden = true;
      previewEl.textContent = "";
      return;
    }
    const latex = window.formulaPreview.expressionToPreviewLatex(trimmed);
    if (!latex) {
      previewEl.hidden = true;
      previewEl.textContent = "";
      return;
    }
    previewEl.hidden = false;
    math(previewEl, latex, false);
  });
}

function renderGraphRows(focusId) {
  const container = graphElement("graph-rows");
  const mobileMode = mathInput.isMobileKeypadMode(document);
  container.innerHTML = graphRows.map((row,index)=>`<div class="graph-row" data-graph-row="${row.id}">
    <div class="graph-row-controls">
      <button type="button" class="graph-visibility" data-graph-action="toggle" aria-label="${tr("显示或隐藏表达式")} ${index+1}" aria-pressed="${row.visible}"><span></span></button>
      <button type="button" class="graph-style-btn${graphStylePopoverRowId===row.id ? " active" : ""}" data-graph-action="style" aria-expanded="${graphStylePopoverRowId===row.id}" aria-label="${tr("曲线样式")} ${index+1}" title="${tr("曲线样式")}">⋯</button>
      <input type="text" class="graph-formula mono" value="${escapeHTML(row.text)}" maxlength="${graphTextLimit}" placeholder="${graphMode==="3d" ? "z = sin(sqrt(x²+y²))" : "y = sin(x)"}" autocomplete="off" spellcheck="false" data-virtual-keypad="true" data-system-keyboard="false" ${mobileMode ? 'inputmode="none"' : ""} aria-label="${tr("表达式")} ${index+1}" aria-describedby="graph-row-error-${row.id}">
      <button type="button" class="graph-remove" data-graph-action="remove" aria-label="${tr("删除表达式")} ${index+1}">×</button>
    </div>${renderGraphRowStylePopover(row, index)}<div id="graph-row-katex-${row.id}" class="graph-row-katex" hidden></div><p id="graph-row-error-${row.id}" class="graph-row-error"></p>
  </div>`).join("");
  graphElement("graph-add").disabled = graphRows.length>=16;
  graphElement("graph-edit-keys").querySelector('[data-graph-edit="enter"]')?.toggleAttribute("disabled",graphRows.length>=16);
  selectGraphRow(focusId ?? (graphRows.some(row=>row.id===graphActiveRow) ? graphActiveRow : graphRows[0].id));
  lastSliderKeys = "";
  if (focusId) mathInput.focusVirtualInput(container.querySelector(`[data-graph-row="${focusId}"] input`));
}

function selectGraphRow(id) {
  graphActiveRow = id;
  for (const row of graphElement("graph-rows").children) {
    row.classList.toggle("is-active",Number(row.dataset.graphRow)===id);
  }
}

function renderGraphKeyboard() {
  const select = graphElement("graph-key-category");
  select.replaceChildren(...Object.entries(graphKeyGroups).map(([key,group])=>new Option(bilingual(...group.name),key)));
  select.value = graphKeyboardGroup;
  const editKeys = [
    ["←","left","Move cursor left","光标左移"],["→","right","Move cursor right","光标右移"],
    ["⌫","backspace","Backspace","退格"],["↵","enter","Add expression","添加表达式"],
  ];
  graphElement("graph-edit-keys").replaceChildren(...editKeys.map(([label,action,en,zh])=>{
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.graphEdit = action;
    button.textContent = label;
    button.title = bilingual(en,zh);
    button.setAttribute("aria-label",button.title);
    button.disabled = action==="enter" && graphRows.length>=16;
    return button;
  }));
  const digitContainer = graphElement("graph-digit-keys");
  if (digitContainer) {
    digitContainer.replaceChildren(...["1","2","3","4","5","6","7","8","9","0","."].map(key=>{
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.graphKey = key;
      button.textContent = key;
      button.title = key;
      button.setAttribute("aria-label",`${tr("插入")} ${key}`);
      return button;
    }));
  }
  const structureKeys = [["°","°"],["′","′"],["″","″"],[",",","],[";",";"],[".","."],["( )","()"],["[ ]","[]"],["{ }","{}"]];
  const structureContainer = graphElement("graph-structure-keys");
  if (structureContainer) {
    structureContainer.replaceChildren(...structureKeys.map(([label,template])=>{
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.graphKey = template;
      button.textContent = label;
      button.title = template;
      button.setAttribute("aria-label",`${tr("插入")} ${label}`);
      return button;
    }));
  }
  renderGraphKeys();
}

function renderGraphKeys() {
  graphElement("graph-key-grid").replaceChildren(...graphKeyGroups[graphKeyboardGroup].keys.map(key=>{
    const [label,template] = typeof key==="string" ? [key,key] : key;
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.graphKey = template;
    button.textContent = label==="x range" ? bilingual("x range","x 范围") : label;
    button.classList.toggle("graph-key-wide",label.length>5);
    button.classList.toggle("accent-key",template.includes("(") && template!=="(" && template!=="()");
    button.title = template.replace("□","");
    return button;
  }));
}

function graphKeyboardClick(event) {
  const button = event.target.closest("[data-graph-key],[data-graph-edit]");
  if (!button) return;
  const action = button.dataset.graphEdit;
  if (action==="enter") { addGraphRow(); return; }
  const input = document.querySelector(`[data-graph-row="${graphActiveRow}"] input`);
  if (!input) return;
  mathInput.deactivateSystemKeyboard(input, "graph");
  const {value,selectionStart:start,selectionEnd:end} = input;
  if (event.detail > 0) mathInput.focusVirtualInput(input);
  if (action==="left" || action==="right") {
    const caret = action==="left" ? Math.max(0,start-Number(start===end)) : Math.min(value.length,end+Number(start===end));
    input.setSelectionRange(caret,caret);
    return;
  }
  const template = button.dataset.graphKey;
  const edit = action==="backspace" ? mathInput.backspace(value,start,end)
    : mathInput.insertTemplate(value,start,end,template==="!" && start!==end ? "(□)!" : template);
  if (edit.value.length>input.maxLength) return;
  input.value = edit.value;
  input.setSelectionRange(edit.start,edit.end);
  input.dispatchEvent(new Event("input",{bubbles:true}));
}

function drawGraphExample(canvas, example) {
  if (!canvas.clientWidth) return;
  const dark = document.body.classList.contains("dark");
  if (example.group === "surface3d" && typeof compileGraph3DRows === "function" && typeof drawGraph3D === "function") {
    const compiled = compileGraph3DRows(example.rows.map(text => ({ text, visible: true })));
    const scope = Object.assign(Object.create(null), Object.fromEntries(compiled.bindings), example.params);
    const previewView = { ...graph3DViewDefaults, range: example.range3d ?? 5, wireframe: false };
    drawGraph3D(canvas, compiled, scope, previewView, { ...graphRangeDefaults, ...example.settings }, { grid: true }, dark, true);
    return;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const {width,height} = canvas;
  const view = graphProjection(width,height,{x:example.x ?? 0,y:example.y ?? 0,span:example.span});
  ctx.strokeStyle = dark ? "#343b54" : "#e9eaf3";
  ctx.beginPath();
  for (let x=0;x<=width;x+=16) { ctx.moveTo(x,0); ctx.lineTo(x,height); }
  for (let y=0;y<=height;y+=16) { ctx.moveTo(0,y); ctx.lineTo(width,y); }
  ctx.stroke();
  const [ox,oy] = view.toScreen(0,0);
  ctx.strokeStyle = dark ? "#687594" : "#a9b2c8";
  ctx.beginPath(); ctx.moveTo(ox,0); ctx.lineTo(ox,height); ctx.moveTo(0,oy); ctx.lineTo(width,oy); ctx.stroke();
  const compiled = compileGraphRows(example.rows.map(text=>({text,visible:true})));
  const scope = Object.assign(Object.create(null),Object.fromEntries(compiled.bindings),example.params);
  const geometry = {segments:[],points:[]};
  compiled.results.forEach(({plot},index)=>{
    if (!plot || plot.kind==="binding") return;
    ctx.strokeStyle = ctx.fillStyle = graphColor(index,dark);
    ctx.lineWidth = 2;
    if (plot.kind==="implicit") graphImplicit(ctx,plot,view,scope,4,geometry);
    else graphSample(ctx,plot,view,scope,{...graphRangeDefaults,...example.settings},geometry);
  });
}

function allGraphExamplesList() {
  return typeof graphExamples3D !== "undefined" ? [...graphExamples, ...graphExamples3D] : graphExamples;
}

function renderGraphExamples() {
  const pool = allGraphExamplesList();
  const examples = pool.filter(example=>graphGalleryGroup==="all" ? example.group!=="surface3d" : example.group===graphGalleryGroup);
  const grid = graphElement("graph-example-grid");
  grid.replaceChildren(...examples.map(example=>{
    const card = document.createElement("button");
    card.type = "button";
    card.className = "graph-example-card";
    card.dataset.graphExample = example.id;
    const preview = document.createElement("canvas");
    preview.width=192; preview.height=112;
    preview.setAttribute("aria-hidden","true");
    const name = document.createElement("span");
    name.textContent = bilingual(...example.title);
    const formula = document.createElement("code");
    formula.textContent = example.rows[0];
    card.append(preview,name,formula);
    return card;
  }));
  for (const button of graphElement("graph-example-groups").children) {
    button.setAttribute("aria-pressed",String(button.dataset.graphExampleGroup===graphGalleryGroup));
  }
  grid.scrollTop = 0;
  const canvases = grid.querySelectorAll("canvas");
  examples.forEach((example,i)=>drawGraphExample(canvases[i],example));
}

function setGraphState({rows,sliders,view,view3d,mode,settings,options,title=""}) {
  stopAllGraphSliderAnimations(false);
  stopGraph3DAutoRotate();
  graphMode = mode === "3d" ? "3d" : "2d";
  if (view3d && typeof view3d === "object") Object.assign(graphView3D, graph3DViewDefaults, view3d);
  graphRows = rows.map(row=>makeGraphRow(row.text,row.visible,row.style));
  graphTitle = title;
  graphActiveRow = graphRows[0].id;
  graphLandmarkSelection = null;
  for (const name of Object.keys(graphSliderValues)) delete graphSliderValues[name];
  Object.assign(graphSliderValues,sliders);
  Object.assign(graphView,view);
  Object.assign(graphSettings,settings);
  for (const [key,enabled] of Object.entries(options)) graphElement("graph-"+key).checked = enabled;
}

function applyGraphState(state,undoable=true) {
  if (undoable) graphBeforeLoad = graphSnapshot();
  setGraphState(state);
  syncGraphModeUI();
  renderGraphRanges();
  renderGraphRows();
  compileGraph();
  graphElement("graph-restore").hidden = !undoable;
}

function renderGraphRanges() {
  for (const [key,id] of Object.entries({tMin:"t-min",tMax:"t-max",thetaMin:"theta-min",thetaMax:"theta-max"})) {
    graphElement("graph-"+id).value = graphSettings[key]===2*Math.PI ? "2*pi" : graphSettings[key];
  }
  renderGraphAxes();
  graphElement("graph-range-error").textContent = "";
}

function renderGraphAxes() {
  const {clientWidth:width,clientHeight:height} = graphCanvas;
  const {toWorld} = graphProjection(width || 1,height || 1,graphView);
  const [xmin,ymax] = toWorld(0,0);
  const [xmax,ymin] = toWorld(width || 1,height || 1);
  for (const [id,value] of [["x-min",xmin],["x-max",xmax],["y-min",ymin],["y-max",ymax]]) {
    graphElement("graph-"+id).value = graphDisplayNumber(value,13);
  }
}

function loadGraphExample(example) {
  const is3D = example.group === "surface3d";
  applyGraphState({
    mode: is3D ? "3d" : "2d",
    rows:example.rows.map(text=>({text,visible:true})),sliders:example.params ?? {},
    view:{...graphViewDefaults,x:example.x ?? 0,y:example.y ?? 0,span:example.span ?? 13},
    view3d:{...graph3DViewDefaults, range: example.range3d ?? 5},
    settings:{...graphRangeDefaults,...example.settings},options:graphSnapshot().options,
  });
  graphElement("graph-library").close();
}

function updateGraphSwatches() {
  graphRows.forEach((row,index)=>{
    const swatch = document.querySelector(`[data-graph-row="${row.id}"] .graph-visibility span`);
    if (swatch) swatch.style.backgroundColor = graphRowColor(row, index);
  });
}

function compileGraph() {
  graphCompiled = graphMode === "3d" && typeof compileGraph3DRows === "function"
    ? compileGraph3DRows(graphRows)
    : compileGraphRows(graphRows);
  for (const name of graphCompiled.parameters) {
    if (!Number.isFinite(graphSliderValues[name])) graphSliderValues[name] = 1;
  }
  graphLandmarkSelection = null;
  renderGraphIssues();
  updateGraphRowPreviews();
  updateGraphSwatches();
  renderGraphSliders();
  renderGraphTableOptions();
  persistGraph();
  scheduleGraphDraw();
}

function renderGraphIssues() {
  const scope = graphScope();
  graphCompiled.results.forEach((item,i)=>{
    const issue = item.error || (graphMode === "2d" ? graphDatasetIssue(item.plot,scope) : "");
    const id = graphRows[i].id;
    const input = document.querySelector(`[data-graph-row="${id}"] input`);
    const errEl = graphElement("graph-row-error-"+id);
    if (errEl) {
      if (issue && item.errorDetail?.column) {
        const col = item.errorDetail.column;
        const tok = item.errorDetail.token ? ` 「${item.errorDetail.token}」` : "";
        const loc = language === "zh" ? `（第 ${col} 列${tok}）` : ` (col ${col}${item.errorDetail.token ? `: '${item.errorDetail.token}'` : ""})`;
        errEl.innerHTML = `<button type="button" class="graph-error-jump" data-graph-jump-row="${id}" data-graph-jump-col="${col}">${escapeHTML(tr(issue) + loc)}</button>`;
      } else {
        errEl.textContent = issue ? tr(issue) : "";
      }
    }
    input?.setAttribute("aria-invalid",String(Boolean(issue)));
  });
}

function graphSliderStep(range) {
  if (range <= 20) return 0.05;
  if (range <= 100) return 0.1;
  if (range <= 500) return 0.5;
  return Number((range / 200).toPrecision(1));
}

function roundSliderValue(value, step) {
  if (!Number.isFinite(step) || step <= 0) return value;
  const rounded = Math.round(value / step) * step;
  const clean = Number(rounded.toFixed(6));
  return Object.is(clean, -0) ? 0 : clean;
}

function updateSliderPlayButton(name) {
  const button = document.querySelector(`[data-slider-play="${CSS.escape ? CSS.escape(name) : name}"]`);
  if (!button) return;
  const playing = graphSliderAnimations.has(name);
  const label = playing ? `${tr("暂停自动滑动")} ${name}` : `${tr("自动滑动参数")} ${name}`;
  button.classList.toggle("playing", playing);
  button.setAttribute("aria-pressed", String(playing));
  button.setAttribute("aria-label", label);
  button.title = label;
  button.textContent = playing ? "⏸" : "▶";
}

function stopGraphSliderAnimation(name, shouldPersist = true) {
  if (!graphSliderAnimations.delete(name)) return;
  updateSliderPlayButton(name);
  if (!graphSliderAnimations.size && graphSliderAnimFrame !== null) {
    cancelAnimationFrame(graphSliderAnimFrame);
    graphSliderAnimFrame = null;
    graphSliderAnimLast = 0;
  }
  if (shouldPersist && graphRows) {
    renderGraphIssues();
    renderGraphTable();
    persistGraph();
    scheduleGraphDraw();
  }
}

function stopAllGraphSliderAnimations(shouldPersist = true) {
  if (!graphSliderAnimations.size) return;
  const names = [...graphSliderAnimations.keys()];
  graphSliderAnimations.clear();
  if (graphSliderAnimFrame !== null) {
    cancelAnimationFrame(graphSliderAnimFrame);
    graphSliderAnimFrame = null;
    graphSliderAnimLast = 0;
  }
  for (const name of names) updateSliderPlayButton(name);
  if (shouldPersist && graphRows) {
    renderGraphIssues();
    renderGraphTable();
    persistGraph();
    scheduleGraphDraw();
  }
}

function getSliderMeta(name) {
  const value = Number(graphSliderValues[name] ?? 1);
  const defaultRange = Math.max(10, Math.ceil(Math.abs(value)));
  if (!graphSliderMeta[name]) {
    graphSliderMeta[name] = {
      min: -defaultRange,
      max: defaultRange,
      step: graphSliderStep(defaultRange),
      speed: 1,
      mode: "bounce",
      open: false,
    };
  }
  return graphSliderMeta[name];
}

function stepGraphSliderAnimations(timestamp) {
  graphSliderAnimFrame = null;
  if (!graphSliderAnimations.size || graphElement("graph-panel").hidden || document.hidden) {
    stopAllGraphSliderAnimations(true);
    return;
  }
  const dt = graphSliderAnimLast ? Math.min(0.08, Math.max(0.001, (timestamp - graphSliderAnimLast) / 1000)) : 1 / 60;
  graphSliderAnimLast = timestamp;
  let updated = false;
  for (const [name, state] of [...graphSliderAnimations.entries()]) {
    const row = graphElement("graph-sliders").querySelector(`[data-parameter="${name}"]`);
    const slider = row?.querySelector('input[type="range"]');
    const numInput = row?.querySelector('input[type="number"]');
    if (!row || !slider) {
      graphSliderAnimations.delete(name);
      continue;
    }
    const meta = getSliderMeta(name);
    const min = Number(slider.min);
    const max = Number(slider.max);
    const step = Number(slider.step) || 0.05;
    const span = max - min;
    if (!Number.isFinite(span) || span <= 0) continue;
    const speed = Number(meta.speed) || 1;
    let current = Number.isFinite(state.current) ? state.current : Number(graphSliderValues[name] ?? 0);
    let next = current + state.direction * (span / GRAPH_SLIDER_SWEEP_SECONDS) * speed * dt;
    if (meta.mode === "loop") {
      state.direction = 1;
      if (next > max) next = min + ((next - min) % span);
      else if (next < min) next = min;
    } else {
      if (next >= max) {
        next = max - (next - max);
        state.direction = -1;
      } else if (next <= min) {
        next = min + (min - next);
        state.direction = 1;
      }
    }
    next = Math.max(min, Math.min(max, next));
    state.current = next;
    const rounded = roundSliderValue(next, step);
    graphSliderValues[name] = next;
    slider.value = String(next);
    if (numInput && document.activeElement !== numInput) {
      numInput.value = graphDisplayNumber(rounded);
    }
    updated = true;
  }
  if (updated) {
    graphLandmarkSelection = null;
    renderGraphIssues();
    renderGraphTable();
    scheduleGraphDraw();
  }
  if (graphSliderAnimations.size) {
    graphSliderAnimFrame = requestAnimationFrame(stepGraphSliderAnimations);
  }
}

function toggleGraphSliderAnimation(name) {
  if (graphSliderAnimations.has(name)) {
    stopGraphSliderAnimation(name, true);
    return;
  }
  const row = graphElement("graph-sliders").querySelector(`[data-parameter="${name}"]`);
  const slider = row?.querySelector('input[type="range"]');
  if (!slider) return;
  const meta = getSliderMeta(name);
  const current = Number(graphSliderValues[name] ?? slider.value ?? 0);
  const max = Number(slider.max);
  const direction = meta.mode === "loop" ? 1 : (current >= max ? -1 : 1);
  graphSliderAnimations.set(name, { direction, current });
  updateSliderPlayButton(name);
  if (graphSliderAnimFrame === null) {
    graphSliderAnimLast = 0;
    graphSliderAnimFrame = requestAnimationFrame(stepGraphSliderAnimations);
  }
}

function renderGraphSliders(force = false) {
  const params = graphCompiled.parameters;
  const paramSet = new Set(params);
  for (const name of [...graphSliderAnimations.keys()]) {
    if (!paramSet.has(name)) stopGraphSliderAnimation(name, false);
  }
  const container = graphElement("graph-sliders");
  const keys = params.join(",") + "/" + language;
  graphElement("graph-parameters").hidden = !params.length;
  if (!force && keys === lastSliderKeys) return;
  lastSliderKeys = keys;
  container.innerHTML = params.map(name=>{
    const value = graphSliderValues[name];
    const meta = getSliderMeta(name);
    if (value < meta.min) meta.min = Math.floor(value);
    if (value > meta.max) meta.max = Math.ceil(value);
    const playing = graphSliderAnimations.has(name);
    const playLabel = playing ? `${tr("暂停自动滑动")} ${name}` : `${tr("自动滑动参数")} ${name}`;
    const speedIdx = Math.max(0, GRAPH_SLIDER_SPEEDS.indexOf(meta.speed));
    const speedVal = GRAPH_SLIDER_SPEEDS[speedIdx] ?? 1;
    meta.speed = speedVal;
    const speedLabel = `${tr("播放速度")} ${speedVal}×`;
    const modeLabel = tr(meta.mode === "loop" ? "单向循环" : "往返播放");
    const safeName = escapeHTML(name);
    return `<div class="graph-slider-wrap" data-parameter="${safeName}">
      <div class="graph-slider">
        <button type="button" class="graph-slider-play${playing ? " playing" : ""}" data-slider-play="${safeName}" aria-pressed="${playing}" aria-label="${escapeHTML(playLabel)}" title="${escapeHTML(playLabel)}">${playing ? "⏸" : "▶"}</button>
        <label for="graph-slider-${safeName}">${safeName}</label>
        <input type="range" id="graph-slider-${safeName}" min="${meta.min}" max="${meta.max}" step="${meta.step}" value="${value}">
        <input type="number" class="graph-slider-val" value="${graphDisplayNumber(value)}" min="-1000000" max="1000000" step="any" aria-label="${escapeHTML(tr("参数值"))} ${safeName}">
        <span class="graph-slider-speed-group" role="group" aria-label="${escapeHTML(tr("播放速度"))}">
          <button type="button" class="graph-slider-mini graph-speed-step" data-slider-speed-step="-1" data-slider-name="${safeName}" ${speedIdx <= 0 ? "disabled" : ""} title="${escapeHTML(tr("减速"))}" aria-label="${escapeHTML(tr("减速"))}">◀</button>
          <button type="button" class="graph-slider-mini graph-speed-readout" data-slider-speed="${safeName}" title="${escapeHTML(speedLabel)}" aria-label="${escapeHTML(speedLabel)}">${speedVal}×</button>
          <button type="button" class="graph-slider-mini graph-speed-step" data-slider-speed-step="1" data-slider-name="${safeName}" ${speedIdx >= GRAPH_SLIDER_SPEEDS.length - 1 ? "disabled" : ""} title="${escapeHTML(tr("加速"))}" aria-label="${escapeHTML(tr("加速"))}">▶</button>
        </span>
        <button type="button" class="graph-slider-mini" data-slider-mode="${safeName}" title="${escapeHTML(modeLabel)}" aria-label="${escapeHTML(modeLabel)}">${meta.mode === "loop" ? "↻" : "⇄"}</button>
        <button type="button" class="graph-slider-mini${meta.open ? " active" : ""}" data-slider-config="${safeName}" aria-expanded="${Boolean(meta.open)}" title="${escapeHTML(tr("滑块范围与步长"))}" aria-label="${escapeHTML(tr("滑块范围与步长"))}">⚙</button>
      </div>
      <div class="graph-slider-bounds" data-slider-bounds="${safeName}" ${meta.open ? "" : "hidden"}>
        <label><span>${escapeHTML(tr("下限"))}</span><input type="number" data-bound="min" value="${meta.min}" step="any"></label>
        <label><span>${escapeHTML(tr("上限"))}</span><input type="number" data-bound="max" value="${meta.max}" step="any"></label>
        <label><span>${escapeHTML(tr("步长"))}</span><input type="number" data-bound="step" value="${meta.step}" min="0.0001" step="any"></label>
      </div>
    </div>`;
  }).join("");
}

function parseTableInputNumber(raw, scope) {
  const txt = String(raw ?? "").trim();
  if (!txt) return NaN;
  try {
    const norm = normalizeGraphExpression(txt);
    if (!norm || norm.length > 60) return NaN;
    return parseGraphNumber(norm, new Map()).evaluate(scope);
  } catch {
    return NaN;
  }
}

function graphTableActiveFunctions() {
  if (!graphCompiled || !graphRows) return [];
  const items = [];
  graphRows.forEach((row, idx) => {
    const compiled = graphCompiled.results[idx];
    if (!compiled || compiled.error || !compiled.enabled || !compiled.plot) return;
    const plot = compiled.plot;
    if (graphMode === "3d") {
      if (plot.kind === "surface_z") {
        items.push({ id: row.id, index: idx, kind: "3d", label: row.text.trim(), fn: (sc, x, y) => { sc.x = x; sc.y = y; return plot.fn(sc); } });
      } else if (plot.kind === "curve2d_y") {
        items.push({ id: row.id, index: idx, kind: "2d", label: row.text.trim(), fn: (sc, x) => { sc.x = x; return plot.fn(sc); } });
      }
    } else if (plot.kind === "y") {
      items.push({ id: row.id, index: idx, kind: "2d", label: row.text.trim(), fn: (sc, x) => graphCoordinate(sc, plot, x)?.[1] });
    }
  });
  return items;
}

function renderGraphTableOptions() {
  const funcs = graphTableActiveFunctions();
  const hasFuncs = funcs.length > 0;
  const fieldsEl = graphElement("graph-table-fields");
  const emptyEl = graphElement("graph-table-empty");
  if (fieldsEl) fieldsEl.hidden = !hasFuncs;
  if (emptyEl) {
    emptyEl.hidden = hasFuncs;
    emptyEl.textContent = tr(graphMode === "3d" ? "添加关于 x 或 (x, y) 的函数以查看数值表。" : "添加关于 x 的函数以查看数值表。");
  }
  renderGraphTable();
}

function renderGraphTable(preserveFocus = false) {
  const funcs = graphTableActiveFunctions();
  const headEl = graphElement("graph-table-head");
  const bodyEl = graphElement("graph-table-body");
  const exportBtn = graphElement("graph-table-export");
  if (!headEl || !bodyEl) return;
  if (!funcs.length) {
    graphTableValues = [];
    graphTableHeaders = [];
    if (exportBtn) exportBtn.disabled = true;
    headEl.innerHTML = "";
    bodyEl.innerHTML = "";
    return;
  }
  const has3D = funcs.some(f => f.kind === "3d");
  const scope = graphScope();
  const dark = document.body.classList.contains("dark");
  graphTableHeaders = has3D
    ? ["x", "y", ...funcs.map((f, i) => f.label || `z${i + 1}`)]
    : ["x", ...funcs.map((f, i) => f.label || `y${i + 1}`)];

  // Remember focused input cell if editing live
  const activeEl = document.activeElement;
  const focusRow = preserveFocus && activeEl?.dataset?.tableRow !== undefined ? Number(activeEl.dataset.tableRow) : -1;
  const focusCol = preserveFocus ? activeEl?.dataset?.tableCol : null;
  const selStart = preserveFocus && activeEl?.selectionStart != null ? activeEl.selectionStart : null;

  headEl.innerHTML = `<tr>
    <th scope="col" class="table-var-col">x</th>
    ${has3D ? '<th scope="col" class="table-var-col">y</th>' : ""}
    ${funcs.map(f => `<th scope="col"><span class="table-col-swatch" style="background:${graphColor(f.index, dark)}"></span><span class="table-col-title">${escapeHTML(f.label)}</span></th>`).join("")}
    <th scope="col" class="table-act-col" aria-label="${escapeHTML(tr("操作"))}"></th>
  </tr>`;

  graphTableValues = [];
  const rowsHtml = graphTableEntries.map((entry, rIdx) => {
    const xVal = parseTableInputNumber(entry.x, scope);
    const yVal = has3D ? parseTableInputNumber(entry.y, scope) : NaN;
    const evalScope = Object.assign(Object.create(null), scope);
    const computed = funcs.map(f => {
      if (!Number.isFinite(xVal)) return NaN;
      if (f.kind === "3d" && !Number.isFinite(yVal)) return NaN;
      try {
        const res = f.fn(evalScope, xVal, yVal);
        return Number.isFinite(res) ? res : NaN;
      } catch {
        return NaN;
      }
    });
    if (Number.isFinite(xVal)) {
      graphTableValues.push(has3D ? [xVal, yVal, ...computed] : [xVal, ...computed]);
    }
    return `<tr data-table-row-idx="${rIdx}">
      <td class="table-input-cell"><input type="text" class="graph-table-input mono" data-table-row="${rIdx}" data-table-col="x" value="${escapeHTML(entry.x)}" placeholder="x" autocomplete="off" spellcheck="false" aria-label="x (${rIdx + 1})"></td>
      ${has3D ? `<td class="table-input-cell"><input type="text" class="graph-table-input mono" data-table-row="${rIdx}" data-table-col="y" value="${escapeHTML(entry.y)}" placeholder="y" autocomplete="off" spellcheck="false" aria-label="y (${rIdx + 1})"></td>` : ""}
      ${computed.map(v => `<td class="table-output-cell mono">${Number.isFinite(v) ? graphDisplayNumber(v) : "—"}</td>`).join("")}
      <td class="table-act-cell"><button type="button" class="table-row-del" data-table-delete="${rIdx}" aria-label="${escapeHTML(tr("删除行"))} ${rIdx + 1}" title="${escapeHTML(tr("删除行"))}">×</button></td>
    </tr>`;
  }).join("");

  if (preserveFocus && focusRow >= 0 && bodyEl.children.length === graphTableEntries.length) {
    // Update output cells in place without clobbering active input focus!
    graphTableEntries.forEach((entry, rIdx) => {
      const trEl = bodyEl.children[rIdx];
      if (!trEl) return;
      const xVal = parseTableInputNumber(entry.x, scope);
      const yVal = has3D ? parseTableInputNumber(entry.y, scope) : NaN;
      const evalScope = Object.assign(Object.create(null), scope);
      const outCells = trEl.querySelectorAll(".table-output-cell");
      funcs.forEach((f, cIdx) => {
        if (!outCells[cIdx]) return;
        let v = NaN;
        if (Number.isFinite(xVal) && (f.kind !== "3d" || Number.isFinite(yVal))) {
          try { v = f.fn(evalScope, xVal, yVal); } catch { v = NaN; }
        }
        outCells[cIdx].textContent = Number.isFinite(v) ? graphDisplayNumber(v) : "—";
      });
    });
  } else {
    bodyEl.innerHTML = rowsHtml;
    if (preserveFocus && focusRow >= 0 && focusCol) {
      const target = bodyEl.querySelector(`input[data-table-row="${focusRow}"][data-table-col="${focusCol}"]`);
      if (target) {
        target.focus({ preventScroll: true });
        if (selStart != null) target.setSelectionRange(selStart, selStart);
      }
    }
  }
  if (exportBtn) exportBtn.disabled = !graphTableValues.length;
}

function graphCurrentPlots() {
  return graphCompiled.results.flatMap((item,index)=>item.enabled && !item.error && item.plot && item.plot.kind!=="binding"
    ? [{plot:item.plot,index}] : []);
}

function scheduleGraphDraw() {
  if (graphFrame || graphElement("graph-panel").hidden) return;
  graphFrame = requestAnimationFrame(()=>{
    graphFrame = null;
    drawGraph();
  });
}

function drawGraph() {
  if (graphElement("graph-panel").hidden || !graphCompiled) return;
  if (graphMode === "3d" && typeof drawGraph3D === "function") {
    const dark = document.body.classList.contains("dark");
    drawGraph3D(graphCanvas, graphCompiled, graphScope(), graphView3D, graphSettings, { grid: graphElement("graph-grid").checked }, dark, graphMoving || graphSliderAnimations.size > 0, graphRows.map(r => r.style));
    const display = graphElement("graph-coordinate");
    if (display) {
      if (typeof graph3DHoverPoint === "object" && graph3DHoverPoint) {
        display.textContent = `3D (${graph3DRenderBackend === "webgl" ? "WebGL" : "2D"}) · (${graphDisplayNumber(graph3DHoverPoint.x, 4)}, ${graphDisplayNumber(graph3DHoverPoint.y, 4)}, ${graphDisplayNumber(graph3DHoverPoint.z, 4)})`;
      } else {
        display.textContent = `3D (${graph3DRenderBackend === "webgl" ? "WebGL" : "2D"})  ·  [${-graphView3D.range}, ${graphView3D.range}]³  ·  ${Math.round(((graphView3D.yaw * 180 / Math.PI) % 360 + 360) % 360)}° / ${Math.round(graphView3D.pitch * 180 / Math.PI)}°`;
      }
    }
    return;
  }
  const width = graphCanvas.clientWidth, height = graphCanvas.clientHeight;
  if (!width || !height) return;
  const ratio = Math.min(window.devicePixelRatio || 1,2);
  graphCanvas.width = Math.round(width*ratio);
  graphCanvas.height = Math.round(height*ratio);
  if (graphCursorLayer.width!==graphCanvas.width || graphCursorLayer.height!==graphCanvas.height) {
    graphCursorLayer.width=graphCanvas.width;
    graphCursorLayer.height=graphCanvas.height;
  }
  const ctx = graphCanvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(ratio,0,0,ratio,0,0);
  graphViewport = graphProjection(width,height,graphView);
  graphGeometry = {segments:[],points:[]};
  graphDraggablePoints = [];
  const dark = document.body.classList.contains("dark");
  const colors = dark ? {background:"#141a29",axes:"#8693b3",major:"#364157",minor:"#212b3d",labels:"#bac6df"}
    : {background:"#fcfdff",axes:"#74819d",major:"#d8e0f0",minor:"#eef2f9",labels:"#52617d"};
  graphGrid(ctx,graphViewport,colors,graphElement("graph-grid").checked);

  const plots = graphCurrentPlots();
  const implicitCount = plots.filter(({plot})=>plot.kind==="implicit").length;
  const spacing = Math.max(graphMoving?9:4,Math.sqrt(width*height*Math.max(1,implicitCount)/(graphMoving?9000:36000)));
  const scope = graphScope();
  const lists = graphCompiled.lists || new Map();
  const paths = [];
  const showLandmarks = !graphMoving && graphElement("graph-intersections").checked;
  for (const {plot,index} of plots) {
    const row = graphRows[index];
    const rowStyle = row?.style;
    const baseColor = graphRowColor(row, index, dark);
    const baseDash = graphRowLineDash(rowStyle?.lineStyle);
    const baseWidth = Number.isFinite(rowStyle?.lineWidth) ? rowStyle.lineWidth : 2.35;
    const baseAlpha = Number.isFinite(rowStyle?.opacity) ? rowStyle.opacity : 1;

    // Broadcast list parameters (e.g. a = [1...5]) into curve families
    const listVars = [...(plot.parameters || [])].filter(name => lists.has(name));
    const broadcastValues = listVars.length ? lists.get(listVars[0]) : [null];
    const listVar = listVars[0] || null;

    broadcastValues.forEach((listVal, bIdx) => {
      const start = graphGeometry.segments.length;
      const plotScope = Object.assign(Object.create(null), scope);
      if (listVar !== null) plotScope[listVar] = listVal;
      ctx.save?.();
      ctx.strokeStyle = ctx.fillStyle = baseColor;
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.lineWidth = baseWidth;
      ctx.globalAlpha = broadcastValues.length > 1
        ? baseAlpha * (0.42 + 0.58 * ((bIdx + 1) / broadcastValues.length))
        : baseAlpha;
      if (baseDash.length) ctx.setLineDash?.(baseDash);
      if (plot.kind === "implicit") graphImplicit(ctx,plot,graphViewport,plotScope,spacing,graphGeometry);
      else graphSample(ctx,plot,graphViewport,plotScope,graphSettings,graphGeometry,graphMoving);
      ctx.restore?.();
      if (listVar === null && plot.kind === "point" && (plot.xParam || plot.yParam)) {
        const px = plot.x(plotScope), py = plot.y(plotScope);
        if (Number.isFinite(px) && Number.isFinite(py)) {
          const [sx, sy] = graphViewport.toScreen(px, py);
          graphDraggablePoints.push({ sx, sy, xParam: plot.xParam, yParam: plot.yParam, color: baseColor });
          ctx.save?.();
          ctx.beginPath();
          ctx.arc(sx, sy, 8, 0, Math.PI * 2);
          ctx.strokeStyle = baseColor;
          ctx.lineWidth = 2;
          ctx.globalAlpha = 0.45;
          ctx.stroke();
          ctx.restore?.();
        }
      }
      if (listVar === null && showLandmarks && (["y","x","parametric","polar"].includes(plot.kind) || plot.kind==="implicit" && plot.operator==="=")) {
        paths.push({kind:plot.kind,segments:graphGeometry.segments.slice(start)});
      }
    });
  }

  // Draw Function Value Table points directly on 2D graph canvas when enabled
  if (graphTablePlotPoints && graphTableValues.length) {
    const funcs = graphTableActiveFunctions();
    const seriesCount = Math.max(1, funcs.length);
    for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
      const f = funcs[sIdx];
      const ptColor = f ? graphRowColor(graphRows[f.index], f.index, dark) : graphColor(sIdx, dark);
      const pts = [];
      for (const rowVals of graphTableValues) {
        const xv = rowVals[0];
        const yv = rowVals[sIdx + 1];
        if (Number.isFinite(xv) && Number.isFinite(yv)) {
          pts.push([xv, yv, ...graphViewport.toScreen(xv, yv)]);
        }
      }
      if (!pts.length) continue;
      ctx.save?.();
      if (graphTableConnectPoints && pts.length > 1) {
        ctx.strokeStyle = ptColor;
        ctx.lineWidth = 2;
        ctx.setLineDash?.([5, 4]);
        ctx.beginPath();
        ctx.moveTo(pts[0][2], pts[0][3]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][2], pts[i][3]);
        ctx.stroke();
        ctx.setLineDash?.([]);
      }
      for (const [, , sx, sy] of pts) {
        ctx.beginPath();
        ctx.arc(sx, sy, 5, 0, Math.PI * 2);
        ctx.fillStyle = ptColor;
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = colors.background;
        ctx.stroke();
        graphGeometry.points.push([sx, sy]);
      }
      ctx.restore?.();
    }
  }

  if (!graphMoving) {
    graphLandmarks = showLandmarks ? graphIntersections(plots.map(({plot})=>plot),graphViewport,scope,true,paths) : [];
    renderGraphLandmarks();
    for (const {screen:point} of graphLandmarks) {
      ctx.beginPath();
      ctx.arc(...point,4.3,0,Math.PI*2);
      ctx.fillStyle = colors.axes;
      ctx.fill();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = colors.background;
      ctx.stroke();
      graphGeometry.points.push(point);
    }
  }
  renderGraphCursor();
}

const graphLandmarkName = {root:"零点",intersection:"交点",maximum:"极大值",minimum:"极小值","y-intercept":"纵截距"};

function graphLandmarkKind(point) {
  return point.kinds.map(kind=>tr(graphLandmarkName[kind])).join(" / ");
}

function graphLandmarkLabel(point) {
  return graphLandmarkKind(point) + "  " + graphLandmarkCoordinates(point);
}

function graphLandmarkCoordinates(point) {
  const digits = point.approximate ? 5 : 7;
  return (point.approximate ? "≈ " : "") + "(" + graphDisplayNumber(point.x,digits) + ", " + graphDisplayNumber(point.y,digits) + ")";
}

function renderGraphLandmarks() {
  const select = graphElement("graph-landmarks");
  const selected = graphLandmarkSelection;
  const nearest = selected ? graphLandmarks.findIndex(point=>{
    const [x,y] = graphViewport.toScreen(selected.x,selected.y);
    return Math.hypot(x-point.screen[0],y-point.screen[1])<7;
  }) : -1;
  graphLandmarkSelection = nearest>=0 ? graphLandmarks[nearest] : null;
  select.replaceChildren(new Option(tr("选择关键点"),""),...graphLandmarks.map((point,i)=>new Option(graphLandmarkLabel(point),String(i))));
  select.value = graphLandmarkSelection ? String(nearest) : "";
  graphElement("graph-landmark-field").hidden = !graphLandmarks.length;
}

function selectGraphLandmark(index) {
  graphLandmarkSelection = graphLandmarks[index] ?? null;
  graphElement("graph-landmarks").value = graphLandmarkSelection ? String(index) : "";
  renderGraphCursor();
}

graphElement("graph-landmarks").addEventListener("change",event=>selectGraphLandmark(event.target.value==="" ? -1 : Number(event.target.value)));

function closestGraphPoint(x,y) {
  let closest = null, limit = 14**2;
  function consider(px,py) {
    const distance = (x-px)**2+(y-py)**2;
    if (distance<limit) { closest=[px,py]; limit=distance; }
  }
  for (const [px,py] of graphGeometry.points) consider(px,py);
  if (closest && limit<8**2) return closest;
  for (const [[ax,ay],[bx,by]] of graphGeometry.segments) {
    const dx=bx-ax, dy=by-ay, square=dx*dx+dy*dy;
    if (!square) continue;
    const portion=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/square));
    consider(ax+portion*dx,ay+portion*dy);
  }
  return closest;
}

function renderGraphCursor() {
  if (!graphViewport || !graphGeometry) return;
  const ctx = graphCursorLayer.getContext("2d");
  if (!ctx) return;
  const ratio = graphCursorLayer.width / graphViewport.width;
  ctx.setTransform(ratio,0,0,ratio,0,0);
  ctx.clearRect(0,0,graphViewport.width,graphViewport.height);
  const display=graphElement("graph-coordinate");
  const label=graphElement("graph-point-label");
  if (graphLandmarkSelection) {
    const point = graphLandmarkSelection;
    display.textContent = graphLandmarkLabel(point);
    const {width,height,toScreen} = graphViewport;
    const [x,y] = toScreen(point.x,point.y);
    label.hidden = x<0 || y<0 || x>width || y>height;
    if (label.hidden) return;
    label.firstElementChild.textContent = graphLandmarkKind(point);
    label.lastElementChild.textContent = graphLandmarkCoordinates(point);
    label.style.left = Math.max(6,Math.min(width-label.offsetWidth-6,x-label.offsetWidth/2)) + "px";
    label.style.top = (y>label.offsetHeight+18 ? y-label.offsetHeight-12 : y+12) + "px";
    const dark = document.body.classList.contains("dark");
    const [axisX,axisY]=toScreen(0,0);
    ctx.save();
    ctx.setLineDash([3,4]);
    ctx.strokeStyle=dark ? "#a1a7da85" : "#6357ce65";
    ctx.lineWidth=1;
    ctx.beginPath();
    ctx.moveTo(Math.max(0,Math.min(width,axisX)),y);
    ctx.lineTo(x,y);
    ctx.lineTo(x,Math.max(0,Math.min(height,axisY)));
    ctx.stroke();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(x,y,6.5,0,2*Math.PI);
    ctx.fillStyle = dark ? "#b7aaff" : "#5745ce";
    ctx.fill();
    ctx.strokeStyle = dark ? "#101525" : "#fff";
    ctx.lineWidth = 2;
    ctx.stroke();
    return;
  }
  label.hidden = true;
  if (!graphCursor || !graphElement("graph-trace").checked) {
    display.textContent = tr("移动指针可查看坐标");
    return;
  }
  const point = closestGraphPoint(...graphCursor);
  const [x,y] = graphViewport.toWorld(...(point || graphCursor));
  display.textContent = `x = ${graphDisplayNumber(x)}    y = ${graphDisplayNumber(y)}` + (point ? "  ·  " + tr("曲线上") : "");
  if (!point) return;
  ctx.beginPath();
  ctx.arc(...point,5.2,0,2*Math.PI);
  ctx.fillStyle = document.body.classList.contains("dark") ? "#eef0ff" : "#2d3151";
  ctx.fill();
}

function graphPointer(event) {
  const rect = graphCanvas.getBoundingClientRect();
  return [event.clientX-rect.left,event.clientY-rect.top];
}

function changeGraphView(next) {
  Object.assign(graphView,next,{
    x:Math.min(1e8,Math.max(-1e8,next.x)),y:Math.min(1e8,Math.max(-1e8,next.y)),
  });
  graphMoving = true;
  clearTimeout(graphRefineTimer);
  graphRefineTimer = setTimeout(()=>{
    graphMoving = false;
    renderGraphAxes();
    scheduleGraphDraw();
  },120);
  clearTimeout(graphSaveTimer);
  graphSaveTimer = setTimeout(persistGraph,200);
  scheduleGraphDraw();
}

function transformGraphView(view,factor,source,target) {
  const {width,height} = graphViewport;
  const span = size=>size ? Math.min(1e7,Math.max(1e-4,size*factor)) : 0;
  const next = {...view,span:span(view.span),xSpan:span(view.xSpan),ySpan:span(view.ySpan)};
  const origin = graphProjection(width,height,view).toWorld(...source);
  const [x,y] = graphProjection(width,height,next).toWorld(...target);
  changeGraphView({...next,x:view.x+origin[0]-x,y:view.y+origin[1]-y});
}

function zoomGraph(factor,anchor) {
  if (!graphViewport) return;
  const center = anchor ?? [graphViewport.width/2,graphViewport.height/2];
  transformGraphView(graphView,factor,center,center);
}

function graphGesture() {
  const [first,second] = graphPointers.values();
  if (!second) return {center:first,distance:0};
  return {center:[(first[0]+second[0])/2,(first[1]+second[1])/2],distance:Math.hypot(first[0]-second[0],first[1]-second[1])};
}

graphCanvas.addEventListener("wheel",event=>{
  event.preventDefault();
  if (graphMode === "3d") {
    const factor = Math.exp(-Math.max(-180, Math.min(180, event.deltaY)) * 0.0022);
    graphView3D.zoom = Math.max(0.35, Math.min(4, graphView3D.zoom * factor));
    clearTimeout(graphSaveTimer);
    graphSaveTimer = setTimeout(persistGraph, 200);
    scheduleGraphDraw();
    return;
  }
  zoomGraph(Math.exp(Math.max(-180,Math.min(180,event.deltaY))*0.0025),graphPointer(event));
},{passive:false});
function syncSliderValueFromDrag(name, value) {
  if (!name || !Number.isFinite(value)) return;
  stopGraphSliderAnimation(name, false);
  const meta = getSliderMeta(name);
  const clean = roundSliderValue(value, meta.step || 0.05);
  graphSliderValues[name] = clean;
  const row = graphElement("graph-sliders")?.querySelector(`[data-parameter="${CSS.escape ? CSS.escape(name) : name}"]`);
  if (row) {
    const slider = row.querySelector('input[type="range"]');
    const numInput = row.querySelector(".graph-slider-val");
    if (slider) {
      if (clean < Number(slider.min)) { meta.min = Math.floor(clean); slider.min = String(meta.min); }
      if (clean > Number(slider.max)) { meta.max = Math.ceil(clean); slider.max = String(meta.max); }
      slider.value = String(clean);
    }
    if (numInput && document.activeElement !== numInput) numInput.value = graphDisplayNumber(clean);
  }
}

graphCanvas.addEventListener("pointerdown",event=>{
  if (graphPointers.size===2 || (event.pointerType==="mouse" && event.button!==0)) return;
  if (graphMode !== "3d" && !graphViewport) return;
  const pt = graphPointer(event);
  // Check draggable parameterized points (a, b) first in 2D single-finger mode
  if (graphMode !== "3d" && graphPointers.size === 0 && graphDraggablePoints.length) {
    const hitLimit = event.pointerType === "touch" ? 22 : 14;
    const hit = graphDraggablePoints.find(dp => Math.hypot(dp.sx - pt[0], dp.sy - pt[1]) <= hitLimit);
    if (hit) {
      graphPointDrag = { pointerId: event.pointerId, hit };
      graphCanvas.setPointerCapture?.(event.pointerId);
      return;
    }
  }
  // Shift-drag or alt-drag on a curve enables smooth curve drag-trace
  if (graphMode !== "3d" && graphPointers.size === 0 && event.shiftKey && closestGraphPoint(pt[0], pt[1])) {
    graphCurveTraceDrag = true;
    graphCursor = pt;
    renderGraphCursor();
    graphCanvas.setPointerCapture?.(event.pointerId);
    return;
  }
  graphPointers.set(event.pointerId,pt);
  if (graphMode === "3d") {
    stopGraph3DAutoRotate();
    graphDrag = {...graphGesture(), view3d: {...graphView3D}, moved: graphPointers.size > 1};
  } else {
    graphDrag = {...graphGesture(),view:{...graphView},moved:graphPointers.size>1};
  }
  graphCanvas.setPointerCapture?.(event.pointerId);
});
graphCanvas.addEventListener("pointermove",event=>{
  const point = graphPointer(event);
  if (graphPointDrag && graphPointDrag.pointerId === event.pointerId && graphViewport) {
    const [wx, wy] = graphViewport.toWorld(point[0], point[1]);
    if (graphPointDrag.hit.xParam) syncSliderValueFromDrag(graphPointDrag.hit.xParam, wx);
    if (graphPointDrag.hit.yParam) syncSliderValueFromDrag(graphPointDrag.hit.yParam, wy);
    graphLandmarkSelection = null;
    renderGraphIssues();
    renderGraphTable();
    clearTimeout(graphSaveTimer);
    graphSaveTimer = setTimeout(persistGraph, 200);
    scheduleGraphDraw();
    return;
  }
  if (graphCurveTraceDrag && graphMode !== "3d") {
    graphCursor = point;
    renderGraphCursor();
    return;
  }
  if (graphPointers.has(event.pointerId)) {
    graphPointers.set(event.pointerId,point);
    const {center,distance} = graphGesture();
    const shift = Math.hypot(center[0]-graphDrag.center[0],center[1]-graphDrag.center[1]);
    if (graphDrag.moved || shift>4) {
      graphDrag.moved = true;
      if (graphMode === "3d") {
        if (typeof graph3DHoverPoint !== "undefined") graph3DHoverPoint = null;
        const dx = center[0] - graphDrag.center[0];
        const dy = center[1] - graphDrag.center[1];
        graphView3D.yaw = graphDrag.view3d.yaw - dx * 0.0085;
        graphView3D.pitch = Math.max(-1.42, Math.min(1.42, graphDrag.view3d.pitch + dy * 0.0085));
        if (graphDrag.distance && distance) {
          graphView3D.zoom = Math.max(0.35, Math.min(4, graphDrag.view3d.zoom * (distance / graphDrag.distance)));
        }
        graphMoving = true;
        clearTimeout(graphRefineTimer);
        graphRefineTimer = setTimeout(() => { graphMoving = false; scheduleGraphDraw(); }, 110);
        clearTimeout(graphSaveTimer);
        graphSaveTimer = setTimeout(persistGraph, 200);
        scheduleGraphDraw();
      } else {
        const factor = graphDrag.distance && distance ? graphDrag.distance/distance : 1;
        transformGraphView(graphDrag.view,factor,graphDrag.center,center);
      }
    }
  }
  graphCursor = point;
  if (!graphDrag && graphMode === "3d" && typeof pickGraph3DPoint === "function" && graphElement("graph-trace").checked) {
    const picked = pickGraph3DPoint(point[0], point[1]);
    const changed = (picked?.x !== graph3DHoverPoint?.x || picked?.y !== graph3DHoverPoint?.y || picked?.z !== graph3DHoverPoint?.z);
    if (changed) {
      graph3DHoverPoint = picked;
      scheduleGraphDraw();
    }
  } else if (!graphDrag && graphMode !== "3d") {
    renderGraphCursor();
  }
});
for (const event of ["pointerup","pointercancel","lostpointercapture"]) graphCanvas.addEventListener(event,e=>{
  if (graphPointDrag && graphPointDrag.pointerId === e.pointerId) {
    graphPointDrag = null;
    persistGraph();
    return;
  }
  if (graphCurveTraceDrag) {
    graphCurveTraceDrag = false;
    return;
  }
  if (!graphPointers.has(e.pointerId)) return;
  graphPointers.delete(e.pointerId);
  if (graphMode !== "3d" && event==="pointerup" && !graphDrag.moved && !graphMoving) {
    const pointer = graphPointer(e);
    let nearest = -1;
    let limit = e.pointerType === "touch" ? 19 : 12;
    graphLandmarks.forEach(({screen}, index) => {
      const distance = Math.hypot(screen[0]-pointer[0],screen[1]-pointer[1]);
      if (distance < limit) { nearest = index; limit = distance; }
    });
    selectGraphLandmark(nearest);
  }
  graphDrag = graphPointers.size
    ? (graphMode === "3d" ? {...graphGesture(), view3d: {...graphView3D}, moved: true} : {...graphGesture(),view:{...graphView},moved:true})
    : null;
});
graphCanvas.addEventListener("pointerleave",()=>{
  graphCursor=null;
  if (graphMode === "3d" && typeof graph3DHoverPoint !== "undefined" && graph3DHoverPoint) {
    graph3DHoverPoint = null;
    scheduleGraphDraw();
  } else if (graphMode !== "3d") {
    renderGraphCursor();
  }
});
graphCanvas.addEventListener("keydown",event=>{
  if (graphMode === "3d") {
    if (event.key === "+") graphView3D.zoom = Math.min(4, graphView3D.zoom * 1.18);
    else if (event.key === "-") graphView3D.zoom = Math.max(0.35, graphView3D.zoom / 1.18);
    else if (event.key === "Home") Object.assign(graphView3D, graph3DViewDefaults);
    else if (event.key === "ArrowLeft") graphView3D.yaw -= 0.14;
    else if (event.key === "ArrowRight") graphView3D.yaw += 0.14;
    else if (event.key === "ArrowUp") graphView3D.pitch = Math.min(1.42, graphView3D.pitch + 0.12);
    else if (event.key === "ArrowDown") graphView3D.pitch = Math.max(-1.42, graphView3D.pitch - 0.12);
    else return;
    event.preventDefault();
    persistGraph();
    scheduleGraphDraw();
    return;
  }
  const horizontal = (graphView.xSpan || graphView.span)/12, vertical = (graphView.ySpan || graphView.span)/12;
  if (event.key === "+") zoomGraph(0.8);
  else if (event.key === "-") zoomGraph(1.25);
  else if (event.key === "Home") changeGraphView(graphViewDefaults);
  else if (event.key === "ArrowLeft") changeGraphView({...graphView,x:graphView.x-horizontal});
  else if (event.key === "ArrowRight") changeGraphView({...graphView,x:graphView.x+horizontal});
  else if (event.key === "ArrowUp") changeGraphView({...graphView,y:graphView.y+vertical});
  else if (event.key === "ArrowDown") changeGraphView({...graphView,y:graphView.y-vertical});
  else return;
  event.preventDefault();
});

function addGraphRow() {
  if (graphRows.length>=16) return;
  const row = makeGraphRow();
  graphRows.push(row);
  renderGraphRows(row.id);
  compileGraph();
}
graphElement("graph-add").addEventListener("click",addGraphRow);
graphElement("graph-rows").addEventListener("focusin",event=>{
  if (event.target.matches(".graph-formula")) selectGraphRow(Number(event.target.closest("[data-graph-row]").dataset.graphRow));
});
graphElement("graph-rows").addEventListener("input",event=>{
  if (event.isComposing) return;
  const rowEl = event.target.closest("[data-graph-row]");
  if (!rowEl) return;
  const row = graphRows.find(r=>r.id===Number(rowEl.dataset.graphRow));
  if (!row) return;
  if (event.target.matches(".graph-formula")) {
    row.text = event.target.value;
    compileGraph();
    return;
  }
  if (event.target.dataset.styleColorInput) {
    row.style = { ...(row.style || {}), color: event.target.value };
    updateGraphSwatches();
    persistGraph();
    scheduleGraphDraw();
  } else if (event.target.dataset.styleWidth) {
    row.style = { ...(row.style || {}), lineWidth: Number(event.target.value) };
    persistGraph();
    scheduleGraphDraw();
  } else if (event.target.dataset.styleOpacity) {
    row.style = { ...(row.style || {}), opacity: Number(event.target.value) };
    persistGraph();
    scheduleGraphDraw();
  }
});
graphElement("graph-rows").addEventListener("keydown",event=>{
  if (event.key==="Enter" && event.target.matches(".graph-formula") && !event.isComposing) {
    event.preventDefault();
    addGraphRow();
  }
});
graphElement("graph-rows").addEventListener("click",event=>{
  const jumpBtn = event.target.closest("[data-graph-jump-row]");
  if (jumpBtn) {
    const id = Number(jumpBtn.dataset.graphJumpRow);
    const col = Number(jumpBtn.dataset.graphJumpCol);
    const input = document.querySelector(`[data-graph-row="${id}"] .graph-formula`);
    if (input && Number.isInteger(col) && col >= 1) {
      const idx = Math.max(0, Math.min(input.value.length, col - 1));
      input.focus({preventScroll:true});
      input.setSelectionRange(idx, Math.min(input.value.length, idx + 1));
    }
    return;
  }
  const colorBtn = event.target.closest("[data-style-color]");
  if (colorBtn) {
    const id = Number(colorBtn.closest("[data-graph-row]").dataset.graphRow);
    const row = graphRows.find(r => r.id === id);
    if (row) {
      row.style = { ...(row.style || {}), color: colorBtn.dataset.styleColor };
      renderGraphRows();
      updateGraphRowPreviews();
      updateGraphSwatches();
      persistGraph();
      scheduleGraphDraw();
    }
    return;
  }
  const lineBtn = event.target.closest("[data-style-line]");
  if (lineBtn) {
    const id = Number(lineBtn.closest("[data-graph-row]").dataset.graphRow);
    const row = graphRows.find(r => r.id === id);
    if (row) {
      row.style = { ...(row.style || {}), lineStyle: lineBtn.dataset.styleLine };
      renderGraphRows();
      updateGraphRowPreviews();
      updateGraphSwatches();
      persistGraph();
      scheduleGraphDraw();
    }
    return;
  }
  const action = event.target.closest("[data-graph-action]");
  if (!action) return;
  const id = Number(action.closest("[data-graph-row]").dataset.graphRow);
  const row = graphRows.find(row=>row.id===id);
  if (action.dataset.graphAction==="toggle") {
    row.visible = !row.visible;
    action.setAttribute("aria-pressed",String(row.visible));
    compileGraph();
  } else if (action.dataset.graphAction==="style") {
    graphStylePopoverRowId = graphStylePopoverRowId === id ? null : id;
    renderGraphRows();
    updateGraphRowPreviews();
    updateGraphSwatches();
  } else {
    if (graphStylePopoverRowId === id) graphStylePopoverRowId = null;
    graphRows = graphRows.filter(row=>row.id!==id);
    if (!graphRows.length) graphRows.push(makeGraphRow());
    renderGraphRows(graphRows[0].id);
    compileGraph();
  }
});
graphElement("graph-keyboard")?.addEventListener("toggle", () => {
  if (!mathInput.isMobileKeypadMode(document)) {
    storage.set("caveqis-graph-keypad-collapsed", !graphElement("graph-keyboard").open);
  }
});
graphElement("graph-key-category").addEventListener("change",event=>{
  graphKeyboardGroup = event.target.value;
  renderGraphKeys();
});
graphElement("graph-keyboard").addEventListener("mousedown",event=>{
  if (event.target.closest("[data-graph-key],[data-graph-edit]")) event.preventDefault();
});
graphElement("graph-keyboard").addEventListener("click",graphKeyboardClick);
graphElement("graph-keyboard").addEventListener("caveqis-clear-input",()=>{
  const input = document.querySelector(`[data-graph-row="${graphActiveRow}"] input`);
  if (!input) return;
  mathInput.deactivateSystemKeyboard(input, "graph");
  input.value = "";
  input.setSelectionRange(0, 0);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
graphElement("graph-examples").addEventListener("click",()=>{
  const groups = graphElement("graph-example-groups");
  const allGroups = typeof graphExamples3D !== "undefined"
    ? { ...graphExampleGroups, surface3d: ["3D surfaces & curves", "三维曲面与曲线"] }
    : graphExampleGroups;
  if (graphMode === "3d") graphGalleryGroup = "surface3d";
  else if (graphGalleryGroup === "surface3d") graphGalleryGroup = "all";
  groups.replaceChildren(...Object.entries(allGroups).map(([id,name])=>{
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.graphExampleGroup = id;
    button.textContent = bilingual(...name);
    return button;
  }));
  graphElement("graph-library").showModal();
  renderGraphExamples();
});
graphElement("graph-close-library").addEventListener("click",()=>graphElement("graph-library").close());
graphElement("graph-example-groups").addEventListener("click",event=>{
  const button = event.target.closest("[data-graph-example-group]");
  if (!button) return;
  graphGalleryGroup = button.dataset.graphExampleGroup;
  renderGraphExamples();
});
graphElement("graph-example-grid").addEventListener("click",event=>{
  const card = event.target.closest("[data-graph-example]");
  if (card) loadGraphExample(allGraphExamplesList().find(example=>example.id===card.dataset.graphExample));
});
graphElement("graph-restore").addEventListener("click",()=>{
  if (!graphBeforeLoad) return;
  applyGraphState(graphBeforeLoad,false);
  graphBeforeLoad = undefined;
  graphElement("graph-examples").focus({preventScroll:true});
});
function updateSliderSpeedControls(wrap, name) {
  if (!wrap) return;
  const meta = getSliderMeta(name);
  const idx = Math.max(0, GRAPH_SLIDER_SPEEDS.indexOf(meta.speed));
  const readout = wrap.querySelector(`[data-slider-speed="${CSS.escape ? CSS.escape(name) : name}"]`);
  if (readout) {
    readout.textContent = `${meta.speed}×`;
    const speedLabel = `${tr("播放速度")} ${meta.speed}×`;
    readout.title = speedLabel;
    readout.setAttribute("aria-label", speedLabel);
  }
  const decBtn = wrap.querySelector('[data-slider-speed-step="-1"]');
  const incBtn = wrap.querySelector('[data-slider-speed-step="1"]');
  if (decBtn) decBtn.disabled = idx <= 0;
  if (incBtn) incBtn.disabled = idx >= GRAPH_SLIDER_SPEEDS.length - 1;
}

graphElement("graph-sliders").addEventListener("click",event=>{
  const playBtn = event.target.closest("[data-slider-play]");
  if (playBtn) { toggleGraphSliderAnimation(playBtn.dataset.sliderPlay); return; }
  const stepBtn = event.target.closest("[data-slider-speed-step]");
  if (stepBtn) {
    const name = stepBtn.dataset.sliderName;
    const delta = Number(stepBtn.dataset.sliderSpeedStep);
    const meta = getSliderMeta(name);
    const idx = Math.max(0, GRAPH_SLIDER_SPEEDS.indexOf(meta.speed));
    const nextIdx = Math.max(0, Math.min(GRAPH_SLIDER_SPEEDS.length - 1, idx + delta));
    meta.speed = GRAPH_SLIDER_SPEEDS[nextIdx];
    updateSliderSpeedControls(stepBtn.closest("[data-parameter]"), name);
    return;
  }
  const speedBtn = event.target.closest("[data-slider-speed]");
  if (speedBtn) {
    const name = speedBtn.dataset.sliderSpeed;
    const meta = getSliderMeta(name);
    meta.speed = 1;
    updateSliderSpeedControls(speedBtn.closest("[data-parameter]"), name);
    return;
  }
  const modeBtn = event.target.closest("[data-slider-mode]");
  if (modeBtn) {
    const name = modeBtn.dataset.sliderMode;
    const meta = getSliderMeta(name);
    meta.mode = meta.mode === "loop" ? "bounce" : "loop";
    modeBtn.textContent = meta.mode === "loop" ? "↻" : "⇄";
    const modeLabel = tr(meta.mode === "loop" ? "单向循环" : "往返播放");
    modeBtn.title = modeLabel;
    modeBtn.setAttribute("aria-label", modeLabel);
    return;
  }
  const cfgBtn = event.target.closest("[data-slider-config]");
  if (cfgBtn) {
    const name = cfgBtn.dataset.sliderConfig;
    const meta = getSliderMeta(name);
    meta.open = !meta.open;
    const wrap = cfgBtn.closest("[data-parameter]");
    const panel = wrap?.querySelector(`[data-slider-bounds]`);
    if (panel) panel.hidden = !meta.open;
    cfgBtn.classList.toggle("active", meta.open);
    cfgBtn.setAttribute("aria-expanded", String(meta.open));
  }
});
graphElement("graph-sliders").addEventListener("input",event=>{
  const row = event.target.closest("[data-parameter]");
  if (!row || event.target.value==="") return;
  const name = row.dataset.parameter;
  const boundKey = event.target.dataset.bound;
  if (boundKey) {
    const rawBound = Number(event.target.value);
    if (!Number.isFinite(rawBound) || Math.abs(rawBound) > 1e6) return;
    const meta = getSliderMeta(name);
    const slider = row.querySelector('input[type="range"]');
    if (boundKey === "min" && rawBound < meta.max) { meta.min = rawBound; slider.min = String(rawBound); }
    else if (boundKey === "max" && rawBound > meta.min) { meta.max = rawBound; slider.max = String(rawBound); }
    else if (boundKey === "step" && rawBound > 0) { meta.step = rawBound; slider.step = String(rawBound); }
    return;
  }
  const raw = Number(event.target.value);
  if (!Number.isFinite(raw) || Math.abs(raw)>1e6) return;
  stopGraphSliderAnimation(name, false);
  const slider = row.querySelector('input[type="range"]');
  const value = event.target===slider ? roundSliderValue(raw, Number(slider.step)) : raw;
  graphSliderValues[name] = value;
  const meta = getSliderMeta(name);
  if (event.target===slider) row.querySelector(".graph-slider-val").value = graphDisplayNumber(value);
  else if (value<Number(slider.min) || value>Number(slider.max)) {
    const range=Math.ceil(Math.abs(value));
    meta.min=-range; meta.max=range; meta.step=graphSliderStep(range);
    slider.min=-range; slider.max=range; slider.step=meta.step;
  }
  slider.value = value;
  graphLandmarkSelection = null;
  renderGraphIssues();
  persistGraph();
  renderGraphTable();
  scheduleGraphDraw();
});
document.addEventListener("visibilitychange",()=>{
  if (document.hidden) stopAllGraphSliderAnimations(true);
});
graphElement("graph-sliders").addEventListener("change",event=>{
  if (event.target.classList.contains("graph-slider-val")) event.target.value=graphSliderValues[event.target.closest("[data-parameter]").dataset.parameter];
});
function runGraphTableRegression(degree) {
  const minPts = degree === 2 ? 3 : 2;
  const maxCols = graphTableValues.reduce((m, r) => Math.max(m, r.length), 0);
  let pts = [];
  for (let col = 1; col < maxCols; col++) {
    const candidate = graphTableValues
      .map(r => [r[0], r[col]])
      .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
    if (candidate.length >= minPts) { pts = candidate; break; }
  }
  if (pts.length < minPts) {
    toast(degree === 2 ? "二次拟合至少需要 3 个有效数据点。" : "线性拟合至少需要 2 个有效数据点。");
    return;
  }
  const n = pts.length;
  const yMean = pts.reduce((acc, [, y]) => acc + y, 0) / n;
  const fmt = v => {
    const clean = Math.abs(v) < 1e-10 ? 0 : Number(v.toPrecision(6));
    return String(clean);
  };
  let expr = "", predict = () => 0;
  if (degree === 1) {
    const sx = pts.reduce((a, [x]) => a + x, 0);
    const sy = pts.reduce((a, [, y]) => a + y, 0);
    const sxx = pts.reduce((a, [x]) => a + x * x, 0);
    const sxy = pts.reduce((a, [x, y]) => a + x * y, 0);
    const denom = n * sxx - sx * sx;
    if (Math.abs(denom) < 1e-12) { toast("所有横坐标相同，无法拟合 y 关于 x 的直线。"); return; }
    const m = (n * sxy - sx * sy) / denom;
    const b = (sy - m * sx) / n;
    predict = x => m * x + b;
    expr = `y = ${fmt(m)}*x ${b >= 0 ? "+ " + fmt(b) : "- " + fmt(Math.abs(b))}`;
  } else {
    // 3x3 normal equations for y = a*x^2 + b*x + c
    let s0 = n, s1 = 0, s2 = 0, s3 = 0, s4 = 0, t0 = 0, t1 = 0, t2 = 0;
    for (const [x, y] of pts) {
      const x2 = x * x;
      s1 += x; s2 += x2; s3 += x2 * x; s4 += x2 * x2;
      t0 += y; t1 += x * y; t2 += x2 * y;
    }
    const M = [[s4, s3, s2, t2], [s3, s2, s1, t1], [s2, s1, s0, t0]];
    for (let col = 0; col < 3; col++) {
      let piv = col;
      for (let r = col + 1; r < 3; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      if (Math.abs(M[piv][col]) < 1e-12) { toast("数据点共线或横坐标不足，无法完成二次拟合。"); return; }
      [M[col], M[piv]] = [M[piv], M[col]];
      const div = M[col][col];
      for (let j = col; j < 4; j++) M[col][j] /= div;
      for (let r = 0; r < 3; r++) {
        if (r === col) continue;
        const f = M[r][col];
        for (let j = col; j < 4; j++) M[r][j] -= f * M[col][j];
      }
    }
    const [a, b, c] = [M[0][3], M[1][3], M[2][3]];
    predict = x => a * x * x + b * x + c;
    expr = `y = ${fmt(a)}*x^2 ${b >= 0 ? "+ " + fmt(b) : "- " + fmt(Math.abs(b))}*x ${c >= 0 ? "+ " + fmt(c) : "- " + fmt(Math.abs(c))}`;
  }
  const ssTot = pts.reduce((acc, [, y]) => acc + (y - yMean) ** 2, 0);
  const ssRes = pts.reduce((acc, [x, y]) => acc + (y - predict(x)) ** 2, 0);
  const r2 = ssTot < 1e-14 ? 1 : Math.max(0, 1 - ssRes / ssTot);
  if (graphRows.length >= 16) {
    toast("请在图表中留出足够的表达式位置，再发送结果。");
    return;
  }
  const row = makeGraphRow(expr, true, { lineStyle: "dashed" });
  graphRows.push(row);
  graphTablePlotPoints = true;
  const plotCb = graphElement("graph-table-plot");
  if (plotCb) plotCb.checked = true;
  renderGraphRows(row.id);
  compileGraph();
  toast(`${tr(degree === 2 ? "二次拟合" : "线性拟合")}: R² = ${r2.toFixed(4)}`);
}

graphElement("graph-table-plot")?.addEventListener("change", event => {
  graphTablePlotPoints = event.target.checked;
  scheduleGraphDraw();
});
graphElement("graph-table-connect")?.addEventListener("change", event => {
  graphTableConnectPoints = event.target.checked;
  if (graphTableConnectPoints && !graphTablePlotPoints) {
    graphTablePlotPoints = true;
    const plotCb = graphElement("graph-table-plot");
    if (plotCb) plotCb.checked = true;
  }
  scheduleGraphDraw();
});
graphElement("graph-table-fit-linear")?.addEventListener("click", () => runGraphTableRegression(1));
graphElement("graph-table-fit-quad")?.addEventListener("click", () => runGraphTableRegression(2));

graphElement("graph-table-body")?.addEventListener("input", event => {
  const input = event.target.closest(".graph-table-input");
  if (!input) return;
  const rIdx = Number(input.dataset.tableRow);
  const col = input.dataset.tableCol;
  if (!graphTableEntries[rIdx]) return;
  graphTableEntries[rIdx][col] = input.value;
  renderGraphTable(true);
  if (graphTablePlotPoints) scheduleGraphDraw();
});
graphElement("graph-table-body")?.addEventListener("keydown", event => {
  if (event.key !== "Enter") return;
  const input = event.target.closest(".graph-table-input");
  if (!input) return;
  event.preventDefault();
  const rIdx = Number(input.dataset.tableRow);
  if (rIdx === graphTableEntries.length - 1) {
    if (graphTableEntries.length < 200) {
      graphTableEntries.push({ x: "", y: "0" });
      renderGraphTable(false);
    }
  }
  const nextInput = graphElement("graph-table-body")?.querySelector(`input[data-table-row="${rIdx + 1}"][data-table-col="x"]`);
  nextInput?.focus({ preventScroll: true });
});
graphElement("graph-table-body")?.addEventListener("click", event => {
  const del = event.target.closest("[data-table-delete]");
  if (!del) return;
  const rIdx = Number(del.dataset.tableDelete);
  if (rIdx >= 0 && rIdx < graphTableEntries.length) {
    graphTableEntries.splice(rIdx, 1);
    if (!graphTableEntries.length) graphTableEntries.push({ x: "", y: "0" });
    renderGraphTable(false);
  }
});
graphElement("graph-table-add")?.addEventListener("click", () => {
  if (graphTableEntries.length >= 200) return;
  graphTableEntries.push({ x: "", y: "0" });
  renderGraphTable(false);
  const lastIdx = graphTableEntries.length - 1;
  graphElement("graph-table-body")?.querySelector(`input[data-table-row="${lastIdx}"][data-table-col="x"]`)?.focus({ preventScroll: true });
});
graphElement("graph-table-clear")?.addEventListener("click", () => {
  graphTableEntries = [{ x: "", y: "0" }];
  renderGraphTable(false);
});
graphElement("graph-table-fill")?.addEventListener("click", () => {
  const startRaw = graphElement("graph-table-start")?.value;
  const stepRaw = graphElement("graph-table-step")?.value;
  const countRaw = graphElement("graph-table-count")?.value ?? "7";
  const start = Number(startRaw), step = Number(stepRaw), count = Number(countRaw);
  const valid = startRaw !== "" && stepRaw !== "" && Number.isFinite(start) && Number.isFinite(step) && step > 0 && Number.isInteger(count) && count >= 1 && count <= 100;
  const errEl = graphElement("graph-table-error");
  if (!valid) {
    if (errEl) errEl.textContent = tr("请填写起点、正步长和 1～100 的行数。");
    return;
  }
  if (errEl) errEl.textContent = "";
  graphTableEntries = Array.from({ length: count }, (_, i) => ({
    x: graphDisplayNumber(start + i * step, 10),
    y: "0",
  }));
  renderGraphTable(false);
});
graphElement("graph-mode-2d")?.addEventListener("click", () => setGraphMode("2d"));
graphElement("graph-mode-3d")?.addEventListener("click", () => setGraphMode("3d"));
graphElement("graph-3d-wireframe")?.addEventListener("click", () => {
  graphView3D.wireframe = graphView3D.wireframe === false;
  syncGraphModeUI();
  persistGraph();
  scheduleGraphDraw();
});
graphElement("graph-3d-extrude")?.addEventListener("click", () => {
  graphView3D.extrude2d = !graphView3D.extrude2d;
  syncGraphModeUI();
  persistGraph();
  scheduleGraphDraw();
});
graphElement("graph-3d-autorotate")?.addEventListener("click", () => {
  if (graph3DAutoRotate) {
    stopGraph3DAutoRotate();
    return;
  }
  graph3DAutoRotate = true;
  const ar = graphElement("graph-3d-autorotate");
  if (ar) { ar.classList.add("active"); ar.setAttribute("aria-pressed", "true"); }
  graph3DAutoLast = 0;
  graph3DAutoFrame = requestAnimationFrame(stepGraph3DAutoRotate);
});
for (const id of ["graph-grid","graph-intersections","graph-trace"]) graphElement(id).addEventListener("change",()=>{
  persistGraph();
  scheduleGraphDraw();
});
graphElement("graph-zoom-in").addEventListener("click",()=>{
  if (graphMode === "3d") { graphView3D.zoom = Math.min(4, graphView3D.zoom * 1.2); persistGraph(); scheduleGraphDraw(); return; }
  zoomGraph(0.8);
});
graphElement("graph-zoom-out").addEventListener("click",()=>{
  if (graphMode === "3d") { graphView3D.zoom = Math.max(0.35, graphView3D.zoom / 1.2); persistGraph(); scheduleGraphDraw(); return; }
  zoomGraph(1.25);
});
graphElement("graph-reset").addEventListener("click",()=>{
  if (graphMode === "3d") {
    stopGraph3DAutoRotate();
    Object.assign(graphView3D, graph3DViewDefaults);
    syncGraphModeUI();
    persistGraph();
    scheduleGraphDraw();
    return;
  }
  changeGraphView(graphViewDefaults);
});
graphElement("graph-export").addEventListener("click",()=>{
  if (window.CaveqisPlatform) {
    graphCanvas.toBlob(blob => {
      if (blob) window.CaveqisPlatform.saveFile("caveqis-graph.png", blob);
    }, "image/png");
    return;
  }
  const link=document.createElement("a");
  link.href=graphCanvas.toDataURL("image/png");
  link.download="math-studio-graph.png";
  link.click();
});
graphElement("graph-apply-range").addEventListener("click",()=>{
  try {
    const read = (id,max=1e5) => {
      const expression = normalizeGraphExpression(graphElement(id).value);
      if (expression.length>40) throw graphError("");
      const number = parseGraphNumber(expression,new Map()).evaluate(Object.create(null));
      if (!Number.isFinite(number) || Math.abs(number)>max) throw graphError("");
      return number;
    };
    const tMin=read("graph-t-min"), tMax=read("graph-t-max"), thetaMin=read("graph-theta-min"), thetaMax=read("graph-theta-max");
    const xmin=read("graph-x-min",1e8), xmax=read("graph-x-max",1e8);
    const ymin=read("graph-y-min",1e8), ymax=read("graph-y-max",1e8);
    const xSpan=xmax-xmin, ySpan=ymax-ymin;
    if (tMin>=tMax || thetaMin>=thetaMax || [xSpan,ySpan].some(span=>span<1e-4 || span>1e7)) throw graphError("");
    Object.assign(graphSettings,{tMin,tMax,thetaMin,thetaMax});
    Object.assign(graphView,{x:(xmin+xmax)/2,y:(ymin+ymax)/2,xSpan,ySpan});
    graphElement("graph-range-error").textContent = "";
    persistGraph();
    scheduleGraphDraw();
  } catch {
    graphElement("graph-range-error").textContent=tr("请输入有效范围，且下限小于上限。");
  }
});
const refreshGraphLayout = ()=>{
  if (graphElement("graph-panel").hidden) return;
  if (!graphElement("graph-settings").open) renderGraphAxes();
  scheduleGraphDraw();
};
graphElement("graph-settings").addEventListener("toggle",()=>{
  if (graphElement("graph-settings").open) renderGraphAxes();
});
if (typeof ResizeObserver==="function") new ResizeObserver(refreshGraphLayout).observe(graphCanvas);
window.addEventListener("resize",refreshGraphLayout);

function graphDownload(filename,contents,type) {
  const blob = new Blob([contents],{type});
  if (window.CaveqisPlatform) {
    window.CaveqisPlatform.saveFile(filename, blob);
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function graphSavedDocuments() {
  const entries = storage.get("shuyan-graph-library-v1",[]);
  return Array.isArray(entries) ? entries.flatMap(entry=>{
    const state = graphStateFrom(entry?.state,true);
    return state && typeof entry.name==="string" ? [{name:entry.name,state}] : [];
  }).slice(0,graphSavedLimit) : [];
}

function showGraphSaveStatus(message) {
  graphElement("graph-save-status").textContent = message ? tr(message) : "";
}

function renderSavedGraphs() {
  const container = graphElement("graph-save-list");
  const entries = graphSavedDocuments();
  container.replaceChildren();
  if (!entries.length) {
    container.textContent = tr("尚无已保存的图表。");
    return;
  }
  for (const [index,{name}] of entries.entries()) {
    const row = document.createElement("div");
    const label = document.createElement("span");
    label.textContent = name;
    row.dataset.savedGraph = index;
    row.append(label);
    for (const [action,text] of [["open","打开"],["remove","删除"]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "graph-add";
      button.dataset.savedAction = action;
      button.textContent = tr(text);
      button.setAttribute("aria-label",`${tr(text)} ${name}`);
      row.append(button);
    }
    container.append(row);
  }
}

function saveGraphList(entries) {
  storage.set("shuyan-graph-library-v1",entries);
  return JSON.stringify(storage.get("shuyan-graph-library-v1",null))===JSON.stringify(entries);
}

graphElement("graph-open-saves").addEventListener("click",()=>{
  showGraphSaveStatus("");
  graphElement("graph-save-name").value = graphTitle;
  renderSavedGraphs();
  graphElement("graph-saves").showModal();
});
graphElement("graph-close-saves").addEventListener("click",()=>graphElement("graph-saves").close());
graphElement("graph-save-form").addEventListener("submit",event=>{
  event.preventDefault();
  const name = graphElement("graph-save-name").value.trim();
  const entries = graphSavedDocuments();
  if (!name) { showGraphSaveStatus("请输入图表名称。"); return; }
  const remaining = entries.filter(entry=>entry.name!==name);
  if (remaining.length>=graphSavedLimit) { showGraphSaveStatus("最多可保存 30 张图表。"); return; }
  const saved = saveGraphList([{name,state:{...graphSnapshot(),title:name}},...remaining]);
  if (saved) {
    graphTitle = name;
    persistGraph();
  }
  showGraphSaveStatus(saved ? "图表已保存。" : "浏览器存储不可用。可导出图表文件。");
  renderSavedGraphs();
});
graphElement("graph-save-list").addEventListener("click",event=>{
  const button = event.target.closest("[data-saved-action]");
  if (!button) return;
  const entries = graphSavedDocuments();
  const index = Number(button.closest("[data-saved-graph]").dataset.savedGraph);
  const entry = entries[index];
  if (button.dataset.savedAction==="open") {
    applyGraphState({...entry.state,title:entry.name});
    graphElement("graph-saves").close();
  } else {
    entries.splice(index,1);
    showGraphSaveStatus(saveGraphList(entries) ? "已删除保存的图表。" : "浏览器存储不可用。可导出图表文件。");
    renderSavedGraphs();
  }
});
graphElement("graph-export-state").addEventListener("click",()=>{
  const title = graphElement("graph-save-name").value.trim();
  graphDownload("math-studio-graph.json",JSON.stringify({format:"math-studio-graph",...graphSnapshot(),title},null,2),"application/json");
});
graphElement("graph-import-state").addEventListener("click",()=>graphElement("graph-import-file").click());
graphElement("graph-import-file").addEventListener("change",async event=>{
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    if (file.size>graphFileLimit) throw Error();
    const parsed = JSON.parse(await file.text());
    const state = parsed?.format==="math-studio-graph" && graphStateFrom(parsed,true);
    if (!state) throw Error();
    applyGraphState(state);
    graphElement("graph-saves").close();
  } catch {
    showGraphSaveStatus("无法读取此图表文件。请选择本工具箱导出的 JSON。");
  }
});
graphElement("graph-table-export").addEventListener("click",()=>{
  if (!graphTableValues.length) return;
  const header = (graphTableHeaders.length ? graphTableHeaders : ["x", "y"]).map(h => `"${String(h).replaceAll('"', '""')}"`).join(",");
  const csv = [header,...graphTableValues.map(row=>row.map(value=>Number.isFinite(value)?String(value):"").join(","))].join("\r\n");
  graphDownload("caveqis-values.csv",csv,"text/csv;charset=utf-8");
});

function graphResultRows(result) {
  if (!result?.ok || !Array.isArray(result.graph)) return [];
  return [...new Set(result.graph)].flatMap(text=>{
    if (typeof text!=="string" || text.length>graphTextLimit) return [];
    const row = {text,visible:true};
    const {results:[item]} = compileGraphRows([row]);
    return item.plot && !item.error && !["binding","data"].includes(item.plot.kind) ? [row] : [];
  }).slice(0,graphRowLimit);
}

function sendResultToGraph(result) {
  const added = graphResultRows(result);
  if (!added.length) return;
  navigate("graph");
  const original = graphSnapshot();
  const rows = original.rows.filter(row=>row.text.trim());
  if (rows.length+added.length>graphRowLimit) {
    toast("请在图表中留出足够的表达式位置，再发送结果。");
    return;
  }
  applyGraphState({...original,rows:[...rows,...added]});
  const first = graphRows[rows.length];
  selectGraphRow(first.id);
  mathInput.focusVirtualInput(document.querySelector(`[data-graph-row="${first.id}"] input`));
}
