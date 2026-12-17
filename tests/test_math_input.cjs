const {test} = require("node:test");
const assert = require("node:assert/strict");
const {insertTemplate,backspace,installKeyPreviews} = require("../static/math-input.js");

test("empty function places the caret inside its parentheses",()=>{
  assert.deepEqual(insertTemplate("x=",2,2,"exp()"),{value:"x=exp()",start:6,end:6});
});
test("typed argument continues at the cursor and retains surrounding text",()=>{
  const inserted=insertTemplate("1+",2,2,"sqrt()");
  assert.equal(insertTemplate(inserted.value,inserted.start,inserted.end,"9").value,"1+sqrt(9)");
});
test("a selected expression is wrapped without dropping parameters",()=>{
  assert.equal(insertTemplate("x+1",0,3,"sin()").value,"sin(x+1)");
  assert.equal(insertTemplate("9",0,1,"log(,2)").value,"log(9,2)");
  assert.equal(insertTemplate("8",0,1,"root(,3)").value,"root(8,3)");
  assert.equal(insertTemplate("x+1",0,3,"^2").value,"(x+1)^2");
});
test("insertions work between matrix cells and on separate rows",()=>{
  assert.equal(insertTemplate("1,2",2,2,"exp()").value,"1,exp()2");
  assert.equal(insertTemplate("1,2",3,3,"\n").value,"1,2\n");
});
test("paired grouping brackets wrap a selection or place the caret inside",()=>{
  assert.deepEqual(insertTemplate("2+",2,2,"{}"),{value:"2+{}",start:3,end:3});
  assert.equal(insertTemplate("3*(4+1)",0,7,"[]").value,"[3*(4+1)]");
});
test("Chinese text remains intact and backspace handles full Unicode characters",()=>{
  assert.deepEqual(insertTemplate("力=",2,2,"温度"),{value:"力=温度",start:4,end:4});
  assert.equal(backspace("力=𝑥",4,4).value,"力=");
  assert.equal(backspace("力=温度",2,4).value,"力=");
});
test("installKeyPreviews suppresses duplicate trusted touch click even when detail is 0, without blocking keyboard Enter",()=>{
  const docListeners = {};
  const viewListeners = {};
  const dispatched = [];
  const preview = { className: "", hidden: false, style: {}, offsetWidth: 20, offsetHeight: 20, setAttribute(){} };
  const button = {
    dataset: { insert: "1" },
    textContent: "1",
    disabled: false,
    isConnected: true,
    classList: { add(){}, remove(){} },
    getBoundingClientRect: () => ({ left: 10, right: 50, top: 10, bottom: 50 }),
    closest: () => button,
    dispatchEvent(ev) { dispatched.push(ev); return true; },
  };
  const view = {
    innerWidth: 400,
    MouseEvent: class { constructor(type, opts) { this.type = type; Object.assign(this, opts); this.isTrusted = false; } },
    addEventListener(type, fn) { (viewListeners[type] ||= []).push(fn); },
  };
  const doc = {
    defaultView: view,
    body: { append(){} },
    createElement: () => preview,
    addEventListener(type, fn) { (docListeners[type] ||= []).push(fn); },
  };
  installKeyPreviews(doc);

  // Pointer tap fires synthetic click on pointerup.
  docListeners.pointerdown[0]({ target: button, button: 0, pointerId: 1, isPrimary: true, preventDefault(){} });
  viewListeners.pointerup[0]({ type: "pointerup", pointerId: 1, clientX: 25, clientY: 25 });
  assert.equal(dispatched.length, 1);

  // Follow-up native trusted click with detail === 0 MUST be suppressed (prevents '11' double input).
  let prevented = false, stopped = false;
  docListeners.click[0]({
    isTrusted: true, detail: 0, target: button,
    preventDefault() { prevented = true; },
    stopImmediatePropagation() { stopped = true; },
  });
  assert.equal(prevented, true);
  assert.equal(stopped, true);

  // Keyboard activation after a tap MUST NOT be suppressed.
  docListeners.pointerdown[0]({ target: button, button: 0, pointerId: 2, isPrimary: true, preventDefault(){} });
  viewListeners.pointerup[0]({ type: "pointerup", pointerId: 2, clientX: 25, clientY: 25 });
  docListeners.keydown[0]({ key: "Enter" });
  let kbPrevented = false;
  docListeners.click[0]({
    isTrusted: true, detail: 0, target: button,
    preventDefault() { kbPrevented = true; },
    stopImmediatePropagation() { kbPrevented = true; },
  });
  assert.equal(kbPrevented, false);

  // Shifted delayed trusted click on an adjacent key (e.g. tapping `x` causes preview
  // layout shift so `exp` slides under the finger's tap coordinates) MUST be suppressed.
  const buttonExp = {
    dataset: { graphKey: "exp()" },
    textContent: "exp",
    disabled: false,
    isConnected: true,
    classList: { add(){}, remove(){} },
    getBoundingClientRect: () => ({ left: 10, right: 50, top: 10, bottom: 50 }),
    closest: () => buttonExp,
    dispatchEvent(ev) { dispatched.push(ev); return true; },
  };
  docListeners.pointerdown[0]({ target: button, button: 0, pointerId: 3, isPrimary: true, preventDefault(){} });
  viewListeners.pointerup[0]({ type: "pointerup", pointerId: 3, clientX: 25, clientY: 25 });
  let ghostPrevented = false, ghostStopped = false;
  docListeners.click[0]({
    isTrusted: true, detail: 1, target: buttonExp, clientX: 26, clientY: 26,
    preventDefault() { ghostPrevented = true; },
    stopImmediatePropagation() { ghostStopped = true; },
  });
  assert.equal(ghostPrevented, true);
  assert.equal(ghostStopped, true);

  // A subsequent genuine tap on `exp` (starting with a fresh pointerdown) works normally.
  const beforeExpTap = dispatched.length;
  docListeners.pointerdown[0]({ target: buttonExp, button: 0, pointerId: 4, isPrimary: true, preventDefault(){} });
  viewListeners.pointerup[0]({ type: "pointerup", pointerId: 4, clientX: 25, clientY: 25 });
  assert.equal(dispatched.length, beforeExpTap + 1);
});
