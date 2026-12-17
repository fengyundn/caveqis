/* Mobile full-screen canvas & collapsible/draggable bottom sheet controller.
 * Strictly gated on `.mobile-app` (Android & iOS packages only); desktop and
 * narrow regular browser windows remain completely untouched.
 */
(function (root) {
  "use strict";

  let initialized = false;
  let backdropEl = null;
  let graphSheet = null;
  let geoSheet = null;
  let geoQuickbarEl = null;
  let geoToolbarObserver = null;
  let graphRowsObserver = null;
  let geoCountObserver = null;
  let sidebarObserver = null;
  let keyboardInsetPx = 0;
  let nativeKeyboardSeen = false;
  let lockedViewportWidth = 0;
  let lockedViewportHeight = 0;

  function isMobileApp() {
    return Boolean(document.documentElement?.classList?.contains("mobile-app"));
  }

  function isZh() {
    const sel = document.getElementById("language-select");
    if (sel && sel.value) return sel.value === "zh";
    return (document.documentElement?.lang || "").toLowerCase().startsWith("zh");
  }

  const CHEVRON_DOWN_SVG = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6l4.5 4.5L12.5 6"/></svg>';
  const CHEVRON_UP_SVG = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 10l4.5-4.5L12.5 10"/></svg>';

  function label(en, zh) {
    return isZh() ? zh : en;
  }

  function getViewportHeight() {
    if (lockedViewportHeight > 0 && keyboardInsetPx > 0) {
      return Math.max(240, lockedViewportHeight - keyboardInsetPx);
    }
    return Math.max(320, window.visualViewport?.height || window.innerHeight || 640);
  }

  function updateLockedViewport() {
    const w = Math.round(window.innerWidth || 0);
    const h = Math.round(window.innerHeight || 0);
    if (!w || !h) return;
    // Update the locked full-screen height only on initial load, orientation/width
    // change, or when the viewport grows (never shrink it when an OS keyboard opens).
    if (!lockedViewportHeight || Math.abs(w - lockedViewportWidth) > 20 || h > lockedViewportHeight) {
      lockedViewportWidth = w;
      lockedViewportHeight = h;
      document.documentElement.style.setProperty("--mobile-vh", `${lockedViewportHeight}px`);
    }
  }

  function scrollIntoVerticalContainer(container, target, pad = 12) {
    if (!container || !target || !container.contains(target)) return;
    const cRect = container.getBoundingClientRect();
    const tRect = target.getBoundingClientRect();
    if (!cRect.height) return;
    if (tRect.top < cRect.top + pad) {
      container.scrollTop = Math.max(0, container.scrollTop - (cRect.top + pad - tRect.top));
    } else if (tRect.bottom > cRect.bottom - pad) {
      container.scrollTop += (tRect.bottom - (cRect.bottom - pad));
    }
  }

  function scrollIntoHorizontalContainer(container, target, pad = 10) {
    if (!container || !target || !container.contains(target)) return;
    const cRect = container.getBoundingClientRect();
    const tRect = target.getBoundingClientRect();
    if (!cRect.width) return;
    if (tRect.left < cRect.left + pad) {
      container.scrollLeft = Math.max(0, container.scrollLeft - (cRect.left + pad - tRect.left));
    } else if (tRect.right > cRect.right - pad) {
      container.scrollLeft += (tRect.right - (cRect.right - pad));
    }
  }

  function isSystemKeyboardField(el) {
    if (!el || !el.matches) return false;
    if (!el.matches("input, textarea, [contenteditable='true']")) return false;
    if (el.matches('input[type="checkbox"], input[type="radio"], input[type="range"], input[type="button"], input[type="submit"], input[type="file"], input[type="color"]')) {
      return false;
    }
    return el.getAttribute("inputmode") !== "none";
  }

  function closeCustomGraphKeypad() {
    const kbd = document.getElementById("graph-keyboard");
    if (kbd?.open) {
      kbd.open = false;
      graphSheet?.syncKeypadButton();
    }
  }

  function keepActiveInputVisibleInSheet() {
    const active = document.activeElement;
    if (!active) return;
    const body = active.closest?.(".mobile-sheet-body");
    if (body) scrollIntoVerticalContainer(body, active, 14);
  }

  function resetOuterScrollIfNeeded() {
    if (!document.body?.classList?.contains("mobile-canvas-page")) return;
    if ((window.scrollY || 0) !== 0 || (window.scrollX || 0) !== 0) {
      try { window.scrollTo?.(0, 0); } catch { /* ignore in JSDOM */ }
    }
  }

  function applyKeyboardInset(px) {
    const next = Math.max(0, Math.min(Math.round(Number(px) || 0), Math.round((lockedViewportHeight || window.innerHeight || 800) * 0.72)));
    if (next === keyboardInsetPx && document.documentElement.style.getPropertyValue("--mobile-kb-height") === `${next}px`) {
      return;
    }
    keyboardInsetPx = next;
    document.documentElement.style.setProperty("--mobile-kb-height", `${next}px`);
    document.body.classList.toggle("mobile-kb-open", next > 0);
    if (next > 0) {
      closeCustomGraphKeypad();
      resetOuterScrollIfNeeded();
      window.requestAnimationFrame?.(() => {
        resetOuterScrollIfNeeded();
        keepActiveInputVisibleInSheet();
      });
    } else {
      resetOuterScrollIfNeeded();
    }
  }

  function setKeyboardInset(px) {
    if (!isMobileApp()) return;
    nativeKeyboardSeen = true;
    applyKeyboardInset(px);
  }

  function getTopbarClearance() {
    const topbar = document.querySelector(".topbar");
    if (!topbar) return 70;
    const rect = topbar.getBoundingClientRect();
    return Math.max(62, Math.round((rect.bottom || 64) + 8));
  }

  function createSheetController(options) {
    const {
      panelEl,
      sheetEl,
      idPrefix,
      titlePair,
      defaultState,
      withKeypadToggle,
      moveNodesToBody,
      keepFooterNodes,
      getCountText,
    } = options;

    if (!panelEl || !sheetEl) return null;

    const header = document.createElement("div");
    header.className = "mobile-sheet-header";

    const dragHandle = document.createElement("button");
    dragHandle.type = "button";
    dragHandle.className = "mobile-sheet-handle";
    dragHandle.id = `${idPrefix}-sheet-handle`;
    dragHandle.innerHTML = '<span class="mobile-sheet-grip" aria-hidden="true"></span>';

    const headerBar = document.createElement("div");
    headerBar.className = "mobile-sheet-bar";

    const titleWrap = document.createElement("div");
    titleWrap.className = "mobile-sheet-title-wrap";
    const titleEl = document.createElement("span");
    titleEl.className = "mobile-sheet-title";
    const countEl = document.createElement("span");
    countEl.className = "mobile-sheet-count";
    titleWrap.append(titleEl, countEl);

    const actionsWrap = document.createElement("div");
    actionsWrap.className = "mobile-sheet-actions";

    let keypadBtn = null;
    if (withKeypadToggle) {
      keypadBtn = document.createElement("button");
      keypadBtn.type = "button";
      keypadBtn.className = "mobile-sheet-btn mobile-sheet-kbd-btn";
      keypadBtn.id = `${idPrefix}-keypad-toggle`;
      keypadBtn.setAttribute("aria-pressed", "false");
      keypadBtn.innerHTML = '<span aria-hidden="true">⌨</span><span class="mobile-sheet-btn-text"></span>';
      actionsWrap.append(keypadBtn);
    }

    const collapseBtn = document.createElement("button");
    collapseBtn.type = "button";
    collapseBtn.className = "mobile-sheet-btn mobile-sheet-collapse-btn";
    collapseBtn.id = `${idPrefix}-sheet-toggle`;
    collapseBtn.setAttribute("aria-expanded", "true");
    actionsWrap.append(collapseBtn);

    headerBar.append(titleWrap, actionsWrap);
    header.append(dragHandle, headerBar);

    const body = document.createElement("div");
    body.className = "mobile-sheet-body";

    const footerSet = new Set((keepFooterNodes || []).filter(Boolean));
    const existingChildren = [...sheetEl.children];
    for (const child of existingChildren) {
      if (footerSet.has(child)) continue;
      body.append(child);
    }
    for (const extra of (moveNodesToBody || [])) {
      if (extra && extra.parentElement !== body) body.append(extra);
    }

    sheetEl.prepend(body);
    sheetEl.prepend(header);
    sheetEl.classList.add("mobile-bottom-sheet");

    const liveRegion = document.createElement("div");
    liveRegion.className = "mobile-sheet-sr";
    liveRegion.setAttribute("aria-live", "polite");
    sheetEl.append(liveRegion);

    let state = defaultState || "half";
    let customHeightPx = null;

    function announce(msg) {
      liveRegion.textContent = msg;
    }

    function updateCount() {
      if (!getCountText) {
        countEl.hidden = true;
        return;
      }
      const txt = getCountText();
      countEl.textContent = txt;
      countEl.hidden = !txt;
    }

    function syncKeypadButton() {
      if (!keypadBtn) return;
      const kbd = document.getElementById("graph-keyboard");
      const open = Boolean(kbd?.open);
      keypadBtn.setAttribute("aria-pressed", String(open));
      keypadBtn.classList.toggle("active", open);
      const txt = keypadBtn.querySelector(".mobile-sheet-btn-text");
      if (txt) txt.textContent = label("Keypad", "键盘");
      const aria = open ? label("Hide math keyboard", "收起数学键盘") : label("Show math keyboard", "展开数学键盘");
      keypadBtn.setAttribute("aria-label", aria);
      keypadBtn.title = aria;
    }

    function refreshLabels() {
      titleEl.textContent = label(titlePair[0], titlePair[1]);
      dragHandle.setAttribute(
        "aria-label",
        label(
          `Resize ${titlePair[0]} panel. Drag or use Up/Down arrow keys.`,
          `调整${titlePair[1]}面板高度，可上下拖动或按方向键。`
        )
      );
      const collapsed = state === "collapsed";
      collapseBtn.innerHTML = collapsed ? CHEVRON_UP_SVG : CHEVRON_DOWN_SVG;
      const toggleLabel = collapsed
        ? label(`Expand ${titlePair[0]} panel`, `展开${titlePair[1]}面板`)
        : label(`Collapse ${titlePair[0]} panel`, `收起${titlePair[1]}面板`);
      collapseBtn.setAttribute("aria-label", toggleLabel);
      collapseBtn.title = toggleLabel;
      collapseBtn.setAttribute("aria-expanded", String(!collapsed));
      syncKeypadButton();
      updateCount();
    }

    function applyState(nextState, { silent = false } = {}) {
      state = nextState;
      customHeightPx = null;
      sheetEl.style.removeProperty("--sheet-height");
      sheetEl.dataset.sheetState = state;
      sheetEl.classList.toggle("is-collapsed", state === "collapsed");
      sheetEl.classList.toggle("is-half", state === "half");
      sheetEl.classList.toggle("is-expanded", state === "expanded");
      if (state === "collapsed" && withKeypadToggle) {
        const kbd = document.getElementById("graph-keyboard");
        if (kbd) kbd.open = false;
      }
      refreshLabels();
      if (!silent) {
        const names = {
          collapsed: label("collapsed", "已收起"),
          half: label("half screen", "半屏展开"),
          expanded: label("expanded", "高屏展开"),
        };
        announce(`${label(titlePair[0], titlePair[1])} ${names[state] || state}`);
      }
    }

    function clampSheetHeight(px) {
      const vh = getViewportHeight();
      const minH = 56;
      const maxH = Math.max(240, vh - getTopbarClearance() - 12);
      return Math.max(minH, Math.min(maxH, Math.round(px)));
    }

    // Toggle collapse / expand on chevron click
    collapseBtn.addEventListener("click", () => {
      if (state === "collapsed") applyState("half");
      else applyState("collapsed");
    });

    // Tapping the title area while collapsed also expands the sheet
    titleWrap.addEventListener("click", () => {
      if (state === "collapsed") applyState("half");
    });

    // Keypad toggle button (Graphing sheet only)
    if (keypadBtn) {
      keypadBtn.addEventListener("click", () => {
        const kbd = document.getElementById("graph-keyboard");
        if (!kbd) return;
        const willOpen = !kbd.open;
        if (willOpen && state === "collapsed") applyState("half", { silent: true });
        kbd.open = willOpen;
        syncKeypadButton();
      });
    }

    // Accessible keyboard resize on drag handle (Modern Web Guidance `drag`)
    dragHandle.addEventListener("keydown", (event) => {
      if (event.key === "ArrowUp") {
        event.preventDefault();
        applyState(state === "collapsed" ? "half" : "expanded");
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        applyState(state === "expanded" ? "half" : "collapsed");
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        applyState(state === "collapsed" ? "half" : "collapsed");
      }
    });

    // Pointer drag with 4px threshold + pointer capture
    let dragInfo = null;
    dragHandle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.isPrimary === false) return;
      const rect = sheetEl.getBoundingClientRect();
      dragInfo = {
        pointerId: event.pointerId,
        startY: event.clientY,
        startHeight: rect.height || (state === "collapsed" ? 56 : Math.round(getViewportHeight() * 0.46)),
        moved: false,
      };
      try { dragHandle.setPointerCapture?.(event.pointerId); } catch { /* ignore in JSDOM */ }
    });

    dragHandle.addEventListener("pointermove", (event) => {
      if (!dragInfo || event.pointerId !== dragInfo.pointerId) return;
      const dy = dragInfo.startY - event.clientY;
      if (!dragInfo.moved && Math.abs(dy) < 4) return;
      dragInfo.moved = true;
      sheetEl.classList.add("is-dragging");
      dragHandle.classList.add("dragging");
      customHeightPx = clampSheetHeight(dragInfo.startHeight + dy);
      sheetEl.style.setProperty("--sheet-height", `${customHeightPx}px`);
    });

    function endDrag(event) {
      if (!dragInfo || (event && event.pointerId !== undefined && event.pointerId !== dragInfo.pointerId)) return;
      const info = dragInfo;
      dragInfo = null;
      sheetEl.classList.remove("is-dragging");
      dragHandle.classList.remove("dragging");
      if (!info.moved) {
        // Simple tap on handle cycles collapsed <-> half
        applyState(state === "collapsed" ? "half" : "collapsed");
        return;
      }
      const vh = getViewportHeight();
      const ratio = (customHeightPx ?? info.startHeight) / vh;
      if (ratio < 0.22) applyState("collapsed");
      else if (ratio > 0.62) applyState("expanded");
      else applyState("half");
    }

    dragHandle.addEventListener("pointerup", endDrag);
    dragHandle.addEventListener("pointercancel", endDrag);
    dragHandle.addEventListener("lostpointercapture", () => {
      if (dragInfo) endDrag({ pointerId: dragInfo.pointerId });
    });

    applyState(state, { silent: true });

    return {
      sheetEl,
      body,
      getState: () => state,
      setState: applyState,
      refreshLabels,
      updateCount,
      syncKeypadButton,
    };
  }

  function setupSidebarBackdrop() {
    if (backdropEl) return;
    backdropEl = document.createElement("div");
    backdropEl.id = "mobile-sidebar-backdrop";
    backdropEl.className = "mobile-sidebar-backdrop";
    backdropEl.hidden = true;
    document.body.append(backdropEl);

    const syncBackdrop = () => {
      const sidebar = document.getElementById("sidebar");
      const open = Boolean(sidebar?.classList?.contains("open"));
      backdropEl.hidden = !open;
      document.body.classList.toggle("mobile-sidebar-open", open);
    };

    backdropEl.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    backdropEl.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      document.getElementById("sidebar-close")?.click();
    });

    const sidebar = document.getElementById("sidebar");
    if (sidebar && typeof MutationObserver === "function") {
      sidebarObserver = new MutationObserver(syncBackdrop);
      sidebarObserver.observe(sidebar, { attributes: true, attributeFilter: ["class"] });
    }
    syncBackdrop();
  }

  function syncGeoQuickbar() {
    if (!geoQuickbarEl) return;
    const source = document.getElementById("geo-toolbar");
    if (!source) return;
    const buttons = [...source.querySelectorAll(".geo-tool-btn[data-geo-tool]")];
    if (!buttons.length) return;
    geoQuickbarEl.replaceChildren(...buttons.map((srcBtn) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mobile-geo-quick-btn" + (srcBtn.classList.contains("active") ? " active" : "");
      btn.dataset.geoQuickTool = srcBtn.dataset.geoTool;
      btn.setAttribute("aria-pressed", srcBtn.getAttribute("aria-pressed") || "false");
      btn.title = srcBtn.title || "";
      btn.setAttribute("aria-label", srcBtn.title || srcBtn.textContent.trim());
      const icon = srcBtn.querySelector(".geo-tool-icon")?.textContent || "";
      const name = srcBtn.querySelector("span:last-child")?.textContent || srcBtn.textContent.trim();
      const iconSpan = document.createElement("span");
      iconSpan.className = "mobile-geo-quick-icon";
      iconSpan.setAttribute("aria-hidden", "true");
      iconSpan.textContent = icon;
      const nameSpan = document.createElement("span");
      nameSpan.className = "mobile-geo-quick-label";
      nameSpan.textContent = name;
      btn.append(iconSpan, nameSpan);
      return btn;
    }));
  }

  function setupGeoQuickbar() {
    const geoCard = document.querySelector("#geometry-panel .geo-canvas-card");
    const header = geoCard?.querySelector(".graph-chart-header");
    const source = document.getElementById("geo-toolbar");
    if (!geoCard || !header || !source || geoQuickbarEl) return;

    geoQuickbarEl = document.createElement("div");
    geoQuickbarEl.id = "mobile-geo-quickbar";
    geoQuickbarEl.className = "mobile-geo-quickbar";
    geoQuickbarEl.setAttribute("role", "toolbar");
    geoQuickbarEl.setAttribute("aria-label", label("Geometry tools", "几何工具"));
    header.after(geoQuickbarEl);

    geoQuickbarEl.addEventListener("click", (event) => {
      const btn = event.target?.closest?.("[data-geo-quick-tool]");
      if (!btn) return;
      const toolId = btn.dataset.geoQuickTool;
      const orig = [...source.querySelectorAll(".geo-tool-btn[data-geo-tool]")]
        .find((el) => el.dataset.geoTool === toolId);
      orig?.click();
      // Keep active tool visible in horizontal strip without scrolling outer page
      scrollIntoHorizontalContainer(geoQuickbarEl, btn, 10);
    });

    if (typeof MutationObserver === "function") {
      geoToolbarObserver = new MutationObserver(() => syncGeoQuickbar());
      geoToolbarObserver.observe(source, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "aria-pressed"] });
    }
    syncGeoQuickbar();
  }

  function setupGraphInteractions() {
    const kbd = document.getElementById("graph-keyboard");
    if (kbd) {
      kbd.addEventListener("toggle", () => {
        graphSheet?.syncKeypadButton();
      });
    }

    const sysKbdBtn = document.getElementById("graph-system-keyboard");
    if (sysKbdBtn) {
      sysKbdBtn.addEventListener("click", () => {
        window.setTimeout?.(() => {
          const active = sysKbdBtn.getAttribute("aria-pressed") === "true";
          const kbdEl = document.getElementById("graph-keyboard");
          if (active && kbdEl?.open) {
            kbdEl.open = false;
            graphSheet?.syncKeypadButton();
          }
        }, 0);
      });
    }

    const rowsEl = document.getElementById("graph-rows");
    if (rowsEl) {
      const openKeypadForInput = (input) => {
        if (!input || !input.classList.contains("graph-formula")) return;
        if (input.dataset.systemKeyboard === "true") return;
        if (graphSheet && graphSheet.getState() === "collapsed") {
          graphSheet.setState("half", { silent: true });
        }
        const kbdEl = document.getElementById("graph-keyboard");
        if (kbdEl && !kbdEl.open) {
          kbdEl.open = true;
          graphSheet?.syncKeypadButton();
        }
        window.requestAnimationFrame?.(() => {
          scrollIntoVerticalContainer(graphSheet?.body, input, 12);
        });
      };

      rowsEl.addEventListener("focusin", (event) => {
        const input = event.target?.closest?.(".graph-formula");
        if (input) openKeypadForInput(input);
      });
      rowsEl.addEventListener("pointerup", (event) => {
        const input = event.target?.closest?.(".graph-formula");
        if (input) openKeypadForInput(input);
      });

      if (typeof MutationObserver === "function") {
        graphRowsObserver = new MutationObserver(() => graphSheet?.updateCount());
        graphRowsObserver.observe(rowsEl, { childList: true });
      }
    }

    const geoCount = document.getElementById("geo-object-count");
    if (geoCount && typeof MutationObserver === "function") {
      geoCountObserver = new MutationObserver(() => geoSheet?.updateCount());
      geoCountObserver.observe(geoCount, { childList: true, characterData: true, subtree: true });
    }

    // Prevent double keyboards (OS keyboard + custom math keypad) and lock outer scroll
    // on canvas pages when any OS-keyboard field receives focus.
    document.addEventListener("focusin", (event) => {
      const target = event.target;
      if (isSystemKeyboardField(target)) {
        closeCustomGraphKeypad();
        if (document.body.classList.contains("mobile-canvas-page")) {
          window.requestAnimationFrame?.(() => {
            resetOuterScrollIfNeeded();
            keepActiveInputVisibleInSheet();
          });
        }
      }
    });

    // Guard against iOS/Android WebView nudging outer document scroll on fixed canvas pages.
    window.addEventListener("scroll", resetOuterScrollIfNeeded, { passive: true });

    // Lock full-screen viewport height across keyboard open/close; update only on real
    // orientation/width changes.
    updateLockedViewport();
    window.addEventListener("resize", () => {
      updateLockedViewport();
    }, { passive: true });

    // VisualViewport fallback when native IME height callback isn't driving --mobile-kb-height
    // (e.g., browser preview or older WebViews).
    if (window.visualViewport) {
      const syncVisualViewport = () => {
        resetOuterScrollIfNeeded();
        if (nativeKeyboardSeen) return;
        const baseH = lockedViewportHeight || window.innerHeight || 0;
        const diff = Math.round(baseH - window.visualViewport.height - (window.visualViewport.offsetTop || 0));
        applyKeyboardInset(diff > 110 ? diff : 0);
      };
      window.visualViewport.addEventListener("resize", syncVisualViewport, { passive: true });
      window.visualViewport.addEventListener("scroll", resetOuterScrollIfNeeded, { passive: true });
    }
  }

  function init() {
    if (initialized || !isMobileApp()) return;
    initialized = true;

    setupSidebarBackdrop();

    const graphPanel = document.getElementById("graph-panel");
    const graphEditor = graphPanel?.querySelector(".graph-editor");
    const graphKeyboard = document.getElementById("graph-keyboard");
    const graphTable = document.getElementById("graph-table");
    const graphLandmarks = document.getElementById("graph-landmark-field");
    if (graphPanel && graphEditor) {
      graphSheet = createSheetController({
        panelEl: graphPanel,
        sheetEl: graphEditor,
        idPrefix: "mobile-graph",
        titlePair: ["Expressions", "表达式"],
        defaultState: "half",
        withKeypadToggle: true,
        moveNodesToBody: [graphLandmarks, graphTable],
        keepFooterNodes: [graphKeyboard],
        getCountText: () => String(document.querySelectorAll("#graph-rows .graph-row").length),
      });
    }

    const geoPanel = document.getElementById("geometry-panel");
    const geoSide = geoPanel?.querySelector(".geo-side-card");
    if (geoPanel && geoSide) {
      setupGeoQuickbar();
      geoSheet = createSheetController({
        panelEl: geoPanel,
        sheetEl: geoSide,
        idPrefix: "mobile-geo",
        titlePair: ["Geometry", "几何对象"],
        defaultState: "collapsed",
        withKeypadToggle: false,
        moveNodesToBody: [],
        keepFooterNodes: [],
        getCountText: () => (document.getElementById("geo-object-count")?.textContent || "0").trim(),
      });
    }

    setupGraphInteractions();
    syncPage();
  }

  function syncPage(activeUtility) {
    if (!isMobileApp()) return;
    if (!initialized) init();
    const graphPanel = document.getElementById("graph-panel");
    const geoPanel = document.getElementById("geometry-panel");
    const isGraph = activeUtility ? activeUtility === "graph" : Boolean(graphPanel && !graphPanel.hidden);
    const isGeo = activeUtility ? activeUtility === "geometry" : Boolean(geoPanel && !geoPanel.hidden);
    const isCanvasPage = isGraph || isGeo;
    document.body.classList.toggle("mobile-canvas-page", isCanvasPage);
    document.body.classList.toggle("mobile-graph-active", isGraph);
    document.body.classList.toggle("mobile-geo-active", isGeo);
    if (isGeo) syncGeoQuickbar();
    if (isCanvasPage) {
      resetOuterScrollIfNeeded();
      window.requestAnimationFrame?.(() => {
        window.dispatchEvent(new Event("resize"));
      });
    }
    refreshLabels();
  }

  function refreshLabels() {
    if (!initialized) return;
    graphSheet?.refreshLabels();
    geoSheet?.refreshLabels();
    if (geoQuickbarEl) {
      geoQuickbarEl.setAttribute("aria-label", label("Geometry tools", "几何工具"));
      syncGeoQuickbar();
    }
  }

  function handleBack() {
    if (!initialized || !isMobileApp()) return false;
    const graphPanel = document.getElementById("graph-panel");
    const geoPanel = document.getElementById("geometry-panel");
    if (graphPanel && !graphPanel.hidden) {
      const kbd = document.getElementById("graph-keyboard");
      if (kbd?.open) {
        kbd.open = false;
        graphSheet?.syncKeypadButton();
        return true;
      }
      if (graphSheet && graphSheet.getState() === "expanded") {
        graphSheet.setState("half");
        return true;
      }
    }
    if (geoPanel && !geoPanel.hidden && geoSheet && geoSheet.getState() !== "collapsed") {
      geoSheet.setState("collapsed");
      return true;
    }
    return false;
  }

  root.CaveqisMobileSheet = {
    init,
    syncPage,
    syncGeoQuickbar,
    refreshLabels,
    handleBack,
    setKeyboardInset,
    getGraphSheet: () => graphSheet,
    getGeoSheet: () => geoSheet,
  };
})(typeof window === "undefined" ? globalThis : window);
