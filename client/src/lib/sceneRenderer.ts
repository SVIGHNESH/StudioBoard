import type { Primitive } from "shared/primitives";
import { useBoardStore } from "../stores/boardStore";
import { useViewStore, type Transform } from "../stores/viewStore";
import { getBounds, intersects, type Bounds } from "./geometry";
import { onImageReady, renderPrimitive } from "./render";

// Device-pixel view. Offsets are whole pixels so a pan can shift the pixels
// that are already painted instead of repainting the board.
type View = { scale: number; tx: number; ty: number };

/** What the scene canvas shows. `crisp` is false while it holds a scaled zoom preview. */
type Drawn = { primitives: Primitive[]; view: View; hiddenId: string | null; crisp: boolean };

type Split = { id: string; index: number; below: HTMLCanvasElement | null; above: HTMLCanvasElement | null };

type Change = "none" | "full" | { append: number } | { one: number };

const CACHE_IDLE_MS = 4000;
// Above this many stroke points on screen, a zoom scales the last frame and sharpens once it settles.
const HEAVY_SCENE_POINTS = 8000;
const ZOOM_SETTLE_MS = 120;
// How far a preview may be scaled before it is repainted sharp.
const MAX_PREVIEW_ZOOM = 2;

const diff = (before: Primitive[], after: Primitive[]): Change => {
  if (before === after) return "none";
  const count = before.length;
  if (after.length < count) return "full";
  let i = 0;
  while (i < count && before[i] === after[i]) i += 1;
  if (i === count) return after.length === count ? "none" : { append: count };
  if (after.length !== count || before[i].id !== after[i].id) return "full";
  for (let j = i + 1; j < count; j += 1) {
    if (before[j] !== after[j]) return "full";
  }
  return { one: i };
};

/**
 * Paints the board outside React, at most once per animation frame.
 *
 * Two stacked canvases: `scene` holds committed primitives and `live` holds
 * strokes that are still being drawn, so drawing costs the same on an empty
 * board and a crowded one. The scene is repainted incrementally whenever the
 * change allows it: new primitives are painted on top, a single moving
 * primitive is composited between two cached layers, and a pan shifts the
 * existing pixels and paints only the newly exposed strips. Zooming a dense
 * board scales the last frame and repaints it sharp when the zoom settles.
 */
export class SceneRenderer {
  private readonly scene: HTMLCanvasElement;
  private readonly live: HTMLCanvasElement;
  private readonly sceneCtx: CanvasRenderingContext2D;
  private readonly liveCtx: CanvasRenderingContext2D;
  private readonly cleanups: (() => void)[] = [];
  private dpr = 1;
  private frame = 0;
  private sceneDirty = true;
  private liveDirty = true;
  private liveHasContent = false;
  private draft: Primitive | null = null;
  private hiddenId: string | null = null;
  private drawn: Drawn | null = null;
  private split: Split | null = null;
  private belowCache: HTMLCanvasElement | null = null;
  private aboveCache: HTMLCanvasElement | null = null;
  private cacheTimer = 0;
  private snapshot: HTMLCanvasElement | null = null;
  private snapshotView: View | null = null;
  private settleTimer = 0;

  constructor(scene: HTMLCanvasElement, live: HTMLCanvasElement) {
    this.scene = scene;
    this.live = live;
    this.sceneCtx = scene.getContext("2d")!;
    this.liveCtx = live.getContext("2d")!;

    this.cleanups.push(
      useBoardStore.subscribe((state, previous) => {
        if (state.primitives !== previous.primitives) this.sceneDirty = true;
        if (state.remoteDrafts !== previous.remoteDrafts) this.liveDirty = true;
        this.schedule();
      }),
      useViewStore.subscribe(() => {
        this.sceneDirty = true;
        this.liveDirty = true;
        this.schedule();
      }),
      onImageReady(() => this.repaint())
    );

    // Text painted before the web font arrives uses fallback metrics.
    const fonts = document.fonts;
    const onFonts = () => this.repaint();
    fonts.addEventListener("loadingdone", onFonts);
    this.cleanups.push(() => fonts.removeEventListener("loadingdone", onFonts));
  }

  dispose() {
    if (this.frame) cancelAnimationFrame(this.frame);
    window.clearTimeout(this.cacheTimer);
    window.clearTimeout(this.settleTimer);
    this.frame = 0;
    this.cleanups.forEach((cleanup) => cleanup());
    this.cleanups.length = 0;
    this.releaseCaches();
  }

  /** Matches the backing stores to the element size and paints before the browser does. */
  resize(cssWidth: number, cssHeight: number) {
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));
    if (width === this.scene.width && height === this.scene.height && dpr === this.dpr) return;
    this.dpr = dpr;
    for (const canvas of [this.scene, this.live]) {
      canvas.width = width;
      canvas.height = height;
    }
    this.liveHasContent = false;
    this.repaint();
    this.flush();
  }

  /** The primitive being drawn locally. It may be mutated in place; call again after each change. */
  setDraft(draft: Primitive | null) {
    this.draft = draft;
    this.liveDirty = true;
    this.schedule();
  }

  /** Hides one primitive from the canvas, for text that is open in the editor. */
  setHiddenId(id: string | null) {
    if (id === this.hiddenId) return;
    this.hiddenId = id;
    this.sceneDirty = true;
    this.schedule();
  }

  flush() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.paint();
  }

  private repaint() {
    this.drawn = null;
    this.sceneDirty = true;
    this.liveDirty = true;
    this.schedule();
  }

  private schedule() {
    if (!this.frame) this.frame = requestAnimationFrame(this.paint);
  }

  private paint = () => {
    this.frame = 0;
    const { primitives, remoteDrafts } = useBoardStore.getState();
    const view = this.viewFor(useViewStore.getState().transform);
    if (this.sceneDirty) {
      this.sceneDirty = false;
      this.paintScene(primitives, view);
    }
    if (this.liveDirty) {
      this.liveDirty = false;
      this.paintLive(Object.values(remoteDrafts), view);
    }
  };

  private viewFor(transform: Transform): View {
    return {
      scale: transform.scale * this.dpr,
      tx: Math.round(transform.offsetX * this.dpr),
      ty: Math.round(transform.offsetY * this.dpr),
    };
  }

  private worldRect(view: View, x = 0, y = 0, width = this.scene.width, height = this.scene.height): Bounds {
    return {
      minX: (x - view.tx) / view.scale,
      minY: (y - view.ty) / view.scale,
      maxX: (x + width - view.tx) / view.scale,
      maxY: (y + height - view.ty) / view.scale,
    };
  }

  private paintRange(
    ctx: CanvasRenderingContext2D,
    primitives: Primitive[],
    from: number,
    to: number,
    view: View,
    visible: Bounds
  ) {
    ctx.setTransform(view.scale, 0, 0, view.scale, view.tx, view.ty);
    for (let i = from; i < to; i += 1) {
      const primitive = primitives[i];
      if (primitive.type === "shape3d" || primitive.id === this.hiddenId) continue;
      if (intersects(getBounds(primitive), visible)) renderPrimitive(ctx, primitive);
    }
  }

  private clear(ctx: CanvasRenderingContext2D) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }

  private paintScene(primitives: Primitive[], view: View) {
    const previous = this.drawn;
    const next: Drawn = { primitives, view, hiddenId: this.hiddenId, crisp: true };

    if (previous && previous.hiddenId === next.hiddenId) {
      if (previous.view.scale !== view.scale) {
        if (previous.primitives === primitives && this.paintZoomPreview(primitives, view, previous)) {
          this.drawn = { ...next, crisp: false };
          return;
        }
      } else if (previous.crisp) {
        const dx = view.tx - previous.view.tx;
        const dy = view.ty - previous.view.ty;
        if (dx === 0 && dy === 0) {
          const change = diff(previous.primitives, primitives);
          if (change !== "full") {
            this.drawn = next;
            if (change === "none") return;
            if ("append" in change) {
              this.split = null;
              this.paintRange(this.sceneCtx, primitives, change.append, primitives.length, view, this.worldRect(view));
            } else if (primitives[change.one].type !== "shape3d" || previous.primitives[change.one].type !== "shape3d") {
              this.paintAround(primitives, change.one, view);
            }
            return;
          }
        } else if (
          previous.primitives === primitives &&
          Math.abs(dx) < this.scene.width &&
          Math.abs(dy) < this.scene.height
        ) {
          this.drawn = next;
          this.split = null;
          this.scroll(primitives, view, dx, dy);
          return;
        }
      }
    }

    this.drawn = next;
    this.split = null;
    this.endPreview();
    this.clear(this.sceneCtx);
    this.paintRange(this.sceneCtx, primitives, 0, primitives.length, view, this.worldRect(view));
  }

  private isHeavy(primitives: Primitive[], visible: Bounds) {
    let points = 0;
    for (const primitive of primitives) {
      if (!intersects(getBounds(primitive), visible)) continue;
      points += primitive.type === "pen" || primitive.type === "eraser" ? primitive.points.length : 8;
      if (points > HEAVY_SCENE_POINTS) return true;
    }
    return false;
  }

  /**
   * Zooms a dense board by scaling the last sharp frame, which costs the same
   * however much is on it, and paints for real only the margins a zoom-out
   * exposes. Returns false when the board is light enough to repaint outright.
   */
  private paintZoomPreview(primitives: Primitive[], view: View, previous: Drawn) {
    if (!this.isHeavy(primitives, this.worldRect(view))) return false;
    const { width, height } = this.scene;
    if (previous.crisp || !this.snapshot || !this.snapshotView) {
      const snapshot = (this.snapshot ??= document.createElement("canvas"));
      if (snapshot.width !== width || snapshot.height !== height) {
        snapshot.width = width;
        snapshot.height = height;
      }
      const snapshotCtx = snapshot.getContext("2d")!;
      snapshotCtx.globalCompositeOperation = "copy";
      snapshotCtx.drawImage(this.scene, 0, 0);
      this.snapshotView = previous.view;
    }
    const from = this.snapshotView;
    const zoom = view.scale / from.scale;
    if (zoom > MAX_PREVIEW_ZOOM || zoom < 1 / MAX_PREVIEW_ZOOM) return false;

    // Where the snapshot's corners land in the new view, on whole pixels so the margins meet it exactly.
    const left = Math.round(view.tx - from.tx * zoom);
    const top = Math.round(view.ty - from.ty * zoom);
    const right = Math.round(view.tx - from.tx * zoom + width * zoom);
    const bottom = Math.round(view.ty - from.ty * zoom + height * zoom);

    const ctx = this.sceneCtx;
    this.split = null;
    this.clear(ctx);
    ctx.drawImage(this.snapshot, left, top, right - left, bottom - top);

    const innerTop = Math.max(0, top);
    const innerBottom = Math.min(height, bottom);
    const margins: [number, number, number, number][] = [];
    if (top > 0) margins.push([0, 0, width, top]);
    if (bottom < height) margins.push([0, bottom, width, height - bottom]);
    if (left > 0) margins.push([0, innerTop, left, innerBottom - innerTop]);
    if (right < width) margins.push([right, innerTop, width - right, innerBottom - innerTop]);
    this.paintStrips(primitives, view, margins);

    window.clearTimeout(this.settleTimer);
    this.settleTimer = window.setTimeout(() => {
      this.sceneDirty = true;
      this.drawn = null;
      this.schedule();
    }, ZOOM_SETTLE_MS);
    return true;
  }

  private endPreview() {
    window.clearTimeout(this.settleTimer);
    this.snapshotView = null;
    if (this.snapshot) this.snapshot.width = this.snapshot.height = 0;
  }

  /** Paints the board inside each rectangle (in canvas pixels) and nowhere else. */
  private paintStrips(primitives: Primitive[], view: View, strips: [number, number, number, number][]) {
    const ctx = this.sceneCtx;
    for (const [x, y, w, h] of strips) {
      if (w <= 0 || h <= 0) continue;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      this.paintRange(ctx, primitives, 0, primitives.length, view, this.worldRect(view, x, y, w, h));
      ctx.restore();
    }
  }

  /** Repaints after a change to one primitive, reusing cached layers for everything below and above it. */
  private paintAround(primitives: Primitive[], index: number, view: View) {
    const hot = primitives[index];
    const visible = this.worldRect(view);
    let split = this.split;
    if (!split || split.id !== hot.id || split.index !== index) {
      split = this.split = {
        id: hot.id,
        index,
        below: index > 0 ? this.fillCache("below", primitives, 0, index, view, visible) : null,
        above:
          index < primitives.length - 1
            ? this.fillCache("above", primitives, index + 1, primitives.length, view, visible)
            : null,
      };
    }
    window.clearTimeout(this.cacheTimer);
    this.cacheTimer = window.setTimeout(() => this.releaseCaches(), CACHE_IDLE_MS);

    const ctx = this.sceneCtx;
    this.clear(ctx);
    if (split.below) ctx.drawImage(split.below, 0, 0);
    this.paintRange(ctx, primitives, index, index + 1, view, visible);
    if (split.above) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(split.above, 0, 0);
    }
  }

  private fillCache(
    which: "below" | "above",
    primitives: Primitive[],
    from: number,
    to: number,
    view: View,
    visible: Bounds
  ) {
    const key = which === "below" ? "belowCache" : "aboveCache";
    const canvas = (this[key] ??= document.createElement("canvas"));
    if (canvas.width !== this.scene.width || canvas.height !== this.scene.height) {
      canvas.width = this.scene.width;
      canvas.height = this.scene.height;
    }
    const ctx = canvas.getContext("2d")!;
    this.clear(ctx);
    this.paintRange(ctx, primitives, from, to, view, visible);
    return canvas;
  }

  private releaseCaches() {
    this.split = null;
    for (const canvas of [this.belowCache, this.aboveCache]) {
      if (canvas) canvas.width = canvas.height = 0;
    }
  }

  /** Shifts the painted pixels by a pan, then paints only the strips the pan exposed. */
  private scroll(primitives: Primitive[], view: View, dx: number, dy: number) {
    const ctx = this.sceneCtx;
    const { width, height } = this.scene;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "copy";
    ctx.drawImage(this.scene, dx, dy);
    ctx.globalCompositeOperation = "source-over";

    const strips: [number, number, number, number][] = [];
    if (dx > 0) strips.push([0, 0, dx, height]);
    else if (dx < 0) strips.push([width + dx, 0, -dx, height]);
    // The horizontal strip leaves out the corner the vertical one already covers.
    const left = dx > 0 ? dx : 0;
    const span = width - Math.abs(dx);
    if (dy > 0) strips.push([left, 0, span, dy]);
    else if (dy < 0) strips.push([left, height + dy, span, -dy]);

    this.paintStrips(primitives, view, strips);
  }

  private paintLive(remoteDrafts: { primitive: Primitive }[], view: View) {
    const ctx = this.liveCtx;
    if (this.liveHasContent) this.clear(ctx);
    const local = this.draft && this.draft.type !== "text" ? this.draft : null;
    this.liveHasContent = remoteDrafts.length > 0 || local !== null;
    if (!this.liveHasContent) return;
    ctx.setTransform(view.scale, 0, 0, view.scale, view.tx, view.ty);
    for (const { primitive } of remoteDrafts) renderPrimitive(ctx, primitive, false);
    if (local) renderPrimitive(ctx, local, false);
  }
}
