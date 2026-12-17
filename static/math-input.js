/* Shared editing and press feedback for mathematical inputs. */
(function (root) {
  "use strict";
  function insertTemplate(value, start, end, template) {
    const selected = value.slice(start, end);
    const slot = template.indexOf("□");
    if (slot >= 0) {
      const inserted = template.slice(0, slot) + selected + template.slice(slot + 1);
      const caret = start + slot + selected.length;
      return {value:value.slice(0,start) + inserted + value.slice(end), start:caret, end:caret};
    }
    let inserted = template;
    const opening = template.search(/[([{]/);
    if (selected && opening >= 0) inserted = template.slice(0, opening + 1) + selected + template.slice(opening + 1);
    else if (selected && template.startsWith("^")) inserted = "(" + selected + ")" + template;
    let caret = start + inserted.length;
    if (!selected && opening >= 0) caret = start + opening + 1;
    return {value:value.slice(0,start) + inserted + value.slice(end), start:caret, end:caret};
  }
  function backspace(value, start, end) {
    if (start === end && start > 0) start -= [...value.slice(0,start)].at(-1).length;
    return {value:value.slice(0,start) + value.slice(end), start, end:start};
  }
  function installKeyPreviews(document) {
    const keys = "button[data-insert],button[data-edit],button[data-graph-key],button[data-graph-edit]";
    const view = document.defaultView;
    const preview = document.createElement("div");
    preview.className = "math-key-preview";
    preview.setAttribute("aria-hidden","true");
    preview.hidden = true;
    document.body.append(preview);
    let held;
    let suppressedClick = null;

    function placePreview() {
      if (!held) return;
      const bounds = held.button.getBoundingClientRect();
      const halfWidth = preview.offsetWidth / 2;
      const center = bounds.left + bounds.width / 2;
      preview.style.left = Math.max(halfWidth + 8, Math.min(view.innerWidth - halfWidth - 8, center)) + "px";
      const above = bounds.top >= preview.offsetHeight + 12;
      preview.style.top = (above ? bounds.top - preview.offsetHeight - 7 : bounds.bottom + 7) + "px";
    }

    function clearHeldTimers(item) {
      if (!item) return;
      if (item.repeatDelay) view.clearTimeout(item.repeatDelay);
      if (item.repeatInterval) view.clearInterval(item.repeatInterval);
      if (item.clearAllTimer) view.clearTimeout(item.clearAllTimer);
    }

    function release(event) {
      if (!held || event?.pointerId !== undefined && event.pointerId !== held.pointerId) return;
      const current = held;
      const {button} = current;
      clearHeldTimers(current);
      button.classList.remove("math-key-held");
      held = null;
      preview.hidden = true;
      if (event?.type !== "pointerup") return;
      // Record the just-released key AND pointer coordinates so the browser's
      // delayed native click is suppressed even if the synthetic click caused a
      // layout shift (e.g. formula preview opening above the keypad and sliding
      // an adjacent key like `exp` under the original tap coordinates).
      suppressedClick = {
        button,
        time: Date.now(),
        x: Number.isFinite(event.clientX) ? event.clientX : null,
        y: Number.isFinite(event.clientY) ? event.clientY : null,
      };
      if (current.repeated || current.clearedAll) return;
      const bounds = button.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom ||
          button.disabled || !button.isConnected) return;
      // A long touch can lose its native click even when the context menu is cancelled.
      button.dispatchEvent(new view.MouseEvent("click",{bubbles:true,cancelable:true,detail:1}));
    }

    document.addEventListener("pointerdown", event => {
      // Any genuine new press begins a fresh gesture, so clear stale click suppression.
      suppressedClick = null;
      const button = event.target?.closest?.(keys);
      if (!button || button.disabled || event.button !== 0 || event.isPrimary === false) return;
      release();
      event.preventDefault();
      held = {button,pointerId:event.pointerId,repeated:false,clearedAll:false,repeatDelay:null,repeatInterval:null,clearAllTimer:null};
      button.classList.add("math-key-held");
      preview.textContent = button.dataset.operator || button.textContent.trim();
      preview.hidden = false;
      placePreview();

      if (button.dataset.edit === "backspace" || button.dataset.graphEdit === "backspace") {
        const activeHeld = held;
        activeHeld.repeatDelay = view.setTimeout(() => {
          if (held !== activeHeld || !button.isConnected) return;
          activeHeld.repeated = true;
          button.dispatchEvent(new view.MouseEvent("click",{bubbles:true,cancelable:true,detail:1}));
          activeHeld.repeatInterval = view.setInterval(() => {
            if (held !== activeHeld || !button.isConnected) { clearHeldTimers(activeHeld); return; }
            button.dispatchEvent(new view.MouseEvent("click",{bubbles:true,cancelable:true,detail:1}));
          }, 65);
        }, 350);
        activeHeld.clearAllTimer = view.setTimeout(() => {
          if (held !== activeHeld || !button.isConnected) return;
          if (activeHeld.repeatInterval) view.clearInterval(activeHeld.repeatInterval);
          activeHeld.repeatInterval = null;
          activeHeld.clearedAll = true;
          preview.textContent = document.documentElement.lang.startsWith("zh") ? "已清空" : "Cleared";
          placePreview();
          button.dispatchEvent(new view.CustomEvent("caveqis-clear-input",{bubbles:true,detail:{button}}));
        }, 1000);
      }
    }, true);
    for (const event of ["pointerup","pointercancel","lostpointercapture"]) view.addEventListener(event,release,true);
    document.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") suppressedClick = null;
    }, true);
    document.addEventListener("click",event=>{
      if (!suppressedClick || !event.isTrusted) return;
      if (Date.now() - suppressedClick.time > 650) {
        suppressedClick = null;
        return;
      }
      const hitKey = event.target?.closest?.(keys);
      const sameKey = hitKey === suppressedClick.button;
      const hasRealCoords = suppressedClick.x !== null && suppressedClick.y !== null
        && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)
        && !(suppressedClick.x === 0 && suppressedClick.y === 0 && event.clientX === 0 && event.clientY === 0);
      const nearRelease = hasRealCoords
        && Math.hypot(event.clientX - suppressedClick.x, event.clientY - suppressedClick.y) <= 44;
      const zeroDetailKey = event.detail === 0 && Boolean(hitKey);
      if (!sameKey && !nearRelease && !zeroDetailKey) return;
      suppressedClick = null;
      event.preventDefault();
      event.stopImmediatePropagation();
    },true);
    view.addEventListener("blur",release);
    view.addEventListener("scroll",placePreview,true);
    view.addEventListener("resize",placePreview);
    document.addEventListener("contextmenu",event=>{
      if (event.target.closest(keys)) event.preventDefault();
    });
  }
  function isMobileKeypadMode(doc) {
    if (!doc) return false;
    const win = doc.defaultView;
    const rootEl = doc.documentElement;
    if (rootEl.classList.contains("desktop-app")
      || rootEl.classList.contains("win-app")
      || rootEl.classList.contains("mac-app")
      || rootEl.classList.contains("linux-app")
      || Boolean(win?.CaveqisDesktop)
      || /\bElectron\//.test(win?.navigator?.userAgent || "")) {
      return false;
    }
    if (rootEl.classList.contains("mobile-app")) return true;
    const coarse = Boolean(win?.matchMedia?.("(pointer: coarse)")?.matches);
    const fine = Boolean(win?.matchMedia?.("(any-pointer: fine)")?.matches);
    return coarse && !fine;
  }
  function syncSystemKeyboardButtons(doc, targetId, enabled) {
    if (!doc) return;
    for (const btn of doc.querySelectorAll(`[data-system-keyboard="${targetId}"]`)) {
      btn.setAttribute("aria-pressed", String(Boolean(enabled)));
      btn.classList.toggle("active", Boolean(enabled));
    }
  }
  function configureVirtualInput(field) {
    if (!field) return;
    field.dataset.virtualKeypad = "true";
    field.dataset.systemKeyboard = "false";
    if (isMobileKeypadMode(field.ownerDocument)) {
      field.setAttribute("inputmode", "none");
    }
  }
  function setSystemKeyboard(field, enabled, targetKey) {
    if (!field) return;
    const doc = field.ownerDocument;
    const active = Boolean(enabled);
    const key = targetKey || field.id || "graph";
    field.dataset.systemKeyboard = active ? "true" : "false";
    if (active) {
      field.setAttribute("inputmode", "text");
      // On mobile WebViews, toggling inputmode on an already-focused element may not
      // open the OS keyboard until focus is re-acquired (without scrolling the page).
      if (isMobileKeypadMode(doc) && doc.activeElement === field) {
        try {
          field.dataset.systemKeyboardSwitching = "true";
          field.blur();
        } finally {
          delete field.dataset.systemKeyboardSwitching;
        }
      }
      field.focus({preventScroll: true});
    } else {
      if (isMobileKeypadMode(doc)) field.setAttribute("inputmode", "none");
      else field.removeAttribute("inputmode");
      doc.defaultView?.CaveqisPlatform?.hideKeyboard?.();
    }
    syncSystemKeyboardButtons(doc, key, active);
  }
  function deactivateSystemKeyboard(field, targetKey) {
    if (!field || field.dataset.systemKeyboardSwitching === "true") return;
    const doc = field.ownerDocument;
    const wasEnabled = field.dataset.systemKeyboard === "true";
    if (wasEnabled) {
      setSystemKeyboard(field, false, targetKey);
    } else if (isMobileKeypadMode(doc) && field.dataset.virtualKeypad === "true") {
      if (field.getAttribute("inputmode") !== "none") field.setAttribute("inputmode", "none");
      syncSystemKeyboardButtons(doc, targetKey || field.id || "graph", false);
    }
  }
  function focusVirtualInput(field) {
    if (!field) return;
    const doc = field.ownerDocument;
    if (!isMobileKeypadMode(doc) || field.getAttribute("inputmode") === "none") {
      field.focus({preventScroll: true});
    }
  }
  const api = {
    insertTemplate,
    backspace,
    installKeyPreviews,
    isMobileKeypadMode,
    configureVirtualInput,
    setSystemKeyboard,
    deactivateSystemKeyboard,
    focusVirtualInput,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.mathInput = api;
})(typeof window === "undefined" ? globalThis : window);
