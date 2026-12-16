/* Offline 3D graphing compiler with WebGL Z-Buffer renderer + automatic Canvas 2D fallback for CAVEQIS. */
"use strict";

const graph3DViewDefaults = {
  yaw: 0.72,
  pitch: 0.48,
  range: 5,
  zoom: 1,
  wireframe: true,
  extrude2d: false,
};

let graph3DRenderBackend = "canvas2d";
let graph3DPickCloud = [];
let graph3DHoverPoint = null;
const graph3DWebGLCache = {
  canvas: null,
  gl: null,
  triProg: null,
  lineProg: null,
  triBuf: null,
  lineBuf: null,
  failed: false,
};

function initWebGL3D() {
  if (graph3DWebGLCache.failed) return null;
  if (graph3DWebGLCache.gl && !graph3DWebGLCache.gl.isContextLost()) return graph3DWebGLCache;
  if (typeof document === "undefined") { graph3DWebGLCache.failed = true; return null; }
  try {
    const off = document.createElement("canvas");
    const opts = { alpha: true, antialias: true, depth: true, preserveDrawingBuffer: true, premultipliedAlpha: true };
    const gl = off.getContext("webgl", opts) || off.getContext("experimental-webgl", opts);
    if (!gl) { graph3DWebGLCache.failed = true; return null; }

    const compileShader = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };
    const linkProg = (vsSrc, fsSrc) => {
      const vs = compileShader(gl.VERTEX_SHADER, vsSrc);
      const fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
      if (!vs || !fs) return null;
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog);
        return null;
      }
      return prog;
    };

    const triVS = `
      precision highp float;
      attribute vec3 aPos;
      attribute vec3 aNorm;
      attribute vec4 aColor;
      uniform vec4 uCamRot;   // cosYaw, sinYaw, cosPitch, sinPitch
      uniform vec4 uCamProj;  // range, dist, scale, depthBias
      uniform vec4 uViewport; // width, height, cx, cy
      varying vec3 vNorm;
      varying vec4 vColor;
      varying float vHeightNorm;
      varying vec3 vCamPos;
      void main() {
        float x1 = aPos.x * uCamRot.x - aPos.y * uCamRot.y;
        float y1 = aPos.x * uCamRot.y + aPos.y * uCamRot.x;
        float vy = aPos.z * uCamRot.z - y1 * uCamRot.w;
        float vz = aPos.z * uCamRot.w + y1 * uCamRot.z;
        float denom = max(0.2 * uCamProj.x, uCamProj.y - vz);
        float persp = uCamProj.y / denom;
        float sx = uViewport.z + x1 * uCamProj.z * persp;
        float sy = uViewport.w - vy * uCamProj.z * persp;
        float ndcX = (sx / uViewport.x) * 2.0 - 1.0;
        float ndcY = 1.0 - (sy / uViewport.y) * 2.0;
        float ndcZ = clamp(-vz / (uCamProj.y * 1.15) + uCamProj.w, -0.995, 0.995);
        gl_Position = vec4(ndcX, ndcY, ndcZ, 1.0);
        // Transform normal to camera space for consistent specular highlights
        float nx1 = aNorm.x * uCamRot.x - aNorm.y * uCamRot.y;
        float ny1 = aNorm.x * uCamRot.y + aNorm.y * uCamRot.x;
        float nvy = aNorm.z * uCamRot.z - ny1 * uCamRot.w;
        float nvz = aNorm.z * uCamRot.w + ny1 * uCamRot.z;
        vNorm = normalize(vec3(nx1, nvy, nvz));
        vColor = aColor;
        vHeightNorm = clamp((aPos.z + uCamProj.x) / (2.0 * uCamProj.x), 0.0, 1.0);
        vCamPos = vec3(x1, vy, vz);
      }
    `;
    const triFS = `
      precision mediump float;
      varying vec3 vNorm;
      varying vec4 vColor;
      varying float vHeightNorm;
      varying vec3 vCamPos;
      void main() {
        vec3 n = normalize(vNorm);
        if (!gl_FrontFacing) n = -n;
        vec3 light1 = normalize(vec3(0.42, 0.58, 0.70));
        vec3 light2 = normalize(vec3(-0.55, -0.25, 0.45));
        vec3 viewDir = normalize(vec3(0.0, 0.0, 1.0));
        float diff1 = max(dot(n, light1), 0.0);
        float diff2 = max(dot(n, light2), 0.0) * 0.28;
        vec3 halfVec = normalize(light1 + viewDir);
        float spec = pow(max(dot(n, halfVec), 0.0), 28.0) * 0.24;
        float rim = pow(1.0 - max(dot(n, viewDir), 0.0), 2.4) * 0.14;
        float heightBoost = 0.86 + 0.26 * vHeightNorm;
        float sideTint = gl_FrontFacing ? 1.0 : 0.84;
        vec3 lit = vColor.rgb * (0.36 + 0.56 * diff1 + diff2) * heightBoost * sideTint + vec3(spec + rim * 0.6);
        gl_FragColor = vec4(clamp(lit, 0.0, 1.0) * vColor.a, vColor.a);
      }
    `;
    const lineVS = `
      precision highp float;
      attribute vec3 aPos;
      attribute vec4 aColor;
      uniform vec4 uCamRot;
      uniform vec4 uCamProj;
      uniform vec4 uViewport;
      varying vec4 vColor;
      void main() {
        float x1 = aPos.x * uCamRot.x - aPos.y * uCamRot.y;
        float y1 = aPos.x * uCamRot.y + aPos.y * uCamRot.x;
        float vy = aPos.z * uCamRot.z - y1 * uCamRot.w;
        float vz = aPos.z * uCamRot.w + y1 * uCamRot.z;
        float denom = max(0.2 * uCamProj.x, uCamProj.y - vz);
        float persp = uCamProj.y / denom;
        float sx = uViewport.z + x1 * uCamProj.z * persp;
        float sy = uViewport.w - vy * uCamProj.z * persp;
        float ndcX = (sx / uViewport.x) * 2.0 - 1.0;
        float ndcY = 1.0 - (sy / uViewport.y) * 2.0;
        float ndcZ = clamp(-vz / (uCamProj.y * 1.15) + uCamProj.w, -0.995, 0.995);
        gl_Position = vec4(ndcX, ndcY, ndcZ, 1.0);
        vColor = aColor;
      }
    `;
    const lineFS = `
      precision mediump float;
      varying vec4 vColor;
      void main() {
        gl_FragColor = vec4(vColor.rgb * vColor.a, vColor.a);
      }
    `;

    const triProg = linkProg(triVS, triFS);
    const lineProg = linkProg(lineVS, lineFS);
    if (!triProg || !lineProg) { graph3DWebGLCache.failed = true; return null; }

    off.addEventListener("webglcontextlost", e => {
      e.preventDefault();
      graph3DWebGLCache.gl = null;
    }, false);

    graph3DWebGLCache.canvas = off;
    graph3DWebGLCache.gl = gl;
    graph3DWebGLCache.triProg = {
      prog: triProg,
      aPos: gl.getAttribLocation(triProg, "aPos"),
      aNorm: gl.getAttribLocation(triProg, "aNorm"),
      aColor: gl.getAttribLocation(triProg, "aColor"),
      uCamRot: gl.getUniformLocation(triProg, "uCamRot"),
      uCamProj: gl.getUniformLocation(triProg, "uCamProj"),
      uViewport: gl.getUniformLocation(triProg, "uViewport"),
    };
    graph3DWebGLCache.lineProg = {
      prog: lineProg,
      aPos: gl.getAttribLocation(lineProg, "aPos"),
      aColor: gl.getAttribLocation(lineProg, "aColor"),
      uCamRot: gl.getUniformLocation(lineProg, "uCamRot"),
      uCamProj: gl.getUniformLocation(lineProg, "uCamProj"),
      uViewport: gl.getUniformLocation(lineProg, "uViewport"),
    };
    graph3DWebGLCache.triBuf = gl.createBuffer();
    graph3DWebGLCache.lineBuf = gl.createBuffer();
    return graph3DWebGLCache;
  } catch {
    graph3DWebGLCache.failed = true;
    return null;
  }
}

function pickGraph3DPoint(sx, sy, radius = 15) {
  let best = null;
  let bestDist2 = radius * radius;
  for (let i = 0; i < graph3DPickCloud.length; i++) {
    const p = graph3DPickCloud[i];
    const dx = p.sx - sx, dy = p.sy - sy;
    const d2 = dx * dx + dy * dy;
    if (d2 <= bestDist2) {
      if (!best || p.depth > best.depth + 0.08 || (Math.abs(p.depth - best.depth) <= 0.08 && d2 < bestDist2)) {
        best = p;
        bestDist2 = d2;
      }
    }
  }
  return best;
}

// 6-tetrahedra decomposition of a unit cube for clean Marching Tetrahedra isosurfaces
const MT_CORNERS = [
  [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
  [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1],
];
const MT_TETS = [
  [0, 5, 1, 6],
  [0, 1, 2, 6],
  [0, 2, 3, 6],
  [0, 3, 7, 6],
  [0, 7, 4, 6],
  [0, 4, 5, 6],
];

function splitTopLevel3D(text, sep = ",") {
  const parts = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") depth--;
    else if (ch === sep && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts;
}

function unwrapOuterParen3D(text) {
  const s = text.trim();
  if (!s.startsWith("(") || !s.endsWith(")")) return null;
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")") {
      depth--;
      if (depth === 0 && i < s.length - 1) return null;
    }
  }
  return depth === 0 ? s.slice(1, -1).trim() : null;
}

function parsePointTuple3D(text, definitions) {
  const inner = unwrapOuterParen3D(text);
  if (inner === null) return null;
  const parts = splitTopLevel3D(inner, ",");
  if (parts.length !== 2 && parts.length !== 3) return null;
  if (parts.some(p => !p)) return null;
  return parts.map(p => parseGraphNumber(p, definitions));
}

function compileGraph3DRows(rows) {
  const definitions = new Map();
  const bindings = new Map();
  const parameters = new Set();
  const reserved = new Set(["x", "y", "z", "t", "u", "v", "theta", "pi", "e"]);

  // Pass 1: collect numeric parameter bindings & simple helper definitions f(x)=...
  const normalizedRows = rows.map(row => normalizeGraphExpression(row.text || ""));
  for (let i = 0; i < rows.length; i++) {
    const text = normalizedRows[i];
    if (!text) continue;
    const assign = graphAssignmentPattern.exec(text);
    if (assign && !reserved.has(assign[1])) {
      bindings.set(assign[1], Number(assign[2]));
      continue;
    }
    const fnMatch = /^([a-z])\s*\(\s*([a-z])\s*\)\s*=\s*(.+)$/.exec(text);
    if (fnMatch && !Object.hasOwn(graphFunctions, fnMatch[1]) && !["x", "y", "z", "r"].includes(fnMatch[1])) {
      try {
        const body = parseGraphNumber(fnMatch[3], definitions);
        definitions.set(fnMatch[1], { argument: fnMatch[2], body, check: null });
      } catch { /* ignore invalid helper in pass 1 */ }
    }
  }

  const results = rows.map((row, index) => {
    const enabled = row.visible !== false;
    const text = normalizedRows[index];
    if (!text) return { enabled, plot: null, error: "" };

    const assign = graphAssignmentPattern.exec(text);
    if (assign && !reserved.has(assign[1])) {
      return { enabled, plot: { kind: "binding", name: assign[1], value: Number(assign[2]) }, error: "" };
    }
    const fnMatch = /^([a-z])\s*\(\s*([a-z])\s*\)\s*=\s*(.+)$/.exec(text);
    if (fnMatch && definitions.has(fnMatch[1])) {
      const def = definitions.get(fnMatch[1]);
      for (const v of def.body.variables) {
        if (v !== fnMatch[2] && !reserved.has(v) && !bindings.has(v)) parameters.add(v);
      }
      // Also plot f(x) as 2D curve extended on z=0 plane
      return {
        enabled,
        plot: {
          kind: "curve2d_y",
          fn: scope => {
            const prev = scope[def.argument];
            scope[def.argument] = scope.x;
            const out = def.body.evaluate(scope);
            scope[def.argument] = prev;
            return out;
          },
          label: row.text,
        },
        error: "",
      };
    }

    try {
      // Vector: vector((x,y,z)) or vector((x1,y1,z1),(x2,y2,z2))
      const vecMatch = /^vector\s*\((.+)\)$/.exec(text);
      if (vecMatch) {
        const args = splitTopLevel3D(vecMatch[1], ",");
        if (args.length === 1 || args.length === 2) {
          const pA = parsePointTuple3D(args[0], definitions);
          const pB = args[1] ? parsePointTuple3D(args[1], definitions) : null;
          if (pA && (!args[1] || pB)) {
            const from = pB ? pA : [() => 0, () => 0, () => 0];
            const to = pB || pA;
            const collectVars = arr => {
              for (const item of arr) {
                if (item?.variables) {
                  for (const v of item.variables) if (!reserved.has(v) && !bindings.has(v)) parameters.add(v);
                }
              }
            };
            collectVars(pA);
            if (pB) collectVars(pB);
            const evalCoord = (arr, idx, sc) => (arr[idx] ? (typeof arr[idx] === "function" ? arr[idx](sc) : arr[idx].evaluate(sc)) : 0);
            return {
              enabled,
              plot: {
                kind: "vector3d",
                from: sc => [evalCoord(from, 0, sc), evalCoord(from, 1, sc), evalCoord(from, 2, sc)],
                to: sc => [evalCoord(to, 0, sc), evalCoord(to, 1, sc), evalCoord(to, 2, sc)],
                label: row.text,
              },
              error: "",
            };
          }
        }
        throw graphError("三维向量请使用 vector((x,y,z)) 或 vector((x1,y1,z1),(x2,y2,z2))。");
      }

      // Tuple: (a, b, c) or (a, b)
      const tuple = parsePointTuple3D(text, definitions);
      if (tuple) {
        const vars = new Set();
        for (const item of tuple) {
          for (const v of item.variables) vars.add(v);
        }
        for (const v of vars) {
          if (!reserved.has(v) && !bindings.has(v)) parameters.add(v);
        }
        if (tuple.length === 3) {
          if (vars.has("u") || vars.has("v")) {
            return {
              enabled,
              plot: {
                kind: "parametric_surface3d",
                fx: tuple[0].evaluate,
                fy: tuple[1].evaluate,
                fz: tuple[2].evaluate,
              },
              error: "",
            };
          }
          if (vars.has("t")) {
            return {
              enabled,
              plot: {
                kind: "parametric_curve3d",
                fx: tuple[0].evaluate,
                fy: tuple[1].evaluate,
                fz: tuple[2].evaluate,
              },
              error: "",
            };
          }
          return {
            enabled,
            plot: {
              kind: "point3d",
              fx: tuple[0].evaluate,
              fy: tuple[1].evaluate,
              fz: tuple[2].evaluate,
              label: row.text,
            },
            error: "",
          };
        }
        // 2D tuple extended onto z = 0 plane
        if (vars.has("t")) {
          return {
            enabled,
            plot: {
              kind: "parametric_curve3d",
              fx: tuple[0].evaluate,
              fy: tuple[1].evaluate,
              fz: () => 0,
            },
            error: "",
          };
        }
        return {
          enabled,
          plot: {
            kind: "point3d",
            fx: tuple[0].evaluate,
            fy: tuple[1].evaluate,
            fz: () => 0,
            label: row.text,
          },
          error: "",
        };
      }

      // Strip domain restriction { ... } if carried over from 2D
      const cleanMain = text.replace(/\{[^{}]*\}\s*$/, "").trim();
      const relParts = graphSplit(cleanMain, "<=|>=|<|>|=");
      if (relParts.length === 5 && relParts[1] !== "=" && relParts[3] !== "=") {
        const [aRaw, op1, bRaw, op2, cRaw] = relParts;
        if (!aRaw || !bRaw || !cRaw) throw graphError("请补全不等式各部分。");
        const flip = op => (op === "<" ? ">" : op === ">" ? "<" : op === "<=" ? ">=" : "<=");
        const aP = parseGraphNumber(aRaw, definitions);
        const bP = parseGraphNumber(bRaw, definitions);
        const cP = parseGraphNumber(cRaw, definitions);
        const allVars = new Set([...aP.variables, ...bP.variables, ...cP.variables]);
        for (const v of allVars) if (!reserved.has(v) && !bindings.has(v)) parameters.add(v);
        if (bRaw === "z" && !aP.variables.has("z") && !cP.variables.has("z")) {
          const isAsc = op1.startsWith("<") && op2.startsWith("<");
          const isDesc = op1.startsWith(">") && op2.startsWith(">");
          if (isAsc || isDesc) {
            return {
              enabled,
              plot: {
                kind: "ineq_slab_z",
                lowFn: isAsc ? aP.evaluate : cP.evaluate,
                highFn: isAsc ? cP.evaluate : aP.evaluate,
                lowStrict: isAsc ? op1 === "<" : op2 === ">",
                highStrict: isAsc ? op2 === "<" : op1 === ">",
              },
              error: "",
            };
          }
        }
        if (!allVars.has("z")) {
          return {
            enabled,
            plot: {
              kind: "ineq_2d_plane",
              test: sc => graphCondition(aP.evaluate(sc), op1, bP.evaluate(sc)) && graphCondition(bP.evaluate(sc), op2, cP.evaluate(sc)),
              strict: op1 === "<" || op1 === ">" || op2 === "<" || op2 === ">",
            },
            error: "",
          };
        }
        return {
          enabled,
          plot: {
            kind: "ineq_implicit3d",
            fn: sc => {
              const av = aP.evaluate(sc), bv = bP.evaluate(sc), cv = cP.evaluate(sc);
              const d1 = op1.startsWith("<") ? bv - av : av - bv;
              const d2 = op2.startsWith("<") ? cv - bv : bv - cv;
              return Math.min(d1, d2);
            },
            strict: op1 === "<" || op1 === ">" || op2 === "<" || op2 === ">",
            op: flip(op1),
          },
          error: "",
        };
      }
      if (relParts.length === 3 && relParts[1] !== "=") {
        const [lhsRaw, op, rhsRaw] = relParts;
        if (!lhsRaw || !rhsRaw) throw graphError("请补全不等号两侧表达式。");
        const strict = op === "<" || op === ">";
        const lhsP = parseGraphNumber(lhsRaw, definitions);
        const rhsP = parseGraphNumber(rhsRaw, definitions);
        const allVars = new Set([...lhsP.variables, ...rhsP.variables]);
        for (const v of allVars) if (!reserved.has(v) && !bindings.has(v)) parameters.add(v);
        if (lhsRaw === "z" && !rhsP.variables.has("z")) {
          return { enabled, plot: { kind: "ineq_surface_z", fn: rhsP.evaluate, op, strict }, error: "" };
        }
        if (rhsRaw === "z" && !lhsP.variables.has("z")) {
          const flipped = op === "<" ? ">" : op === ">" ? "<" : op === "<=" ? ">=" : "<=";
          return { enabled, plot: { kind: "ineq_surface_z", fn: lhsP.evaluate, op: flipped, strict }, error: "" };
        }
        if (allVars.has("z")) {
          return { enabled, plot: { kind: "ineq_implicit3d", fn: sc => lhsP.evaluate(sc) - rhsP.evaluate(sc), op, strict }, error: "" };
        }
        return {
          enabled,
          plot: { kind: "ineq_2d_plane", test: sc => graphCondition(lhsP.evaluate(sc), op, rhsP.evaluate(sc)), strict },
          error: "",
        };
      }
      const eqParts = splitTopLevel3D(cleanMain, "=");
      if (eqParts.length === 2) {
        const [lhsRaw, rhsRaw] = eqParts;
        if (!lhsRaw || !rhsRaw) throw graphError("请补全等号两侧表达式。");
        if (lhsRaw === "z") {
          const rhs = parseGraphNumber(rhsRaw, definitions);
          if (rhs.variables.has("z")) {
            const lhs = parseGraphNumber(lhsRaw, definitions);
            for (const v of rhs.variables) if (!reserved.has(v) && !bindings.has(v)) parameters.add(v);
            return { enabled, plot: { kind: "implicit3d", fn: sc => lhs.evaluate(sc) - rhs.evaluate(sc) }, error: "" };
          }
          for (const v of rhs.variables) if (!reserved.has(v) && !bindings.has(v)) parameters.add(v);
          return { enabled, plot: { kind: "surface_z", fn: rhs.evaluate, label: row.text }, error: "" };
        }
        if (rhsRaw === "z") {
          const lhs = parseGraphNumber(lhsRaw, definitions);
          if (!lhs.variables.has("z")) {
            for (const v of lhs.variables) if (!reserved.has(v) && !bindings.has(v)) parameters.add(v);
            return { enabled, plot: { kind: "surface_z", fn: lhs.evaluate, label: row.text }, error: "" };
          }
        }
        if (lhsRaw === "y") {
          const rhs = parseGraphNumber(rhsRaw, definitions);
          for (const v of rhs.variables) if (!reserved.has(v) && !bindings.has(v)) parameters.add(v);
          if (!rhs.variables.has("y") && !rhs.variables.has("z")) {
            return { enabled, plot: { kind: "curve2d_y", fn: rhs.evaluate, label: row.text }, error: "" };
          }
        }
        if (lhsRaw === "x") {
          const rhs = parseGraphNumber(rhsRaw, definitions);
          for (const v of rhs.variables) if (!reserved.has(v) && !bindings.has(v)) parameters.add(v);
          if (!rhs.variables.has("x") && !rhs.variables.has("z")) {
            return { enabled, plot: { kind: "curve2d_x", fn: rhs.evaluate, label: row.text }, error: "" };
          }
        }
        if (lhsRaw === "r") {
          const rhs = parseGraphNumber(rhsRaw, definitions);
          for (const v of rhs.variables) if (!reserved.has(v) && !bindings.has(v)) parameters.add(v);
          return { enabled, plot: { kind: "polar2d", fn: rhs.evaluate, label: row.text }, error: "" };
        }
        const lhs = parseGraphNumber(lhsRaw, definitions);
        const rhs = parseGraphNumber(rhsRaw, definitions);
        const allVars = new Set([...lhs.variables, ...rhs.variables]);
        for (const v of allVars) if (!reserved.has(v) && !bindings.has(v)) parameters.add(v);
        if (allVars.has("z") || (allVars.has("x") && allVars.has("y"))) {
          return { enabled, plot: { kind: "implicit3d", fn: sc => lhs.evaluate(sc) - rhs.evaluate(sc) }, error: "" };
        }
        throw graphError("三维模式下请输入 z = f(x,y)、F(x,y,z)=0、三维参数曲线或三维点。");
      }

      if (eqParts.length === 1) {
        const expr = parseGraphNumber(cleanMain, definitions);
        for (const v of expr.variables) if (!reserved.has(v) && !bindings.has(v)) parameters.add(v);
        if (expr.variables.has("y")) {
          return { enabled, plot: { kind: "surface_z", fn: expr.evaluate, label: row.text }, error: "" };
        }
        return { enabled, plot: { kind: "curve2d_y", fn: expr.evaluate, label: row.text }, error: "" };
      }

      throw graphError("无法解析三维表达式，请检查语法。");
    } catch (err) {
      return { enabled, plot: null, error: err?.message || "无法解析三维表达式。" };
    }
  });

  return { results, bindings, parameters: [...parameters].sort() };
}

function hexToRgb3D(hex) {
  const clean = String(hex || "#5652ce").replace("#", "");
  const num = parseInt(clean.length === 3 ? clean.split("").map(c => c + c).join("") : clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function shadeColor3D(baseRgb, lightDot, heightNorm, alpha) {
  const ambient = 0.42;
  const diffuse = 0.58 * Math.max(0, Math.abs(lightDot));
  const boost = 0.85 + 0.3 * heightNorm;
  const factor = Math.min(1.25, (ambient + diffuse) * boost);
  const r = Math.max(0, Math.min(255, Math.round(baseRgb[0] * factor)));
  const g = Math.max(0, Math.min(255, Math.round(baseRgb[1] * factor)));
  const b = Math.max(0, Math.min(255, Math.round(baseRgb[2] * factor)));
  return `rgba(${r},${g},${b},${alpha})`;
}

function makeCamera3D(width, height, view3d) {
  const yaw = view3d.yaw ?? graph3DViewDefaults.yaw;
  const pitch = Math.max(-1.45, Math.min(1.45, view3d.pitch ?? graph3DViewDefaults.pitch));
  const range = Math.max(0.5, view3d.range ?? graph3DViewDefaults.range);
  const zoom = Math.max(0.35, Math.min(4, view3d.zoom ?? 1));
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const dist = range * 3.8;
  const scale = Math.min(width, height) * 0.42 * zoom / range;
  const cx = width * 0.5;
  const cyScreen = height * 0.52;

  function toCam(x, y, z) {
    // World: x right-front, y right-back, z up
    const x1 = x * cy - y * sy;
    const y1 = x * sy + y * cy;
    const z2 = z * cp - y1 * sp;
    const depth = z * sp + y1 * cp;
    return [x1, z2, depth];
  }

  function project(x, y, z) {
    const [vx, vy, vz] = toCam(x, y, z);
    const persp = dist / Math.max(0.2 * range, dist - vz);
    return [cx + vx * scale * persp, cyScreen - vy * scale * persp, vz, persp];
  }

  return { project, toCam, range, yaw, pitch, zoom, cx, cy: cyScreen, cyVal: cy, syVal: sy, cpVal: cp, spVal: sp, dist, scale };
}

function extractImplicitTriangles3D(fn, scope, range, res) {
  const tris = [];
  const step = (2 * range) / res;
  const n = res + 1;
  const vals = new Float64Array(n * n * n);
  const evalScope = Object.assign(Object.create(null), scope);
  for (let iz = 0; iz < n; iz++) {
    const z = -range + iz * step;
    evalScope.z = z;
    for (let iy = 0; iy < n; iy++) {
      const y = -range + iy * step;
      evalScope.y = y;
      for (let ix = 0; ix < n; ix++) {
        evalScope.x = -range + ix * step;
        const v = fn(evalScope);
        vals[(iz * n + iy) * n + ix] = Number.isFinite(v) ? v : NaN;
      }
    }
  }

  const idx = (ix, iy, iz) => (iz * n + iy) * n + ix;
  const interp = (p1, p2, v1, v2) => {
    const d = v2 - v1;
    const t = Math.abs(d) < 1e-9 ? 0.5 : Math.max(0, Math.min(1, -v1 / d));
    return [
      p1[0] + t * (p2[0] - p1[0]),
      p1[1] + t * (p2[1] - p1[1]),
      p1[2] + t * (p2[2] - p1[2]),
    ];
  };

  for (let iz = 0; iz < res; iz++) {
    const z0 = -range + iz * step;
    for (let iy = 0; iy < res; iy++) {
      const y0 = -range + iy * step;
      for (let ix = 0; ix < res; ix++) {
        const x0 = -range + ix * step;
        const cVals = [
          vals[idx(ix, iy, iz)],
          vals[idx(ix + 1, iy, iz)],
          vals[idx(ix + 1, iy + 1, iz)],
          vals[idx(ix, iy + 1, iz)],
          vals[idx(ix, iy, iz + 1)],
          vals[idx(ix + 1, iy, iz + 1)],
          vals[idx(ix + 1, iy + 1, iz + 1)],
          vals[idx(ix, iy + 1, iz + 1)],
        ];
        let hasPos = false, hasNeg = false, bad = false;
        for (let k = 0; k < 8; k++) {
          const v = cVals[k];
          if (!Number.isFinite(v)) { bad = true; break; }
          if (v >= 0) hasPos = true;
          if (v <= 0) hasNeg = true;
        }
        if (bad || !hasPos || !hasNeg) continue;
        const cPts = MT_CORNERS.map(([dx, dy, dz]) => [x0 + dx * step, y0 + dy * step, z0 + dz * step]);
        for (const tet of MT_TETS) {
          const pos = [], neg = [];
          for (const ci of tet) {
            if (cVals[ci] >= 0) pos.push(ci);
            else neg.push(ci);
          }
          if (pos.length === 0 || neg.length === 0) continue;
          if (pos.length === 1 || neg.length === 1) {
            const solo = pos.length === 1 ? pos[0] : neg[0];
            const others = pos.length === 1 ? neg : pos;
            const p0 = interp(cPts[solo], cPts[others[0]], cVals[solo], cVals[others[0]]);
            const p1 = interp(cPts[solo], cPts[others[1]], cVals[solo], cVals[others[1]]);
            const p2 = interp(cPts[solo], cPts[others[2]], cVals[solo], cVals[others[2]]);
            tris.push([p0, p1, p2]);
          } else {
            // 2 vs 2 -> quad split into 2 triangles
            const a0 = pos[0], a1 = pos[1], b0 = neg[0], b1 = neg[1];
            const p0 = interp(cPts[a0], cPts[b0], cVals[a0], cVals[b0]);
            const p1 = interp(cPts[a0], cPts[b1], cVals[a0], cVals[b1]);
            const p2 = interp(cPts[a1], cPts[b1], cVals[a1], cVals[b1]);
            const p3 = interp(cPts[a1], cPts[b0], cVals[a1], cVals[b0]);
            tris.push([p0, p1, p2], [p0, p2, p3]);
          }
        }
      }
    }
  }
  return tris;
}

function drawGraph3D(canvas, compiled3d, scope, view3d, settings, options, dark, moving = false, rowStyles = null) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

  const bg = dark ? "#121826" : "#fcfdff";
  const boxEdge = dark ? "rgba(148,163,196,0.22)" : "rgba(100,116,155,0.2)";
  const gridLine = dark ? "rgba(148,163,196,0.14)" : "rgba(100,116,155,0.13)";
  const labelColor = dark ? "#c4d0ea" : "#4b5a78";
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const cam = makeCamera3D(width, height, view3d);
  const R = cam.range;
  const showGrid = options?.grid !== false;
  const showWireframe = view3d.wireframe !== false;
  const lightDir = [0.45, -0.35, 0.82];
  const webgl = initWebGL3D();
  const useWebGL = Boolean(webgl);
  graph3DRenderBackend = useWebGL ? "webgl" : "canvas2d";
  const isMainCanvas = canvas.id === "graph-canvas";
  const pickCloud = isMainCanvas ? [] : null;
  const pickStride = moving ? 4 : 2;

  // Draw base grid on z = 0 plane and bounding cube wireframe
  if (showGrid) {
    const ticks = 4;
    ctx.strokeStyle = gridLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = -ticks; i <= ticks; i++) {
      const v = (i / ticks) * R;
      const a1 = cam.project(v, -R, 0), b1 = cam.project(v, R, 0);
      ctx.moveTo(a1[0], a1[1]); ctx.lineTo(b1[0], b1[1]);
      const a2 = cam.project(-R, v, 0), b2 = cam.project(R, v, 0);
      ctx.moveTo(a2[0], a2[1]); ctx.lineTo(b2[0], b2[1]);
    }
    ctx.stroke();

    // Bounding cube edges
    const cubePts = MT_CORNERS.map(([cx, cy, cz]) => cam.project((cx * 2 - 1) * R, (cy * 2 - 1) * R, (cz * 2 - 1) * R));
    const cubeEdges = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ];
    ctx.strokeStyle = boxEdge;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const [i, j] of cubeEdges) {
      ctx.moveTo(cubePts[i][0], cubePts[i][1]);
      ctx.lineTo(cubePts[j][0], cubePts[j][1]);
    }
    ctx.stroke();
  }

  // Coordinate axes
  const axes = [
    { from: [-R, 0, 0], to: [R, 0, 0], name: "x", color: dark ? "#f87171" : "#dc2626" },
    { from: [0, -R, 0], to: [0, R, 0], name: "y", color: dark ? "#4ade80" : "#16a34a" },
    { from: [0, 0, -R], to: [0, 0, R], name: "z", color: dark ? "#60a5fa" : "#2563eb" },
  ];
  ctx.font = "600 12px system-ui, -apple-system, sans-serif";
  for (const axis of axes) {
    const p0 = cam.project(...axis.from);
    const p1 = cam.project(...axis.to);
    ctx.strokeStyle = axis.color;
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.stroke();
    ctx.fillStyle = axis.color;
    ctx.fillText(axis.name, p1[0] + 6, p1[1] + 4);
  }
  const rLabel = graphDisplayNumber(R, 4);
  ctx.fillStyle = labelColor;
  ctx.font = "11px ui-monospace, SFMono-Regular, monospace";
  const pxEnd = cam.project(R, 0, 0), pyEnd = cam.project(0, R, 0), pzEnd = cam.project(0, 0, R);
  ctx.fillText(rLabel, pxEnd[0] - 12, pxEnd[1] + 14);
  ctx.fillText(rLabel, pyEnd[0] - 12, pyEnd[1] + 14);
  ctx.fillText(rLabel, pzEnd[0] - 20, pzEnd[1] - 4);

  // Render buffers: WebGL triangle/line batches + 2D overlay primitives
  const primitives = [];
  const glOpaqueTris = [];
  const glTransTris = [];
  const glLines = [];
  const overlayItems = [];
  const evalScope = Object.assign(Object.create(null), scope);

  function recordPick(pt, color) {
    if (!pickCloud || pickCloud.length >= 4200) return;
    const pr = cam.project(pt[0], pt[1], pt[2]);
    if (pr[0] >= -8 && pr[0] <= width + 8 && pr[1] >= -8 && pr[1] <= height + 8) {
      pickCloud.push({ sx: pr[0], sy: pr[1], depth: pr[2], x: pt[0], y: pt[1], z: pt[2], color });
    }
  }

  function pushWebGLTri(p0, p1, p2, r, g, b, alpha, target) {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    target.push(
      p0[0], p0[1], p0[2], nx, ny, nz, r, g, b, alpha,
      p1[0], p1[1], p1[2], nx, ny, nz, r, g, b, alpha,
      p2[0], p2[1], p2[2], nx, ny, nz, r, g, b, alpha,
    );
  }

  function pushFace(pts3d, rgb, alpha, stroke, wireRgba = null) {
    if (useWebGL) {
      const r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
      const target = alpha >= 0.78 ? glOpaqueTris : glTransTris;
      if (pts3d.length === 3) {
        pushWebGLTri(pts3d[0], pts3d[1], pts3d[2], r, g, b, alpha, target);
      } else if (pts3d.length === 4) {
        pushWebGLTri(pts3d[0], pts3d[1], pts3d[2], r, g, b, alpha, target);
        pushWebGLTri(pts3d[0], pts3d[2], pts3d[3], r, g, b, alpha, target);
      }
      if (stroke && wireRgba) {
        const [wr, wg, wb, wa] = wireRgba;
        for (let i = 0; i < pts3d.length; i++) {
          const a = pts3d[i], bPt = pts3d[(i + 1) % pts3d.length];
          glLines.push(a[0], a[1], a[2], wr, wg, wb, wa, bPt[0], bPt[1], bPt[2], wr, wg, wb, wa);
        }
      }
      return;
    }
    const proj = pts3d.map(p => cam.project(p[0], p[1], p[2]));
    const ux = pts3d[1][0] - pts3d[0][0], uy = pts3d[1][1] - pts3d[0][1], uz = pts3d[1][2] - pts3d[0][2];
    const vx = pts3d[2][0] - pts3d[0][0], vy = pts3d[2][1] - pts3d[0][1], vz = pts3d[2][2] - pts3d[0][2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const dot = nx * lightDir[0] + ny * lightDir[1] + nz * lightDir[2];
    let depth = 0, avgZ = 0;
    for (let i = 0; i < proj.length; i++) {
      depth += proj[i][2];
      avgZ += pts3d[i][2];
    }
    depth /= proj.length;
    avgZ /= proj.length;
    const hNorm = Math.max(0, Math.min(1, (avgZ + R) / (2 * R)));
    primitives.push({
      kind: "face",
      depth,
      pts: proj,
      fill: shadeColor3D(rgb, dot, hNorm, alpha),
      stroke,
    });
  }

  function pushCurve(pts3d, color, lineWidth = 2.4) {
    const rgb = hexToRgb3D(color);
    for (let i = 1; i < pts3d.length; i++) {
      const a = pts3d[i - 1], b = pts3d[i];
      if (!a || !b) continue;
      if (i % pickStride === 0) recordPick(b, color);
      if (useWebGL) {
        glLines.push(
          a[0], a[1], a[2], rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, 1,
          b[0], b[1], b[2], rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, 1,
        );
      }
      const pa = cam.project(a[0], a[1], a[2]);
      const pb = cam.project(b[0], b[1], b[2]);
      const item = { kind: "line", depth: (pa[2] + pb[2]) * 0.5, a: pa, b: pb, color, lineWidth };
      if (!useWebGL) primitives.push(item);
    }
  }

  const clipVal = v => Number.isFinite(v) && Math.abs(v) <= R * 1.15;
  const wireRgbaDefault = dark ? [1, 1, 1, 0.17] : [0.08, 0.12, 0.24, 0.15];
  const wireRgbaSubtle = dark ? [1, 1, 1, 0.11] : [0.08, 0.12, 0.24, 0.10];

  compiled3d.results.forEach((item, index) => {
    if (!item.enabled || item.error || !item.plot || item.plot.kind === "binding") return;
    const plot = item.plot;
    const rowStyle = rowStyles?.[index];
    const color = rowStyle?.color || graphColor(index, dark);
    const opacityMul = Number.isFinite(rowStyle?.opacity) ? Math.max(0.15, Math.min(1, rowStyle.opacity)) : 1;
    const rgb = hexToRgb3D(color);
    const wireStroke = showWireframe ? (dark ? "rgba(255,255,255,0.16)" : "rgba(20,30,60,0.15)") : "";

    if (plot.kind === "surface_z" || plot.kind === "ineq_surface_z") {
      const isIneq = plot.kind === "ineq_surface_z";
      const steps = useWebGL ? (moving ? 24 : 42) : (moving ? 18 : 30);
      const grid = Array.from({ length: steps + 1 }, () => new Array(steps + 1));
      for (let iy = 0; iy <= steps; iy++) {
        const y = -R + (2 * R * iy) / steps;
        evalScope.y = y;
        for (let ix = 0; ix <= steps; ix++) {
          const x = -R + (2 * R * ix) / steps;
          evalScope.x = x;
          const z = plot.fn(evalScope);
          const pt = clipVal(z) ? [x, y, z] : null;
          grid[iy][ix] = pt;
          if (pt && iy % pickStride === 0 && ix % pickStride === 0) recordPick(pt, color);
        }
      }
      const faceAlpha = (isIneq ? (plot.strict ? 0.56 : 0.72) : 0.88) * opacityMul;
      const edgeStroke = isIneq && plot.strict
        ? (dark ? "rgba(255,255,255,0.28)" : "rgba(20,30,60,0.26)")
        : wireStroke;
      for (let iy = 0; iy < steps; iy++) {
        for (let ix = 0; ix < steps; ix++) {
          const p00 = grid[iy][ix], p10 = grid[iy][ix + 1], p11 = grid[iy + 1][ix + 1], p01 = grid[iy + 1][ix];
          if (p00 && p10 && p11 && p01) {
            pushFace([p00, p10, p11, p01], rgb, faceAlpha, edgeStroke, showWireframe ? wireRgbaDefault : null);
          }
        }
      }
      if (isIneq) {
        const zTarget = plot.op.startsWith(">") ? R : -R;
        const borderStep = moving ? 3 : 2;
        const edges = [
          Array.from({ length: steps + 1 }, (_, i) => grid[0][i]),
          Array.from({ length: steps + 1 }, (_, i) => grid[steps][i]),
          Array.from({ length: steps + 1 }, (_, i) => grid[i][0]),
          Array.from({ length: steps + 1 }, (_, i) => grid[i][steps]),
        ];
        for (const strip of edges) {
          for (let i = borderStep; i < strip.length; i += borderStep) {
            const a = strip[i - borderStep], b = strip[i];
            if (a && b) {
              pushFace([[a[0], a[1], a[2]], [b[0], b[1], b[2]], [b[0], b[1], zTarget], [a[0], a[1], zTarget]], rgb, 0.22 * opacityMul, "");
            }
          }
        }
      }
    } else if (plot.kind === "ineq_slab_z") {
      const steps = useWebGL ? (moving ? 18 : 32) : (moving ? 14 : 24);
      const lowGrid = Array.from({ length: steps + 1 }, () => new Array(steps + 1));
      const highGrid = Array.from({ length: steps + 1 }, () => new Array(steps + 1));
      for (let iy = 0; iy <= steps; iy++) {
        const y = -R + (2 * R * iy) / steps;
        evalScope.y = y;
        for (let ix = 0; ix <= steps; ix++) {
          const x = -R + (2 * R * ix) / steps;
          evalScope.x = x;
          const zl = plot.lowFn(evalScope), zh = plot.highFn(evalScope);
          if (clipVal(zl) && clipVal(zh) && zl <= zh) {
            lowGrid[iy][ix] = [x, y, zl];
            highGrid[iy][ix] = [x, y, zh];
            if (iy % pickStride === 0 && ix % pickStride === 0) recordPick([x, y, zh], color);
          }
        }
      }
      for (let iy = 0; iy < steps; iy++) {
        for (let ix = 0; ix < steps; ix++) {
          const l00 = lowGrid[iy][ix], l10 = lowGrid[iy][ix + 1], l11 = lowGrid[iy + 1][ix + 1], l01 = lowGrid[iy + 1][ix];
          if (l00 && l10 && l11 && l01) pushFace([l00, l10, l11, l01], rgb, (plot.lowStrict ? 0.45 : 0.62) * opacityMul, wireStroke, showWireframe ? wireRgbaSubtle : null);
          const h00 = highGrid[iy][ix], h10 = highGrid[iy][ix + 1], h11 = highGrid[iy + 1][ix + 1], h01 = highGrid[iy + 1][ix];
          if (h00 && h10 && h11 && h01) pushFace([h00, h10, h11, h01], rgb, (plot.highStrict ? 0.48 : 0.68) * opacityMul, wireStroke, showWireframe ? wireRgbaSubtle : null);
        }
      }
      const bStep = moving ? 3 : 2;
      for (const getPair of [
        i => [lowGrid[0][i], highGrid[0][i]],
        i => [lowGrid[steps][i], highGrid[steps][i]],
        i => [lowGrid[i][0], highGrid[i][0]],
        i => [lowGrid[i][steps], highGrid[i][steps]],
      ]) {
        for (let i = bStep; i <= steps; i += bStep) {
          const [la, ha] = getPair(i - bStep);
          const [lb, hb] = getPair(i);
          if (la && ha && lb && hb) pushFace([la, lb, hb, ha], rgb, 0.24 * opacityMul, "");
        }
      }
    } else if (plot.kind === "ineq_2d_plane") {
      const steps = useWebGL ? (moving ? 22 : 38) : (moving ? 18 : 30);
      const cell = (2 * R) / steps;
      for (let iy = 0; iy < steps; iy++) {
        const y0 = -R + iy * cell, y1 = y0 + cell;
        evalScope.y = (y0 + y1) * 0.5;
        for (let ix = 0; ix < steps; ix++) {
          const x0 = -R + ix * cell, x1 = x0 + cell;
          evalScope.x = (x0 + x1) * 0.5;
          if (plot.test(evalScope)) {
            pushFace([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]], rgb, (plot.strict ? 0.34 : 0.46) * opacityMul, "");
          }
        }
      }
    } else if (plot.kind === "parametric_surface3d") {
      const uSteps = useWebGL ? (moving ? 22 : 40) : (moving ? 16 : 26);
      const vSteps = useWebGL ? (moving ? 18 : 32) : (moving ? 12 : 20);
      const uMin = 0, uMax = 2 * Math.PI, vMin = 0, vMax = 2 * Math.PI;
      const grid = Array.from({ length: vSteps + 1 }, () => new Array(uSteps + 1));
      for (let iv = 0; iv <= vSteps; iv++) {
        evalScope.v = vMin + ((vMax - vMin) * iv) / vSteps;
        for (let iu = 0; iu <= uSteps; iu++) {
          evalScope.u = uMin + ((uMax - uMin) * iu) / uSteps;
          const x = plot.fx(evalScope), y = plot.fy(evalScope), z = plot.fz(evalScope);
          const pt = (clipVal(x) && clipVal(y) && clipVal(z)) ? [x, y, z] : null;
          grid[iv][iu] = pt;
          if (pt && iv % pickStride === 0 && iu % pickStride === 0) recordPick(pt, color);
        }
      }
      for (let iv = 0; iv < vSteps; iv++) {
        for (let iu = 0; iu < uSteps; iu++) {
          const p00 = grid[iv][iu], p10 = grid[iv][iu + 1], p11 = grid[iv + 1][iu + 1], p01 = grid[iv + 1][iu];
          if (p00 && p10 && p11 && p01) {
            pushFace([p00, p10, p11, p01], rgb, 0.88 * opacityMul, wireStroke, showWireframe ? wireRgbaDefault : null);
          }
        }
      }
    } else if (plot.kind === "implicit3d" || plot.kind === "ineq_implicit3d") {
      const res = useWebGL ? (moving ? 14 : 22) : (moving ? 9 : 14);
      const tris = extractImplicitTriangles3D(plot.fn, evalScope, R, res);
      const isIneq = plot.kind === "ineq_implicit3d";
      const alpha = (isIneq ? (plot.strict ? 0.48 : 0.64) : 0.84) * opacityMul;
      for (let ti = 0; ti < tris.length; ti++) {
        const tri = tris[ti];
        if (ti % (pickStride * 2) === 0) recordPick(tri[0], color);
        pushFace(tri, rgb, alpha, showWireframe ? (dark ? "rgba(255,255,255,0.12)" : "rgba(20,30,60,0.11)") : "", showWireframe ? wireRgbaSubtle : null);
      }
    } else if (plot.kind === "parametric_curve3d") {
      const tMin = Number.isFinite(settings?.tMin) ? settings.tMin : 0;
      const tMax = Number.isFinite(settings?.tMax) ? settings.tMax : 2 * Math.PI;
      const count = moving ? 90 : 180;
      const pts = [];
      for (let i = 0; i <= count; i++) {
        evalScope.t = tMin + ((tMax - tMin) * i) / count;
        const x = plot.fx(evalScope), y = plot.fy(evalScope), z = plot.fz(evalScope);
        pts.push(clipVal(x) && clipVal(y) && clipVal(z) ? [x, y, z] : null);
      }
      pushCurve(pts, color, 2.6);
    } else if (plot.kind === "curve2d_y") {
      const count = moving ? 70 : 140;
      const pts = [];
      for (let i = 0; i <= count; i++) {
        const x = -R + (2 * R * i) / count;
        evalScope.x = x;
        const y = plot.fn(evalScope);
        pts.push(clipVal(y) ? [x, y, 0] : null);
      }
      pushCurve(pts, color, 2.6);
      if (view3d.extrude2d) {
        const zLo = -R * 0.65, zHi = R * 0.65;
        const step = moving ? 4 : 2;
        for (let i = step; i < pts.length; i += step) {
          const a = pts[i - step], b = pts[i];
          if (a && b) {
            pushFace([[a[0], a[1], zLo], [b[0], b[1], zLo], [b[0], b[1], zHi], [a[0], a[1], zHi]], rgb, 0.30 * opacityMul, "");
          }
        }
      }
    } else if (plot.kind === "curve2d_x") {
      const count = moving ? 70 : 140;
      const pts = [];
      for (let i = 0; i <= count; i++) {
        const y = -R + (2 * R * i) / count;
        evalScope.y = y;
        const x = plot.fn(evalScope);
        pts.push(clipVal(x) ? [x, y, 0] : null);
      }
      pushCurve(pts, color, 2.6);
    } else if (plot.kind === "polar2d") {
      const thMin = Number.isFinite(settings?.thetaMin) ? settings.thetaMin : 0;
      const thMax = Number.isFinite(settings?.thetaMax) ? settings.thetaMax : 2 * Math.PI;
      const count = moving ? 90 : 180;
      const pts = [];
      for (let i = 0; i <= count; i++) {
        const th = thMin + ((thMax - thMin) * i) / count;
        evalScope.theta = th;
        const r = plot.fn(evalScope);
        const x = r * Math.cos(th), y = r * Math.sin(th);
        pts.push(clipVal(x) && clipVal(y) ? [x, y, 0] : null);
      }
      pushCurve(pts, color, 2.5);
    } else if (plot.kind === "point3d") {
      const x = plot.fx(evalScope), y = plot.fy(evalScope), z = plot.fz(evalScope);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        recordPick([x, y, z], color);
        const p = cam.project(x, y, z);
        const item = {
          kind: "point",
          depth: p[2] + 0.05,
          p,
          color,
          label: `(${graphDisplayNumber(x, 4)}, ${graphDisplayNumber(y, 4)}, ${graphDisplayNumber(z, 4)})`,
        };
        if (useWebGL) overlayItems.push(item);
        else primitives.push(item);
      }
    } else if (plot.kind === "vector3d") {
      const a = plot.from(evalScope), b = plot.to(evalScope);
      if (a.every(Number.isFinite) && b.every(Number.isFinite)) {
        recordPick(b, color);
        const pa = cam.project(a[0], a[1], a[2]);
        const pb = cam.project(b[0], b[1], b[2]);
        const item = { kind: "vector", depth: (pa[2] + pb[2]) * 0.5 + 0.05, a: pa, b: pb, color };
        if (useWebGL) overlayItems.push(item);
        else primitives.push(item);
      }
    }
  });

  if (isMainCanvas) graph3DPickCloud = pickCloud;

  if (useWebGL && (glOpaqueTris.length || glTransTris.length || glLines.length)) {
    const gl = webgl.gl;
    const glCanvas = webgl.canvas;
    const pw = Math.round(width * ratio), ph = Math.round(height * ratio);
    if (glCanvas.width !== pw || glCanvas.height !== ph) {
      glCanvas.width = pw;
      glCanvas.height = ph;
    }
    gl.viewport(0, 0, pw, ph);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1.0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const drawTriBatch = (arr, depthWrite) => {
      if (!arr.length) return;
      const p = webgl.triProg;
      gl.useProgram(p.prog);
      gl.depthMask(depthWrite);
      gl.uniform4f(p.uCamRot, cam.cyVal, cam.syVal, cam.cpVal, cam.spVal);
      gl.uniform4f(p.uCamProj, cam.range, cam.dist, cam.scale, 0.0);
      gl.uniform4f(p.uViewport, width, height, cam.cx, cam.cy);
      gl.bindBuffer(gl.ARRAY_BUFFER, webgl.triBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STREAM_DRAW);
      const stride = 10 * 4;
      gl.enableVertexAttribArray(p.aPos);
      gl.vertexAttribPointer(p.aPos, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(p.aNorm);
      gl.vertexAttribPointer(p.aNorm, 3, gl.FLOAT, false, stride, 3 * 4);
      gl.enableVertexAttribArray(p.aColor);
      gl.vertexAttribPointer(p.aColor, 4, gl.FLOAT, false, stride, 6 * 4);
      gl.drawArrays(gl.TRIANGLES, 0, arr.length / 10);
    };

    // Pass 1: Opaque / high-alpha surfaces write Z-buffer
    drawTriBatch(glOpaqueTris, true);
    // Pass 2: Translucent surfaces test Z-buffer without occluding inner geometry
    drawTriBatch(glTransTris, false);

    // Pass 3: Curves & subtle wireframe mesh with slight depth bias to prevent z-fighting
    if (glLines.length) {
      const lp = webgl.lineProg;
      gl.useProgram(lp.prog);
      gl.depthMask(false);
      gl.uniform4f(lp.uCamRot, cam.cyVal, cam.syVal, cam.cpVal, cam.spVal);
      gl.uniform4f(lp.uCamProj, cam.range, cam.dist, cam.scale, -0.0022);
      gl.uniform4f(lp.uViewport, width, height, cam.cx, cam.cy);
      gl.bindBuffer(gl.ARRAY_BUFFER, webgl.lineBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(glLines), gl.STREAM_DRAW);
      const stride = 7 * 4;
      gl.enableVertexAttribArray(lp.aPos);
      gl.vertexAttribPointer(lp.aPos, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(lp.aColor);
      gl.vertexAttribPointer(lp.aColor, 4, gl.FLOAT, false, stride, 3 * 4);
      gl.drawArrays(gl.LINES, 0, glLines.length / 7);
    }
    gl.depthMask(true);
    ctx.drawImage(glCanvas, 0, 0, width, height);
  }

  // Draw software fallback primitives OR WebGL 2D overlays (vectors, labeled points)
  const toDraw = useWebGL ? overlayItems : primitives;
  toDraw.sort((a, b) => a.depth - b.depth);

  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const prim of toDraw) {
    if (prim.kind === "face") {
      ctx.beginPath();
      ctx.moveTo(prim.pts[0][0], prim.pts[0][1]);
      for (let i = 1; i < prim.pts.length; i++) ctx.lineTo(prim.pts[i][0], prim.pts[i][1]);
      ctx.closePath();
      ctx.fillStyle = prim.fill;
      ctx.fill();
      if (prim.stroke) {
        ctx.strokeStyle = prim.stroke;
        ctx.lineWidth = 0.65;
        ctx.stroke();
      }
    } else if (prim.kind === "line") {
      ctx.strokeStyle = prim.color;
      ctx.lineWidth = prim.lineWidth;
      ctx.beginPath();
      ctx.moveTo(prim.a[0], prim.a[1]);
      ctx.lineTo(prim.b[0], prim.b[1]);
      ctx.stroke();
    } else if (prim.kind === "vector") {
      const [ax, ay] = prim.a, [bx, by] = prim.b;
      ctx.strokeStyle = prim.color;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      const ang = Math.atan2(by - ay, bx - ax);
      const head = 10;
      ctx.fillStyle = prim.color;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - head * Math.cos(ang - 0.38), by - head * Math.sin(ang - 0.38));
      ctx.lineTo(bx - head * Math.cos(ang + 0.38), by - head * Math.sin(ang + 0.38));
      ctx.closePath();
      ctx.fill();
    } else if (prim.kind === "point") {
      ctx.beginPath();
      ctx.arc(prim.p[0], prim.p[1], 5, 0, Math.PI * 2);
      ctx.fillStyle = prim.color;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = bg;
      ctx.stroke();
      ctx.font = "600 11px ui-monospace, SFMono-Regular, monospace";
      ctx.fillStyle = labelColor;
      ctx.fillText(prim.label, prim.p[0] + 8, prim.p[1] - 6);
    }
  }

  // Draw 3D picked point highlight when hovering on main canvas
  if (isMainCanvas && graph3DHoverPoint) {
    const hp = cam.project(graph3DHoverPoint.x, graph3DHoverPoint.y, graph3DHoverPoint.z);
    ctx.save();
    ctx.beginPath();
    ctx.arc(hp[0], hp[1], 6, 0, Math.PI * 2);
    ctx.fillStyle = graph3DHoverPoint.color || "#5652ce";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    const tag = `(${graphDisplayNumber(graph3DHoverPoint.x, 4)}, ${graphDisplayNumber(graph3DHoverPoint.y, 4)}, ${graphDisplayNumber(graph3DHoverPoint.z, 4)})`;
    ctx.font = "600 11px ui-monospace, SFMono-Regular, monospace";
    const tw = ctx.measureText(tag).width + 14;
    const bx = Math.min(width - tw - 8, Math.max(8, hp[0] + 10));
    const by = Math.max(26, hp[1] - 12);
    ctx.fillStyle = dark ? "rgba(18,24,38,0.88)" : "rgba(255,255,255,0.92)";
    ctx.strokeStyle = graph3DHoverPoint.color || "#5652ce";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(bx, by - 16, tw, 22, 6) : ctx.rect(bx, by - 16, tw, 22);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = dark ? "#f1f5ff" : "#1e293b";
    ctx.fillText(tag, bx + 7, by - 1);
    ctx.restore();
  }
}
