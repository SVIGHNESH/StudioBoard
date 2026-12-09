import type { Primitive } from "shared/primitives";
import { distanceToSegment, getBounds } from "./geometry";

// Maps a point into the unrotated frame of a box centred on (cx, cy).
const unrotate = (x: number, y: number, cx: number, cy: number, rotation: number) => {
  if (!rotation) return { x, y };
  const cos = Math.cos(-rotation);
  const sin = Math.sin(-rotation);
  const dx = x - cx;
  const dy = y - cy;
  return { x: dx * cos - dy * sin + cx, y: dx * sin + dy * cos + cy };
};

/**
 * `slop` is how far from a thin shape, in board units, a pointer still counts
 * as on it. Pass a value that shrinks as the view zooms in so the target stays
 * the same size on screen.
 */
export const hitTestPrimitive = (primitive: Primitive, x: number, y: number, slop = 6) => {
  const bounds = getBounds(primitive);
  if (x < bounds.minX - slop || x > bounds.maxX + slop || y < bounds.minY - slop || y > bounds.maxY + slop) {
    return false;
  }
  switch (primitive.type) {
    case "text":
    case "rect":
    case "image": {
      const local = unrotate(
        x,
        y,
        primitive.x + primitive.width / 2,
        primitive.y + primitive.height / 2,
        primitive.rotation ?? 0
      );
      return (
        local.x >= primitive.x &&
        local.x <= primitive.x + primitive.width &&
        local.y >= primitive.y &&
        local.y <= primitive.y + primitive.height
      );
    }
    case "ellipse": {
      const local = unrotate(x, y, primitive.cx, primitive.cy, primitive.rotation ?? 0);
      const rx = Math.max(primitive.rx, slop);
      const ry = Math.max(primitive.ry, slop);
      const nx = (local.x - primitive.cx) / rx;
      const ny = (local.y - primitive.cy) / ry;
      return nx * nx + ny * ny <= 1;
    }
    case "shape3d":
      return true;
    case "line":
    case "arrow":
      return distanceToSegment(x, y, primitive.start, primitive.end) <= Math.max(slop, primitive.width / 2);
    case "pen":
    case "eraser": {
      const { points } = primitive;
      const px = x - (primitive.x ?? 0);
      const py = y - (primitive.y ?? 0);
      const reach = Math.max(slop, primitive.width);
      if (points.length === 1) return Math.hypot(px - points[0].x, py - points[0].y) <= reach;
      for (let i = 1; i < points.length; i += 1) {
        if (distanceToSegment(px, py, points[i - 1], points[i]) <= reach) return true;
      }
      return false;
    }
  }
};

/** The topmost primitive under the point, if any. */
export const hitTestTopmost = (primitives: Primitive[], x: number, y: number, slop = 6) => {
  for (let i = primitives.length - 1; i >= 0; i -= 1) {
    if (hitTestPrimitive(primitives[i], x, y, slop)) return primitives[i];
  }
  return null;
};
