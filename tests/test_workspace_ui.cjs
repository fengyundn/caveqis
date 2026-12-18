const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {JSDOM} = require("jsdom");
const root=path.resolve(__dirname,"..");

function workspace({history=[],hash="",graph,android=false,desktop=false,userAgent,calculate}={}) {
  const dom=new JSDOM(fs.readFileSync(path.join(root,"static/index.html"),"utf8"),{url:"http://127.0.0.1:8765/"+hash,runScripts:"outside-only",pretendToBeVisual:true});
  const {window}=dom, requests=[], windowOptions=[];
  if (desktop) window.CaveqisDesktop = {setWindowOptions:async (...options)=>windowOptions.push(options)};
  if (userAgent) Object.defineProperty(window.navigator,"userAgent",{value:userAgent});
  const systemTheme = new window.EventTarget();
  systemTheme.matches = false;
  window.matchMedia=query=>query==="(prefers-color-scheme: dark)" ? systemTheme : {matches:false};
  window.fetch=async(url,options)=>{
    let parsed;
    if (options) {
      parsed = JSON.parse(options.body);
      requests.push(parsed);
    }
    return {json:async()=>options ? (calculate ? calculate(parsed) : {ok:true,items:[{label:"result",text:"1",latex:"1"}],notes:[],...(graph ? {graph} : {})}) : {ok:true,timeout:12}};
  };
  window.localStorage.setItem("shuyan-history-v1",JSON.stringify(history));
  window.eval(fs.readFileSync(path.join(root,"static/math-input.js"),"utf8"));
  window.eval(fs.readFileSync(path.join(root,"static/formula-preview.js"),"utf8"));
  const programs = ["locale.js","examples.js","guide.js","units.js","utility-tools.js","graph-math.js","graph-canvas.js","graph-state.js","graph-library.js","graph-3d.js","graph-tool.js","geometry-tool.js","formula-builder.js","mobile-sheet.js"].map(script => fs.readFileSync(path.join(root,"static",script),"utf8"));
  if (android) {
    window.CaveqisNative = {isSystemDark:()=>systemTheme.matches};
    programs.push(fs.readFileSync(path.join(root,"android/app/src/main/web/android.js"),"utf8"));
  }
  programs.push(fs.readFileSync(path.join(root,"static/app.js"),"utf8"));
  window.eval(programs.join("\n"));
  const $=selector=>window.document.querySelector(selector);
  const change=value=>{const select=$("#operation");select.value=value;select.dispatchEvent(new window.Event("change",{bubbles:true}));};
  const chooseType=value=>{
    if (!$("#calculation-type")) $('[data-category="calculate"]').click();
    const select=$("#calculation-type"); select.value=value; select.dispatchEvent(new window.Event("change",{bubbles:true}));
  };
  const setLanguage=value=>{const select=$("#language-select");select.value=value;select.dispatchEvent(new window.Event("change",{bubbles:true}));};
  const setSystemDark=value=>{systemTheme.matches=value;systemTheme.dispatchEvent(new window.Event("change"));};
  return {window,$,requests,windowOptions,change,chooseType,setLanguage,setSystemDark,close:()=>window.close()};
}

test("native close behavior defaults to background and saves the quit choice",()=>{
  const desktop=workspace({hash:"#settings",desktop:true});
  const android=workspace({hash:"#settings",android:true});
  const browser=workspace({hash:"#settings"});
  try {
    assert.equal(browser.$("#close-behavior-row").hidden,false);
    assert.deepEqual(desktop.windowOptions,[["background","en"]]);
    assert.equal(android.window.CaveqisPlatform.handleBack(),"background");
    android.$("#sidebar").classList.add("open");
    assert.equal(android.window.CaveqisPlatform.handleBack(),"handled");
    for (const app of [desktop,android]) {
      assert.equal(app.$("#close-behavior-row").hidden,false);
      const select=app.$("#close-behavior");
      select.value="quit";
      select.dispatchEvent(new app.window.Event("change"));
      assert.equal(JSON.parse(app.window.localStorage.getItem("caveqis-close-behavior")),"quit");
    }
    assert.deepEqual(desktop.windowOptions.at(-1),["quit","en"]);
    assert.equal(android.window.CaveqisPlatform.handleBack(),"quit");
  } finally {desktop.close();android.close();browser.close();}
});

test("science has one math input and a shared operation selector",()=>{
  const app=workspace();
  try {
    assert.equal(app.$("#tool-fields").querySelectorAll("input,textarea").length,1);
    assert.ok(app.$("#expression"));
    assert.equal(app.$("#input-card-heading").hidden,true);
    assert.equal(app.$("#assumption-setting").hidden,true);
    assert.equal(app.$("#precision").value,"6");
    assert.deepEqual([...app.window.document.querySelectorAll(".nav-item[data-category]")].map(button => button.dataset.category),
      ["calculate","equations","date","converter","graph","geometry","settings"]);
    const guide = app.$("#help-sidebar");
    assert.equal(guide.previousElementSibling.dataset.category,"geometry");
    app.$("#help-dialog").showModal = () => { app.$("#help-dialog").open = true; };
    guide.click();
    assert.equal(app.$("#help-dialog").open,true);
    assert.equal(app.$(".top-actions [aria-haspopup='dialog']"),null);
    assert.ok(app.$("#calculation-type"));
    assert.equal(app.$('#operation option[value="equation_auto"]'),null);
    assert.ok(app.$('#operation option[value="factor"]'));
    assert.equal(app.$('#operation option[value="equation_ode"]'),null);
    assert.equal(app.$('#operation option[value="equation_integral"]'),null);
  } finally {app.close();}
});

test("Android uses full-screen canvas behind a collapsible bottom drawer, docked keypad, and follows native theme",()=>{
  const app = workspace({hash:"#graph",android:true});
  try {
    const chart = app.$(".graph-chart-card");
    const editor = app.$(".graph-editor");
    assert.equal(chart.parentElement, app.$("#graph-panel"));
    assert.ok(editor.classList.contains("mobile-bottom-sheet"));
    assert.ok(app.window.document.body.classList.contains("mobile-canvas-page"));
    assert.equal(app.$("#graph-keyboard").parentElement, editor);
    assert.equal(app.$("#graph-keyboard").open, false);
    assert.equal(app.$("#graph-table").parentElement, editor.querySelector(".mobile-sheet-body"));
    assert.equal(app.$("#android-keypad"),null);
    // Keypad toggle button opens/closes the docked keypad and Android back button closes it first
    app.$("#mobile-graph-keypad-toggle").click();
    assert.equal(app.$("#graph-keyboard").open, true);
    assert.equal(app.window.CaveqisPlatform.handleBack(), "handled");
    assert.equal(app.$("#graph-keyboard").open, false);
    // Collapse button collapses the bottom sheet to reveal the full-screen canvas
    app.$("#mobile-graph-sheet-toggle").click();
    assert.ok(editor.classList.contains("is-collapsed"));
    app.$("#mobile-graph-sheet-toggle").click();
    assert.ok(editor.classList.contains("is-half"));
    // Geometry page mounts the horizontal quick tool strip and collapsed bottom sheet
    app.$('[data-category="geometry"]').click();
    assert.ok(app.window.document.body.classList.contains("mobile-canvas-page"));
    assert.ok(app.$("#mobile-geo-quickbar"));
    assert.equal(app.$("#mobile-geo-quickbar").children.length, 24);
    assert.ok(app.$(".geo-side-card").classList.contains("is-collapsed"));
    // Sidebar backdrop appears when sidebar opens and dismisses sidebar cleanly
    assert.equal(app.$("#mobile-sidebar-backdrop").hidden, true);
    app.$("#mobile-menu").click();
    assert.equal(app.$("#sidebar").classList.contains("open"), true);
    // Returning to a non-canvas page exits mobile-canvas-page
    app.$('[data-category="calculate"]').click();
    assert.equal(app.window.document.body.classList.contains("mobile-canvas-page"), false);
    app.setSystemDark(true);
    assert.ok(app.window.document.body.classList.contains("dark"));
    const theme = app.$("#theme-select");
    theme.value = "light";
    theme.dispatchEvent(new app.window.Event("change"));
    app.setSystemDark(true);
    assert.equal(app.window.document.body.classList.contains("dark"),false);
  } finally {app.close();}
});

test("mobile graphing keypad docks cleanly and inserts x and exp independently",()=>{
  const app = workspace({hash:"#graph",android:true});
  try {
    app.$("#mobile-graph-keypad-toggle").click();
    const input = app.$("#graph-rows .graph-formula");
    input.value = "";
    input.setSelectionRange(0, 0);
    const keyX = app.$('#graph-key-grid button[data-graph-key="x"]');
    const keyExp = app.$('#graph-key-grid button[data-graph-key="exp()"]');
    assert.ok(keyX && keyExp);
    keyX.getBoundingClientRect = () => ({left:100, right:148, top:500, bottom:538});
    keyX.dispatchEvent(new app.window.PointerEvent("pointerdown",{bubbles:true,button:0,pointerId:7,pointerType:"touch",isPrimary:true,clientX:120,clientY:518}));
    keyX.dispatchEvent(new app.window.PointerEvent("pointerup",{bubbles:true,button:0,pointerId:7,pointerType:"touch",isPrimary:true,clientX:120,clientY:518}));
    assert.equal(input.value, "x");
    keyExp.getBoundingClientRect = () => ({left:100, right:148, top:500, bottom:538});
    keyExp.dispatchEvent(new app.window.PointerEvent("pointerdown",{bubbles:true,button:0,pointerId:8,pointerType:"touch",isPrimary:true,clientX:120,clientY:518}));
    keyExp.dispatchEvent(new app.window.PointerEvent("pointerup",{bubbles:true,button:0,pointerId:8,pointerType:"touch",isPrimary:true,clientX:120,clientY:518}));
    assert.equal(input.value, "xexp()");
    // Opening the OS soft keyboard sets --mobile-kb-height, toggles mobile-kb-open,
    // and auto-closes the custom math keypad so two keyboards never stack.
    app.window.CaveqisMobileSheet.setKeyboardInset(300);
    assert.equal(app.window.document.documentElement.style.getPropertyValue("--mobile-kb-height"), "300px");
    assert.equal(app.window.document.body.classList.contains("mobile-kb-open"), true);
    assert.equal(app.$("#graph-keyboard").open, false);
    app.window.CaveqisMobileSheet.setKeyboardInset(0);
    assert.equal(app.window.document.documentElement.style.getPropertyValue("--mobile-kb-height"), "0px");
    assert.equal(app.window.document.body.classList.contains("mobile-kb-open"), false);
  } finally {app.close();}
});

test("Windows, Linux, and macOS all place parameter sliders below the graph inside the chart card",()=>{
  const linux=workspace({hash:"#graph",userAgent:"Mozilla/5.0 (X11; Linux x86_64) Electron/45.4.1"});
  const windows=workspace({hash:"#graph",userAgent:"Mozilla/5.0 (Windows NT 10.0) Electron/45.4.1"});
  try {
    assert.equal(linux.$("#graph-parameters").parentElement,linux.$(".graph-chart-card"));
    assert.equal(windows.$("#graph-parameters").parentElement,windows.$(".graph-chart-card"));
    assert.equal(windows.$(".graph-chart-card").parentElement,windows.$("#graph-panel"));
    assert.ok(windows.window.document.documentElement.classList.contains("win-app"));
  } finally {linux.close();windows.close();}
});

test("math keys preview while pressed and insert only on activation",()=>{
  const app=workspace();
  try {
    const key=app.$('[data-target="expression"][data-insert="sin()"]');
    key.dispatchEvent(new app.window.PointerEvent("pointerdown",{bubbles:true,button:0,pointerId:1,pointerType:"touch",isPrimary:true}));
    assert.equal(app.$(".math-key-preview").textContent,"sin");
    assert.equal(app.$(".math-key-preview").hidden,false);
    assert.equal(app.$("#expression").value,"");
    key.dispatchEvent(new app.window.PointerEvent("pointerup",{bubbles:true,pointerId:1,pointerType:"touch"}));
    assert.equal(app.$(".math-key-preview").hidden,true);
    assert.equal(app.$("#expression").value,"sin()");
  } finally {app.close();}
});

test("settings turn off the next startup animation while language stays in the top bar",()=>{
  const app=workspace();
  try {
    const startup=fs.readFileSync(path.join(root,"static/startup.js"),"utf8");
    let hideSplash;
    const originalTimer=app.window.setTimeout;
    app.window.setTimeout=(callback,delay)=>{
      assert.equal(delay,1350);
      hideSplash=callback;
    };
    app.window.eval(startup);
    app.window.setTimeout=originalTimer;
    assert.equal(app.$("#app-splash").hidden,false);
    hideSplash();
    app.$('[data-category="settings"]').click();
    assert.equal(app.$("#settings-panel").hidden,false);
    assert.ok(app.$(".topbar #language-select"));
    const toggle=app.$("#startup-animation");
    assert.equal(toggle.checked,true);
    toggle.click();
    app.window.eval(startup);
    assert.equal(app.$("#app-splash").hidden,true);
  } finally {app.close();}
});

test("a click on a graph crossing opens an anchored coordinate label",async()=>{
  const app=workspace({hash:"#graph"});
  try {
    const canvas=app.$("#graph-canvas"), overlay=app.$("#graph-cursor-layer");
    const ctx=Object.fromEntries("setTransform fillRect beginPath moveTo lineTo stroke fill fillText arc clearRect setLineDash save restore closePath".split(" ").map(name=>[name,()=>{}]));
    ctx.measureText=text=>({width:text.length*8});
    canvas.getContext=overlay.getContext=()=>ctx;
    Object.defineProperties(canvas,{clientWidth:{value:600},clientHeight:{value:400}});
    const inputs=[...app.window.document.querySelectorAll(".graph-formula")];
    ["y=x","y=-x"].forEach((value,index)=>{
      inputs[index].value=value;
      inputs[index].dispatchEvent(new app.window.Event("input",{bubbles:true}));
    });
    await new Promise(resolve=>app.window.requestAnimationFrame(resolve));
    for (const event of ["pointerdown","pointerup"]) {
      canvas.dispatchEvent(new app.window.PointerEvent(event,{pointerId:1,pointerType:"mouse",button:0,clientX:300,clientY:200}));
    }
    const label=app.$("#graph-point-label");
    assert.equal(label.hidden,false);
    assert.match(label.textContent,/Intersection/);
    assert.equal(label.lastElementChild.textContent,"(0, 0)");
  } finally {app.close();}
});

test("graphing loads example curves, updates its table with a slider and preserves expressions",()=>{
  const app=workspace({hash:"#graph"});
  try {
    const change=(selector,value,type="change")=>{
      const field=app.$(selector);
      field.value=value;
      field.dispatchEvent(new app.window.Event(type,{bubbles:true}));
    };
    assert.equal(app.$("#graph-panel").hidden,false);
    assert.equal(app.$("#page-title").textContent,"Graphing");
    assert.equal(app.$("#graph-table-body tr .graph-table-input").value,"-2");
    assert.equal(app.$("#graph-table-body tr .table-output-cell").textContent,"2");
    const library=app.$("#graph-library");
    library.showModal=()=>library.open=true;
    library.close=()=>library.open=false;
    app.$("#graph-examples").click();
    app.$('[data-graph-example-group="trigonometry"]').click();
    assert.equal(app.$('[data-graph-example="histogram"]'),null);
    app.$('[data-graph-example="sliders"]').click();
    assert.equal(library.open,false);
    assert.deepEqual([...app.window.document.querySelectorAll("[data-parameter]")].map(row=>row.dataset.parameter),["a","b","c"]);
    change("#graph-table-body tr .graph-table-input","1","input");
    const before=app.$("#graph-table-body tr .table-output-cell").textContent;
    change('[data-parameter="a"] input[type="number"]',"2","input");
    const after=app.$("#graph-table-body tr .table-output-cell").textContent;
    assert.ok(Math.abs(Number(after)-2*Number(before))<1e-6);
    app.$('.graph-visibility').click();
    assert.equal(app.$('.graph-visibility').getAttribute("aria-pressed"),"false");
    assert.equal(JSON.parse(app.window.localStorage.getItem("shuyan-graph-v1")).sliders.a,2);
    app.setLanguage("zh");
    assert.equal(app.$("#page-title").textContent,"图表");
    app.$('[data-category="converter"]').click();
    app.$('[data-category="graph"]').click();
    assert.equal(app.$(".graph-formula").value,"y = a*sin(b*x)");
    app.$("#graph-restore").click();
    assert.equal(app.$(".graph-formula").value,"y = x² - 2");
    assert.equal(app.requests.length,0);
  } finally {app.close();}
});

test("graph symbols edit the current expression selection without exposing digit keys",()=>{
  const app=workspace({hash:"#graph"});
  try {
    const inputs=[...app.window.document.querySelectorAll(".graph-formula")];
    for (const group of app.$("#graph-key-category").options) {
      app.$("#graph-key-category").value=group.value;
      app.$("#graph-key-category").dispatchEvent(new app.window.Event("change"));
      assert.ok([...app.$("#graph-key-grid").children].every(button=>!/^\d$/.test(button.textContent)));
    }
    const input=inputs[1];
    input.focus();
    input.setSelectionRange(4,9);
    app.$("#graph-key-category").value="trig";
    app.$("#graph-key-category").dispatchEvent(new app.window.Event("change"));
    [...app.$("#graph-key-grid").children].find(button=>button.textContent==="sin").click();
    assert.equal(input.value,"y = sin(x + 1)");
    assert.equal(inputs[0].value,"y = x² - 2");
    app.$('[data-graph-edit="left"]').click();
    app.$('[data-graph-edit="backspace"]').click();
    assert.equal(input.value,"y = sin(x + )");
    app.$('[data-graph-edit="enter"]').click();
    assert.equal(app.$(".graph-row.is-active input").value,"");
  } finally { app.close(); }
});

test("graphable results append to a graph and named saves restore independent axes",async()=>{
  const app=workspace({graph:["y = x**2 + 2"]});
  try {
    app.$("#expression").value = "x^2+2";
    app.$("#calculation-form").dispatchEvent(new app.window.Event("submit",{bubbles:true,cancelable:true}));
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(app.$("#send-result-graph").hidden,false);
    app.$("#send-result-graph").click();
    assert.equal(app.$("#graph-panel").hidden,false);
    assert.equal(app.$(".graph-row.is-active input").value,"y = x**2 + 2");
    for (const [axis,value] of [["x-min",-3],["x-max",9],["y-min",-1],["y-max",5]]) app.$("#graph-"+axis).value=value;
    app.$("#graph-apply-range").click();
    const saved = app.$("#graph-saves");
    saved.showModal=()=>saved.open=true;
    saved.close=()=>saved.open=false;
    app.$("#graph-open-saves").click();
    app.$("#graph-save-name").value="Saved plot";
    app.$("#graph-save-form").dispatchEvent(new app.window.Event("submit",{cancelable:true}));
    const [entry]=JSON.parse(app.window.localStorage.getItem("shuyan-graph-library-v1"));
    assert.equal(entry.name,"Saved plot");
    assert.equal(entry.state.title,"Saved plot");
    assert.equal(JSON.parse(app.window.localStorage.getItem("shuyan-graph-v1")).title,"Saved plot");
    assert.equal(entry.state.view.xSpan,12);
    assert.equal(entry.state.view.ySpan,6);
    app.$("#graph-close-saves").click();
    app.$("#graph-restore").click();
    assert.equal(app.window.document.querySelectorAll(".graph-formula").length,2);
    app.$("#graph-open-saves").click();
    app.$('[data-saved-action="open"]').click();
    assert.equal(app.$("#graph-x-max").value,"9");
    assert.equal(app.window.document.querySelectorAll(".graph-formula").length,3);
  } finally {app.close();}
});

test("visual formula templates insert valid text at the current selection",()=>{
  const app=workspace({hash:"#graph"});
  try {
    const dialog=app.$("#formula-builder");
    dialog.showModal=()=>dialog.open=true;
    dialog.close=()=>dialog.open=false;
    const input=app.$(".graph-formula");
    input.focus();
    input.setSelectionRange(4,6);
    app.$('[data-formula-builder="graph"]').click();
    assert.equal(app.$('[name="top"]').value,"x²");
    app.$('[name="bottom"]').value="2";
    app.$("#formula-builder-form").dispatchEvent(new app.window.Event("submit",{cancelable:true}));
    assert.equal(input.value,"y = ((x²)/(2)) - 2");
    assert.equal(input.getAttribute("aria-invalid"),"false");
  } finally {app.close();}
});

test("two touch pointers zoom about their midpoint and keep the viewport saveable",async()=>{
  const app=workspace({hash:"#graph"});
  try {
    const canvas=app.$("#graph-canvas"), overlay=app.$("#graph-cursor-layer");
    Object.defineProperties(canvas,{clientWidth:{value:600},clientHeight:{value:400}});
    const ctx=Object.fromEntries("setTransform fillRect beginPath moveTo lineTo stroke fill fillText arc clearRect setLineDash".split(" ").map(name=>[name,()=>{}]));
    ctx.measureText=text=>({width:text.length*8});
    canvas.getContext=overlay.getContext=()=>ctx;
    await new Promise(resolve=>app.window.requestAnimationFrame(resolve));
    const pointer=(name,id,x)=>{
      const event=new app.window.MouseEvent(name,{clientX:x,clientY:200,button:0});
      Object.defineProperties(event,{pointerType:{value:"touch"},pointerId:{value:id}});
      canvas.dispatchEvent(event);
    };
    pointer("pointerdown",1,250);
    pointer("pointerdown",2,350);
    pointer("pointermove",2,450);
    pointer("pointerup",2,450);
    pointer("pointerup",1,250);
    const saved=app.$("#graph-saves");
    saved.showModal=()=>saved.open=true;
    app.$("#graph-open-saves").click();
    app.$("#graph-save-name").value="Pinched view";
    app.$("#graph-save-form").dispatchEvent(new app.window.Event("submit",{cancelable:true}));
    const [entry]=JSON.parse(app.window.localStorage.getItem("shuyan-graph-library-v1"));
    assert.equal(entry.state.view.span,6.5);
    assert.ok(Math.abs(entry.state.view.x+0.8125)<1e-9);
    assert.equal(entry.state.view.y,0);
  } finally {app.close();}
});

test("converter changes units, swaps direction, and works without calling the math engine",()=>{
  const app=workspace({hash:"#converter"});
  try {
    const update = (selector,value,event="change") => {
      const control = app.$(selector);
      control.value = value;
      control.dispatchEvent(new app.window.Event(event,{bubbles:true}));
    };
    assert.equal(app.$("#math-workspace").hidden,true);
    assert.equal(app.$("#converter-panel").hidden,false);
    assert.equal(app.$("#converter-category").options.length,12);
    assert.equal(app.$('#converter-category option[value="currency"]'),null);
    update("#converter-category","data");
    update("#converter-from","GiB");
    update("#converter-to","MiB");
    update("#converter-value","２","input");
    assert.equal(app.$("#converter-result").textContent,"2,048");
    app.$("#converter-swap").click();
    assert.equal(app.$("#converter-from").value,"MiB");
    assert.equal(app.$("#converter-value").value,"2048");
    assert.equal(app.$("#converter-result").textContent,"2");
    update("#converter-category","temperature");
    update("#converter-from","°F");
    update("#converter-to","°C");
    update("#converter-value","−40","input");
    assert.equal(app.$("#converter-result").textContent,"-40");
    app.setLanguage("zh");
    assert.equal(app.$("#page-title").textContent,"转换器");
    assert.equal(app.$("#converter-value").value,"−40");
    assert.equal(app.requests.length,0);
    app.$('[data-category="calculate"]').click();
    assert.equal(app.$("#math-workspace").hidden,false);
    assert.equal(app.$("#converter-panel").hidden,true);
  } finally {app.close();}
});

test("date calculator handles leap days, calendar offsets, reversed dates and range limits",()=>{
  const app=workspace({hash:"#date"});
  try {
    const set = (id,value) => {
      const control=app.$("#"+id);
      control.value=value;
      control.dispatchEvent(new app.window.Event("change",{bubbles:true}));
    };
    assert.equal(app.$("#date-panel").hidden,false);
    set("date-from","2024-03-01");
    set("date-to","2024-02-28");
    assert.equal(app.$("#date-result").textContent,"2 days");
    set("date-from","2024-03-09");
    set("date-to","2024-03-11");
    assert.equal(app.$("#date-result").textContent,"2 days");
    set("date-mode","offset");
    set("date-start","2024-01-31");
    set("date-months","1");
    assert.equal(app.$("#date-detail").textContent,"2024-02-29");
    set("date-days","1");
    assert.equal(app.$("#date-detail").textContent,"2024-03-01");
    set("date-direction","subtract");
    set("date-start","2024-03-31");
    assert.equal(app.$("#date-detail").textContent,"2024-02-29");
    set("date-start","1601-01-01");
    assert.match(app.$("#date-error").textContent,/outside the supported range/);
    assert.equal(app.requests.length,0);
  } finally {app.close();}
});

test("every workspace uses a select and other workspace settings remain available",()=>{
  const app=workspace();
  try {
    for (const category of ["determinant","matrix","integral","derivative","analysis","series"]) {
      app.chooseType(category);
      assert.equal(app.$("#operation").tagName,"SELECT");
      assert.equal(app.$(".operation-tab"),null);
      assert.equal(app.$("#input-card-heading").hidden,false);
      assert.equal(app.$("#advanced-settings").hidden,false);
    }
    app.chooseType("derivative");
    app.change("partial");
    assert.equal(app.$("#variables").value,"x:1,y:1");
    app.change("hessian");
    assert.equal(app.$("#variables").value,"x,y");
  } finally {app.close();}
});

test("variable palettes contain only letters and the backspace symbol",()=>{
  const app=workspace();
  try {
    for (const category of ["integral","derivative","analysis"]) {
      app.chooseType(category);
      if (category==="derivative") app.change("partial");
      const labels=[...app.$('[data-for="variables"]').querySelectorAll("button")].map(button=>button.textContent);
      assert.ok(labels.every(label=>/^[A-Za-zαβθ⌫]+$/.test(label)),labels.join(","));
      assert.ok(!labels.includes("力")&&!labels.includes("温度"));
    }
    app.chooseType("matrix");
    assert.equal(app.$('#operation option[value="solve"]'),null);
  } finally {app.close();}
});

test("equation examples stay in their selected mode and submit the chosen unknown separately",async()=>{
  const app=workspace();
  try {
    app.$('[data-category="equations"]').click();
    app.change("equation_integral");
    app.$('[data-example="0"]').click();
    assert.equal(app.$("#operation").value,"equation_integral");
    assert.equal(app.$("#expression").value,"y(x)=1+integrate(y(t),t,0,x)");
    app.$("#variables").value="y(x)";
    app.$("#calculate-button").click();
    await new Promise(setImmediate);
    assert.equal(app.requests.length,1);
    assert.equal(app.requests[0].operation,"equation_integral");
    assert.equal(app.requests[0].category,"equations");
    assert.ok(!Object.hasOwn(app.requests[0],"substitutions"));
    assert.equal(app.requests[0].variables,"y(x)");
    assert.equal(app.$("#copy-result").hidden,false);
  } finally {app.close();}
});

test("matrix form discovers factors, keeps entered matrices, and submits the chosen unknown",async()=>{
  const app = workspace();
  try {
    assert.equal(app.window.document.documentElement.lang,"en");
    assert.equal(app.$("#precision").inputMode,"numeric");
    app.$('[data-category="equations"]').click();
    app.change("equation_matrix");
    const formula = app.$("#matrix-equation");
    const type = text => {
      formula.value = text;
      formula.dispatchEvent(new app.window.Event("input",{bubbles:true}));
    };
    type("ABC=D");
    const unknown = app.$("#matrix-equation-unknown");
    assert.deepEqual([...unknown.options].map(option => option.value),["","A","B","C","D"]);
    unknown.value = "B";
    unknown.dispatchEvent(new app.window.Event("change",{bubbles:true}));
    app.$("#matrix-equation-A").value = "1, 2\n0, 1";
    type("A×B×C=D");
    assert.equal(app.$("#matrix-equation-A").value,"1, 2\n0, 1");
    app.$('[data-example="0"]').click();
    assert.equal(app.$("#matrix-equation-unknown").value,"B");
    assert.equal(app.$("#matrix-equation-B"),null);
    assert.equal(app.$("#matrix-equation-D").value,"24, 10\n10, 4");
    app.$("#precision").value = "2";
    app.$("#calculate-button").click();
    await new Promise(setImmediate);
    const request = app.requests.at(-1);
    assert.equal(request.operation,"equation_matrix");
    assert.equal(request.decimalPlaces,"2");
    assert.deepEqual(JSON.parse(request.matrixEquation),{
      equation:"ABC=D",unknown:"B",matrices:{A:"1, 2\n0, 1",C:"2, 0\n1, 1",D:"24, 10\n10, 4"}
    });
  } finally {app.close();}
});

test("legacy AX=B history restores in the matrix equation form",()=>{
  const entry={category:"matrix",data:{operation:"solve",matrixA:"1,0\n0,1",matrixB:"2\n3",precision:"12"},
    result:{ok:true,items:[{label:"result",text:"2",latex:"2"}],notes:[]},time:1};
  const app=workspace({history:[entry]});
  try {
    app.$(".history-entry").click();
    assert.equal(app.$("#operation").value,"equation_matrix");
    assert.equal(app.$("#matrix-equation").value,"A*X=B");
    assert.equal(app.$("#matrix-equation-unknown").value,"X");
    assert.equal(app.$("#matrix-equation-B").value,"2\n3");
    assert.equal(app.$("#precision").value,"6");
  } finally {app.close();}
});

test("calculus buttons wrap the chosen expression and retain cursor behavior",()=>{
  const app=workspace();
  try {
    app.$('[data-category="equations"]').click();
    app.change("equation_auto");
    app.$("#expression").value="x^3";
    app.$("#expression").setSelectionRange(0,3);
    app.$('[data-for="expression"] details').open=true;
    app.$('[data-for="expression"] [data-insert="diff(,x)"]').click();
    assert.equal(app.$("#expression").value,"diff(x^3,x)");
  } finally {app.close();}
});

test("each calculation type shows its own operators and examples",()=>{
  const app=workspace();
  try {
    assert.equal(app.$(".operator-buttons"),null);
    for (const [category,own,other] of [["integral","∫","∂"],["derivative","∂","∫"],["analysis","lim","∑"],["series","∑","lim"]]) {
      app.chooseType(category);
      assert.ok(app.$(`[data-operator="${own}"]`));
      assert.equal(app.$(`[data-operator="${other}"]`),null);
      assert.ok(app.$("#examples").querySelectorAll("button").length>=3);
    }
    // Calculations -> Determinant intentionally omits the det operator button (matrix rows only)
    app.chooseType("determinant");
    assert.equal(app.$('[data-operator="det"]'),null);
    assert.ok(app.$("#examples").querySelectorAll("button").length>=3);
    app.$('[data-category="equations"]').click();
    for (const symbol of ["∫","∂","df","lim","∑","Tₙ","det"]) assert.ok(app.$(`[data-operator="${symbol}"]`));
    assert.equal(app.$('[data-operator="[A]"]'),null);
    assert.ok(app.$('#operation option[value="equation_ode"]'));
    assert.ok(app.$('#operation option[value="equation_integral"]'));
  } finally {app.close();}
});

test("each preset fills the math input and every field visible for its operation",()=>{
  const app = workspace();
  try {
    const categories = [...app.$("#calculation-type").options].map(option => option.value);
    for (const category of categories) {
      app.chooseType(category);
      const operations = [...app.$("#operation").options].map(option => option.value);
      for (const operation of operations) {
        app.change(operation);
        for (const field of app.window.document.querySelectorAll("#tool-fields input, #tool-fields textarea")) field.value = "stale";
        app.$('[data-example="0"]').click();
        assert.equal(app.$("#operation").value,operation);
        for (const field of app.window.document.querySelectorAll("#tool-fields input, #tool-fields textarea")) {
          assert.ok(field.value && field.value !== "stale",`${category}/${operation} did not fill ${field.name}`);
        }
      }
    }
  } finally {app.close();}
});

test("triangle example loads and submits the displayed integrand and inner-to-outer bounds",async()=>{
  const app = workspace();
  try {
    app.chooseType("integral");
    app.change("multiple");
    const bounds = "x,0,y\ny,0,1";
    assert.equal(app.$('[data-example="0"] code').textContent,bounds);
    app.$("#bounds").value = "y,0,x\n1,0,y";
    app.$('[data-example="0"]').click();
    assert.equal(app.$("#expression").value,"x+y");
    assert.equal(app.$("#bounds").value,bounds);
    app.$("#calculate-button").click();
    await new Promise(setImmediate);
    assert.equal(app.requests.at(-1).bounds,bounds);
  } finally {app.close();}
});

test("guide opens to the current category and names each function before its signature",()=>{
  const app = workspace();
  try {
    app.setLanguage("zh");
    app.chooseType("integral");
    const types = [...app.$("#calculation-type").options].map(option => option.textContent);
    assert.ok(types.includes("积分") && types.includes("矩阵"));
    app.$("#help-dialog").showModal = () => { app.$("#help-dialog").open = true; };
    app.$("#help-sidebar").click();
    const select = app.$("#help-category");
    assert.equal(select.value,"integral");
    const indefinite = app.$("#help-content section");
    assert.equal(indefinite.firstElementChild.textContent,"不定积分");
    assert.match(indefinite.querySelector("code").textContent,/∫\(f,x\)/u);
    assert.match(indefinite.querySelector("p").textContent,/被积函数 f 按变量 x/u);
    select.value = "common";
    select.dispatchEvent(new app.window.Event("change"));
    assert.match(app.$("#help-content").textContent,/四象限反正切/u);
    app.setLanguage("en");
    assert.equal(select.value,"common");
    assert.match(app.$("#help-content").textContent,/atan2\(y,x\)/u);
  } finally {app.close();}
});

test("old calculus equation histories reopen in the unified equation workspace",()=>{
  const cases=[
    ["equation_integral","y(x)=1+integrate(y(t),t,0,x)","integral"],
    ["equation_ode","diff(y(x),x)=y(x)","derivative"],
    ["equation_auto","limit(sin(a*x)/x,x,0)=2","analysis"],
    ["equation_numeric","integrate(exp(t),t,0,x)=2\nguess: 1","integral"],
  ];
  for (const [operation,expression,destination] of cases) {
    const history=[{category:"calculate",data:{operation,expression},result:{ok:true,items:[{label:"result",text:"1",latex:"1"}],notes:[]},time:1}];
    const app=workspace({history});
    try {
      app.$(".history-entry").click();
      assert.ok(app.$('[data-category="equations"]').classList.contains("active"));
      assert.equal(app.$("#operation").value,operation);
      assert.equal(app.$("#expression").value,expression.split("\nguess: ")[0]);
      if (operation==="equation_numeric") assert.equal(app.$("#guesses").value,"1");
    } finally {app.close();}
  }
});

test("old equation histories and bookmarks open in the equation workspace",()=>{
  const entry={category:"equations",data:{operation:"numeric",equations:"cos(x)=x",variables:"x",guesses:"1",domain:"real"},result:{ok:true,items:[{label:"x",text:"0.739",latex:"0.739"}],notes:[]},time:1};
  const app=workspace({history:[entry],hash:"#equations"});
  try {
    assert.equal(app.$("#operation").value,"equation_auto");
    app.$(".history-entry").click();
    assert.equal(app.$("#operation").value,"equation_numeric");
    assert.equal(app.$("#expression").value,"cos(x)=x\ndomain: real");
    assert.equal(app.$("#variables").value,"x");
    assert.equal(app.$("#guesses").value,"1");
    assert.equal(app.$("#copy-result").hidden,false);
  } finally {app.close();}
});

test("old substitution history is moved into the same expression without being lost",()=>{
  const entry={category:"calculate",data:{operation:"evaluate",expression:"x^2",substitutions:"x=2",precision:"20",assumption:"real"},result:{ok:true,items:[{label:"result",text:"4",latex:"4"}],notes:[]},time:1};
  const app=workspace({history:[entry]});
  try {
    app.$(".history-entry").click();
    assert.equal(app.$("#expression").value,"x^2\nx=2\ndigits: 20\nassume: real");
    assert.equal(app.$("#substitutions"),null);
  } finally {app.close();}
});

test("matrix operations preserve their input and swap actions",()=>{
  const app=workspace();
  try {
    app.chooseType("matrix");
    app.$("#matrixA").value="1,2\n3,4";
    app.$("#matrixB").value="5,6\n7,8";
    app.$("#swap-matrices").click();
    app.change("add");
    assert.equal(app.$("#matrixA").value,"5,6\n7,8");
    assert.equal(app.$("#matrixB").value,"1,2\n3,4");
  } finally {app.close();}
});

test("primary integral and derivative symbols are visible and wrap the function once",async()=>{
  const app=workspace();
  try {
    app.chooseType("integral");
    app.$("#variables").value="t";
    app.$("#expression").value="t^2";
    app.$("#expression").setSelectionRange(3,3);
    const integral=app.$('.operator-buttons [data-operator="∫"]');
    assert.ok(integral && !integral.closest("details"));
    integral.click();
    assert.equal(app.$("#operation").value,"formula");
    assert.equal(app.$("#expression").value,"∫(t^2,t)");
    assert.equal(app.$("#variables"),null);
    app.$("#calculate-button").click();
    await new Promise(setImmediate);
    assert.equal(app.requests.at(-1).operation,"formula");
    app.chooseType("derivative");
    app.$("#expression").value="x^3";
    app.$('.operator-buttons [data-operator="∂"]').click();
    assert.equal(app.$("#operation").value,"formula");
    assert.equal(app.$("#expression").value,"∂(x^3,x)");
  } finally {app.close();}
});

test("definite integral symbol uses the currently edited bounds",()=>{
  const app=workspace();
  try {
    app.chooseType("integral");
    app.change("definite");
    app.$("#expression").value="x";
    app.$("#lower").value="1";
    app.$("#upper").value="3";
    app.$('.operator-buttons [data-operator="∫ₐᵇ"]').click();
    assert.equal(app.$("#expression").value,"∫(x,x,1,3)");
  } finally {app.close();}
});

test("limit and series symbols appear in separate calculation categories",()=>{
  const app=workspace();
  try {
    app.chooseType("analysis");
    assert.ok(app.$('.operator-buttons [data-operator="lim"]'));
    assert.equal(app.$('#operation option[value="series"]'),null);
    app.chooseType("series");
    for (const name of ["∑","∑∞","Tₙ"]) assert.ok(app.$(`.operator-buttons [data-operator="${name}"]`));
    assert.equal(app.$('.operator-buttons [data-operator="lim"]'),null);
    assert.equal(app.$('#operation option[value="limit"]'),null);
    app.$('.operator-buttons [data-operator="∑∞"]').click();
    assert.equal(app.$("#operation").value,"formula");
    assert.equal(app.$("#expression").value,"∑(,n,1,oo)");
    assert.equal(app.$("#expression").selectionStart,2);
    app.$("#reset-form").click();
    assert.equal(app.$("#operation").value,"series");
    assert.equal(app.$("#examples").querySelectorAll("button").length,3);
  } finally {app.close();}
});

test("older determinant and series history opens in the corresponding calculation category",()=>{
  const result = {ok:true,items:[{label:"result",text:"1",latex:"1"}],notes:[]};
  for (const [category, data, destination] of [
    ["matrix", {operation:"det", matrixA:"1,0\n0,1"}, "determinant"],
    ["analysis", {operation:"summation", expression:"1/n", variables:"n"}, "series"],
    ["analysis", {operation:"formula", expression:"∑(n,n,0,1)"}, "series"],
    ["analysis", {operation:"formula", expression:"lim(x,x,1)"}, "analysis"],
  ]) {
    const app = workspace({history:[{category, data, result, time:1}]});
    try {
      app.$(".history-entry").click();
      assert.equal(app.$("#calculation-type").value,destination);
      assert.equal(app.$("#operation").value,data.operation);
    } finally {app.close();}
  }
});

test("series expansion and series summation have separate working entries",()=>{
  const app=workspace();
  try {
    app.chooseType("series");
    assert.ok(app.$('#operation option[value="series"]').textContent.includes("expansion"));
    assert.ok(app.$('#operation option[value="summation"]').textContent.includes("summation"));
    app.change("summation");
    assert.equal(app.$("#variables").value,"n");
    assert.ok(app.$("#lower")&&app.$("#upper"));
    app.$('[data-example="1"]').click();
    assert.equal(app.$("#operation").value,"summation");
    assert.equal(app.$("#expression").value,"1/n^2");
    assert.equal(app.$("#upper").value,"oo");
    app.change("series");
    assert.equal(app.$("#variables").value,"x");
    assert.ok(app.$("#order"));
  } finally {app.close();}
});

test("operator insertion within equation mode keeps the equation solver",()=>{
  const app=workspace();
  try {
    app.$('[data-category="equations"]').click();
    app.change("equation_auto");
    app.$("#expression").value="x^3=12";
    app.$("#expression").setSelectionRange(0,3);
    app.$('.operator-buttons [data-operator="∂"]').click();
    assert.equal(app.$("#operation").value,"equation_auto");
    assert.equal(app.$("#expression").value,"∂(x^3,x)=12");
  } finally {app.close();}
});

test("language changes immediately, preserves drafts, and persists",()=>{
  const app=workspace();
  try {
    assert.equal(app.window.document.documentElement.lang,"en");
    assert.equal(app.$("#page-title").textContent,"Calculations");
    app.chooseType("integral");
    const first=app.$("#expression").placeholder;
    app.change("definite");
    assert.notEqual(app.$("#expression").placeholder,first);
    app.$("#expression").value="x^2";
    app.setLanguage("zh");
    assert.equal(app.window.document.documentElement.lang,"zh-CN");
    assert.equal(app.$("#page-title").textContent,"计算");
    assert.equal(app.$("#operation").selectedOptions[0].textContent,"定积分");
    assert.equal(app.$("#expression").value,"x^2");
    assert.equal(app.window.localStorage.getItem("shuyan-language"),'"zh"');
    app.setLanguage("en");
    assert.equal(app.$("#operation").selectedOptions[0].textContent,"Definite integral");
  } finally {app.close();}
});

test("determinants have a separate category and still insert into an equation",()=>{
  const app=workspace();
  try {
    app.chooseType("matrix");
    assert.equal(app.$('#operation option[value="det"]'),null);
    const matrix = app.$('#calculation-type option[value="matrix"]');
    assert.equal(matrix.previousElementSibling.value,"determinant");
    app.chooseType("determinant");
    assert.equal(app.$("#operation").selectedOptions[0].textContent,"Evaluate a determinant");
    app.$('[data-example="0"]').click();
    assert.equal(app.$("#matrixA").value,"a, 2\n3, a");
    assert.equal(app.$("#matrixB"),null);
    app.change("expand_column");
    assert.ok(app.$("#column"));
    assert.equal(app.$("#row"),null);
    app.change("product");
    assert.ok(app.$("#matrixB"));
    app.$('[data-category="equations"]').click();
    const input=app.$("#expression");
    input.value="x=2";
    input.setSelectionRange(0,1);
    app.$('[data-operator="det"]').click();
    assert.equal(input.value,"det([x,2],[3,4])=2");
  } finally {app.close();}
});

test("math keypads place basic arithmetic operators and parentheses first across workspaces",()=>{
  const app=workspace();
  try {
    const firstKeys = (selector, count=7) => [...app.$(selector).querySelectorAll("button")].slice(0,count).map(b=>b.textContent);
    const structureKeys = selector => [...app.$(selector).querySelectorAll("button")].map(b=>b.textContent);
    const expected = ["+","−","×","÷","=","(",")"];
    assert.deepEqual(firstKeys('[data-for="expression"] .keypad'),expected);
    assert.deepEqual(structureKeys('[data-for="expression"] .keypad-structure').slice(0,4),["°","′","″",","]);
    assert.deepEqual(structureKeys('[data-for="expression"] .keypad-structure').slice(-4),["( )","[ ]","{ }","⌫"]);
    app.$('[data-category="equations"]').click();
    assert.deepEqual(firstKeys('[data-for="expression"] .keypad'),expected);
    app.chooseType("integral");
    app.change("definite");
    assert.deepEqual(firstKeys('[data-for="expression"] .keypad'),expected);
    assert.deepEqual(firstKeys('[data-for="lower"] .keypad'),expected);
    app.$('[data-category="graph"]').click();
    assert.deepEqual(firstKeys("#graph-key-grid"),expected);
    assert.deepEqual(structureKeys("#graph-structure-keys").slice(0,4),["°","′","″",","]);
    assert.deepEqual(structureKeys("#graph-structure-keys").slice(-3),["( )","[ ]","{ }"]);
  } finally {app.close();}
});

test("macOS and iOS keep the coordinate plane and parameter sliders visible together",()=>{
  const mac=workspace({hash:"#graph",userAgent:"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Electron/45.4.1"});
  try {
    assert.ok(mac.window.document.documentElement.classList.contains("mac-app"));
    assert.equal(mac.$("#graph-parameters").parentElement,mac.$(".graph-chart-card"));
  } finally {mac.close();}

  const dom=new JSDOM(fs.readFileSync(path.join(root,"static/index.html"),"utf8"),{url:"http://127.0.0.1:8765/#graph",runScripts:"outside-only",pretendToBeVisual:true});
  try {
    const {window}=dom;
    window.__caveqisIOS = true;
    window.Worker = class { addEventListener(){} postMessage(){} terminate(){} };
    window.matchMedia = () => ({matches:false});
    window.eval(fs.readFileSync(path.join(root,"static/math-input.js"),"utf8"));
    const scripts = ["locale.js","examples.js","guide.js","units.js","utility-tools.js","graph-math.js","graph-canvas.js","graph-state.js","graph-library.js","graph-tool.js","geometry-tool.js","formula-builder.js","mobile-sheet.js"]
      .map(s => fs.readFileSync(path.join(root,"static",s),"utf8"));
    scripts.push(fs.readFileSync(path.join(root,"ios/web/ios.js"),"utf8"));
    scripts.push(fs.readFileSync(path.join(root,"static/app.js"),"utf8"));
    window.eval(scripts.join("\n"));
    assert.ok(window.document.documentElement.classList.contains("mobile-app"));
    assert.ok(window.document.documentElement.classList.contains("ios-app"));
    assert.equal(window.document.querySelector("#mcp-mobile-settings").hidden,false);
    assert.equal(window.document.querySelector("#about-ios-guide").hidden,false);
    window.document.querySelector("#about-ios-guide").click();
    assert.equal(window.document.querySelector("#ios-guide-panel").hidden,false);
    assert.match(window.document.querySelector("#ios-guide-content").textContent,/SideStore.*Shortcuts/is);
    const langSelect = window.document.querySelector("#language-select");
    langSelect.value = "zh";
    langSelect.dispatchEvent(new window.Event("change", {bubbles:true}));
    assert.match(window.document.querySelector("#ios-guide-content").textContent,/SideStore.*快捷指令/su);
    const chart = window.document.querySelector(".graph-chart-card");
    const editor = window.document.querySelector(".graph-editor");
    assert.equal(chart.parentElement, window.document.querySelector("#graph-panel"));
    assert.ok(editor.classList.contains("mobile-bottom-sheet"));
    assert.ok(window.document.body.classList.contains("mobile-canvas-page"));
    assert.equal(window.document.querySelector("#graph-parameters").parentElement, editor.querySelector(".mobile-sheet-body"));
  } finally {dom.window.close();}
});

test("sidebar check for updates auto-checks with GitHub version badges, Pre-Release toggle, scrollable update modal, and about dialogs work",async()=>{
  const opened = [];
  const checkArgs = [];
  const app=workspace({desktop:true,userAgent:"Mozilla/5.0 (Windows NT 10.0) Electron/45.4.1"});
  try {
    app.window.CaveqisDesktop.openExternal = async url => opened.push(url);
    app.window.CaveqisDesktop.checkUpdate = async (opts) => {
      checkArgs.push(opts);
      return opts?.prerelease
        ? {
            ok:true, currentVersion:"2.8.0", latestVersion:"2.9.0-beta.1", releaseTag:"v2.9.0-beta.1",
            releaseName:"CAVEQIS 2.9.0 Beta 1", releaseUrl:"https://github.com/fengyundn/caveqis/releases/tag/v2.9.0-beta.1",
            prerelease:true, body:"### Highlights\n- Faster warmup\n- <script>alert(1)</script> safe text"
          }
        : {
            ok:true, currentVersion:"2.8.0", latestVersion:"2.9.0", releaseTag:"v2.9.0",
            releaseName:"CAVEQIS 2.9.0", releaseUrl:"https://github.com/fengyundn/caveqis/releases/tag/v2.9.0",
            prerelease:false, body:"### What's New\n- Item A\n- Item B"
          };
    };
    assert.equal(app.$(".submit-row .keyboard-hint").hidden, false);
    const sidebarVersion = app.$("#sidebar-version-github");
    assert.ok(sidebarVersion);
    assert.ok(sidebarVersion.querySelector("svg.github-icon"));
    assert.equal(app.$("#sidebar-bottom-version").textContent, "v2.8.0");
    sidebarVersion.click();
    assert.equal(opened.at(-1), "https://github.com/fengyundn/caveqis");

    const updateBtn = app.$("#check-update-sidebar");
    assert.match(updateBtn.textContent,/v2\.8\.0/);
    const updateDialog = app.$("#update-dialog");
    updateDialog.showModal = () => { updateDialog.open = true; };
    updateDialog.close = () => { updateDialog.open = false; };
    assert.equal(app.$("#update-check-now"), null);
    assert.ok(app.$("#update-current-version").parentElement.querySelector("svg.github-icon"));
    updateBtn.click();
    assert.equal(updateDialog.open,true);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(checkArgs.at(-1).prerelease, false);
    assert.match(app.$("#update-title").textContent,/New version found: v2\.9\.0/);
    assert.match(app.$("#update-mode-subtitle").textContent,/Local update/);
    assert.equal(app.$("#update-notes-panel").hidden, false);
    assert.match(app.$("#update-notes-content").textContent,/Item A/);
    assert.equal(app.$("#update-cancel").hidden, false);
    assert.equal(app.$("#update-download-latest").hidden, false);
    app.$("#update-download-latest").click();
    assert.equal(opened.at(-1),"https://github.com/fengyundn/caveqis/releases/download/v2.9.0/CAVEQIS-Setup-2.9.0-win-x64.exe");
    assert.equal(app.$("#update-open-release").hidden,false);
    app.$("#update-open-release").click();
    assert.equal(opened.at(-1),"https://github.com/fengyundn/caveqis/releases/tag/v2.9.0");

    // Enable Pre-Release, close dialog, reopen dialog -> checks pre-releases and sanitizes Markdown notes.
    const preToggle = app.$("#update-prerelease");
    assert.equal(preToggle.checked, false);
    preToggle.checked = true;
    preToggle.dispatchEvent(new app.window.Event("change", {bubbles:true}));
    assert.equal(JSON.parse(app.window.localStorage.getItem("caveqis-check-prerelease")), true);
    app.$("#update-cancel").click();
    assert.equal(updateDialog.open, false);
    updateBtn.click();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(checkArgs.at(-1).prerelease, true);
    assert.match(app.$("#update-title").textContent,/2\.9\.0-beta\.1/);
    assert.equal(app.$("#update-prerelease-badge").hidden, false);
    assert.equal(app.$("#update-notes-content").querySelector("script"), null);
    assert.match(app.$("#update-notes-content").textContent, /<script>alert\(1\)<\/script>/);

    app.window.CaveqisDesktop.checkUpdate = async () => ({
      ok:true, currentVersion:"2.8.0", latestVersion:"2.8.0", releaseTag:"v2.8.0",
      releaseName:"CAVEQIS 2.8.0", releaseUrl:"https://github.com/fengyundn/caveqis/releases/tag/v2.8.0",
      prerelease:false, body:""
    });
    updateBtn.click();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(app.$("#update-download-latest").hidden,true);
    assert.equal(app.$("#update-status-detail").textContent,"Latest version: v2.8.0");

    const aboutDialog = app.$("#about-dialog");
    aboutDialog.showModal = () => { aboutDialog.open = true; };
    aboutDialog.close = () => { aboutDialog.open = false; };
    app.$("#about-sidebar").click();
    assert.equal(aboutDialog.open,true);
    assert.equal([...app.$("#about-links").querySelectorAll(".about-item")].filter(el => !el.hidden).length,3);
    assert.equal(app.$("#about-ios-guide").hidden,true);
    assert.equal(app.$("#about-links").querySelectorAll("small").length,0);
    app.$("#about-source").click();
    app.$("#about-feedback").click();
    assert.equal(opened.at(-2),"https://github.com/fengyundn/caveqis");
    assert.equal(opened.at(-1),"https://github.com/fengyundn/caveqis/issues");
    app.$("#about-privacy").click();
    assert.equal(app.$("#privacy-policy-panel").hidden,false);
    assert.match(app.$("#privacy-policy-content").textContent,/commercial purposes.*may charge fees/i);
    app.setLanguage("zh");
    assert.match(app.$("#privacy-policy-content").textContent,/允许.*商业用途.*收费/u);
  } finally {app.close();}

  const androidOpened = [];
  const android = workspace({android:true});
  try {
    android.window.CaveqisPlatform.openExternal = url => androidOpened.push(url);
    android.window.CaveqisPlatform.checkUpdate = async () => ({
      ok:true, currentVersion:"2.8.0", latestVersion:"2.9.0", releaseTag:"v2.9.0",
      releaseName:"CAVEQIS 2.9.0", releaseUrl:"https://github.com/fengyundn/caveqis/releases/tag/v2.9.0",
      prerelease:false, body:"- Android update notes"
    });
    const updateDialog = android.$("#update-dialog");
    updateDialog.showModal = () => { updateDialog.open = true; };
    android.$("#check-update-sidebar").click();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(android.$("#update-download-latest").hidden, false);
    android.$("#update-download-latest").click();
    assert.equal(androidOpened.at(-1), "https://github.com/fengyundn/caveqis/releases/download/v2.9.0/CAVEQIS-2.9.0-android-arm64-v8a.apk");
  } finally {android.close();}
});

test("mobile keypad prevents double input before focusing input, defaults to inputmode none, and toggles system keyboard",()=>{
  let hideCalls = 0;
  const android = workspace({android:true});
  try {
    android.window.CaveqisNative.hideKeyboard = () => { hideCalls++; };
    const expr = android.$("#expression");
    assert.equal(expr.getAttribute("inputmode"), "none");
    // Tap keypad '1' without ever tapping #expression first.
    const key1 = android.$('[data-for="expression"] .mobile-digit-strip button[data-insert="1"]');
    key1.dispatchEvent(new android.window.PointerEvent("pointerdown",{bubbles:true,button:0,pointerId:1,pointerType:"touch",isPrimary:true}));
    key1.dispatchEvent(new android.window.PointerEvent("pointerup",{bubbles:true,pointerId:1,pointerType:"touch"}));
    assert.equal(expr.value, "1");

    // Toggle system keyboard ON -> switches inputmode to text; tapping a math key switches back to none & hides OS keyboard.
    const sysToggle = android.$('[data-system-keyboard="expression"]');
    assert.ok(sysToggle);
    sysToggle.click();
    assert.equal(expr.getAttribute("inputmode"), "text");
    assert.equal(sysToggle.getAttribute("aria-pressed"), "true");
    android.$('[data-for="expression"] .keypad button[data-insert="+"]').click();
    assert.equal(expr.value, "1+");
    assert.equal(expr.getAttribute("inputmode"), "none");
    assert.equal(sysToggle.getAttribute("aria-pressed"), "false");
    assert.ok(hideCalls >= 1);
  } finally {android.close();}
});

test("graph parameter sliders support auto-play bounce and auto-pause cleanly",async()=>{
  const app = workspace({hash:"#graph"});
  try {
    const library = app.$("#graph-library");
    library.showModal = () => { library.open = true; };
    library.close = () => { library.open = false; };
    app.$("#graph-examples").click();
    app.$('[data-graph-example="sliders"]').click();
    const playBtn = app.$('[data-slider-play="a"]');
    const rangeInput = app.$('[data-parameter="a"] input[type="range"]');
    assert.ok(playBtn);
    assert.equal(playBtn.getAttribute("aria-pressed"), "false");
    const initial = Number(rangeInput.value);
    playBtn.click();
    assert.equal(playBtn.getAttribute("aria-pressed"), "true");
    await new Promise(resolve => setTimeout(resolve, 60));
    const moved = Number(rangeInput.value);
    assert.notEqual(moved, initial);
    // Manual drag pauses auto-play.
    rangeInput.value = "3";
    rangeInput.dispatchEvent(new app.window.Event("input", {bubbles:true}));
    assert.equal(playBtn.getAttribute("aria-pressed"), "false");
    // Play again and leave Graphing page -> auto-pauses cleanly.
    playBtn.click();
    assert.equal(playBtn.getAttribute("aria-pressed"), "true");
    app.$('[data-category="calculate"]').click();
    assert.equal(playBtn.getAttribute("aria-pressed"), "false");
  } finally {app.close();}
});

test("mobile digit strip, collapsed graph keyboard, slider step precision, theme bar sync, and reduce transparency work",()=>{
  const themes = [];
  const android = workspace({hash:"#graph",android:true});
  try {
    android.window.CaveqisNative.setTheme = dark => themes.push(dark);
    assert.equal(android.$("#graph-keyboard").open, false);
    assert.deepEqual([...android.$("#graph-digit-keys").children].map(b => b.textContent),
      ["1","2","3","4","5","6","7","8","9","0","."]);
    android.$('[data-category="calculate"]').click();
    assert.equal(android.$(".submit-row .keyboard-hint").hidden, true);
    const strip = android.$('[data-for="expression"] .mobile-digit-strip');
    assert.ok(strip);
    assert.deepEqual([...strip.children].map(b => b.textContent),
      ["1","2","3","4","5","6","7","8","9","0","."]);
    strip.children[0].click();
    strip.children[10].click();
    strip.children[4].click();
    assert.equal(android.$("#expression").value, "1.5");

    android.$('[data-category="graph"]').click();
    const library = android.$("#graph-library");
    library.showModal = () => { library.open = true; };
    library.close = () => { library.open = false; };
    android.$("#graph-examples").click();
    android.$('[data-graph-example="sliders"]').click();
    const rangeInput = android.$('[data-parameter="a"] input[type="range"]');
    const numInput = android.$('[data-parameter="a"] input[type="number"]');
    assert.equal(rangeInput.step, "0.05");
    rangeInput.value = "6.229796";
    rangeInput.dispatchEvent(new android.window.Event("input", {bubbles:true}));
    assert.equal(numInput.value, "6.25");

    android.$('[data-category="settings"]').click();
    const themeSelect = android.$("#theme-select");
    themeSelect.value = "dark";
    themeSelect.dispatchEvent(new android.window.Event("change"));
    assert.equal(themes.at(-1), true);
    themeSelect.value = "light";
    themeSelect.dispatchEvent(new android.window.Event("change"));
    assert.equal(themes.at(-1), false);

    const reduceToggle = android.$("#reduce-transparency");
    assert.equal(reduceToggle.checked, false);
    reduceToggle.click();
    assert.equal(android.window.document.body.classList.contains("reduce-transparency"), true);
    assert.equal(JSON.parse(android.window.localStorage.getItem("caveqis-reduce-transparency")), true);
    assert.equal(android.$("#close-behavior-hint").hidden, true);
  } finally {android.close();}

  const browser = workspace({hash:"#settings"});
  try {
    assert.equal(browser.$("#close-behavior-hint").hidden, false);
    assert.match(browser.$("#close-behavior-hint").textContent, /browser/i);
    browser.setLanguage("zh");
    assert.match(browser.$("#close-behavior-hint").textContent, /网页端/);
  } finally {browser.close();}
});

test("history supports search, pinning, single-item deletion, and up to 50 entries",()=>{
  const result = {ok:true, items:[{label:"result", text:"42", latex:"42"}], notes:[]};
  const entries = Array.from({length: 12}, (_, i) => ({
    category: "calculate",
    data: {category:"calculate", operation:"evaluate", expression:`x + ${i}`},
    result,
    time: 1000 + i * 1000,
  }));
  const app = workspace({history: entries});
  try {
    assert.equal(app.$("#history-count").textContent, "12");
    assert.equal(app.window.document.querySelectorAll(".history-entry").length, 12);
    assert.equal(app.$("#history-search-wrap").hidden, false);

    app.$('[data-history-pin="5"]').click();
    assert.equal(app.window.document.querySelector(".history-entry").dataset.history, "5");

    const search = app.$("#history-search");
    search.value = "x + 11";
    search.dispatchEvent(new app.window.Event("input", {bubbles:true}));
    assert.equal(app.window.document.querySelectorAll(".history-entry").length, 1);
    assert.equal(app.$(".history-expression").textContent, "x + 11");

    search.value = "";
    search.dispatchEvent(new app.window.Event("input", {bubbles:true}));
    app.$('[data-history-delete="5"]').click();
    assert.equal(app.$("#history-count").textContent, "11");
  } finally {app.close();}
});

test("v2.0.0 UX: Ans chaining, live preview, matrix grid mode, steps panel, slider speed/bounds, and mobile keypad collapse", async () => {
  const sentBodies = [];
  const app = workspace({
    calculate: (body) => {
      sentBodies.push(body);
      if (body.expression === "1/2 + 1/3") {
        return {
          ok: true,
          items: [{ label: "计算结果", text: "5/6", latex: "\\frac{5}{6}" }],
          steps: [
            { label: "原表达式", text: "1/2 + 1/3", latex: "\\frac{1}{2} + \\frac{1}{3}" },
            { label: "化简结果", text: "5/6", latex: "\\frac{5}{6}" },
          ],
          notes: [],
        };
      }
      return { ok: true, items: [{ label: "计算结果", text: "5/3", latex: "\\frac{5}{3}" }], notes: [] };
    },
  });
  try {
    // 1. Live KaTeX preview appears when typing expression.
    const expr = app.$("#expression");
    expr.value = "1/2 + 1/3";
    expr.dispatchEvent(new app.window.Event("input", { bubbles: true }));
    assert.equal(app.$("#expression-preview").hidden, false);

    // 2. Submit -> steps panel renders + Use in input appears + Ans saved.
    app.$("#calculation-form").dispatchEvent(new app.window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((r) => setImmediate(r));
    assert.ok(app.$(".result-steps"));
    assert.equal(app.window.document.querySelectorAll(".result-step-item").length, 2);
    assert.equal(app.$("#use-result-input").hidden, false);
    assert.equal(JSON.parse(app.window.localStorage.getItem("caveqis-last-ans")), "5/6");

    // 3. Ans substitution in subsequent calculation.
    expr.value = "2*Ans";
    app.$("#calculation-form").dispatchEvent(new app.window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((r) => setImmediate(r));
    assert.equal(sentBodies.at(-1).expression, "2*(5/6)");

    // 4. Use in input loads latest result into expression.
    app.$("#use-result-input").click();
    assert.equal(expr.value, "5/3");

    // 5. Matrix visual grid mode syncs with textarea.
    app.$("#calculation-type").value = "matrix";
    app.$("#calculation-type").dispatchEvent(new app.window.Event("change", { bubbles: true }));
    app.$('[data-template="2"][data-matrix="A"]').click();
    app.$('[data-matrix-grid-toggle="A"]').click();
    assert.equal(app.$("#matrixA").hidden, true);
    assert.equal(app.$("#matrix-grid-A").hidden, false);
    const cell00 = app.$('#matrix-grid-A .matrix-grid-cell[data-r="0"][data-c="0"]');
    cell00.value = "99";
    cell00.dispatchEvent(new app.window.Event("input", { bubbles: true }));
    assert.match(app.$("#matrixA").value, /^99, 2/);

    // 6. Graph slider speed, mode, and custom bounds controls.
    app.$('[data-category="graph"]').click();
    const rowInput = app.$("#graph-rows .graph-formula");
    rowInput.value = "y = a*x";
    rowInput.dispatchEvent(new app.window.Event("input", { bubbles: true }));
    const speedBtn = app.$('[data-slider-speed="a"]');
    const incBtn = app.$('[data-parameter="a"] [data-slider-speed-step="1"]');
    const decBtn = app.$('[data-parameter="a"] [data-slider-speed-step="-1"]');
    assert.equal(speedBtn.textContent, "1×");
    incBtn.click();
    assert.equal(speedBtn.textContent, "1.5×");
    incBtn.click();
    assert.equal(speedBtn.textContent, "2×");
    decBtn.click();
    assert.equal(speedBtn.textContent, "1.5×");
    speedBtn.click();
    assert.equal(speedBtn.textContent, "1×");
    const modeBtn = app.$('[data-slider-mode="a"]');
    assert.equal(modeBtn.textContent, "⇄");
    modeBtn.click();
    assert.equal(modeBtn.textContent, "↻");
    const cfgBtn = app.$('[data-slider-config="a"]');
    cfgBtn.click();
    assert.equal(app.$('[data-slider-bounds="a"]').hidden, false);
  } finally { app.close(); }

  // 7. Mobile virtual keypad collapse toggle.
  const mobile = workspace({ android: true });
  try {
    const pad = mobile.$('[data-for="expression"]');
    const collapseBtn = mobile.$('[data-keypad-collapse="expression"]');
    assert.ok(collapseBtn);
    assert.equal(pad.classList.contains("is-collapsed"), false);
    collapseBtn.click();
    assert.equal(pad.classList.contains("is-collapsed"), true);
    assert.equal(collapseBtn.getAttribute("aria-expanded"), "false");
  } finally { mobile.close(); }
});

test("v2.7.0: desktop hides system keyboard, % after ), determinant preview fix, no matrix preview, 3-stage backspace, graph inequalities, 16-gear speed, custom table, 3D graph, and Geometry", async () => {
  // 1. Desktop hides system keyboard completely (even in Electron Windows/Linux/macOS)
  const desk = workspace({ desktop: true, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Electron/45.4.1" });
  try {
    assert.equal(desk.$('[data-system-keyboard="expression"]'), null);
    assert.equal(desk.$("#graph-system-keyboard").hidden, true);
    // % key directly follows ) on Calculation keypad; < > ≤ ≥ are NOT on Calculation keypad
    const keys = [...desk.window.document.querySelectorAll('[data-for="expression"] .keypad button')].map(b => b.dataset.insert);
    assert.equal(keys[keys.indexOf(")") + 1], "%");
    assert.equal(keys.includes("<"), false);
    assert.equal(keys.includes("≤"), false);

    // 3-stage backspace: short tap deletes 1 char, long-press >= 1s clears entire input
    const exprEl = desk.$("#expression");
    exprEl.value = "1234567890";
    exprEl.setSelectionRange(10, 10);
    const bsBtn = desk.$('[data-for="expression"] [data-edit="backspace"]');
    bsBtn.click();
    assert.equal(exprEl.value, "123456789");
    bsBtn.dispatchEvent(new desk.window.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 9, isPrimary: true }));
    await new Promise(r => setTimeout(r, 1100));
    bsBtn.dispatchEvent(new desk.window.PointerEvent("pointerup", { bubbles: true, pointerId: 9 }));
    assert.equal(exprEl.value, "");

    // 2. Textbook-grade formula preview for definite integral, summation, determinant (both rows & det([a,2],[3,4])), and NO preview for Matrix or Matrix Equation
    desk.chooseType("integral");
    desk.change("definite");
    desk.$("#expression").value = "x^2";
    desk.$("#lower").value = "0";
    desk.$("#upper").value = "1";
    desk.$("#upper").dispatchEvent(new desk.window.Event("input", { bubbles: true }));
    assert.equal(desk.$("#expression-preview").hidden, false);
    assert.match(desk.$("#expression-preview .live-preview-math").textContent, /\\int_\{0\}\^\{1\} x\^\{2\}\\,dx/);

    desk.chooseType("series");
    desk.change("summation");
    desk.$("#expression").value = "1/n^2";
    desk.$("#lower").value = "1";
    desk.$("#upper").value = "oo";
    desk.$("#upper").dispatchEvent(new desk.window.Event("input", { bubbles: true }));
    assert.match(desk.$("#expression-preview .live-preview-math").textContent, /\\sum_\{n=1\}\^\{\\infty\} \\frac\{1\}\{n\^\{2\}\}/);

    desk.chooseType("determinant");
    desk.$("#matrixA").value = "det([a,2],[3,4])";
    desk.$("#matrixA").dispatchEvent(new desk.window.Event("input", { bubbles: true }));
    assert.equal(desk.$("#size-A").textContent, "2 × 2");
    assert.match(desk.$("#expression-preview .live-preview-math").textContent, /\\begin\{vmatrix\} a & 2 \\\\ 3 & 4 \\end\{vmatrix\}/);

    // Matrix category & Matrix equation MUST NOT show formula preview
    desk.chooseType("matrix");
    assert.equal(desk.$("#expression-preview"), null);
    desk.$('[data-category="equations"]').click();
    desk.change("equation_matrix");
    assert.equal(desk.$("#expression-preview"), null);

    // 3. Graphing: % after ), < > ≤ ≥ directly after !, 16-gear speed stepper, custom multi-function table, and 3D + 3D inequalities
    desk.$('[data-category="graph"]').click();
    const gKeys = [...desk.window.document.querySelectorAll("#graph-key-grid button")].map(b => b.dataset.graphKey);
    assert.equal(gKeys[gKeys.indexOf(")") + 1], "%");
    const bangIdx = gKeys.indexOf("!");
    assert.deepEqual(gKeys.slice(bangIdx + 1, bangIdx + 5), ["<", ">", "≤", "≥"]);

    // Interactive table: add row, edit x to "100 / 50%" and "5", auto-computes both y = x^2 - 2 and y = x + 1
    const initialRows = desk.window.document.querySelectorAll("#graph-table-body tr").length;
    desk.$("#graph-table-add").click();
    assert.equal(desk.window.document.querySelectorAll("#graph-table-body tr").length, initialRows + 1);
    const lastInput = [...desk.window.document.querySelectorAll("#graph-table-body .graph-table-input")].at(-1);
    lastInput.value = "100 / 50%";
    lastInput.dispatchEvent(new desk.window.Event("input", { bubbles: true }));
    let lastOutputs = [...desk.window.document.querySelectorAll("#graph-table-body tr")].at(-1).querySelectorAll(".table-output-cell");
    assert.equal(lastOutputs[1].textContent, "201");
    lastInput.value = "5";
    lastInput.dispatchEvent(new desk.window.Event("input", { bubbles: true }));
    lastOutputs = [...desk.window.document.querySelectorAll("#graph-table-body tr")].at(-1).querySelectorAll(".table-output-cell");
    assert.equal(lastOutputs[0].textContent, "23");
    assert.equal(lastOutputs[1].textContent, "6");

    // 16-gear slider speed stepper bounds (0.05x to 20x)
    const formulaInput = desk.$("#graph-rows .graph-formula");
    formulaInput.value = "y = a*x";
    formulaInput.dispatchEvent(new desk.window.Event("input", { bubbles: true }));
    const dec = desk.$('[data-parameter="a"] [data-slider-speed-step="-1"]');
    const inc = desk.$('[data-parameter="a"] [data-slider-speed-step="1"]');
    const readout = desk.$('[data-slider-speed="a"]');
    for (let i = 0; i < 10; i++) dec.click();
    assert.equal(readout.textContent, "0.05×");
    assert.equal(dec.disabled, true);
    for (let i = 0; i < 20; i++) inc.click();
    assert.equal(readout.textContent, "20×");
    assert.equal(inc.disabled, true);

    // Extend to 3D mode & compile 3D surface and 3D inequalities without errors
    desk.$("#graph-mode-3d").click();
    assert.equal(desk.$("#graph-mode-3d").getAttribute("aria-pressed"), "true");
    assert.equal(desk.$("#graph-3d-controls").hidden, false);
    const f3d = desk.$("#graph-rows .graph-formula");
    f3d.value = "z = x^2 + y^2";
    f3d.dispatchEvent(new desk.window.Event("input", { bubbles: true }));
    assert.equal(f3d.getAttribute("aria-invalid"), "false");
    assert.ok(desk.$('#graph-table-body input[data-table-col="y"]'));
    for (const ineqExpr of ["z <= x^2 + y^2", "-1.5 <= z <= sin(x)", "x^2 + y^2 + z^2 < 9", "y > x^2"]) {
      f3d.value = ineqExpr;
      f3d.dispatchEvent(new desk.window.Event("input", { bubbles: true }));
      assert.equal(f3d.getAttribute("aria-invalid"), "false", `Expected valid 3D inequality: ${ineqExpr}`);
    }

    // 4. Standalone Geometry workspace below Graphing
    desk.$('[data-category="geometry"]').click();
    assert.equal(desk.$("#geometry-panel").hidden, false);
    assert.equal(desk.$("#page-title").textContent, "Geometry");
    assert.ok(desk.window.document.querySelectorAll("#geo-toolbar [data-geo-tool]").length >= 18);
    assert.ok(Number(desk.$("#geo-object-count").textContent) >= 5);
    const exSel = desk.$("#geo-example-select");
    exSel.value = "transforms";
    exSel.dispatchEvent(new desk.window.Event("change", { bubbles: true }));
    assert.equal(desk.$("#geo-undo").disabled, false);
    desk.$("#geo-undo").click();
    assert.equal(desk.$("#geo-redo").disabled, false);
  } finally { desk.close(); }

  // Mobile DOES keep system keyboard button visible
  const mobile = workspace({ android: true });
  try {
    assert.ok(mobile.$('[data-system-keyboard="expression"]'));
    assert.equal(mobile.$("#graph-system-keyboard").hidden, false);
  } finally { mobile.close(); }
});

test("v2.7.0 parity polish: visual formula mode, desktop keypad collapse, pinpoint errors, 2D styling/lists/table fit, geometry constraints & algebra", async () => {
  const desk = workspace({
    desktop: true,
    userAgent: "Mozilla/5.0 (Windows NT 10.0) Electron/45.4.1",
    calculate: () => ({
      ok: false,
      error: "Mismatched bracket ')' at column 6: pair (), [], and {} in order.",
      error_detail: { column: 6, token: ")", source: "sin(x))" },
    }),
  });
  try {
    // 1. Desktop collapsible keypad with persisted localStorage state
    const collapseBtn = desk.$('[data-keypad-collapse="expression"]');
    assert.ok(collapseBtn);
    assert.equal(collapseBtn.getAttribute("aria-expanded"), "true");
    collapseBtn.click();
    assert.equal(collapseBtn.getAttribute("aria-expanded"), "false");
    assert.ok(desk.$('[data-for="expression"]').classList.contains("is-collapsed"));
    assert.equal(JSON.parse(desk.window.localStorage.getItem("caveqis-desktop-keypad-collapsed")), true);
    collapseBtn.click();
    assert.equal(JSON.parse(desk.window.localStorage.getItem("caveqis-desktop-keypad-collapsed")), false);

    // 2. Dual-mode Visual Formula editor with clickable slots (and no redundant template strip or MCP live toggle)
    assert.equal(desk.$("#mcp-live-control"), null);
    desk.$("#toggle-visual-formula").click();
    assert.ok(desk.$("#expression-visual-stage"));
    assert.equal(desk.$(".visual-template-strip"), null);
    desk.$("#expression").value = "(□)/(□)";
    desk.$("#expression").dispatchEvent(new desk.window.Event("input", { bubbles: true }));
    assert.ok(desk.window.document.querySelectorAll(".visual-slot-chip").length >= 2);

    // 3. Pinpoint syntax error caret box in Calculation UI
    desk.$("#expression").value = "sin(x))";
    desk.$("#calculate-button").click();
    await new Promise(resolve => setTimeout(resolve, 25));
    const caretBox = desk.$(".error-caret-box");
    assert.ok(caretBox);
    assert.equal(caretBox.dataset.jumpErrorCol, "6");

    // 4. 2D Graphing: style popover, list curve families a=[1...4], draggable point (a,b), pinpoint row error, table fit
    desk.$('[data-category="graph"]').click();
    const styleBtn = desk.$('[data-graph-action="style"]');
    assert.ok(styleBtn);
    styleBtn.click();
    assert.ok(desk.$(".graph-style-popover"));
    desk.$('[data-style-line="dashed"]').click();
    desk.$('[data-style-color="#ef4444"]').click();
    const firstInput = desk.$("#graph-rows .graph-formula");
    firstInput.value = "k = [1...4]";
    firstInput.dispatchEvent(new desk.window.Event("input", { bubbles: true }));
    assert.equal(firstInput.getAttribute("aria-invalid"), "false");
    const rows = [...desk.window.document.querySelectorAll("#graph-rows .graph-formula")];
    rows[1].value = "y = k*x";
    rows[1].dispatchEvent(new desk.window.Event("input", { bubbles: true }));
    assert.equal(rows[1].getAttribute("aria-invalid"), "false");
    // Pinpoint error column on bad graph row
    desk.$("#graph-add").click();
    const thirdInput = [...desk.window.document.querySelectorAll("#graph-rows .graph-formula")].at(-1);
    thirdInput.value = "y = sin(x + )";
    thirdInput.dispatchEvent(new desk.window.Event("input", { bubbles: true }));
    assert.equal(thirdInput.getAttribute("aria-invalid"), "true");
    assert.ok(desk.$(".graph-error-jump"));
    // Fix row 3 to a linear function and run Table Linear Fit
    thirdInput.value = "y = 2*x + 1";
    thirdInput.dispatchEvent(new desk.window.Event("input", { bubbles: true }));
    const beforeCount = desk.window.document.querySelectorAll("#graph-rows .graph-row").length;
    desk.$("#graph-table-fit-linear").click();
    assert.equal(desk.window.document.querySelectorAll("#graph-rows .graph-row").length, beforeCount + 1);
    assert.equal(desk.$("#graph-table-plot").checked, true);

    // 5. Geometry: point_on glider, arc, tangent, per-object style bar, sliders & algebraic expr_point
    desk.$('[data-category="geometry"]').click();
    assert.ok(desk.$('[data-geo-tool="point_on"]'));
    assert.ok(desk.$('[data-geo-tool="arc"]'));
    assert.ok(desk.$('[data-geo-tool="tangent"]'));
    const exSel = desk.$("#geo-example-select");
    exSel.value = "tangent_glider";
    exSel.dispatchEvent(new desk.window.Event("change", { bubbles: true }));
    assert.ok(desk.window.document.querySelectorAll("#geo-slider-list .geo-slider-row").length >= 1);
    desk.$('[data-geo-action="style"]').click();
    assert.ok(desk.$(".geo-obj-style-bar"));
    desk.$("#geo-add-slider").click();
    assert.ok(desk.window.document.querySelectorAll("#geo-slider-list .geo-slider-row").length >= 2);
    desk.$("#geo-add-expr-pt").click();
    assert.ok(Number(desk.$("#geo-object-count").textContent) >= 9);
  } finally { desk.close(); }
});

test("v2.8.0: non-sticky desktop canvases, persistent desktop/iOS storage mirroring, and background live bridge polling", async () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const styleCss = fs.readFileSync(path.join(__dirname, "..", "static", "style.css"), "utf8");
  assert.doesNotMatch(styleCss, /\.graph-chart-card\s*\{[^}]*position:\s*sticky/s);
  assert.doesNotMatch(styleCss, /\.geo-canvas-card\s*\{[^}]*position:\s*sticky/s);

  // Desktop persistent storage mirrors language & settings via CaveqisDesktop.setStorageItem
  const saved = {};
  const desk = workspace({ desktop: true });
  try {
    desk.window.CaveqisDesktop.setStorageItem = (k, v) => { saved[k] = v; };
    desk.setLanguage("zh");
    assert.equal(saved["shuyan-language"], JSON.stringify("zh"));
  } finally { desk.close(); }

  // Live bridge continues polling and executing plot_graph while document.hidden === true (background tray)
  const appJs = fs.readFileSync(path.join(__dirname, "..", "static", "app.js"), "utf8");
  assert.doesNotMatch(appJs, /if\s*\(\s*document\.hidden\s*\|\|\s*liveBridgeBusy\s*\)/);
  assert.match(appJs, /action === "show"/);
  assert.match(appJs, /action === "hide"/);
});
