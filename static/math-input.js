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

    function release(event) {
      if (!held || event?.pointerId !== undefined && event.pointerId !== held.pointerId) return;
      const {button} = held;
      button.classList.remove("math-key-held");
      held = null;
      preview.hidden = true;
      if (event?.type !== "pointerup") return;
      // Record the just-released key so the browser's follow-up trusted click
      // (which can have detail === 0 after pointerdown.preventDefault on mobile) is suppressed once.
      suppressedClick = {button, time: Date.now()};
      const bounds = button.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom ||
          button.disabled || !button.isConnected) return;
      // A long touch can lose its native click even when the context menu is cancelled.
      button.dispatchEvent(new view.MouseEvent("click",{bubbles:true,cancelable:true,detail:1}));
    }

    document.addEventListener("pointerdown", event => {
      const button = event.target.closest(keys);
      if (!button || button.disabled || event.button !== 0 || event.isPrimary === false) return;
      release();
      suppressedClick = null;
      event.preventDefault();
      held = {button,pointerId:event.pointerId};
      button.classList.add("math-key-held");
      preview.textContent = button.dataset.operator || button.textContent.trim();
      preview.hidden = false;
      placePreview();
    });
    for (const event of ["pointerup","pointercancel","lostpointercapture"]) view.addEventListener(event,release,true);
    document.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") suppressedClick = null;
    }, true);
    document.addEventListener("click",event=>{
      if (!suppressedClick || !event.isTrusted) return;
      if (Date.now() - suppressedClick.time > 800) {
        suppressedClick = null;
        return;
      }
      if (event.target.closest(keys) !== suppressedClick.button) return;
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
    return doc.documentElement.classList.contains("mobile-app")
      || Boolean(doc.defaultView?.matchMedia?.("(pointer: coarse)")?.matches);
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
      field.focus({preventScroll: true});
    } else {
      if (isMobileKeypadMode(doc)) field.setAttribute("inputmode", "none");
      else field.removeAttribute("inputmode");
      doc.defaultView?.CaveqisPlatform?.hideKeyboard?.();
    }
    syncSystemKeyboardButtons(doc, key, active);
  }
  function deactivateSystemKeyboard(field, targetKey) {
    if (!field) return;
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
