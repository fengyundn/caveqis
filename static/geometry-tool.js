/* Interactive Dynamic Euclidean Geometry workspace for CAVEQIS. */
"use strict";

const GEO_PALETTE = ["#4f46e5", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899", "#14b8a6"];
const GEO_STORAGE_KEY = "caveqis-geometry-v1";
const GEO_MAX_UNDO = 60;

const GEO_TOOLS = [
  // Basic
  { id: "select", group: "basic", icon: "↖", en: "Select / Drag", zh: "选择 / 拖动", hintEn: "Drag free points to explore, or drag empty space to pan.", hintZh: "拖动自由点可实时联动，拖动空白处可平移画布。" },
  { id: "point", group: "basic", icon: "•", en: "Point", zh: "点", hintEn: "Click anywhere to place a point (auto-snaps to intersections).", hintZh: "点击任意位置创建点（自动吸附交点）。" },
  { id: "point_on", group: "basic", icon: "◉", en: "Point on Obj", zh: "约束点", hintEn: "Click a segment, line, ray, or circle to lock a sliding point on it.", hintZh: "点击线段、直线、射线或圆，创建沿对象滑动的约束点。" },
  { id: "segment", group: "basic", icon: "╱", en: "Segment", zh: "线段", hintEn: "Select or place 2 points for a segment.", hintZh: "选择或点击 2 个点创建线段。" },
  { id: "line", group: "basic", icon: "↔", en: "Line", zh: "直线", hintEn: "Select or place 2 points for an infinite line.", hintZh: "选择或点击 2 个点创建直线。" },
  { id: "ray", group: "basic", icon: "↗", en: "Ray", zh: "射线", hintEn: "Select start point, then a direction point.", hintZh: "依次选择起点和方向点创建射线。" },
  { id: "vector", group: "basic", icon: "→", en: "Vector", zh: "向量", hintEn: "Select tail point, then tip point.", hintZh: "依次选择起点和终点创建向量。" },
  { id: "circle", group: "basic", icon: "○", en: "Circle", zh: "圆", hintEn: "Select center point, then a point on the circle.", hintZh: "先选圆心，再选圆上一点。" },
  { id: "arc", group: "basic", icon: "◠", en: "Arc", zh: "圆弧", hintEn: "Select center, start point, then end direction point for an arc.", hintZh: "依次选择圆心、弧起点和弧终点方向创建圆弧。" },
  { id: "compass", group: "basic", icon: "◎", en: "Compass", zh: "圆规", hintEn: "Select 2 points for radius, then select center point.", hintZh: "先选两点定半径，再选圆心。" },
  { id: "polygon", group: "basic", icon: "⬠", en: "Polygon", zh: "多边形", hintEn: "Click vertices in order, then click the first vertex to close.", hintZh: "依次点击顶点，最后回到第一个顶点闭合。" },
  // Construct
  { id: "midpoint", group: "construct", icon: "⟐", en: "Midpoint", zh: "中点", hintEn: "Select 2 points (or a segment) for its midpoint.", hintZh: "选择 2 个点或一条线段生成中点。" },
  { id: "perpendicular", group: "construct", icon: "⊥", en: "Perpendicular", zh: "垂线", hintEn: "Select a line/segment, then a point.", hintZh: "先选一条直线/线段，再选一个点。" },
  { id: "parallel", group: "construct", icon: "∥", en: "Parallel", zh: "平行线", hintEn: "Select a line/segment, then a point.", hintZh: "先选一条直线/线段，再选一个点。" },
  { id: "tangent", group: "construct", icon: "⟀", en: "Tangent", zh: "切线", hintEn: "Select a circle, then a point on or outside the circle.", hintZh: "先选一个圆，再选圆上或圆外一点作切线。" },
  { id: "perp_bisector", group: "construct", icon: "╂", en: "Perp. Bisector", zh: "垂直平分线", hintEn: "Select 2 points (or a segment) for its perpendicular bisector.", hintZh: "选择 2 个点或一条线段生成中垂线。" },
  { id: "angle_bisector", group: "construct", icon: "∠", en: "Angle Bisector", zh: "角平分线", hintEn: "Select 3 points (side, vertex, side) for the angle bisector.", hintZh: "依次选择边上一点、顶点和另一边上一点。" },
  { id: "intersect", group: "construct", icon: "✕", en: "Intersect", zh: "交点", hintEn: "Select 2 lines, segments, rays, or circles to mark intersections.", hintZh: "选择两条直线/线段/射线/圆生成交点。" },
  // Measure
  { id: "measure_dist", group: "measure", icon: "📏", en: "Distance", zh: "测距", hintEn: "Select 2 points to measure distance.", hintZh: "选择 2 个点测量距离。" },
  { id: "measure_angle", group: "measure", icon: "∡", en: "Angle", zh: "测角", hintEn: "Select 3 points (leg, vertex, leg) to measure angle.", hintZh: "依次选择边点、顶点、边点测量角度。" },
  // Transform
  { id: "reflect", group: "transform", icon: "⇋", en: "Reflect", zh: "轴对称", hintEn: "Select object (point/segment/polygon/circle), then mirror line.", hintZh: "先选要变换的对象，再选对称轴直线/线段。" },
  { id: "rotate", group: "transform", icon: "↻", en: "Rotate", zh: "旋转", hintEn: "Select object, then rotation center (uses angle input above).", hintZh: "先选对象，再选旋转中心（角度见上方输入框）。" },
  { id: "translate", group: "transform", icon: "⇉", en: "Translate", zh: "平移", hintEn: "Select object, then a vector.", hintZh: "先选对象，再选平移向量。" },
  { id: "dilate", group: "transform", icon: "⤢", en: "Dilate", zh: "位似缩放", hintEn: "Select object, then dilation center (uses scale input above).", hintZh: "先选对象，再选位似中心（缩放比见上方输入框）。" },
];

const GEO_EXAMPLES = [
  {
    id: "circumcircle",
    title: ["Triangle Circumcircle", "三角形外接圆"],
    objects: [
      { id: "p1", type: "point", label: "A", x: -3, y: -1.5, color: "#4f46e5", visible: true },
      { id: "p2", type: "point", label: "B", x: 3.2, y: -1.2, color: "#4f46e5", visible: true },
      { id: "p3", type: "point", label: "C", x: 0.4, y: 2.8, color: "#4f46e5", visible: true },
      { id: "poly1", type: "polygon", label: "△ABC", points: ["p1", "p2", "p3"], color: "#4f46e5", visible: true },
      { id: "pb1", type: "perp_bisector", label: "m₁", a: "p1", b: "p2", color: "#0ea5e9", visible: true },
      { id: "pb2", type: "perp_bisector", label: "m₂", a: "p2", b: "p3", color: "#0ea5e9", visible: true },
      { id: "o1", type: "intersect", label: "O", a: "pb1", b: "pb2", branch: 0, color: "#ef4444", visible: true },
      { id: "c1", type: "circle", label: "⊙O", c: "o1", p: "p1", color: "#10b981", visible: true },
    ],
  },
  {
    id: "centroid",
    title: ["Medians & Centroid", "三角形中线与重心"],
    objects: [
      { id: "p1", type: "point", label: "A", x: -3.2, y: -1.8, color: "#4f46e5", visible: true },
      { id: "p2", type: "point", label: "B", x: 3.4, y: -1.4, color: "#4f46e5", visible: true },
      { id: "p3", type: "point", label: "C", x: -0.6, y: 3.0, color: "#4f46e5", visible: true },
      { id: "poly1", type: "polygon", label: "△ABC", points: ["p1", "p2", "p3"], color: "#4f46e5", visible: true },
      { id: "m1", type: "midpoint", label: "M₁", a: "p2", b: "p3", color: "#0ea5e9", visible: true },
      { id: "m2", type: "midpoint", label: "M₂", a: "p1", b: "p3", color: "#0ea5e9", visible: true },
      { id: "m3", type: "midpoint", label: "M₃", a: "p1", b: "p2", color: "#0ea5e9", visible: true },
      { id: "s1", type: "segment", label: "AM₁", a: "p1", b: "m1", color: "#f59e0b", visible: true },
      { id: "s2", type: "segment", label: "BM₂", a: "p2", b: "m2", color: "#f59e0b", visible: true },
      { id: "s3", type: "segment", label: "CM₃", a: "p3", b: "m3", color: "#f59e0b", visible: true },
      { id: "g1", type: "intersect", label: "G", a: "s1", b: "s2", branch: 0, color: "#ef4444", visible: true },
    ],
  },
  {
    id: "transforms",
    title: ["Reflection & Rotation", "轴对称与旋转变换"],
    objects: [
      { id: "p1", type: "point", label: "A", x: -4.2, y: 0.4, color: "#4f46e5", visible: true },
      { id: "p2", type: "point", label: "B", x: -1.8, y: 0.4, color: "#4f46e5", visible: true },
      { id: "p3", type: "point", label: "C", x: -2.4, y: 2.8, color: "#4f46e5", visible: true },
      { id: "poly1", type: "polygon", label: "△ABC", points: ["p1", "p2", "p3"], color: "#4f46e5", visible: true },
      { id: "l1", type: "point", label: "L₁", x: 0, y: -3.2, color: "#64748b", visible: true },
      { id: "l2", type: "point", label: "L₂", x: 0, y: 3.4, color: "#64748b", visible: true },
      { id: "mirror", type: "line", label: "ℓ", a: "l1", b: "l2", color: "#0ea5e9", visible: true },
      { id: "ref1", type: "reflect", label: "Reflect(△ABC)", target: "poly1", axis: "mirror", color: "#10b981", visible: true },
      { id: "rot1", type: "rotate", label: "Rot90°(△ABC)", target: "poly1", center: "l1", angleDeg: -90, color: "#f59e0b", visible: true },
    ],
  },
  {
    id: "angles",
    title: ["Angle Bisector & Measure", "角平分线与实时度量"],
    objects: [
      { id: "p1", type: "point", label: "A", x: 3.5, y: 0, color: "#4f46e5", visible: true },
      { id: "p2", type: "point", label: "O", x: -1.8, y: -1.2, color: "#4f46e5", visible: true },
      { id: "p3", type: "point", label: "B", x: 1.4, y: 3.0, color: "#4f46e5", visible: true },
      { id: "r1", type: "ray", label: "OA", a: "p2", b: "p1", color: "#4f46e5", visible: true },
      { id: "r2", type: "ray", label: "OB", a: "p2", b: "p3", color: "#4f46e5", visible: true },
      { id: "ab1", type: "angle_bisector", label: "bisector", a: "p1", v: "p2", b: "p3", color: "#10b981", visible: true },
      { id: "ang1", type: "angle", label: "∠AOB", a: "p1", v: "p2", b: "p3", color: "#f59e0b", visible: true },
      { id: "dist1", type: "distance", label: "|AB|", a: "p1", b: "p3", color: "#ef4444", visible: true },
    ],
  },
  {
    id: "tangent_glider",
    title: ["Glider, Tangent & Algebra", "约束滑点、切线与参数联动"],
    sliders: [{ name: "a", value: 1.0, min: -6.28, max: 6.28, step: 0.05 }],
    objects: [
      { id: "o1", type: "point", label: "O", x: 0, y: 0, color: "#4f46e5", visible: true },
      { id: "r1", type: "point", label: "R", x: 2.5, y: 0, color: "#4f46e5", visible: true },
      { id: "c1", type: "circle", label: "⊙O", c: "o1", p: "r1", color: "#0ea5e9", visible: true },
      { id: "g1", type: "point_on", label: "P", host: "c1", t: 0.85, color: "#ef4444", visible: true },
      { id: "tan1", type: "tangent", label: "t", circle: "c1", p: "g1", branch: 0, color: "#10b981", dashed: true, visible: true },
      { id: "arc1", type: "arc", label: "Arc", c: "o1", a: "r1", b: "g1", color: "#f59e0b", visible: true },
      { id: "ep1", type: "expr_point", label: "Q(a)", xExpr: "3.6*cos(a)", yExpr: "3.6*sin(a)", color: "#8b5cf6", visible: true },
      { id: "seg1", type: "segment", label: "PQ", a: "g1", b: "ep1", color: "#8b5cf6", dashed: true, visible: true },
    ],
  },
];

let geoInitialized = false;
let geoObjects = [];
let geoSliders = [];
let geoStyleEditId = null;
let geoNextId = 1;
let geoNextPointChar = 0;
let geoTool = "select";
let geoPending = [];
let geoUndoStack = [];
let geoRedoStack = [];
let geoView = { cx: 0, cy: 0, scale: 52 };
let geoShowGrid = true;
let geoSnapGrid = false;
let geoDrag = null;
let geoHover = null;
let geoEvalCache = new Map();
const geoPointers = new Map();

const geoEl = id => document.getElementById(id);

function geoNewId(prefix = "g") {
  return `${prefix}${geoNextId++}`;
}

function geoNextPointLabel() {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const used = new Set(geoObjects.map(o => o.label));
  for (let pass = 0; pass < 40; pass++) {
    const ch = letters[pass % 26] + (pass >= 26 ? String(Math.floor(pass / 26)) : "");
    if (!used.has(ch)) return ch;
  }
  return `P${geoNextPointChar++}`;
}

function geoNextColor() {
  return GEO_PALETTE[geoObjects.length % GEO_PALETTE.length];
}

function geoWorldToScreen(canvas, wx, wy) {
  const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
  return [w * 0.5 + (wx - geoView.cx) * geoView.scale, h * 0.5 - (wy - geoView.cy) * geoView.scale];
}

function geoScreenToWorld(canvas, sx, sy) {
  const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
  return [geoView.cx + (sx - w * 0.5) / geoView.scale, geoView.cy - (sy - h * 0.5) / geoView.scale];
}

function geoLineFromPoints(p1, p2) {
  const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return null;
  // ax + by + c = 0 normalized
  const a = -dy / len, b = dx / len, c = -(a * p1[0] + b * p1[1]);
  return { a, b, c, p1, p2, dx, dy, len };
}

function geoIntersectLines(l1, l2) {
  const det = l1.a * l2.b - l2.a * l1.b;
  if (Math.abs(det) < 1e-9) return [];
  const x = (l1.b * l2.c - l2.b * l1.c) / det;
  const y = (l2.a * l1.c - l1.a * l2.c) / det;
  return [[x, y]];
}

function geoIntersectLineCircle(line, circle) {
  const { a, b, c } = line;
  const [cx, cy] = circle.center;
  const r = circle.r;
  const dist = a * cx + b * cy + c;
  const footX = cx - a * dist, footY = cy - b * dist;
  const d2 = r * r - dist * dist;
  if (d2 < -1e-7) return [];
  if (Math.abs(d2) <= 1e-7) return [[footX, footY]];
  const h = Math.sqrt(d2);
  return [[footX - b * h, footY + a * h], [footX + b * h, footY - a * h]];
}

function geoIntersectCircles(c1, c2) {
  const dx = c2.center[0] - c1.center[0], dy = c2.center[1] - c1.center[1];
  const d = Math.hypot(dx, dy);
  if (d < 1e-9 || d > c1.r + c2.r + 1e-7 || d < Math.abs(c1.r - c2.r) - 1e-7) return [];
  const a = (c1.r * c1.r - c2.r * c2.r + d * d) / (2 * d);
  const h2 = Math.max(0, c1.r * c1.r - a * a);
  const h = Math.sqrt(h2);
  const xm = c1.center[0] + (a * dx) / d, ym = c1.center[1] + (a * dy) / d;
  if (h < 1e-7) return [[xm, ym]];
  return [[xm - (h * dy) / d, ym + (h * dx) / d], [xm + (h * dy) / d, ym - (h * dx) / d]];
}

function geoTransformPoint(pt, kind, params) {
  const [x, y] = pt;
  if (kind === "reflect") {
    const { a, b, c } = params.line;
    const d = a * x + b * y + c;
    return [x - 2 * a * d, y - 2 * b * d];
  }
  if (kind === "rotate") {
    const [cx, cy] = params.center;
    const rad = (params.angleDeg * Math.PI) / 180;
    const cs = Math.cos(rad), sn = Math.sin(rad);
    const dx = x - cx, dy = y - cy;
    return [cx + dx * cs - dy * sn, cy + dx * sn + dy * cs];
  }
  if (kind === "translate") {
    return [x + params.dx, y + params.dy];
  }
  if (kind === "dilate") {
    const [cx, cy] = params.center;
    const k = params.factor;
    return [cx + (x - cx) * k, cy + (y - cy) * k];
  }
  return pt;
}

function geoTransformGeometry(geom, kind, params) {
  if (!geom) return null;
  if (geom.kind === "point") {
    return { kind: "point", p: geoTransformPoint(geom.p, kind, params) };
  }
  if (geom.kind === "segment" || geom.kind === "line" || geom.kind === "ray" || geom.kind === "vector") {
    const p1 = geoTransformPoint(geom.p1, kind, params);
    const p2 = geoTransformPoint(geom.p2, kind, params);
    const line = geoLineFromPoints(p1, p2);
    return line ? { kind: geom.kind, p1, p2, line } : null;
  }
  if (geom.kind === "circle") {
    const center = geoTransformPoint(geom.center, kind, params);
    const r = kind === "dilate" ? Math.abs(params.factor) * geom.r : geom.r;
    return r > 1e-9 ? { kind: "circle", center, r } : null;
  }
  if (geom.kind === "polygon") {
    const pts = geom.pts.map(p => geoTransformPoint(p, kind, params));
    return { kind: "polygon", pts };
  }
  return null;
}

function geoPolygonMetrics(pts) {
  let area2 = 0, perim = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    area2 += a[0] * b[1] - b[0] * a[1];
    perim += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return { area: Math.abs(area2) * 0.5, perimeter: perim };
}

function geoProjectParamOnHost(hostGeom, wx, wy) {
  if (!hostGeom) return 0;
  if (hostGeom.kind === "circle") {
    return Math.atan2(wy - hostGeom.center[1], wx - hostGeom.center[0]);
  }
  if (hostGeom.line) {
    const { p1, dx, dy, len } = hostGeom.line;
    if (len < 1e-9) return 0;
    const ux = dx / len, uy = dy / len;
    const proj = (wx - p1[0]) * ux + (wy - p1[1]) * uy;
    if (hostGeom.kind === "segment" || hostGeom.kind === "vector") {
      return Math.max(0, Math.min(1, proj / len));
    }
    if (hostGeom.kind === "ray") return Math.max(0, proj);
    return proj;
  }
  return 0;
}

function geoPointFromHostParam(hostGeom, t) {
  if (!hostGeom || !Number.isFinite(t)) return null;
  if (hostGeom.kind === "circle") {
    return [hostGeom.center[0] + hostGeom.r * Math.cos(t), hostGeom.center[1] + hostGeom.r * Math.sin(t)];
  }
  if (hostGeom.line) {
    const { p1, dx, dy, len } = hostGeom.line;
    if (len < 1e-9) return null;
    if (hostGeom.kind === "segment" || hostGeom.kind === "vector") {
      const clamped = Math.max(0, Math.min(1, t));
      return [p1[0] + clamped * dx, p1[1] + clamped * dy];
    }
    const clamped = hostGeom.kind === "ray" ? Math.max(0, t) : t;
    return [p1[0] + clamped * (dx / len), p1[1] + clamped * (dy / len)];
  }
  return null;
}

function geoTangentLines(circle, pt) {
  const [cx, cy] = circle.center;
  const r = circle.r;
  const dx = pt[0] - cx, dy = pt[1] - cy;
  const d = Math.hypot(dx, dy);
  if (d < r - 1e-4) return [];
  // Point on circle: single tangent perpendicular to radius
  if (Math.abs(d - r) <= 1e-3) {
    const p2 = [pt[0] - dy, pt[1] + dx];
    const line = geoLineFromPoints(pt, p2);
    return line ? [{ p1: pt, p2, line }] : [];
  }
  // External point: two tangent points via angle alpha = acos(r / d)
  const baseAng = Math.atan2(dy, dx);
  const alpha = Math.acos(Math.max(-1, Math.min(1, r / d)));
  const results = [];
  for (const sign of [1, -1]) {
    const ang = baseAng + sign * alpha;
    const tp = [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
    const line = geoLineFromPoints(pt, tp);
    if (line) results.push({ p1: pt, p2: tp, line });
  }
  return results;
}

function geoAlgebraScope(evalMap) {
  const scope = Object.assign(Object.create(null), { pi: Math.PI, e: Math.E });
  for (const s of geoSliders) {
    if (s && typeof s.name === "string" && Number.isFinite(s.value)) scope[s.name] = s.value;
  }
  // Expose live measurements as variables if named cleanly (e.g. single letter or safe identifier)
  for (const obj of geoObjects) {
    const g = evalMap.get(obj.id);
    if (!g) continue;
    const safe = String(obj.id || "").replace(/[^a-zA-Z0-9_]/g, "");
    if (!safe) continue;
    if (g.kind === "distance") scope[safe] = g.value;
    else if (g.kind === "angle") scope[safe] = g.deg;
    else if (g.kind === "segment") scope[safe] = g.line.len;
    else if (g.kind === "circle") scope[safe] = g.r;
  }
  return scope;
}

function geoEvalExpr(raw, scope) {
  if (typeof raw !== "string" || !raw.trim() || typeof parseGraphNumber !== "function") return NaN;
  try {
    const norm = normalizeGraphExpression(raw.trim());
    if (!norm || norm.length > 120) return NaN;
    return parseGraphNumber(norm, new Map()).evaluate(scope);
  } catch {
    return NaN;
  }
}

function geoEvaluateAll() {
  const map = new Map();
  const pt = id => {
    const g = map.get(id);
    return g?.kind === "point" ? g.p : null;
  };
  const lineOf = id => {
    const g = map.get(id);
    return g?.line || null;
  };

  for (const obj of geoObjects) {
    let g = null;
    if (obj.type === "point") {
      if (Number.isFinite(obj.x) && Number.isFinite(obj.y)) g = { kind: "point", p: [obj.x, obj.y] };
    } else if (obj.type === "point_on") {
      const host = map.get(obj.host);
      const p = geoPointFromHostParam(host, Number(obj.t) || 0);
      if (p) g = { kind: "point", p, constrained: true };
    } else if (obj.type === "expr_point") {
      const scope = geoAlgebraScope(map);
      const x = geoEvalExpr(obj.xExpr, scope);
      const y = geoEvalExpr(obj.yExpr, scope);
      if (Number.isFinite(x) && Number.isFinite(y)) g = { kind: "point", p: [x, y], algebraic: true };
    } else if (obj.type === "midpoint") {
      const a = pt(obj.a), b = pt(obj.b);
      if (a && b) g = { kind: "point", p: [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5] };
    } else if (["segment", "line", "ray", "vector"].includes(obj.type)) {
      const a = pt(obj.a), b = pt(obj.b);
      const line = a && b ? geoLineFromPoints(a, b) : null;
      if (line) g = { kind: obj.type, p1: a, p2: b, line };
    } else if (obj.type === "circle") {
      const c = pt(obj.c), p = pt(obj.p);
      if (c && p) {
        const r = Math.hypot(p[0] - c[0], p[1] - c[1]);
        if (r > 1e-9) g = { kind: "circle", center: c, r };
      }
    } else if (obj.type === "arc") {
      const c = pt(obj.c), a = pt(obj.a), b = pt(obj.b);
      if (c && a && b) {
        const r = Math.hypot(a[0] - c[0], a[1] - c[1]);
        if (r > 1e-9) {
          const startAng = Math.atan2(a[1] - c[1], a[0] - c[0]);
          const endAng = Math.atan2(b[1] - c[1], b[0] - c[0]);
          let sweep = endAng - startAng;
          while (sweep < 0) sweep += Math.PI * 2;
          g = { kind: "arc", center: c, r, startAng, endAng, sweep, arcLen: r * sweep };
        }
      }
    } else if (obj.type === "tangent") {
      const circle = map.get(obj.circle), p = pt(obj.p);
      if (circle?.kind === "circle" && p) {
        const lines = geoTangentLines(circle, p);
        const chosen = lines[obj.branch || 0] || lines[0];
        if (chosen) g = { kind: "line", p1: chosen.p1, p2: chosen.p2, line: chosen.line };
      }
    } else if (obj.type === "compass") {
      const r1 = pt(obj.r1), r2 = pt(obj.r2), c = pt(obj.c);
      if (r1 && r2 && c) {
        const r = Math.hypot(r2[0] - r1[0], r2[1] - r1[1]);
        if (r > 1e-9) g = { kind: "circle", center: c, r };
      }
    } else if (obj.type === "polygon") {
      const pts = (obj.points || []).map(pt).filter(Boolean);
      if (pts.length >= 3) g = { kind: "polygon", pts, ...geoPolygonMetrics(pts) };
    } else if (obj.type === "perpendicular") {
      const l = lineOf(obj.ref), p = pt(obj.p);
      if (l && p) {
        const p2 = [p[0] + l.a, p[1] + l.b];
        const line = geoLineFromPoints(p, p2);
        if (line) g = { kind: "line", p1: p, p2, line };
      }
    } else if (obj.type === "parallel") {
      const l = lineOf(obj.ref), p = pt(obj.p);
      if (l && p) {
        const p2 = [p[0] + l.dx, p[1] + l.dy];
        const line = geoLineFromPoints(p, p2);
        if (line) g = { kind: "line", p1: p, p2, line };
      }
    } else if (obj.type === "perp_bisector") {
      const a = pt(obj.a), b = pt(obj.b);
      const base = a && b ? geoLineFromPoints(a, b) : null;
      if (base) {
        const mid = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
        const p2 = [mid[0] + base.a, mid[1] + base.b];
        const line = geoLineFromPoints(mid, p2);
        if (line) g = { kind: "line", p1: mid, p2, line };
      }
    } else if (obj.type === "angle_bisector") {
      const a = pt(obj.a), v = pt(obj.v), b = pt(obj.b);
      if (a && v && b) {
        const da = Math.hypot(a[0] - v[0], a[1] - v[1]);
        const db = Math.hypot(b[0] - v[0], b[1] - v[1]);
        if (da > 1e-9 && db > 1e-9) {
          let ux = (a[0] - v[0]) / da + (b[0] - v[0]) / db;
          let uy = (a[1] - v[1]) / da + (b[1] - v[1]) / db;
          if (Math.hypot(ux, uy) < 1e-7) { ux = -(a[1] - v[1]) / da; uy = (a[0] - v[0]) / da; }
          const p2 = [v[0] + ux, v[1] + uy];
          const line = geoLineFromPoints(v, p2);
          if (line) g = { kind: "line", p1: v, p2, line };
        }
      }
    } else if (obj.type === "intersect") {
      const ga = map.get(obj.a), gb = map.get(obj.b);
      if (ga && gb) {
        let hits = [];
        if (ga.line && gb.line) hits = geoIntersectLines(ga.line, gb.line);
        else if (ga.line && gb.kind === "circle") hits = geoIntersectLineCircle(ga.line, gb);
        else if (ga.kind === "circle" && gb.line) hits = geoIntersectLineCircle(gb.line, ga);
        else if (ga.kind === "circle" && gb.kind === "circle") hits = geoIntersectCircles(ga, gb);
        const chosen = hits[obj.branch || 0] || hits[0];
        if (chosen) g = { kind: "point", p: chosen };
      }
    } else if (obj.type === "distance") {
      const a = pt(obj.a), b = pt(obj.b);
      if (a && b) g = { kind: "distance", p1: a, p2: b, value: Math.hypot(b[0] - a[0], b[1] - a[1]) };
    } else if (obj.type === "angle") {
      const a = pt(obj.a), v = pt(obj.v), b = pt(obj.b);
      if (a && v && b) {
        const angA = Math.atan2(a[1] - v[1], a[0] - v[0]);
        const angB = Math.atan2(b[1] - v[1], b[0] - v[0]);
        let diff = angB - angA;
        while (diff < 0) diff += Math.PI * 2;
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        g = { kind: "angle", a, v, b, angA, angB, deg: (diff * 180) / Math.PI };
      }
    } else if (obj.type === "reflect") {
      const target = map.get(obj.target), axis = lineOf(obj.axis);
      if (target && axis) g = geoTransformGeometry(target, "reflect", { line: axis });
    } else if (obj.type === "rotate") {
      const target = map.get(obj.target), center = pt(obj.center);
      if (target && center) g = geoTransformGeometry(target, "rotate", { center, angleDeg: Number(obj.angleDeg) || 90 });
    } else if (obj.type === "translate") {
      const target = map.get(obj.target), vec = map.get(obj.vec);
      if (target && vec?.kind === "vector") {
        g = geoTransformGeometry(target, "translate", { dx: vec.p2[0] - vec.p1[0], dy: vec.p2[1] - vec.p1[1] });
      }
    } else if (obj.type === "dilate") {
      const target = map.get(obj.target), center = pt(obj.center);
      if (target && center) g = geoTransformGeometry(target, "dilate", { center, factor: Number(obj.factor) || 1.5 });
    }
    if (g) map.set(obj.id, g);
  }
  geoEvalCache = map;
  return map;
}

function geoPushUndo() {
  geoUndoStack.push(JSON.stringify(geoObjects));
  if (geoUndoStack.length > GEO_MAX_UNDO) geoUndoStack.shift();
  geoRedoStack = [];
  geoSyncUndoButtons();
}

function geoSyncUndoButtons() {
  const u = geoEl("geo-undo"), r = geoEl("geo-redo");
  if (u) u.disabled = !geoUndoStack.length;
  if (r) r.disabled = !geoRedoStack.length;
}

function geoPersist() {
  storage.set(GEO_STORAGE_KEY, { version: 1, view: geoView, showGrid: geoShowGrid, snapGrid: geoSnapGrid, objects: geoObjects, sliders: geoSliders });
}

function geoFormatNum(v) {
  if (!Number.isFinite(v)) return "—";
  const rounded = Math.abs(v) < 1e-9 ? 0 : Number(v.toFixed(3));
  return String(rounded);
}

function geoObjectSummary(obj, g) {
  if (!g) return tr("未定义");
  if (g.kind === "point") return obj.type === "expr_point"
    ? `(${obj.xExpr}, ${obj.yExpr}) = (${geoFormatNum(g.p[0])}, ${geoFormatNum(g.p[1])})`
    : `(${geoFormatNum(g.p[0])}, ${geoFormatNum(g.p[1])})`;
  if (g.kind === "segment") return `L = ${geoFormatNum(g.line.len)}`;
  if (g.kind === "vector") return `(${geoFormatNum(g.p2[0] - g.p1[0])}, ${geoFormatNum(g.p2[1] - g.p1[1])})`;
  if (g.kind === "circle") return `r = ${geoFormatNum(g.r)}, S = ${geoFormatNum(Math.PI * g.r * g.r)}`;
  if (g.kind === "arc") return `L = ${geoFormatNum(g.arcLen)}, ${(g.sweep * 180 / Math.PI).toFixed(1)}°`;
  if (g.kind === "polygon") {
    const m = g.area !== undefined ? g : geoPolygonMetrics(g.pts);
    return `S = ${geoFormatNum(m.area)}, P = ${geoFormatNum(m.perimeter)}`;
  }
  if (g.kind === "distance") return `d = ${geoFormatNum(g.value)}`;
  if (g.kind === "angle") return `${geoFormatNum(g.deg)}°`;
  if (g.kind === "line") return tr("直线");
  if (g.kind === "ray") return tr("射线");
  return "";
}

function geoFindHit(canvas, sx, sy, filterFn = null, touch = false) {
  const hitR = touch ? 20 : 12;
  // 1. Points have highest priority
  let best = null, bestDist = hitR;
  for (let i = geoObjects.length - 1; i >= 0; i--) {
    const obj = geoObjects[i];
    if (!obj.visible) continue;
    const g = geoEvalCache.get(obj.id);
    if (!g || g.kind !== "point") continue;
    if (filterFn && !filterFn(obj, g)) continue;
    const [px, py] = geoWorldToScreen(canvas, g.p[0], g.p[1]);
    const d = Math.hypot(px - sx, py - sy);
    if (d < bestDist) { bestDist = d; best = { obj, g }; }
  }
  if (best) return best;

  // 2. Lines, segments, rays, vectors, circles, polygons
  bestDist = touch ? 16 : 10;
  for (let i = geoObjects.length - 1; i >= 0; i--) {
    const obj = geoObjects[i];
    if (!obj.visible) continue;
    const g = geoEvalCache.get(obj.id);
    if (!g || g.kind === "point") continue;
    if (filterFn && !filterFn(obj, g)) continue;
    let d = Infinity;
    if (g.kind === "segment" || g.kind === "vector") {
      const a = geoWorldToScreen(canvas, g.p1[0], g.p1[1]);
      const b = geoWorldToScreen(canvas, g.p2[0], g.p2[1]);
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((sx - a[0]) * dx + (sy - a[1]) * dy) / l2));
      d = Math.hypot(sx - (a[0] + t * dx), sy - (a[1] + t * dy));
    } else if (g.kind === "line" || g.kind === "ray") {
      const a = geoWorldToScreen(canvas, g.p1[0], g.p1[1]);
      const b = geoWorldToScreen(canvas, g.p2[0], g.p2[1]);
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      let t = ((sx - a[0]) * dx + (sy - a[1]) * dy) / l2;
      if (g.kind === "ray") t = Math.max(0, t);
      d = Math.hypot(sx - (a[0] + t * dx), sy - (a[1] + t * dy));
    } else if (g.kind === "circle") {
      const c = geoWorldToScreen(canvas, g.center[0], g.center[1]);
      const rPx = g.r * geoView.scale;
      d = Math.abs(Math.hypot(sx - c[0], sy - c[1]) - rPx);
    } else if (g.kind === "polygon") {
      for (let k = 0; k < g.pts.length; k++) {
        const a = geoWorldToScreen(canvas, g.pts[k][0], g.pts[k][1]);
        const b = geoWorldToScreen(canvas, g.pts[(k + 1) % g.pts.length][0], g.pts[(k + 1) % g.pts.length][1]);
        const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((sx - a[0]) * dx + (sy - a[1]) * dy) / l2));
        d = Math.min(d, Math.hypot(sx - (a[0] + t * dx), sy - (a[1] + t * dy)));
      }
      // Also allow clicking inside polygon
      const [wx, wy] = geoScreenToWorld(canvas, sx, sy);
      let inside = false;
      for (let k = 0, j = g.pts.length - 1; k < g.pts.length; j = k++) {
        const [xi, yi] = g.pts[k], [xj, yj] = g.pts[j];
        if (((yi > wy) !== (yj > wy)) && (wx < ((xj - xi) * (wy - yi)) / (yj - yi + 1e-12) + xi)) inside = !inside;
      }
      if (inside) d = Math.min(d, bestDist - 1);
    }
    if (d < bestDist) { bestDist = d; best = { obj, g }; }
  }
  return best;
}

function geoFindNearIntersection(canvas, sx, sy, touch = false) {
  const limit = touch ? 18 : 11;
  const shapes = [];
  for (const obj of geoObjects) {
    if (!obj.visible) continue;
    const g = geoEvalCache.get(obj.id);
    if (g && (g.line || g.kind === "circle")) shapes.push({ obj, g });
  }
  let best = null, bestDist = limit;
  for (let i = 0; i < shapes.length; i++) {
    for (let j = i + 1; j < shapes.length; j++) {
      const a = shapes[i], b = shapes[j];
      let hits = [];
      if (a.g.line && b.g.line) hits = geoIntersectLines(a.g.line, b.g.line);
      else if (a.g.line && b.g.kind === "circle") hits = geoIntersectLineCircle(a.g.line, b.g);
      else if (a.g.kind === "circle" && b.g.line) hits = geoIntersectLineCircle(b.g.line, a.g);
      else if (a.g.kind === "circle" && b.g.kind === "circle") hits = geoIntersectCircles(a.g, b.g);
      hits.forEach((pt, branch) => {
        const [px, py] = geoWorldToScreen(canvas, pt[0], pt[1]);
        const d = Math.hypot(px - sx, py - sy);
        if (d < bestDist) {
          bestDist = d;
          best = { a: a.obj.id, b: b.obj.id, branch, p: pt };
        }
      });
    }
  }
  return best;
}

function geoGetOrCreatePoint(canvas, sx, sy, touch = false) {
  const hit = geoFindHit(canvas, sx, sy, (_, g) => g.kind === "point", touch);
  if (hit) return hit.obj.id;
  const snapInter = geoFindNearIntersection(canvas, sx, sy, touch);
  if (snapInter) {
    const id = geoNewId("p");
    geoObjects.push({ id, type: "intersect", label: geoNextPointLabel(), a: snapInter.a, b: snapInter.b, branch: snapInter.branch, color: "#ef4444", visible: true });
    return id;
  }
  let [wx, wy] = geoScreenToWorld(canvas, sx, sy);
  if (geoSnapGrid) {
    wx = Math.round(wx * 2) / 2;
    wy = Math.round(wy * 2) / 2;
  }
  const id = geoNewId("p");
  geoObjects.push({ id, type: "point", label: geoNextPointLabel(), x: wx, y: wy, color: "#4f46e5", visible: true });
  return id;
}

function geoClipInfiniteLine(canvas, line, rayStart = null) {
  const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
  const [xMin, yMax] = geoScreenToWorld(canvas, -20, -20);
  const [xMax, yMin] = geoScreenToWorld(canvas, w + 20, h + 20);
  const span = Math.hypot(xMax - xMin, yMax - yMin) * 1.2;
  const dirX = line.dx / line.len, dirY = line.dy / line.len;
  const base = rayStart || line.p1;
  const pStart = rayStart ? base : [base[0] - dirX * span, base[1] - dirY * span];
  const pEnd = [base[0] + dirX * span, base[1] + dirY * span];
  return [geoWorldToScreen(canvas, pStart[0], pStart[1]), geoWorldToScreen(canvas, pEnd[0], pEnd[1])];
}

function drawGeometry() {
  const canvas = geoEl("geo-canvas");
  if (!canvas || geoEl("geometry-panel")?.hidden) return;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

  geoEvaluateAll();

  const dark = document.body.classList.contains("dark");
  const bg = dark ? "#121826" : "#fcfdff";
  const majorGrid = dark ? "#2a344d" : "#dde4f2";
  const minorGrid = dark ? "#1b2335" : "#eef2f9";
  const axisColor = dark ? "#7c8bb0" : "#647494";
  const textColor = dark ? "#e2e8f8" : "#1e293b";

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  if (geoShowGrid) {
    const [xMin, yMax] = geoScreenToWorld(canvas, 0, 0);
    const [xMax, yMin] = geoScreenToWorld(canvas, width, height);
    const rawStep = 70 / geoView.scale;
    const pow10 = 10 ** Math.floor(Math.log10(rawStep));
    const step = rawStep / pow10 < 2 ? pow10 : rawStep / pow10 < 5 ? 2 * pow10 : 5 * pow10;
    const sub = step / 2;

    ctx.strokeStyle = minorGrid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.floor(xMin / sub) * sub; x <= xMax; x += sub) {
      const [sx] = geoWorldToScreen(canvas, x, 0);
      ctx.moveTo(sx, 0); ctx.lineTo(sx, height);
    }
    for (let y = Math.floor(yMin / sub) * sub; y <= yMax; y += sub) {
      const [, sy] = geoWorldToScreen(canvas, 0, y);
      ctx.moveTo(0, sy); ctx.lineTo(width, sy);
    }
    ctx.stroke();

    ctx.strokeStyle = majorGrid;
    ctx.beginPath();
    for (let x = Math.floor(xMin / step) * step; x <= xMax; x += step) {
      const [sx] = geoWorldToScreen(canvas, x, 0);
      ctx.moveTo(sx, 0); ctx.lineTo(sx, height);
    }
    for (let y = Math.floor(yMin / step) * step; y <= yMax; y += step) {
      const [, sy] = geoWorldToScreen(canvas, 0, y);
      ctx.moveTo(0, sy); ctx.lineTo(width, sy);
    }
    ctx.stroke();

    const [ox, oy] = geoWorldToScreen(canvas, 0, 0);
    ctx.strokeStyle = axisColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    if (ox >= 0 && ox <= width) { ctx.moveTo(ox, 0); ctx.lineTo(ox, height); }
    if (oy >= 0 && oy <= height) { ctx.moveTo(0, oy); ctx.lineTo(width, oy); }
    ctx.stroke();

    ctx.fillStyle = axisColor;
    ctx.font = "11px ui-monospace, SFMono-Regular, monospace";
    for (let x = Math.floor(xMin / step) * step; x <= xMax; x += step) {
      if (Math.abs(x) < 1e-9) continue;
      const [sx] = geoWorldToScreen(canvas, x, 0);
      const ly = Math.max(14, Math.min(height - 6, oy + 14));
      ctx.fillText(geoFormatNum(x), sx + 3, ly);
    }
    for (let y = Math.floor(yMin / step) * step; y <= yMax; y += step) {
      if (Math.abs(y) < 1e-9) continue;
      const [, sy] = geoWorldToScreen(canvas, 0, y);
      const lx = Math.max(6, Math.min(width - 28, ox + 5));
      ctx.fillText(geoFormatNum(y), lx, sy - 4);
    }
  }

  const selectedIds = new Set(geoPending.filter(x => typeof x === "string"));

  // Pass 1: Polygons & circles & lines/segments/rays/vectors
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const obj of geoObjects) {
    if (!obj.visible) continue;
    const g = geoEvalCache.get(obj.id);
    if (!g || g.kind === "point") continue;
    const isSel = selectedIds.has(obj.id) || geoHover?.obj?.id === obj.id;
    const color = obj.color || "#4f46e5";

    if (g.kind === "polygon") {
      ctx.beginPath();
      g.pts.forEach((p, idx) => {
        const [sx, sy] = geoWorldToScreen(canvas, p[0], p[1]);
        if (idx === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      });
      ctx.closePath();
      ctx.fillStyle = color + (dark ? "30" : "22");
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = isSel ? 3.2 : 2.1;
      if (obj.dashed) ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (obj.showLabel !== false) {
        const cx = g.pts.reduce((s, p) => s + p[0], 0) / g.pts.length;
        const cy = g.pts.reduce((s, p) => s + p[1], 0) / g.pts.length;
        const [lx, ly] = geoWorldToScreen(canvas, cx, cy);
        const m = g.area !== undefined ? g : geoPolygonMetrics(g.pts);
        ctx.font = "600 11px ui-monospace, SFMono-Regular, monospace";
        ctx.fillStyle = color;
        ctx.fillText(`S=${geoFormatNum(m.area)}`, lx - 18, ly + 4);
      }
    } else if (g.kind === "circle") {
      const [cx, cy] = geoWorldToScreen(canvas, g.center[0], g.center[1]);
      ctx.beginPath();
      ctx.arc(cx, cy, g.r * geoView.scale, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = isSel ? 3.2 : 2.1;
      if (obj.dashed) ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (g.kind === "arc") {
      const [cx, cy] = geoWorldToScreen(canvas, g.center[0], g.center[1]);
      ctx.beginPath();
      // Canvas y is inverted, so counterclockwise world angle maps to anticlockwise=true with negated angles
      ctx.arc(cx, cy, g.r * geoView.scale, -g.startAng, -(g.startAng + g.sweep), true);
      ctx.strokeStyle = color;
      ctx.lineWidth = isSel ? 3.8 : 2.8;
      if (obj.dashed) ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (g.kind === "segment" || g.kind === "vector") {
      const [ax, ay] = geoWorldToScreen(canvas, g.p1[0], g.p1[1]);
      const [bx, by] = geoWorldToScreen(canvas, g.p2[0], g.p2[1]);
      ctx.beginPath();
      ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
      ctx.strokeStyle = color;
      ctx.lineWidth = isSel ? 3.4 : 2.3;
      if (obj.dashed) ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (g.kind === "vector") {
        const ang = Math.atan2(by - ay, bx - ax);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx - 11 * Math.cos(ang - 0.36), by - 11 * Math.sin(ang - 0.36));
        ctx.lineTo(bx - 11 * Math.cos(ang + 0.36), by - 11 * Math.sin(ang + 0.36));
        ctx.closePath();
        ctx.fill();
      }
    } else if (g.kind === "line" || g.kind === "ray") {
      const [a, b] = geoClipInfiniteLine(canvas, g.line, g.kind === "ray" ? g.p1 : null);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      ctx.strokeStyle = color;
      ctx.lineWidth = isSel ? 3.0 : 1.9;
      const defaultDashed = ["perp_bisector", "angle_bisector", "perpendicular", "parallel", "tangent"].includes(obj.type);
      if (obj.dashed !== undefined ? obj.dashed : defaultDashed) {
        ctx.setLineDash([6, 4]);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (g.kind === "distance") {
      const [ax, ay] = geoWorldToScreen(canvas, g.p1[0], g.p1[1]);
      const [bx, by] = geoWorldToScreen(canvas, g.p2[0], g.p2[1]);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      ctx.restore();
      const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
      ctx.font = "600 12px ui-monospace, SFMono-Regular, monospace";
      const txt = geoFormatNum(g.value);
      const tw = ctx.measureText(txt).width + 10;
      ctx.fillStyle = dark ? "rgba(18,24,38,0.88)" : "rgba(255,255,255,0.92)";
      ctx.fillRect(mx - tw / 2, my - 10, tw, 18);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.strokeRect(mx - tw / 2, my - 10, tw, 18);
      ctx.fillStyle = color;
      ctx.fillText(txt, mx - tw / 2 + 5, my + 3);
    } else if (g.kind === "angle") {
      const [vx, vy] = geoWorldToScreen(canvas, g.v[0], g.v[1]);
      const a1 = Math.atan2(-(g.a[1] - g.v[1]), g.a[0] - g.v[0]);
      const a2 = Math.atan2(-(g.b[1] - g.v[1]), g.b[0] - g.v[0]);
      let delta = a2 - a1;
      while (delta <= -Math.PI) delta += Math.PI * 2;
      while (delta > Math.PI) delta -= Math.PI * 2;
      const rArc = 26;
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      ctx.arc(vx, vy, rArc, a1, a1 + delta, delta < 0);
      ctx.closePath();
      ctx.fillStyle = color + "33";
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      const midAng = a1 + delta * 0.5;
      ctx.font = "600 12px ui-monospace, SFMono-Regular, monospace";
      ctx.fillStyle = color;
      ctx.fillText(`${geoFormatNum(g.deg)}°`, vx + Math.cos(midAng) * (rArc + 14) - 10, vy + Math.sin(midAng) * (rArc + 14) + 4);
    }
  }

  // Draw in-progress polygon preview
  if (geoTool === "polygon" && geoPending.length >= 2) {
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = "#4f46e5";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    geoPending.forEach((pid, idx) => {
      const g = geoEvalCache.get(pid);
      if (!g) return;
      const [sx, sy] = geoWorldToScreen(canvas, g.p[0], g.p[1]);
      if (idx === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    });
    ctx.stroke();
    ctx.restore();
  }

  // Pass 2: Points on top
  for (const obj of geoObjects) {
    if (!obj.visible) continue;
    const g = geoEvalCache.get(obj.id);
    if (!g || g.kind !== "point") continue;
    const [px, py] = geoWorldToScreen(canvas, g.p[0], g.p[1]);
    const isFree = obj.type === "point" || obj.type === "point_on";
    const isSel = selectedIds.has(obj.id) || geoHover?.obj?.id === obj.id;
    const r = isSel ? 7 : (isFree ? 5.5 : 4.8);
    if (obj.type === "point_on") {
      ctx.beginPath();
      ctx.arc(px, py, r + 2.6, 0, Math.PI * 2);
      ctx.strokeStyle = obj.color || "#4f46e5";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = obj.color || "#4f46e5";
    ctx.fill();
    ctx.lineWidth = isFree ? 2.2 : 1.5;
    ctx.strokeStyle = bg;
    ctx.stroke();
    if (obj.label && obj.showLabel !== false) {
      ctx.font = "600 12px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = textColor;
      ctx.fillText(obj.label, px + 8, py - 7);
    }
  }
}

function geoHandleToolClick(canvas, sx, sy, touch) {
  geoEvaluateAll();
  const angleVal = Number(geoEl("geo-transform-angle")?.value) || 90;
  const scaleVal = Number(geoEl("geo-transform-scale")?.value) || 1.5;

  const commit = (newObj) => {
    geoPushUndo();
    geoObjects.push(newObj);
    geoPending = [];
    geoPersist();
    renderGeoInspector();
    drawGeometry();
  };

  if (geoTool === "point") {
    geoPushUndo();
    geoGetOrCreatePoint(canvas, sx, sy, touch);
    geoPending = [];
    geoPersist();
    renderGeoInspector();
    drawGeometry();
    return;
  }

  if (geoTool === "point_on") {
    const hostHit = geoFindHit(canvas, sx, sy, (_, g) => Boolean(g.line || g.kind === "circle"), touch);
    if (!hostHit) {
      toast("请点击线段、直线、射线或圆以放置约束点");
      return;
    }
    const [wx, wy] = geoScreenToWorld(canvas, sx, sy);
    const t = geoProjectParamOnHost(hostHit.g, wx, wy);
    commit({ id: geoNewId("g"), type: "point_on", label: geoNextPointLabel(), host: hostHit.obj.id, t, color: "#ef4444", visible: true });
    return;
  }

  if (geoTool === "arc") {
    const pid = geoGetOrCreatePoint(canvas, sx, sy, touch);
    geoPending.push(pid);
    if (geoPending.length === 3) {
      const [c, a, b] = geoPending;
      commit({ id: geoNewId("arc"), type: "arc", label: "◠", c, a, b, color: geoNextColor(), visible: true });
    } else {
      geoPersist();
      renderGeoInspector();
      drawGeometry();
    }
    return;
  }

  if (geoTool === "tangent") {
    if (geoPending.length === 0) {
      const circHit = geoFindHit(canvas, sx, sy, (_, g) => g.kind === "circle", touch);
      if (circHit) { geoPending.push(circHit.obj.id); drawGeometry(); }
      return;
    }
    const pid = geoGetOrCreatePoint(canvas, sx, sy, touch);
    const circleId = geoPending[0];
    const circ = geoEvalCache.get(circleId);
    const ptGeom = geoEvalCache.get(pid);
    const lines = circ && ptGeom ? geoTangentLines(circ, ptGeom.p) : [];
    if (!lines.length) {
      geoPending = [];
      toast("该点在圆内，无法作切线");
      drawGeometry();
      return;
    }
    geoPushUndo();
    lines.forEach((_, branch) => {
      geoObjects.push({ id: geoNewId("tan"), type: "tangent", label: `t${branch + 1}`, circle: circleId, p: pid, branch, color: "#10b981", dashed: true, visible: true });
    });
    geoPending = [];
    geoPersist();
    renderGeoInspector();
    drawGeometry();
    return;
  }

  if (["segment", "line", "ray", "vector", "circle", "measure_dist"].includes(geoTool)) {
    const pid = geoGetOrCreatePoint(canvas, sx, sy, touch);
    geoPending.push(pid);
    if (geoPending.length === 2) {
      const [a, b] = geoPending;
      if (a === b) { geoPending.pop(); return; }
      const type = geoTool === "measure_dist" ? "distance" : geoTool;
      const obj = type === "circle"
        ? { id: geoNewId("c"), type: "circle", label: `⊙`, c: a, p: b, color: geoNextColor(), visible: true }
        : { id: geoNewId(type[0]), type, label: "", a, b, color: geoNextColor(), visible: true };
      commit(obj);
    } else {
      geoPersist();
      renderGeoInspector();
      drawGeometry();
    }
    return;
  }

  if (geoTool === "compass") {
    const pid = geoGetOrCreatePoint(canvas, sx, sy, touch);
    geoPending.push(pid);
    if (geoPending.length === 3) {
      const [r1, r2, c] = geoPending;
      commit({ id: geoNewId("c"), type: "compass", label: "◎", r1, r2, c, color: geoNextColor(), visible: true });
    } else {
      geoPersist();
      renderGeoInspector();
      drawGeometry();
    }
    return;
  }

  if (geoTool === "polygon") {
    const pid = geoGetOrCreatePoint(canvas, sx, sy, touch);
    if (geoPending.length >= 3 && pid === geoPending[0]) {
      const pts = [...geoPending];
      commit({ id: geoNewId("poly"), type: "polygon", label: `Poly(${pts.length})`, points: pts, color: geoNextColor(), visible: true });
      return;
    }
    if (!geoPending.includes(pid)) geoPending.push(pid);
    geoPersist();
    renderGeoInspector();
    drawGeometry();
    return;
  }

  if (geoTool === "midpoint" || geoTool === "perp_bisector") {
    const segHit = geoPending.length === 0 ? geoFindHit(canvas, sx, sy, (o) => o.type === "segment", touch) : null;
    if (segHit) {
      commit({ id: geoNewId("m"), type: geoTool, label: geoTool === "midpoint" ? geoNextPointLabel() : "⊥", a: segHit.obj.a, b: segHit.obj.b, color: geoNextColor(), visible: true });
      return;
    }
    const pid = geoGetOrCreatePoint(canvas, sx, sy, touch);
    geoPending.push(pid);
    if (geoPending.length === 2) {
      const [a, b] = geoPending;
      if (a === b) { geoPending.pop(); return; }
      commit({ id: geoNewId("m"), type: geoTool, label: geoTool === "midpoint" ? geoNextPointLabel() : "⊥", a, b, color: geoNextColor(), visible: true });
    } else {
      geoPersist();
      renderGeoInspector();
      drawGeometry();
    }
    return;
  }

  if (geoTool === "perpendicular" || geoTool === "parallel") {
    if (geoPending.length === 0) {
      const lineHit = geoFindHit(canvas, sx, sy, (_, g) => Boolean(g.line), touch);
      if (lineHit) { geoPending.push(lineHit.obj.id); drawGeometry(); }
    } else {
      const pid = geoGetOrCreatePoint(canvas, sx, sy, touch);
      commit({ id: geoNewId("l"), type: geoTool, label: geoTool === "perpendicular" ? "⊥" : "∥", ref: geoPending[0], p: pid, color: geoNextColor(), visible: true });
    }
    return;
  }

  if (geoTool === "angle_bisector" || geoTool === "measure_angle") {
    const pid = geoGetOrCreatePoint(canvas, sx, sy, touch);
    geoPending.push(pid);
    if (geoPending.length === 3) {
      const [a, v, b] = geoPending;
      const type = geoTool === "measure_angle" ? "angle" : "angle_bisector";
      commit({ id: geoNewId("a"), type, label: type === "angle" ? "∠" : "bisector", a, v, b, color: geoNextColor(), visible: true });
    } else {
      geoPersist();
      renderGeoInspector();
      drawGeometry();
    }
    return;
  }

  if (geoTool === "intersect") {
    const hit = geoFindHit(canvas, sx, sy, (_, g) => Boolean(g.line || g.kind === "circle"), touch);
    if (!hit) return;
    if (!geoPending.includes(hit.obj.id)) geoPending.push(hit.obj.id);
    if (geoPending.length === 2) {
      const [aId, bId] = geoPending;
      const ga = geoEvalCache.get(aId), gb = geoEvalCache.get(bId);
      let hits = [];
      if (ga?.line && gb?.line) hits = geoIntersectLines(ga.line, gb.line);
      else if (ga?.line && gb?.kind === "circle") hits = geoIntersectLineCircle(ga.line, gb);
      else if (ga?.kind === "circle" && gb?.line) hits = geoIntersectLineCircle(gb.line, ga);
      else if (ga?.kind === "circle" && gb?.kind === "circle") hits = geoIntersectCircles(ga, gb);
      if (hits.length) {
        geoPushUndo();
        hits.forEach((_, branch) => {
          geoObjects.push({ id: geoNewId("i"), type: "intersect", label: geoNextPointLabel(), a: aId, b: bId, branch, color: "#ef4444", visible: true });
        });
        geoPending = [];
        geoPersist();
        renderGeoInspector();
        drawGeometry();
      } else {
        geoPending = [];
        toast("这两个对象当前没有交点");
      }
    } else {
      drawGeometry();
    }
    return;
  }

  if (["reflect", "rotate", "translate", "dilate"].includes(geoTool)) {
    if (geoPending.length === 0) {
      const hit = geoFindHit(canvas, sx, sy, (_, g) => ["point", "segment", "line", "ray", "vector", "circle", "polygon"].includes(g.kind), touch);
      if (hit) { geoPending.push(hit.obj.id); drawGeometry(); }
      return;
    }
    const targetId = geoPending[0];
    if (geoTool === "reflect") {
      const axis = geoFindHit(canvas, sx, sy, (o, g) => o.id !== targetId && Boolean(g.line), touch);
      if (axis) commit({ id: geoNewId("t"), type: "reflect", label: tr("轴对称"), target: targetId, axis: axis.obj.id, color: geoNextColor(), visible: true });
    } else if (geoTool === "translate") {
      const vec = geoFindHit(canvas, sx, sy, (o, g) => g.kind === "vector", touch);
      if (vec) commit({ id: geoNewId("t"), type: "translate", label: tr("平移"), target: targetId, vec: vec.obj.id, color: geoNextColor(), visible: true });
    } else if (geoTool === "rotate") {
      const centerId = geoGetOrCreatePoint(canvas, sx, sy, touch);
      commit({ id: geoNewId("t"), type: "rotate", label: `${tr("旋转")} ${angleVal}°`, target: targetId, center: centerId, angleDeg: angleVal, color: geoNextColor(), visible: true });
    } else if (geoTool === "dilate") {
      const centerId = geoGetOrCreatePoint(canvas, sx, sy, touch);
      commit({ id: geoNewId("t"), type: "dilate", label: `${tr("位似")} ×${scaleVal}`, target: targetId, center: centerId, factor: scaleVal, color: geoNextColor(), visible: true });
    }
  }
}

function setGeoTool(toolId) {
  geoTool = toolId;
  geoPending = [];
  for (const btn of document.querySelectorAll("[data-geo-tool]")) {
    const active = btn.dataset.geoTool === toolId;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
  const spec = GEO_TOOLS.find(t => t.id === toolId) || GEO_TOOLS[0];
  const hint = geoEl("geo-tool-hint");
  if (hint) hint.textContent = bilingual(spec.hintEn, spec.hintZh);
  const angleBox = geoEl("geo-angle-param");
  const scaleBox = geoEl("geo-scale-param");
  if (angleBox) angleBox.hidden = toolId !== "rotate";
  if (scaleBox) scaleBox.hidden = toolId !== "dilate";
  drawGeometry();
}

function renderGeoToolbar() {
  const host = geoEl("geo-toolbar");
  if (!host) return;
  const groups = [
    ["basic", ["Basic", "基础"]],
    ["construct", ["Construct", "作图"]],
    ["measure", ["Measure", "度量"]],
    ["transform", ["Transform", "变换"]],
  ];
  host.innerHTML = groups.map(([gid, [en, zh]]) => {
    const items = GEO_TOOLS.filter(t => t.group === gid);
    return `<div class="geo-tool-group"><span class="geo-tool-group-label">${escapeHTML(bilingual(en, zh))}</span><div class="geo-tool-buttons">${items.map(t =>
      `<button type="button" class="geo-tool-btn${geoTool === t.id ? " active" : ""}" data-geo-tool="${t.id}" aria-pressed="${geoTool === t.id}" title="${escapeHTML(bilingual(t.en, t.zh))}"><span class="geo-tool-icon" aria-hidden="true">${t.icon}</span><span>${escapeHTML(bilingual(t.en, t.zh))}</span></button>`
    ).join("")}</div></div>`;
  }).join("");
  setGeoTool(geoTool);
  window.CaveqisMobileSheet?.syncGeoQuickbar?.();
}

function renderGeoSliders() {
  const host = geoEl("geo-slider-list");
  if (!host) return;
  if (!geoSliders.length) {
    host.innerHTML = `<p class="geo-empty-hint">${escapeHTML(tr("点击「+ 滑块」添加参数，并用「+ 表达式点」驱动几何图形。"))}</p>`;
    return;
  }
  host.innerHTML = geoSliders.map((s, idx) => `
    <div class="geo-slider-row" data-geo-slider="${idx}">
      <label class="mono">${escapeHTML(s.name)}</label>
      <input type="range" data-geo-slider-range="${idx}" min="${s.min}" max="${s.max}" step="${s.step}" value="${s.value}">
      <input type="number" class="mono geo-slider-num" data-geo-slider-num="${idx}" value="${geoFormatNum(s.value)}" step="${s.step}">
      <button type="button" class="geo-obj-del" data-geo-slider-del="${idx}" aria-label="${escapeHTML(tr("删除"))}">×</button>
    </div>
  `).join("");
}

function renderGeoInspector() {
  const list = geoEl("geo-object-list");
  if (!list) return;
  geoEvaluateAll();
  const countEl = geoEl("geo-object-count");
  if (countEl) countEl.textContent = String(geoObjects.length);
  if (!geoObjects.length) {
    list.innerHTML = `<p class="geo-empty-hint">${escapeHTML(tr("在画布上点击添加点、线、圆或多边形，或载入几何示例。"))}</p>`;
    return;
  }
  list.innerHTML = geoObjects.map(obj => {
    const g = geoEvalCache.get(obj.id);
    const summary = geoObjectSummary(obj, g);
    const name = obj.label || tr(GEO_TOOLS.find(t => t.id === obj.type)?.zh || obj.type);
    const styleOpen = geoStyleEditId === obj.id;
    const stylePanel = styleOpen ? `<div class="geo-obj-style-bar" data-geo-style-for="${escapeHTML(obj.id)}">
      <div class="graph-style-swatches">
        ${GEO_PALETTE.map(c => `<button type="button" class="style-swatch${(obj.color || "").toLowerCase()===c ? " active" : ""}" style="background:${c}" data-geo-color="${c}"></button>`).join("")}
        <input type="color" class="style-color-input" data-geo-color-input="${escapeHTML(obj.id)}" value="${geoSanitizeColor(obj.color)}">
      </div>
      <div class="geo-style-controls">
        <label class="geo-style-label-edit"><span>${escapeHTML(tr("标签"))}</span><input type="text" data-geo-label-input="${escapeHTML(obj.id)}" value="${escapeHTML(obj.label || "")}" maxlength="24"></label>
        <label><input type="checkbox" data-geo-dashed="${escapeHTML(obj.id)}" ${obj.dashed ? "checked" : ""}> ${escapeHTML(tr("虚线"))}</label>
        <label><input type="checkbox" data-geo-show-label="${escapeHTML(obj.id)}" ${obj.showLabel !== false ? "checked" : ""}> ${escapeHTML(tr("显示标签"))}</label>
      </div>
    </div>` : "";
    return `<div class="geo-obj-item" data-geo-id="${escapeHTML(obj.id)}"><div class="geo-obj-row">
      <button type="button" class="geo-obj-vis" data-geo-action="toggle" aria-pressed="${obj.visible}" title="${escapeHTML(tr("显示或隐藏"))}"><span style="background:${geoSanitizeColor(obj.color)};opacity:${obj.visible ? 1 : 0.25}"></span></button>
      <div class="geo-obj-meta"><strong>${escapeHTML(name)}</strong><span class="mono">${escapeHTML(summary)}</span></div>
      <button type="button" class="geo-obj-style-btn${styleOpen ? " active" : ""}" data-geo-action="style" aria-expanded="${styleOpen}" title="${escapeHTML(tr("样式与标签"))}">⋯</button>
      <button type="button" class="geo-obj-del" data-geo-action="delete" aria-label="${escapeHTML(tr("删除"))}" title="${escapeHTML(tr("删除"))}">×</button>
    </div>${stylePanel}</div>`;
  }).join("");
}

function loadGeoExample(exampleId) {
  const ex = GEO_EXAMPLES.find(e => e.id === exampleId);
  if (!ex) return;
  geoPushUndo();
  geoObjects = JSON.parse(JSON.stringify(ex.objects));
  geoSliders = Array.isArray(ex.sliders) ? JSON.parse(JSON.stringify(ex.sliders)) : [];
  geoStyleEditId = null;
  geoNextId = geoObjects.length + 10;
  geoPending = [];
  geoView = { cx: 0, cy: 0, scale: 52 };
  geoPersist();
  renderGeoSliders();
  renderGeoInspector();
  drawGeometry();
}

function geoSanitizeColor(raw) {
  return typeof raw === "string" && /^#[0-9a-fA-F]{3,6}$/.test(raw.trim()) ? raw.trim() : "#4f46e5";
}

function geoSanitizeObject(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const allowedTypes = new Set([
    "point", "point_on", "expr_point", "midpoint", "segment", "line", "ray", "vector",
    "circle", "arc", "compass", "polygon", "perpendicular", "parallel", "tangent",
    "perp_bisector", "angle_bisector", "intersect", "distance", "angle",
    "reflect", "rotate", "translate", "dilate",
  ]);
  if (typeof raw.id !== "string" || !raw.id.trim() || raw.id.length > 40) return null;
  if (!allowedTypes.has(raw.type)) return null;
  const clean = {
    id: raw.id.trim(),
    type: raw.type,
    label: typeof raw.label === "string" ? raw.label.slice(0, 40) : "",
    color: geoSanitizeColor(raw.color),
    visible: raw.visible !== false,
  };
  if (typeof raw.dashed === "boolean") clean.dashed = raw.dashed;
  if (typeof raw.showLabel === "boolean") clean.showLabel = raw.showLabel;
  for (const numKey of ["x", "y", "t", "angleDeg", "factor"]) {
    if (Number.isFinite(Number(raw[numKey])) && Math.abs(Number(raw[numKey])) <= 1e6) {
      clean[numKey] = Number(raw[numKey]);
    }
  }
  if (raw.branch === 0 || raw.branch === 1) clean.branch = raw.branch;
  for (const refKey of ["a", "b", "c", "p", "v", "r1", "r2", "ref", "host", "circle", "target", "axis", "center", "vec"]) {
    if (typeof raw[refKey] === "string" && raw[refKey].length <= 40) clean[refKey] = raw[refKey];
  }
  for (const exprKey of ["xExpr", "yExpr"]) {
    if (typeof raw[exprKey] === "string" && raw[exprKey].length <= 120) clean[exprKey] = raw[exprKey];
  }
  if (Array.isArray(raw.points)) {
    clean.points = raw.points.filter(id => typeof id === "string" && id.length <= 40).slice(0, 32);
  }
  if (clean.type === "point" && (!Number.isFinite(clean.x) || !Number.isFinite(clean.y))) return null;
  return clean;
}

function geoSanitizeSliders(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList.slice(0, 12).flatMap(s => {
    if (!s || typeof s.name !== "string" || !/^[a-zA-Z][\w]{0,11}$/.test(s.name)) return [];
    const val = Number(s.value);
    const min = Number.isFinite(Number(s.min)) ? Number(s.min) : -10;
    const max = Number.isFinite(Number(s.max)) ? Number(s.max) : 10;
    const step = Number.isFinite(Number(s.step)) && Number(s.step) > 0 ? Number(s.step) : 0.1;
    if (!Number.isFinite(val) || min >= max) return [];
    return [{ name: s.name, value: val, min, max, step }];
  });
}

function applyGeometryDocument(doc, replace = true) {
  if (!doc || !Array.isArray(doc.objects)) return false;
  if (!geoInitialized) renderGeometryTool();
  const incoming = doc.objects.slice(0, 200).map(geoSanitizeObject).filter(Boolean);
  if (!incoming.length) return false;
  geoPushUndo();
  geoObjects = replace ? incoming : [...geoObjects, ...incoming].slice(0, 200);
  if (Array.isArray(doc.sliders)) geoSliders = geoSanitizeSliders(doc.sliders);
  else if (replace) geoSliders = [];
  if (doc.view && Number.isFinite(doc.view.scale)) {
    geoView = {
      cx: Number.isFinite(doc.view.cx) ? doc.view.cx : 0,
      cy: Number.isFinite(doc.view.cy) ? doc.view.cy : 0,
      scale: Math.max(12, Math.min(300, doc.view.scale)),
    };
  }
  geoNextId = geoObjects.length + 10;
  geoPending = [];
  geoStyleEditId = null;
  geoPersist();
  renderGeoSliders();
  renderGeoInspector();
  drawGeometry();
  return true;
}

function renderGeometryTool() {
  if (!geoInitialized) {
    geoInitialized = true;
    const saved = storage.get(GEO_STORAGE_KEY, null);
    if (saved && Array.isArray(saved.objects) && saved.objects.length) {
      geoObjects = saved.objects;
      geoSliders = geoSanitizeSliders(saved.sliders);
      if (saved.view) Object.assign(geoView, saved.view);
      geoShowGrid = saved.showGrid !== false;
      geoSnapGrid = Boolean(saved.snapGrid);
      geoNextId = geoObjects.length + 10;
    } else {
      geoObjects = JSON.parse(JSON.stringify(GEO_EXAMPLES[0].objects));
      geoSliders = [];
      geoNextId = geoObjects.length + 10;
    }
    bindGeoEvents();
  }
  const gridChk = geoEl("geo-grid-toggle");
  const snapChk = geoEl("geo-snap-toggle");
  if (gridChk) gridChk.checked = geoShowGrid;
  if (snapChk) snapChk.checked = geoSnapGrid;
  const exSelect = geoEl("geo-example-select");
  if (exSelect) {
    exSelect.replaceChildren(
      new Option(tr("载入几何示例…"), ""),
      ...GEO_EXAMPLES.map(ex => new Option(bilingual(...ex.title), ex.id))
    );
  }
  renderGeoToolbar();
  renderGeoSliders();
  renderGeoInspector();
  geoSyncUndoButtons();
  requestAnimationFrame(drawGeometry);
}

function bindGeoEvents() {
  const canvas = geoEl("geo-canvas");
  if (!canvas) return;
  const getPos = e => {
    const rect = canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };

  geoEl("geo-toolbar")?.addEventListener("click", e => {
    const btn = e.target.closest("[data-geo-tool]");
    if (btn) setGeoTool(btn.dataset.geoTool);
  });

  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    const [sx, sy] = getPos(e);
    const [wx, wy] = geoScreenToWorld(canvas, sx, sy);
    const factor = Math.exp(-Math.max(-180, Math.min(180, e.deltaY)) * 0.0022);
    geoView.scale = Math.max(12, Math.min(300, geoView.scale * factor));
    const [nx, ny] = geoScreenToWorld(canvas, sx, sy);
    geoView.cx += wx - nx;
    geoView.cy += wy - ny;
    drawGeometry();
  }, { passive: false });

  canvas.addEventListener("pointerdown", e => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const [sx, sy] = getPos(e);
    const touch = e.pointerType === "touch";
    geoPointers.set(e.pointerId, [sx, sy]);
    canvas.setPointerCapture?.(e.pointerId);

    if (geoPointers.size === 2) {
      const [p1, p2] = [...geoPointers.values()];
      geoDrag = {
        mode: "pinch",
        dist: Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) || 1,
        center: [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2],
        view: { ...geoView },
      };
      return;
    }

    if (geoTool === "select") {
      geoEvaluateAll();
      const hit = geoFindHit(canvas, sx, sy, o => o.type === "point" || o.type === "point_on", touch);
      if (hit) {
        geoPushUndo();
        geoDrag = { mode: hit.obj.type === "point_on" ? "point_on" : "point", obj: hit.obj, moved: false };
      } else {
        geoDrag = { mode: "pan", start: [sx, sy], view: { ...geoView }, moved: false };
      }
      return;
    }

    geoHandleToolClick(canvas, sx, sy, touch);
  });

  canvas.addEventListener("pointermove", e => {
    const [sx, sy] = getPos(e);
    const touch = e.pointerType === "touch";
    if (geoPointers.has(e.pointerId)) geoPointers.set(e.pointerId, [sx, sy]);

    if (geoDrag?.mode === "pinch" && geoPointers.size === 2) {
      const [p1, p2] = [...geoPointers.values()];
      const dist = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) || 1;
      const center = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
      geoView.scale = Math.max(12, Math.min(300, geoDrag.view.scale * (dist / geoDrag.dist)));
      geoView.cx = geoDrag.view.cx - (center[0] - geoDrag.center[0]) / geoView.scale;
      geoView.cy = geoDrag.view.cy + (center[1] - geoDrag.center[1]) / geoView.scale;
      drawGeometry();
      return;
    }
    if (geoDrag?.mode === "point") {
      let [wx, wy] = geoScreenToWorld(canvas, sx, sy);
      if (geoSnapGrid) { wx = Math.round(wx * 2) / 2; wy = Math.round(wy * 2) / 2; }
      geoDrag.obj.x = wx;
      geoDrag.obj.y = wy;
      geoDrag.moved = true;
      renderGeoInspector();
      drawGeometry();
      return;
    }
    if (geoDrag?.mode === "point_on") {
      const [wx, wy] = geoScreenToWorld(canvas, sx, sy);
      const hostGeom = geoEvalCache.get(geoDrag.obj.host);
      if (hostGeom) {
        geoDrag.obj.t = geoProjectParamOnHost(hostGeom, wx, wy);
        geoDrag.moved = true;
        renderGeoInspector();
        drawGeometry();
      }
      return;
    }
    if (geoDrag?.mode === "pan") {
      geoView.cx = geoDrag.view.cx - (sx - geoDrag.start[0]) / geoView.scale;
      geoView.cy = geoDrag.view.cy + (sy - geoDrag.start[1]) / geoView.scale;
      geoDrag.moved = true;
      drawGeometry();
      return;
    }

    const [wx, wy] = geoScreenToWorld(canvas, sx, sy);
    const coord = geoEl("geo-coordinate");
    if (coord) coord.textContent = `(${geoFormatNum(wx)}, ${geoFormatNum(wy)})`;
    if (!touch) {
      const nextHover = geoFindHit(canvas, sx, sy, null, false);
      if (nextHover?.obj?.id !== geoHover?.obj?.id) {
        geoHover = nextHover;
        drawGeometry();
      }
    }
  });

  for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(ev, e => {
      geoPointers.delete(e.pointerId);
      if (geoDrag?.mode === "point" && !geoDrag.moved) geoUndoStack.pop();
      if (geoDrag?.moved) geoPersist();
      geoDrag = null;
      geoSyncUndoButtons();
    });
  }

  geoEl("geo-object-list")?.addEventListener("click", e => {
    const colorBtn = e.target.closest("[data-geo-color]");
    if (colorBtn) {
      const id = colorBtn.closest("[data-geo-id]")?.dataset.geoId;
      const obj = geoObjects.find(o => o.id === id);
      if (obj) {
        obj.color = geoSanitizeColor(colorBtn.dataset.geoColor);
        geoPersist();
        renderGeoInspector();
        drawGeometry();
      }
      return;
    }
    const btn = e.target.closest("[data-geo-action]");
    if (!btn) return;
    const id = btn.closest("[data-geo-id]")?.dataset.geoId;
    const idx = geoObjects.findIndex(o => o.id === id);
    if (idx < 0) return;
    if (btn.dataset.geoAction === "toggle") {
      geoObjects[idx].visible = !geoObjects[idx].visible;
    } else if (btn.dataset.geoAction === "style") {
      geoStyleEditId = geoStyleEditId === id ? null : id;
    } else {
      geoPushUndo();
      if (geoStyleEditId === id) geoStyleEditId = null;
      geoObjects.splice(idx, 1);
    }
    geoPersist();
    renderGeoInspector();
    drawGeometry();
  });

  geoEl("geo-object-list")?.addEventListener("input", e => {
    const id = e.target.closest("[data-geo-id]")?.dataset.geoId;
    const obj = geoObjects.find(o => o.id === id);
    if (!obj) return;
    if (e.target.dataset.geoColorInput) {
      obj.color = geoSanitizeColor(e.target.value);
      geoPersist();
      drawGeometry();
    } else if (e.target.dataset.geoLabelInput !== undefined) {
      obj.label = e.target.value.slice(0, 24);
      geoPersist();
      drawGeometry();
    }
  });

  geoEl("geo-object-list")?.addEventListener("change", e => {
    const id = e.target.closest("[data-geo-id]")?.dataset.geoId;
    const obj = geoObjects.find(o => o.id === id);
    if (!obj) return;
    if (e.target.dataset.geoDashed !== undefined) {
      obj.dashed = e.target.checked;
      geoPersist();
      drawGeometry();
    } else if (e.target.dataset.geoShowLabel !== undefined) {
      obj.showLabel = e.target.checked;
      geoPersist();
      drawGeometry();
    }
  });

  geoEl("geo-add-slider")?.addEventListener("click", () => {
    if (geoSliders.length >= 12) return;
    const names = ["a", "b", "c", "k", "r", "t", "m", "n", "p", "q", "u", "v"];
    const used = new Set(geoSliders.map(s => s.name));
    const name = names.find(n => !used.has(n)) || `p${geoSliders.length + 1}`;
    geoSliders.push({ name, value: 1, min: -6, max: 6, step: 0.1 });
    geoPersist();
    renderGeoSliders();
    renderGeoInspector();
    drawGeometry();
  });

  geoEl("geo-add-expr-pt")?.addEventListener("click", () => {
    if (!geoSliders.length) {
      geoSliders.push({ name: "a", value: 1, min: -6.28, max: 6.28, step: 0.05 });
    }
    const pName = geoSliders[0].name;
    geoPushUndo();
    geoObjects.push({
      id: geoNewId("ep"),
      type: "expr_point",
      label: `P(${pName})`,
      xExpr: `3*cos(${pName})`,
      yExpr: `3*sin(${pName})`,
      color: "#8b5cf6",
      visible: true,
    });
    geoPersist();
    renderGeoSliders();
    renderGeoInspector();
    drawGeometry();
  });

  geoEl("geo-slider-list")?.addEventListener("input", e => {
    const idx = Number(e.target.dataset.geoSliderRange ?? e.target.dataset.geoSliderNum);
    if (!Number.isInteger(idx) || !geoSliders[idx]) return;
    const val = Number(e.target.value);
    if (!Number.isFinite(val)) return;
    geoSliders[idx].value = val;
    const row = e.target.closest("[data-geo-slider]");
    if (e.target.dataset.geoSliderRange !== undefined) {
      const num = row?.querySelector("[data-geo-slider-num]");
      if (num) num.value = geoFormatNum(val);
    } else {
      const rng = row?.querySelector("[data-geo-slider-range]");
      if (rng) rng.value = String(val);
    }
    geoPersist();
    renderGeoInspector();
    drawGeometry();
  });

  geoEl("geo-slider-list")?.addEventListener("click", e => {
    const del = e.target.closest("[data-geo-slider-del]");
    if (!del) return;
    const idx = Number(del.dataset.geoSliderDel);
    if (idx >= 0 && idx < geoSliders.length) {
      geoSliders.splice(idx, 1);
      geoPersist();
      renderGeoSliders();
      renderGeoInspector();
      drawGeometry();
    }
  });

  geoEl("geo-undo")?.addEventListener("click", () => {
    if (!geoUndoStack.length) return;
    geoRedoStack.push(JSON.stringify(geoObjects));
    geoObjects = JSON.parse(geoUndoStack.pop());
    geoPending = [];
    geoPersist();
    geoSyncUndoButtons();
    renderGeoInspector();
    drawGeometry();
  });
  geoEl("geo-redo")?.addEventListener("click", () => {
    if (!geoRedoStack.length) return;
    geoUndoStack.push(JSON.stringify(geoObjects));
    geoObjects = JSON.parse(geoRedoStack.pop());
    geoPending = [];
    geoPersist();
    geoSyncUndoButtons();
    renderGeoInspector();
    drawGeometry();
  });
  geoEl("geo-clear")?.addEventListener("click", () => {
    if (!geoObjects.length) return;
    geoPushUndo();
    geoObjects = [];
    geoPending = [];
    geoPersist();
    renderGeoInspector();
    drawGeometry();
  });
  geoEl("geo-zoom-in")?.addEventListener("click", () => { geoView.scale = Math.min(300, geoView.scale * 1.25); drawGeometry(); });
  geoEl("geo-zoom-out")?.addEventListener("click", () => { geoView.scale = Math.max(12, geoView.scale / 1.25); drawGeometry(); });
  geoEl("geo-reset")?.addEventListener("click", () => { geoView = { cx: 0, cy: 0, scale: 52 }; drawGeometry(); });
  geoEl("geo-grid-toggle")?.addEventListener("change", e => { geoShowGrid = e.target.checked; geoPersist(); drawGeometry(); });
  geoEl("geo-snap-toggle")?.addEventListener("change", e => { geoSnapGrid = e.target.checked; geoPersist(); });
  geoEl("geo-example-select")?.addEventListener("change", e => {
    if (e.target.value) {
      loadGeoExample(e.target.value);
      e.target.value = "";
    }
  });
  geoEl("geo-export-png")?.addEventListener("click", () => {
    if (window.CaveqisPlatform?.saveFile) {
      canvas.toBlob(blob => { if (blob) window.CaveqisPlatform.saveFile("caveqis-geometry.png", blob); }, "image/png");
      return;
    }
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = "caveqis-geometry.png";
    link.click();
  });
  geoEl("geo-export-json")?.addEventListener("click", () => {
    const data = JSON.stringify({ format: "caveqis-geometry", version: 1, view: geoView, sliders: geoSliders, objects: geoObjects }, null, 2);
    graphDownload("caveqis-geometry.json", data, "application/json");
  });
  geoEl("geo-import-json")?.addEventListener("click", () => geoEl("geo-import-file")?.click());
  geoEl("geo-import-file")?.addEventListener("change", async e => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      if (file.size > 512 * 1024) throw new Error();
      const parsed = JSON.parse(await file.text());
      if (parsed?.format !== "caveqis-geometry" || !Array.isArray(parsed.objects)) throw new Error();
      if (!applyGeometryDocument(parsed, true)) throw new Error();
      toast("几何图形已导入");
    } catch {
      toast("无法读取此几何文件。请选择本工具箱导出的 JSON。");
    }
  });

  if (typeof ResizeObserver === "function") new ResizeObserver(() => { if (!geoEl("geometry-panel")?.hidden) drawGeometry(); }).observe(canvas);
  window.addEventListener("resize", () => { if (!geoEl("geometry-panel")?.hidden) drawGeometry(); });
}
