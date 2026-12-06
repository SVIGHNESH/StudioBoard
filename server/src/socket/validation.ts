import { z } from "zod";
import type { Primitive } from "../../../shared/types/primitives";
import { imagePath, publicOrigin } from "../config";

const coordinate = z.number().min(-1_000_000).max(1_000_000);
const dimension = z.number().nonnegative().max(1_000_000);
const strokeWidth = z.number().positive().max(256);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const name = z.string().trim().min(1).max(80);
const point = z.strictObject({ x: coordinate, y: coordinate, pressure: z.number().min(0).max(1).optional() });
const vector = z.strictObject({ x: coordinate, y: coordinate, z: coordinate });
const id = z.uuid();
const base = { id, createdBy: z.string().min(1).max(128) };
const box = { x: coordinate, y: coordinate, width: dimension, height: dimension, rotation: coordinate.optional() };
const outline = { stroke: color, strokeWidth, fill: color.optional() };
const imageSource = z.string().max(2048).refine(src => {
  try {
    const url = new URL(src);
    return url.origin === publicOrigin && src === publicOrigin + url.pathname && imagePath.test(url.pathname);
  } catch {
    return false;
  }
});

const primitives = z.discriminatedUnion("type", [
  z.strictObject({ ...base, type: z.enum(["pen", "eraser"]), points: z.array(point).min(1).max(8192), x: coordinate.optional(), y: coordinate.optional(), color, width: strokeWidth }),
  z.strictObject({ ...base, type: z.enum(["line", "arrow"]), start: point, end: point, color, width: strokeWidth }),
  z.strictObject({ ...base, type: z.literal("rect"), ...box, ...outline }),
  z.strictObject({ ...base, type: z.literal("ellipse"), cx: coordinate, cy: coordinate, rx: dimension, ry: dimension, rotation: coordinate.optional(), ...outline }),
  z.strictObject({ ...base, type: z.literal("image"), ...box, src: imageSource }),
  z.strictObject({ ...base, type: z.literal("text"), ...box, text: z.string().max(32_768), fontSize: strokeWidth, fontFamily: z.string().max(80), align: z.enum(["left", "center", "right"]), color }),
  z.strictObject({ ...base, type: z.literal("shape3d"), shape: z.enum(["cube", "sphere", "cylinder", "cone", "pyramid"]), position: vector, size: vector, rotation: vector, color }),
]);

export const validPrimitive = (input: unknown): input is Primitive => primitives.safeParse(input).success;
export const join = z.strictObject({
  boardId: z.uuidv4(),
  user: z.strictObject({ sessionId: z.string().max(128), name, color }),
});
export const title = z.strictObject({ title: z.string().trim().max(80) });
export const cursor = z.strictObject({ x: coordinate, y: coordinate });
export const rename = z.strictObject({ name });
export const profile = z.strictObject({ name: name.optional(), color: color.optional() });
export const remove = z.strictObject({ id });
export const update = z.strictObject({
  id,
  changes: z.record(z.string(), z.unknown()),
  transient: z.boolean().optional(),
});
export const draft = z.union([
  z.strictObject({ primitive: primitives }),
  z.strictObject({ id, points: z.array(point).min(1).max(1024) }),
  z.strictObject({ id, clear: z.literal(true) }),
]);
