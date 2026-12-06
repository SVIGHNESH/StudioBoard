import type { Point, Primitive } from "shared/primitives";

export type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

export const TEXT_LINE_HEIGHT = 1.4;
export const TEXT_PADDING_X = 6;
export const TEXT_PADDING_Y = 4;

export const arrowHeadLength = (width: number) => Math.max(10, width * 4.2);

const boundsCache = new WeakMap<Primitive, Bounds>();

const rotatedBox = (x: number, y: number, width: number, height: number, rotation: number, pad: number): Bounds => {
  if (!rotation) {
    return { minX: x - pad, minY: y - pad, maxX: x + width + pad, maxY: y + height + pad };
  }
  const cx = x + width / 2;
  const cy = y + height / 2;
  const cos = Math.abs(Math.cos(rotation));
  const sin = Math.abs(Math.sin(rotation));
  const halfW = (width * cos + height * sin) / 2 + pad;
  const halfH = (width * sin + height * cos) / 2 + pad;
  return { minX: cx - halfW, minY: cy - halfH, maxX: cx + halfW, maxY: cy + halfH };
};

const computeBounds = (primitive: Primitive): Bounds => {
  switch (primitive.type) {
    case "pen":
    case "eraser": {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const point of primitive.points) {
        if (point.x < minX) minX = point.x;
        if (point.x > maxX) maxX = point.x;
        if (point.y < minY) minY = point.y;
        if (point.y > maxY) maxY = point.y;
      }
      const pad = primitive.width / 2 + 1;
      const dx = primitive.x ?? 0;
      const dy = primitive.y ?? 0;
      return { minX: minX + dx - pad, minY: minY + dy - pad, maxX: maxX + dx + pad, maxY: maxY + dy + pad };
    }
    case "line":
    case "arrow": {
      const pad = primitive.type === "arrow" ? arrowHeadLength(primitive.width) : primitive.width / 2 + 1;
      return {
        minX: Math.min(primitive.start.x, primitive.end.x) - pad,
        minY: Math.min(primitive.start.y, primitive.end.y) - pad,
        maxX: Math.max(primitive.start.x, primitive.end.x) + pad,
        maxY: Math.max(primitive.start.y, primitive.end.y) + pad,
      };
    }
    case "rect":
      return rotatedBox(primitive.x, primitive.y, primitive.width, primitive.height, primitive.rotation ?? 0, primitive.strokeWidth / 2 + 1);
    case "image":
      return rotatedBox(primitive.x, primitive.y, primitive.width, primitive.height, primitive.rotation ?? 0, 1);
    case "text": {
      const lines = primitive.text.split("\n").length;
      const height = Math.max(primitive.height, lines * primitive.fontSize * TEXT_LINE_HEIGHT + TEXT_PADDING_Y * 2);
      return rotatedBox(primitive.x, primitive.y, primitive.width, height, primitive.rotation ?? 0, primitive.fontSize);
    }
    case "ellipse": {
      const pad = primitive.strokeWidth / 2 + 1;
      return rotatedBox(
        primitive.cx - primitive.rx,
        primitive.cy - primitive.ry,
        primitive.rx * 2,
        primitive.ry * 2,
        primitive.rotation ?? 0,
        pad
      );
    }
    case "shape3d":
      return {
        minX: primitive.position.x - primitive.size.x / 2,
        minY: primitive.position.y - primitive.size.y / 2,
        maxX: primitive.position.x + primitive.size.x / 2,
        maxY: primitive.position.y + primitive.size.y / 2,
      };
  }
};

// Primitives are immutable (every edit replaces the object), so bounds are cached per object.
export const getBounds = (primitive: Primitive): Bounds => {
  let bounds = boundsCache.get(primitive);
  if (!bounds) {
    bounds = computeBounds(primitive);
    boundsCache.set(primitive, bounds);
  }
  return bounds;
};

/** The box around every primitive, or null for an empty board. */
export const boardBounds = (primitives: Primitive[]): Bounds | null => {
  if (primitives.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const primitive of primitives) {
    const bounds = getBounds(primitive);
    minX = Math.min(minX, bounds.minX);
    minY = Math.min(minY, bounds.minY);
    maxX = Math.max(maxX, bounds.maxX);
    maxY = Math.max(maxY, bounds.maxY);
  }
  return { minX, minY, maxX, maxY };
};

export const intersects = (a: Bounds, b: Bounds) =>
  a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;

export const distanceToSegment = (px: number, py: number, a: Point, b: Point) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((px - a.x) * dx + (py - a.y) * dy) / lengthSq));
  return Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t));
};

const round = (value: number) => Math.round(value * 100) / 100;

export const roundPoint = (x: number, y: number): Point => ({ x: round(x), y: round(y) });

// Ramer-Douglas-Peucker. Drops points that sit within `tolerance` of the line
// through their neighbours, which keeps a stroke's shape with far fewer points.
export const simplifyPoints = (points: Point[], tolerance: number): Point[] => {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: number[] = [0, points.length - 1];
  while (stack.length) {
    const last = stack.pop()!;
    const first = stack.pop()!;
    let worst = 0;
    let index = -1;
    for (let i = first + 1; i < last; i += 1) {
      const distance = distanceToSegment(points[i].x, points[i].y, points[first], points[last]);
      if (distance > worst) {
        worst = distance;
        index = i;
      }
    }
    if (index !== -1 && worst > tolerance) {
      keep[index] = 1;
      stack.push(first, index, index, last);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
};
