/*
 * Studio Board concept engine.
 * A small working whiteboard that every UI concept in this folder drives through
 * data attributes, so the concepts differ only in their chrome.
 *
 * Contract (all optional):
 *   <canvas data-sb-canvas>            drawing surface, sized to its parent
 *   <div data-sb-cursors>              layer for simulated collaborator cursors
 *   <div data-sb-toasts>               where toasts are appended
 *   [data-tool="pen"]                  tool button, gets aria-pressed
 *   [data-color="#hex"]                ink swatch, gets aria-pressed
 *   [data-width="2.5"]                 stroke width button, gets aria-pressed
 *   input[data-color-input]            custom ink colour
 *   input[data-width-input]            stroke width range
 *   input[data-name-input]             display name
 *   [data-action]                      undo redo zoom-in zoom-out zoom-reset zoom-fit
 *                                      export export-grid share upload toggle-3d toggle-grid delete
 *   [data-bind]                        tool key hint zoom x y peers objects undo-label redo-label
 *                                      color width me history
 * Root gets --sb-color / --sb-width. Body gets data-active-tool, data-has-selection and
 * data-drawing (true while a stroke, shape, move or erase is in progress).
 * `sb:change` fires on document after every state change, with SB.state as detail.
 * `sb:pointer` fires on pointer move over the canvas, with { sx, sy, x, y } (screen and world).
 * window.SB exposes the same operations plus state.history, describe(op) and jumpTo(index).
 */
(() => {
  "use strict";

  const cfg = Object.assign(
    {
      ink: "#2C2926",
      palette: ["#2C2926", "#E85D3D", "#1976D2", "#2E7D32", "#F6B24B", "#7B1FA2", "#6D4C41", "#00897B"],
      grid: "lines", // lines | dots | none
      gridColor: "rgba(0,0,0,0.05)",
      gridMajor: "rgba(0,0,0,0.09)",
      selection: "#E85D3D",
      handleFill: "#FFFFFF",
      canvasBg: "#F7F5F2",
      textFont: "system-ui, sans-serif",
      textSize: 17,
      me: { name: "You", color: "#E85D3D" },
      peers: [
        { name: "Maya", color: "#C44F6B" },
        { name: "Ravi", color: "#3178C6" },
        { name: "Jun", color: "#3F8E6D" },
      ],
      fitPadding: { top: 96, right: 96, bottom: 128, left: 96 },
      fitPaddingCompact: { top: 84, right: 24, bottom: 210, left: 24 }, // used when the canvas is narrower than 720px
      maxFitScale: 1.35,
      tool: "pen",
    },
    window.SB_CONFIG || {},
  );

  const TOOLS = [
    { id: "select", label: "Select", key: "V", hint: "Click to select, drag to move" },
    { id: "pen", label: "Pen", key: "P", hint: "Draw freehand strokes" },
    { id: "eraser", label: "Eraser", key: "E", hint: "Click or drag across shapes to remove them" },
    { id: "line", label: "Line", key: "L", hint: "Drag to draw a line" },
    { id: "rect", label: "Rectangle", key: "R", hint: "Drag to draw a rectangle" },
    { id: "ellipse", label: "Ellipse", key: "O", hint: "Drag to draw an ellipse" },
    { id: "arrow", label: "Arrow", key: "A", hint: "Drag to draw an arrow" },
    { id: "text", label: "Text", key: "T", hint: "Click to place text" },
  ];
  const toolById = Object.fromEntries(TOOLS.map((t) => [t.id, t]));
  const NOUN = { pen: "stroke", line: "line", rect: "rectangle", ellipse: "ellipse", arrow: "arrow", text: "text", image: "image" };
  const MIN_SCALE = 0.2;
  const MAX_SCALE = 5;

  const canvas = document.querySelector("[data-sb-canvas]");
  if (!canvas) return;
  const host = canvas.parentElement;
  const ctx = canvas.getContext("2d");
  const cursorLayer = document.querySelector("[data-sb-cursors]");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const state = {
    tool: toolById[cfg.tool] ? cfg.tool : "pen",
    color: cfg.ink,
    width: 2.5,
    auto3d: false,
    grid: cfg.grid !== "none",
    selectedId: null,
    view: { scale: 1, ox: 0, oy: 0 },
    prims: [],
    history: [],
    ptr: 0,
    users: [cfg.me, ...cfg.peers],
  };

  let W = 0;
  let H = 0;
  let dirty = true;
  let draft = null;
  let viewTouched = false; // once someone pans or zooms, resizing stops re-fitting the board
  let nextId = 1;
  const uid = () => `p${nextId++}`;

  /* ---------- geometry ---------- */

  const toWorld = (sx, sy) => ({ x: (sx - state.view.ox) / state.view.scale, y: (sy - state.view.oy) / state.view.scale });
  const toScreen = (x, y) => ({ x: x * state.view.scale + state.view.ox, y: y * state.view.scale + state.view.oy });
  const fontFor = (p) => `${p.weight || 500} ${p.size || cfg.textSize}px ${cfg.textFont}`;

  const bbox = (p) => {
    if (p.type === "pen") {
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      for (const [x, y] of p.points) {
        if (x < x1) x1 = x;
        if (y < y1) y1 = y;
        if (x > x2) x2 = x;
        if (y > y2) y2 = y;
      }
      return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    }
    if (p.type === "line" || p.type === "arrow") {
      return { x: Math.min(p.x1, p.x2), y: Math.min(p.y1, p.y2), w: Math.abs(p.x2 - p.x1), h: Math.abs(p.y2 - p.y1) };
    }
    if (p.type === "text") {
      ctx.save();
      ctx.font = fontFor(p);
      const lines = p.text.split("\n");
      const w = Math.max(...lines.map((l) => ctx.measureText(l).width));
      ctx.restore();
      const size = p.size || cfg.textSize;
      return { x: p.x, y: p.y, w, h: lines.length * size * 1.32 };
    }
    return { x: Math.min(p.x, p.x + p.w), y: Math.min(p.y, p.y + p.h), w: Math.abs(p.w), h: Math.abs(p.h) };
  };

  const segDist = (px, py, ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  };

  const hit = (p, x, y) => {
    const tol = 7 / state.view.scale + (p.width || 0) / 2;
    if (p.type === "pen") {
      for (let i = 1; i < p.points.length; i += 1) {
        const a = p.points[i - 1], b = p.points[i];
        if (segDist(x, y, a[0], a[1], b[0], b[1]) <= tol) return true;
      }
      return false;
    }
    if (p.type === "line" || p.type === "arrow") return segDist(x, y, p.x1, p.y1, p.x2, p.y2) <= tol;
    const b = bbox(p);
    const inside = x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol;
    if (!inside) return false;
    if (p.type === "rect") {
      // Outlines are hit on their edge so shapes drawn around other content stay click-through.
      return !(x > b.x + tol && x < b.x + b.w - tol && y > b.y + tol && y < b.y + b.h - tol);
    }
    if (p.type === "ellipse") {
      const rx = b.w / 2, ry = b.h / 2;
      if (rx < tol * 2 || ry < tol * 2) return true;
      const nx = (x - (b.x + rx)) / rx, ny = (y - (b.y + ry)) / ry;
      const d = Math.hypot(nx, ny);
      const band = tol / Math.min(rx, ry);
      return Math.abs(d - 1) <= band;
    }
    return true;
  };

  const hitTest = (x, y) => {
    for (let i = state.prims.length - 1; i >= 0; i -= 1) if (hit(state.prims[i], x, y)) return state.prims[i];
    return null;
  };

  const translate = (p, dx, dy) => {
    if (p.type === "pen") p.points = p.points.map(([x, y]) => [x + dx, y + dy]);
    else if (p.type === "line" || p.type === "arrow") { p.x1 += dx; p.y1 += dy; p.x2 += dx; p.y2 += dy; }
    else { p.x += dx; p.y += dy; }
  };

  /* ---------- painting ---------- */

  const roundRect = (c, x, y, w, h, radius) => {
    const r = Math.max(0, Math.min(radius, w / 2, h / 2));
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  };

  // Stand-in for an uploaded screenshot: a pricing page under review.
  const paintMockup = (c, p) => {
    const { x, y, w, h } = p;
    const bar = (fx, fy, fw, fh, fill, r = 3) => { c.fillStyle = fill; roundRect(c, x + fx * w, y + fy * h, fw * w, fh * h, r); c.fill(); };
    c.save();
    c.shadowColor = "rgba(0,0,0,0.18)";
    c.shadowBlur = 28;
    c.shadowOffsetY = 10;
    c.fillStyle = "#FFFFFF";
    roundRect(c, x, y, w, h, 10);
    c.fill();
    c.restore();
    c.strokeStyle = "rgba(15,18,28,0.14)";
    c.lineWidth = 1;
    roundRect(c, x, y, w, h, 10);
    c.stroke();
    bar(0.05, 0.055, 0.04, 0.056, "#1F2430", 99);
    bar(0.1, 0.068, 0.1, 0.03, "#1F2430");
    for (let i = 0; i < 4; i += 1) bar(0.46 + i * 0.09, 0.07, 0.065, 0.026, "#C5C9D3");
    bar(0.84, 0.052, 0.11, 0.06, "#1F2430", 6);
    bar(0.27, 0.2, 0.46, 0.05, "#1F2430");
    bar(0.34, 0.275, 0.32, 0.028, "#C5C9D3");
    for (let i = 0; i < 3; i += 1) {
      const fx = 0.08 + i * 0.29;
      const featured = i === 1;
      c.fillStyle = featured ? "#EEF1FF" : "#FFFFFF";
      c.strokeStyle = featured ? "#4059E8" : "rgba(15,18,28,0.16)";
      c.lineWidth = featured ? 1.5 : 1;
      roundRect(c, x + fx * w, y + 0.42 * h, 0.26 * w, 0.5 * h, 8);
      c.fill();
      c.stroke();
      bar(fx + 0.03, 0.47, 0.09, 0.028, "#8A90A0");
      bar(fx + 0.03, 0.53, 0.13, 0.06, "#1F2430");
      for (let j = 0; j < 3; j += 1) bar(fx + 0.03, 0.64 + j * 0.05, 0.16 - j * 0.02, 0.02, "#D5D8E0");
      bar(fx + 0.03, 0.82, 0.2, 0.06, featured ? "#4059E8" : "#E7E9EE", 6);
    }
  };

  const paintPrim = (c, p) => {
    c.lineCap = "round";
    c.lineJoin = "round";
    c.strokeStyle = p.color;
    c.fillStyle = p.color;
    c.lineWidth = p.width || 2.5;
    if (p.type === "pen") {
      const pts = p.points;
      if (pts.length === 0) return;
      c.beginPath();
      c.moveTo(pts[0][0], pts[0][1]);
      if (pts.length === 1) c.lineTo(pts[0][0] + 0.01, pts[0][1]);
      for (let i = 1; i < pts.length - 1; i += 1) {
        const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
        c.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
      }
      if (pts.length > 1) c.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      c.stroke();
    } else if (p.type === "line" || p.type === "arrow") {
      c.beginPath();
      c.moveTo(p.x1, p.y1);
      c.lineTo(p.x2, p.y2);
      c.stroke();
      if (p.type === "arrow") {
        const a = Math.atan2(p.y2 - p.y1, p.x2 - p.x1);
        const s = 9 + c.lineWidth * 1.6;
        c.beginPath();
        c.moveTo(p.x2 - s * Math.cos(a - 0.45), p.y2 - s * Math.sin(a - 0.45));
        c.lineTo(p.x2, p.y2);
        c.lineTo(p.x2 - s * Math.cos(a + 0.45), p.y2 - s * Math.sin(a + 0.45));
        c.stroke();
      }
    } else if (p.type === "rect") {
      const b = bbox(p);
      roundRect(c, b.x, b.y, b.w, b.h, Math.min(4, b.w / 2, b.h / 2));
      c.stroke();
    } else if (p.type === "ellipse") {
      const b = bbox(p);
      c.beginPath();
      c.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2);
      c.stroke();
    } else if (p.type === "text") {
      const size = p.size || cfg.textSize;
      c.font = fontFor(p);
      c.textBaseline = "top";
      p.text.split("\n").forEach((line, i) => c.fillText(line, p.x, p.y + i * size * 1.32 + size * 0.12));
    } else if (p.type === "image") {
      if (p.img) c.drawImage(p.img, p.x, p.y, p.w, p.h);
      else paintMockup(c, p);
    }
  };

  const paintGrid = (c, w, h) => {
    const { scale, ox, oy } = state.view;
    let step = 20;
    while (step * scale < 12) step *= 5;
    const major = step * 5;
    const startX = Math.floor(-ox / scale / step) * step;
    const startY = Math.floor(-oy / scale / step) * step;
    const endX = (w - ox) / scale;
    const endY = (h - oy) / scale;
    if (cfg.grid === "dots") {
      for (let x = startX; x <= endX; x += step) {
        for (let y = startY; y <= endY; y += step) {
          const isMajor = Math.round(x / major) * major === x && Math.round(y / major) * major === y;
          c.fillStyle = isMajor ? cfg.gridMajor : cfg.gridColor;
          const r = isMajor ? 1.6 : 1.1;
          c.beginPath();
          c.arc(Math.round(x * scale + ox), Math.round(y * scale + oy), r, 0, Math.PI * 2);
          c.fill();
        }
      }
      return;
    }
    c.lineWidth = 1;
    for (let x = startX; x <= endX; x += step) {
      c.strokeStyle = Math.round(x / major) * major === x ? cfg.gridMajor : cfg.gridColor;
      const sx = Math.round(x * scale + ox) + 0.5;
      c.beginPath();
      c.moveTo(sx, 0);
      c.lineTo(sx, h);
      c.stroke();
    }
    for (let y = startY; y <= endY; y += step) {
      c.strokeStyle = Math.round(y / major) * major === y ? cfg.gridMajor : cfg.gridColor;
      const sy = Math.round(y * scale + oy) + 0.5;
      c.beginPath();
      c.moveTo(0, sy);
      c.lineTo(w, sy);
      c.stroke();
    }
  };

  const paint = (c, w, h, opts = {}) => {
    const { scale, ox, oy } = state.view;
    c.clearRect(0, 0, w, h);
    if (opts.background) {
      c.fillStyle = cfg.canvasBg;
      c.fillRect(0, 0, w, h);
    }
    if (opts.grid ?? state.grid) paintGrid(c, w, h);
    c.save();
    c.translate(ox, oy);
    c.scale(scale, scale);
    for (const p of state.prims) paintPrim(c, p);
    if (draft) paintPrim(c, draft);
    c.restore();
    if (opts.chrome === false) return;
    const sel = state.prims.find((p) => p.id === state.selectedId);
    if (sel) {
      const b = bbox(sel);
      const pad = 6;
      const a = toScreen(b.x, b.y);
      const x = a.x - pad, y = a.y - pad, bw = b.w * scale + pad * 2, bh = b.h * scale + pad * 2;
      c.strokeStyle = cfg.selection;
      c.lineWidth = 1.5;
      c.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(bw), Math.round(bh));
      c.fillStyle = cfg.handleFill;
      for (const [hx, hy] of [[x, y], [x + bw, y], [x, y + bh], [x + bw, y + bh]]) {
        c.beginPath();
        c.rect(Math.round(hx) - 3.5, Math.round(hy) - 3.5, 8, 8);
        c.fill();
        c.stroke();
      }
    }
  };

  const resize = () => {
    const rect = host.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    W = rect.width;
    H = rect.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dirty = true;
  };

  /* ---------- shared history ---------- */

  const applyOp = (op, forward) => {
    if (op.kind === "add") {
      if (forward) state.prims.push(op.prim);
      else state.prims = state.prims.filter((p) => p.id !== op.prim.id);
    } else if (op.kind === "remove") {
      if (forward) state.prims = state.prims.filter((p) => p.id !== op.prim.id);
      else state.prims.splice(Math.min(op.index, state.prims.length), 0, op.prim);
    } else if (op.kind === "move") {
      const p = state.prims.find((item) => item.id === op.id);
      if (p) translate(p, forward ? op.dx : -op.dx, forward ? op.dy : -op.dy);
    }
    if (!state.prims.some((p) => p.id === state.selectedId)) state.selectedId = null;
  };

  const commit = (op, author = cfg.me) => {
    op.author = author;
    op.at = Date.now();
    state.history.length = state.ptr;
    state.history.push(op);
    state.ptr += 1;
    applyOp(op, true);
    changed();
  };

  const opNoun = (op) => NOUN[op.kind === "move" ? state.prims.find((p) => p.id === op.id)?.type ?? "pen" : op.prim.type] || "change";
  const opVerb = (op) => ({ add: op.prim?.type === "pen" ? "drew" : "added", remove: "erased", move: "moved" })[op.kind];
  const describe = (op) => {
    const noun = opNoun(op);
    const article = /^[aeiou]/.test(noun) ? "an" : "a";
    return { who: op.author.name, color: op.author.color, verb: opVerb(op), noun, text: `${opVerb(op)} ${article} ${noun}`, mine: op.author === cfg.me, at: op.at };
  };
  const whose = (op) => (op.author === cfg.me ? "your" : `${op.author.name}'s`);

  const undo = () => {
    if (state.ptr === 0) return;
    state.ptr -= 1;
    applyOp(state.history[state.ptr], false);
    changed();
  };
  const redo = () => {
    if (state.ptr >= state.history.length) return;
    applyOp(state.history[state.ptr], true);
    state.ptr += 1;
    changed();
  };
  const jumpTo = (index) => {
    const target = Math.max(0, Math.min(state.history.length, index));
    while (state.ptr > target) { state.ptr -= 1; applyOp(state.history[state.ptr], false); }
    while (state.ptr < target) { applyOp(state.history[state.ptr], true); state.ptr += 1; }
    changed();
  };

  /* ---------- view ---------- */

  const zoomAt = (scale, sx, sy) => {
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
    const w = toWorld(sx, sy);
    state.view = { scale: next, ox: sx - w.x * next, oy: sy - w.y * next };
    viewTouched = true;
    changed();
  };
  const zoomBy = (factor) => zoomAt(state.view.scale * factor, W / 2, H / 2);
  const fit = () => {
    viewTouched = false;
    if (state.prims.length === 0) { state.view = { scale: 1, ox: W / 2, oy: H / 2 }; changed(); return; }
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const p of state.prims) {
      const b = bbox(p);
      x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y); x2 = Math.max(x2, b.x + b.w); y2 = Math.max(y2, b.y + b.h);
    }
    const pad = W < 720 ? cfg.fitPaddingCompact : cfg.fitPadding;
    const availW = Math.max(120, W - pad.left - pad.right);
    const availH = Math.max(120, H - pad.top - pad.bottom);
    const scale = Math.min(cfg.maxFitScale, Math.max(MIN_SCALE, Math.min(availW / (x2 - x1), availH / (y2 - y1))));
    state.view = {
      scale,
      ox: pad.left + availW / 2 - ((x1 + x2) / 2) * scale,
      oy: pad.top + availH / 2 - ((y1 + y2) / 2) * scale,
    };
    changed();
  };
  const resetZoom = () => zoomAt(1, W / 2, H / 2);

  /* ---------- binding to chrome ---------- */

  const setText = (name, value) => {
    for (const el of document.querySelectorAll(`[data-bind="${name}"]`)) if (el.textContent !== value) el.textContent = value;
  };
  const press = (selector, test) => {
    for (const el of document.querySelectorAll(selector)) el.setAttribute("aria-pressed", String(test(el)));
  };

  const changed = () => {
    dirty = true;
    const tool = toolById[state.tool];
    const root = document.documentElement;
    root.style.setProperty("--sb-color", state.color);
    root.style.setProperty("--sb-width", `${state.width}px`);
    document.body.dataset.activeTool = state.tool;
    document.body.dataset.hasSelection = String(Boolean(state.selectedId));
    canvas.dataset.cursor = state.tool;
    press("[data-tool]", (el) => el.dataset.tool === state.tool);
    press("[data-color]", (el) => el.dataset.color.toLowerCase() === state.color.toLowerCase());
    press("[data-width]", (el) => Number(el.dataset.width) === state.width);
    press('[data-action="toggle-3d"]', () => state.auto3d);
    press('[data-action="toggle-grid"]', () => state.grid);
    for (const el of document.querySelectorAll('[data-action="undo"]')) el.disabled = state.ptr === 0;
    for (const el of document.querySelectorAll('[data-action="redo"]')) el.disabled = state.ptr >= state.history.length;
    for (const el of document.querySelectorAll('[data-action="delete"]')) el.disabled = !state.selectedId;
    for (const el of document.querySelectorAll("input[data-color-input]")) if (/^#[0-9a-f]{6}$/i.test(state.color)) el.value = state.color;
    for (const el of document.querySelectorAll("input[data-width-input]")) el.value = String(state.width);
    setText("tool", tool.label);
    setText("key", tool.key);
    setText("hint", tool.hint);
    setText("zoom", `${Math.round(state.view.scale * 100)}%`);
    setText("peers", String(state.users.length));
    setText("objects", String(state.prims.length));
    setText("color", state.color.toUpperCase());
    setText("width", `${state.width}px`);
    setText("me", cfg.me.name);
    setText("history", `${state.ptr}/${state.history.length}`);
    const last = state.history[state.ptr - 1];
    const next = state.history[state.ptr];
    setText("undo-label", last ? `Undo ${whose(last)} ${opNoun(last)}` : "Nothing to undo");
    setText("redo-label", next ? `Redo ${whose(next)} ${opNoun(next)}` : "Nothing to redo");
    document.dispatchEvent(new CustomEvent("sb:change", { detail: state }));
  };

  const toast = (message) => {
    const layer = document.querySelector("[data-sb-toasts]") || document.body;
    const el = document.createElement("div");
    el.className = "sb-toast";
    el.setAttribute("role", "status");
    el.textContent = message;
    layer.appendChild(el);
    window.setTimeout(() => { el.dataset.leaving = "true"; window.setTimeout(() => el.remove(), 260); }, 2400);
  };

  const setTool = (id) => { if (toolById[id]) { state.tool = id; if (id !== "select") state.selectedId = null; changed(); } };
  const setColor = (color) => { state.color = color; changed(); };
  const setWidth = (width) => { state.width = Math.max(1, Math.min(16, Number(width) || 2.5)); changed(); };

  const exportPNG = (withGrid) => {
    const dpr = window.devicePixelRatio || 1;
    const off = document.createElement("canvas");
    off.width = canvas.width;
    off.height = canvas.height;
    const c = off.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint(c, W, H, { background: true, grid: Boolean(withGrid), chrome: false });
    const link = document.createElement("a");
    link.download = "studio-board.png";
    link.href = off.toDataURL("image/png");
    link.click();
    toast(withGrid ? "Exported PNG with grid" : "Exported PNG");
  };

  const share = async () => {
    try { await navigator.clipboard.writeText(window.location.href); } catch { /* clipboard is unavailable on file:// in some browsers */ }
    toast("Board link copied");
  };

  const addImage = (file, at) => {
    if (!file || !file.type.startsWith("image/")) return;
    const img = new Image();
    img.onload = () => {
      const max = 420;
      const k = Math.min(1, max / img.width);
      const center = at || toWorld(W / 2, H / 2);
      const w = img.width * k, h = img.height * k;
      commit({ kind: "add", prim: { id: uid(), type: "image", x: center.x - w / 2, y: center.y - h / 2, w, h, img } });
      toast("Image added");
    };
    img.src = URL.createObjectURL(file);
  };
  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.hidden = true;
  fileInput.addEventListener("change", () => { addImage(fileInput.files[0]); fileInput.value = ""; });
  document.body.appendChild(fileInput);

  const removeSelected = () => {
    const index = state.prims.findIndex((p) => p.id === state.selectedId);
    if (index < 0) return;
    commit({ kind: "remove", prim: state.prims[index], index });
  };

  const actions = {
    undo, redo,
    "zoom-in": () => zoomBy(1.2),
    "zoom-out": () => zoomBy(1 / 1.2),
    "zoom-reset": resetZoom,
    "zoom-fit": fit,
    export: () => exportPNG(false),
    "export-grid": () => exportPNG(true),
    share,
    upload: () => fileInput.click(),
    delete: removeSelected,
    "toggle-3d": () => { state.auto3d = !state.auto3d; changed(); toast(state.auto3d ? "Auto 3D on" : "Auto 3D off"); },
    "toggle-grid": () => { state.grid = !state.grid; changed(); },
  };

  document.addEventListener("click", (event) => {
    const el = event.target.closest("[data-tool],[data-color],[data-width],[data-action]");
    if (!el || el.disabled) return;
    if (el.dataset.tool) setTool(el.dataset.tool);
    else if (el.dataset.color) setColor(el.dataset.color);
    else if (el.dataset.width) setWidth(el.dataset.width);
    else if (actions[el.dataset.action]) actions[el.dataset.action]();
  });
  document.addEventListener("input", (event) => {
    const el = event.target;
    if (el.matches("input[data-color-input]")) setColor(el.value);
    else if (el.matches("input[data-width-input]")) setWidth(el.value);
    else if (el.matches("input[data-name-input]")) { cfg.me.name = el.value.trim() || "You"; changed(); }
  });

  /* ---------- pointer input ---------- */

  let drag = null;
  let spaceHeld = false;
  let textInput = null;

  const local = (event) => {
    const rect = canvas.getBoundingClientRect();
    return { sx: event.clientX - rect.left, sy: event.clientY - rect.top };
  };

  const commitText = () => {
    if (!textInput) return;
    const { el, x, y } = textInput;
    textInput = null;
    const text = el.value.trim();
    el.remove();
    if (text) commit({ kind: "add", prim: { id: uid(), type: "text", x, y, text, color: state.color } });
  };

  const openText = (sx, sy) => {
    commitText();
    const w = toWorld(sx, sy);
    const el = document.createElement("input");
    el.className = "sb-text-input";
    el.setAttribute("aria-label", "Text");
    el.style.left = `${sx}px`;
    el.style.top = `${sy}px`;
    el.style.color = state.color;
    el.style.font = `500 ${cfg.textSize * state.view.scale}px ${cfg.textFont}`;
    host.appendChild(el);
    textInput = { el, x: w.x, y: w.y };
    el.addEventListener("keydown", (event) => {
      if (event.key === "Enter") commitText();
      if (event.key === "Escape") { el.value = ""; commitText(); }
      event.stopPropagation();
    });
    el.addEventListener("blur", commitText);
    window.requestAnimationFrame(() => el.focus());
  };

  const eraseAt = (x, y) => {
    const target = hitTest(x, y);
    if (target) commit({ kind: "remove", prim: target, index: state.prims.indexOf(target) });
  };

  canvas.addEventListener("pointerdown", (event) => {
    const { sx, sy } = local(event);
    const w = toWorld(sx, sy);
    canvas.setPointerCapture(event.pointerId);
    if (spaceHeld || event.button === 1) { drag = { mode: "pan", sx, sy, view: { ...state.view } }; return; }
    if (event.button !== 0) return;
    const tool = state.tool;
    if (tool === "select") {
      const target = hitTest(w.x, w.y);
      state.selectedId = target ? target.id : null;
      drag = target ? { mode: "move", id: target.id, lastX: w.x, lastY: w.y, dx: 0, dy: 0 } : { mode: "pan", sx, sy, view: { ...state.view } };
      changed();
    } else if (tool === "eraser") {
      drag = { mode: "erase" };
      eraseAt(w.x, w.y);
    } else if (tool === "text") {
      event.preventDefault();
      openText(sx, sy);
    } else if (tool === "pen") {
      draft = { type: "pen", points: [[w.x, w.y]], color: state.color, width: state.width };
      drag = { mode: "draw" };
    } else {
      draft = tool === "line" || tool === "arrow"
        ? { type: tool, x1: w.x, y1: w.y, x2: w.x, y2: w.y, color: state.color, width: state.width }
        : { type: tool, x: w.x, y: w.y, w: 0, h: 0, color: state.color, width: state.width };
      drag = { mode: "draw" };
    }
    document.body.dataset.drawing = String(Boolean(drag) && drag.mode !== "pan");
    dirty = true;
  });

  canvas.addEventListener("pointermove", (event) => {
    const { sx, sy } = local(event);
    const w = toWorld(sx, sy);
    setText("x", String(Math.round(w.x)));
    setText("y", String(Math.round(w.y)));
    document.dispatchEvent(new CustomEvent("sb:pointer", { detail: { sx, sy, x: w.x, y: w.y } }));
    if (!drag) return;
    if (drag.mode === "pan") {
      viewTouched = true;
      state.view = { ...drag.view, ox: drag.view.ox + sx - drag.sx, oy: drag.view.oy + sy - drag.sy };
    } else if (drag.mode === "move") {
      const p = state.prims.find((item) => item.id === drag.id);
      if (p) {
        translate(p, w.x - drag.lastX, w.y - drag.lastY);
        drag.dx += w.x - drag.lastX;
        drag.dy += w.y - drag.lastY;
        drag.lastX = w.x;
        drag.lastY = w.y;
      }
    } else if (drag.mode === "erase") {
      eraseAt(w.x, w.y);
    } else if (draft) {
      if (draft.type === "pen") draft.points.push([w.x, w.y]);
      else if (draft.type === "line" || draft.type === "arrow") { draft.x2 = w.x; draft.y2 = w.y; }
      else { draft.w = w.x - draft.x; draft.h = w.y - draft.y; }
    }
    dirty = true;
  });

  const endDrag = () => {
    document.body.dataset.drawing = "false";
    if (!drag) return;
    const finished = drag;
    drag = null;
    if (finished.mode === "move" && (finished.dx || finished.dy)) {
      // The shape already sits at its new position, so record the move without re-applying it.
      const p = state.prims.find((item) => item.id === finished.id);
      translate(p, -finished.dx, -finished.dy);
      commit({ kind: "move", id: finished.id, dx: finished.dx, dy: finished.dy });
    } else if (finished.mode === "draw" && draft) {
      const made = draft;
      draft = null;
      const b = bbox(made);
      const tiny = made.type !== "pen" && Math.hypot(b.w, b.h) * state.view.scale < 4;
      if (!tiny) commit({ kind: "add", prim: { ...made, id: uid() } });
    }
    dirty = true;
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    const { sx, sy } = local(event);
    if (event.ctrlKey || event.metaKey) zoomAt(state.view.scale * Math.exp(-event.deltaY * 0.0022), sx, sy);
    else { viewTouched = true; state.view = { ...state.view, ox: state.view.ox - event.deltaX, oy: state.view.oy - event.deltaY }; changed(); }
  }, { passive: false });

  host.addEventListener("dragover", (event) => event.preventDefault());
  host.addEventListener("drop", (event) => {
    event.preventDefault();
    const file = Array.from(event.dataTransfer.files).find((item) => item.type.startsWith("image/"));
    const { sx, sy } = local(event);
    addImage(file, toWorld(sx, sy));
  });

  /* ---------- keyboard ---------- */

  const typing = (target) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
  const keyTool = Object.fromEntries(TOOLS.map((t) => [t.key.toLowerCase(), t.id]));
  const WIDTH_STEPS = [1.5, 2.5, 4, 7, 11];

  window.addEventListener("keydown", (event) => {
    if (typing(event.target)) return;
    const key = event.key.toLowerCase();
    const mod = event.metaKey || event.ctrlKey;
    if (key === " ") {
      // Space still activates a control reached by keyboard; otherwise it is hold-to-pan.
      if (event.target instanceof Element && event.target.matches("button, summary, a, [role='button'], [tabindex]") && event.target.matches(":focus-visible")) return;
      spaceHeld = true;
      canvas.dataset.cursor = "pan";
      event.preventDefault();
      return;
    }
    if (mod && key === "z") { if (event.shiftKey) redo(); else undo(); event.preventDefault(); return; }
    if (mod && key === "s") { exportPNG(false); event.preventDefault(); return; }
    if (mod || event.altKey) return;
    if (keyTool[key]) setTool(keyTool[key]);
    else if (/^[1-8]$/.test(key) && cfg.palette[Number(key) - 1]) setColor(cfg.palette[Number(key) - 1]);
    else if (key === "=" || key === "+") zoomBy(1.2);
    else if (key === "-") zoomBy(1 / 1.2);
    else if (key === "0") resetZoom();
    else if (key === "f") fit();
    else if (key === "[" || key === "]") {
      const i = WIDTH_STEPS.findIndex((s) => s >= state.width);
      const at = i < 0 ? WIDTH_STEPS.length - 1 : i;
      setWidth(WIDTH_STEPS[Math.max(0, Math.min(WIDTH_STEPS.length - 1, at + (key === "]" ? 1 : -1)))]);
    } else if (key === "delete" || key === "backspace") removeSelected();
    else if (key === "escape") { state.selectedId = null; changed(); }
  });
  window.addEventListener("keyup", (event) => {
    if (event.key === " ") { spaceHeld = false; canvas.dataset.cursor = state.tool; }
  });

  /* ---------- seed scene: a pricing page under review ---------- */

  const seed = () => {
    const [ink, red, blue, green] = cfg.palette;
    const [maya, ravi, jun] = cfg.peers;
    const img = { x: -330, y: -170, w: 420, h: 300 };
    const wave = [];
    for (let i = 0; i <= 44; i += 1) {
      const t = i / 44;
      wave.push([img.x + (0.27 + t * 0.46) * img.w, img.y + 0.335 * img.h + Math.sin(t * Math.PI * 7) * 3.2 + t * 2]);
    }
    const tick = [[-292, 108], [-287, 113], [-281, 120], [-272, 108], [-262, 94], [-254, 84]];
    const add = (prim, author, minutesAgo) => {
      const op = { kind: "add", prim: { id: uid(), width: 2.5, ...prim }, author, at: Date.now() - minutesAgo * 60000 };
      state.history.push(op);
      state.ptr += 1;
      applyOp(op, true);
    };
    add({ type: "image", ...img }, cfg.me, 14);
    add({ type: "text", x: -330, y: 146, text: "Pricing v3 - review Thursday", color: ink, size: 15 }, cfg.me, 13);
    add({ type: "rect", x: img.x + 0.025 * img.w, y: img.y + 0.03 * img.h, w: 0.95 * img.w, h: 0.11 * img.h, color: blue }, ravi, 11);
    add({ type: "text", x: 112, y: -172, text: "Nav feels heavy", color: blue }, ravi, 11);
    add({ type: "pen", points: wave, color: green, width: 2.5 }, jun, 8);
    add({ type: "ellipse", x: img.x + 0.335 * img.w, y: img.y + 0.385 * img.h, w: 0.33 * img.w, h: 0.58 * img.h, color: red, width: 3 }, maya, 6);
    add({ type: "arrow", x1: 194, y1: 2, x2: -42, y2: 44, color: red, width: 2.5 }, maya, 5);
    add({ type: "text", x: 148, y: -52, text: "Make Team the\ndefault plan?", color: red }, maya, 5);
    add({ type: "pen", points: tick, color: green, width: 4 }, jun, 2);
  };

  /* ---------- simulated collaborators ---------- */

  const peers = cfg.peers.map((peer, i) => {
    const routes = [
      [[150, 6], [20, 60], [200, -30], [-60, 96]],
      [[96, -150], [-180, -150], [140, -120], [60, -90]],
      [[-250, 96], [-190, -70], [-80, -66], [-300, 150]],
    ];
    const route = routes[i % routes.length];
    let el = null;
    if (cursorLayer) {
      el = document.createElement("div");
      el.className = "sb-cursor";
      el.style.setProperty("--c", peer.color);
      el.innerHTML = `<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path d="M2 2l5.6 13.6 2.1-5.7 5.7-2.1z"/></svg><span>${peer.name}</span>`;
      cursorLayer.appendChild(el);
    }
    return { peer, route, el, x: route[0][0], y: route[0][1], target: 0, wait: 0.6 + i * 0.9 };
  });

  let lastTime = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    for (const p of peers) {
      if (!reduceMotion) {
        const [tx, ty] = p.route[p.target];
        const k = 1 - Math.exp(-dt * 2.6);
        p.x += (tx - p.x) * k;
        p.y += (ty - p.y) * k;
        if (Math.hypot(tx - p.x, ty - p.y) < 3) {
          p.wait -= dt;
          if (p.wait <= 0) { p.target = (p.target + 1) % p.route.length; p.wait = 1.2 + ((p.target * 37 + p.route.length * 11) % 17) / 10; }
        }
      }
      if (p.el) {
        const s = toScreen(p.x, p.y);
        p.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px)`;
      }
    }
    if (dirty) { dirty = false; paint(ctx, W, H); }
    window.requestAnimationFrame(frame);
  };

  /* ---------- boot ---------- */

  const baseStyle = document.createElement("style");
  baseStyle.textContent = `
    [data-sb-canvas]{display:block;touch-action:none;cursor:crosshair}
    [data-sb-canvas][data-cursor="select"]{cursor:default}
    [data-sb-canvas][data-cursor="text"]{cursor:text}
    [data-sb-canvas][data-cursor="eraser"]{cursor:cell}
    [data-sb-canvas][data-cursor="pan"]{cursor:grab}
    [data-sb-cursors]{position:absolute;inset:0;overflow:hidden;pointer-events:none}
    .sb-cursor{position:absolute;left:0;top:0;will-change:transform}
    .sb-cursor svg{display:block;fill:var(--c);stroke:#fff;stroke-width:1.2;stroke-linejoin:round}
    .sb-cursor span{position:absolute;left:15px;top:15px;white-space:nowrap}
    .sb-text-input{position:absolute;z-index:6;min-width:140px;margin:-2px 0 0 -2px;padding:0 2px;border:0;background:transparent;outline:1.5px dashed ${cfg.selection};outline-offset:3px}
  `;
  document.head.prepend(baseStyle);

  seed();
  resize();
  fit();
  new ResizeObserver(() => { resize(); if (!viewTouched) fit(); }).observe(host);
  // Canvas text is measured before web fonts arrive, so refit once they have.
  if (document.fonts?.ready) document.fonts.ready.then(() => { if (!viewTouched) fit(); else dirty = true; });
  window.requestAnimationFrame(frame);

  window.SB = {
    state, config: cfg, TOOLS,
    setTool, setColor, setWidth, undo, redo, jumpTo, zoomBy, zoomAt, fit, resetZoom,
    exportPNG, share, toast, describe, upload: actions.upload,
    run: (name) => actions[name]?.(),
    on: (fn) => { document.addEventListener("sb:change", () => fn(state)); fn(state); },
  };
  changed();
})();
