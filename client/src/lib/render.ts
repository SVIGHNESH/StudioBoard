import type { ImagePrimitive, Point, Primitive, StrokePrimitive, TextPrimitive } from "shared/primitives";
import { arrowHeadLength, TEXT_LINE_HEIGHT, TEXT_PADDING_X, TEXT_PADDING_Y } from "./geometry";

const IMAGE_RETRY_MS = 5000;

type CachedImage = { element: HTMLImageElement; ready: boolean; failedAt: number };

const imageCache = new Map<string, CachedImage>();
const imageListeners = new Set<() => void>();

/** Calls `listener` whenever an image finishes loading and the board should be painted again. */
export const onImageReady = (listener: () => void) => {
  imageListeners.add(listener);
  return () => {
    imageListeners.delete(listener);
  };
};

const loadImage = (src: string) => {
  const element = new Image();
  const entry: CachedImage = { element, ready: false, failedAt: 0 };
  element.crossOrigin = "anonymous";
  element.src = src;
  // decode() resolves once the pixels are ready, so the first paint never blocks on decoding.
  element.decode().then(
    () => {
      entry.ready = true;
      imageListeners.forEach((listener) => listener());
    },
    () => {
      entry.failedAt = performance.now();
    }
  );
  imageCache.set(src, entry);
  return entry;
};

const getImage = (src: string) => {
  const entry = imageCache.get(src);
  if (!entry || (entry.failedAt && performance.now() - entry.failedAt > IMAGE_RETRY_MS)) return loadImage(src);
  return entry;
};

// Keyed by the points array: moving a stroke keeps its points, so it keeps its path.
const pathCache = new WeakMap<Point[], Path2D>();

// Curves through the midpoints, which turns the sampled polyline into a smooth line.
const tracePoints = (path: Path2D | CanvasRenderingContext2D, points: Point[]) => {
  const last = points.length - 1;
  path.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < last; i += 1) {
    const point = points[i];
    const next = points[i + 1];
    path.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2);
  }
  path.lineTo(points[last].x, points[last].y);
};

const drawStroke = (ctx: CanvasRenderingContext2D, primitive: StrokePrimitive, cache: boolean) => {
  const { points } = primitive;
  if (points.length === 0) return;
  const dx = primitive.x ?? 0;
  const dy = primitive.y ?? 0;
  if (points.length === 1) {
    ctx.fillStyle = primitive.color;
    ctx.beginPath();
    ctx.arc(points[0].x + dx, points[0].y + dy, primitive.width / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const moved = dx !== 0 || dy !== 0;
  if (moved) {
    ctx.save();
    ctx.translate(dx, dy);
  }
  ctx.strokeStyle = primitive.color;
  ctx.lineWidth = primitive.width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (cache) {
    let path = pathCache.get(points);
    if (!path) {
      path = new Path2D();
      tracePoints(path, points);
      pathCache.set(points, path);
    }
    ctx.stroke(path);
  } else {
    ctx.beginPath();
    tracePoints(ctx, points);
    ctx.stroke();
  }
  if (moved) ctx.restore();
};

const drawSegment = (ctx: CanvasRenderingContext2D, start: Point, end: Point, color: string, width: number) => {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();
};

const drawArrowHead = (ctx: CanvasRenderingContext2D, start: Point, end: Point, color: string, width: number) => {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const headLength = arrowHeadLength(width);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(end.x, end.y);
  ctx.lineTo(
    end.x - headLength * Math.cos(angle - Math.PI / 6),
    end.y - headLength * Math.sin(angle - Math.PI / 6)
  );
  ctx.lineTo(
    end.x - headLength * Math.cos(angle + Math.PI / 6),
    end.y - headLength * Math.sin(angle + Math.PI / 6)
  );
  ctx.closePath();
  ctx.fill();
};

// Where the text editor's line box puts the baseline, so text does not shift when editing ends.
const baselineCache = new Map<string, number>();
const baselineOffset = (ctx: CanvasRenderingContext2D, font: string, lineHeight: number) => {
  let offset = baselineCache.get(font);
  if (offset === undefined) {
    const metrics = ctx.measureText("M");
    const ascent = metrics.fontBoundingBoxAscent;
    offset = (lineHeight - (ascent + metrics.fontBoundingBoxDescent)) / 2 + ascent;
    baselineCache.set(font, offset);
  }
  return offset;
};

if (typeof document !== "undefined") {
  document.fonts.addEventListener("loadingdone", () => baselineCache.clear());
}

const drawText = (ctx: CanvasRenderingContext2D, primitive: TextPrimitive) => {
  if (!primitive.text) return;
  ctx.save();
  const font = `${primitive.fontSize}px ${primitive.fontFamily}`;
  ctx.fillStyle = primitive.color;
  ctx.font = font;
  ctx.textAlign = primitive.align;
  ctx.textBaseline = "alphabetic";
  ctx.translate(primitive.x + primitive.width / 2, primitive.y + primitive.height / 2);
  ctx.rotate(primitive.rotation ?? 0);
  const lineHeight = primitive.fontSize * TEXT_LINE_HEIGHT;
  const inner = Math.max(1, primitive.width - TEXT_PADDING_X * 2);
  const x = primitive.align === "left" ? -inner / 2 : primitive.align === "right" ? inner / 2 : 0;
  let y = -primitive.height / 2 + TEXT_PADDING_Y + baselineOffset(ctx, font, lineHeight);
  for (const line of primitive.text.split("\n")) {
    ctx.fillText(line, x, y, inner);
    y += lineHeight;
  }
  ctx.restore();
};

const drawImage = (ctx: CanvasRenderingContext2D, primitive: ImagePrimitive) => {
  const image = getImage(primitive.src);
  if (!image.ready) return;
  ctx.save();
  ctx.translate(primitive.x + primitive.width / 2, primitive.y + primitive.height / 2);
  ctx.rotate(primitive.rotation ?? 0);
  ctx.drawImage(image.element, -primitive.width / 2, -primitive.height / 2, primitive.width, primitive.height);
  ctx.restore();
};

/**
 * Paints one primitive. Each case sets every piece of canvas state it relies
 * on, so the result is the same whatever was painted before it. Pass
 * `cache = false` for a stroke whose points array is still growing.
 */
export const renderPrimitive = (ctx: CanvasRenderingContext2D, primitive: Primitive, cache = true) => {
  switch (primitive.type) {
    case "pen":
    case "eraser":
      drawStroke(ctx, primitive, cache);
      break;
    case "line":
      drawSegment(ctx, primitive.start, primitive.end, primitive.color, primitive.width);
      break;
    case "rect": {
      ctx.save();
      ctx.strokeStyle = primitive.stroke;
      ctx.lineWidth = primitive.strokeWidth;
      ctx.lineJoin = "round";
      ctx.translate(primitive.x + primitive.width / 2, primitive.y + primitive.height / 2);
      ctx.rotate(primitive.rotation ?? 0);
      if (primitive.fill) {
        ctx.fillStyle = primitive.fill;
        ctx.fillRect(-primitive.width / 2, -primitive.height / 2, primitive.width, primitive.height);
      }
      ctx.strokeRect(-primitive.width / 2, -primitive.height / 2, primitive.width, primitive.height);
      ctx.restore();
      break;
    }
    case "ellipse":
      ctx.save();
      ctx.strokeStyle = primitive.stroke;
      ctx.lineWidth = primitive.strokeWidth;
      ctx.translate(primitive.cx, primitive.cy);
      ctx.rotate(primitive.rotation ?? 0);
      ctx.beginPath();
      ctx.ellipse(0, 0, primitive.rx, primitive.ry, 0, 0, Math.PI * 2);
      if (primitive.fill) {
        ctx.fillStyle = primitive.fill;
        ctx.fill();
      }
      ctx.stroke();
      ctx.restore();
      break;
    case "arrow": {
      const { start, end } = primitive;
      const length = Math.hypot(end.x - start.x, end.y - start.y);
      // The shaft stops inside the head so its round cap never pokes past the tip.
      const inset = length > 0 ? Math.min(length, arrowHeadLength(primitive.width) * 0.6) / length : 0;
      const shaftEnd = { x: end.x - (end.x - start.x) * inset, y: end.y - (end.y - start.y) * inset };
      drawSegment(ctx, start, shaftEnd, primitive.color, primitive.width);
      drawArrowHead(ctx, start, end, primitive.color, primitive.width);
      break;
    }
    case "text":
      drawText(ctx, primitive);
      break;
    case "image":
      drawImage(ctx, primitive);
      break;
    case "shape3d":
      break;
    default:
      break;
  }
};

export const renderScene = (
  ctx: CanvasRenderingContext2D,
  primitives: Primitive[],
  transform: { scale: number; offsetX: number; offsetY: number },
  pixelRatio = 1
) => {
  ctx.save();
  const scale = transform.scale * pixelRatio;
  ctx.setTransform(scale, 0, 0, scale, transform.offsetX * pixelRatio, transform.offsetY * pixelRatio);
  primitives.forEach((primitive) => renderPrimitive(ctx, primitive));
  ctx.restore();
};
