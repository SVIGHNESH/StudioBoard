import type { Shape3DPrimitive, StrokePrimitive } from "shared/primitives";

/** Recognises a roughly drawn circle, triangle, box or bar and returns the 3D shape it stands for. */
export const detectShape3d = (
  stroke: StrokePrimitive,
  color: string,
  createdBy: string
): Shape3DPrimitive | null => {
  if (stroke.points.length < 10) return null;
  const points = stroke.points;
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  points.forEach((point) => {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  });
  const width = maxX - minX;
  const height = maxY - minY;
  if (width < 18 || height < 18) return null;
  const center = { x: minX + width / 2, y: minY + height / 2 };

  const isClosed = (() => {
    const first = points[0];
    const last = points[points.length - 1];
    const distance = Math.hypot(last.x - first.x, last.y - first.y);
    return distance < Math.min(width, height) * 0.35;
  })();

  const simplified = simplifyStroke(points, 12);
  const corners = simplified.filter((_, index) =>
    index === 0 || index === simplified.length - 1 ? false : isCorner(simplified, index, 0.65)
  );
  const cornerCount = corners.length + (isClosed ? 1 : 0);

  const avgRadius = points.reduce((sum, point) => sum + Math.hypot(point.x - center.x, point.y - center.y), 0) / points.length;
  const radiusVariance = Math.sqrt(
    points.reduce((sum, point) => {
      const r = Math.hypot(point.x - center.x, point.y - center.y);
      return sum + Math.pow(r - avgRadius, 2);
    }, 0) / points.length
  );
  const circleScore = avgRadius > 0 ? radiusVariance / avgRadius : 1;
  const aspect = width / height;
  const area = polygonArea(points);
  const perimeter = pathLength(points);
  const circularity = perimeter > 0 ? (4 * Math.PI * area) / (perimeter * perimeter) : 0;
  const isCircle =
    isClosed &&
    aspect > 0.8 &&
    aspect < 1.25 &&
    circleScore < 0.22 &&
    circularity > 0.78;
  if (isCircle) {
    return {
      id: stroke.id,
      type: "shape3d",
      shape: "sphere",
      position: { x: center.x, y: center.y, z: 0 },
      size: { x: width, y: height, z: Math.max(width, height) },
      rotation: { x: 0, y: 0, z: 0 },
      color,
      createdBy,
    };
  }

  if (isClosed && cornerCount >= 3 && cornerCount <= 5) {
    if (cornerCount === 3 && circularity < 0.7) {
      return {
        id: stroke.id,
        type: "shape3d",
        shape: "pyramid",
        position: { x: center.x, y: center.y, z: 0 },
        size: { x: width, y: height, z: Math.max(width, height) * 0.9 },
        rotation: { x: -Math.PI / 8, y: Math.PI / 8, z: 0 },
        color,
        createdBy,
      };
    }
    if (cornerCount >= 4 && circularity < 0.78) {
      return {
        id: stroke.id,
        type: "shape3d",
        shape: "cube",
        position: { x: center.x, y: center.y, z: 0 },
        size: { x: width, y: height, z: Math.max(width, height) },
        rotation: { x: -Math.PI / 10, y: Math.PI / 7, z: 0 },
        color,
        createdBy,
      };
    }
  }

  const length = pathLength(points);
  const straightness = length > 0 ? Math.hypot(width, height) / length : 0;
  const lineLike = straightness > 0.9 && (width > height * 4 || height > width * 4);
  if (lineLike) {
    const long = Math.max(width, height);
    const short = Math.min(width, height);
    return {
      id: stroke.id,
      type: "shape3d",
      shape: "cylinder",
      position: { x: center.x, y: center.y, z: 0 },
      size: { x: short * 1.2, y: long, z: short * 1.2 },
      rotation: { x: Math.PI / 2, y: 0, z: 0 },
      color,
      createdBy,
    };
  }

  return null;
};

const pathLength = (points: { x: number; y: number }[]) => {
  let length = 0;
  for (let i = 1; i < points.length; i += 1) {
    length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return length;
};

const polygonArea = (points: { x: number; y: number }[]) => {
  let area = 0;
  for (let i = 0; i < points.length; i += 1) {
    const j = (i + 1) % points.length;
    area += points[i].x * points[j].y - points[j].x * points[i].y;
  }
  return Math.abs(area) / 2;
};

const simplifyStroke = (points: { x: number; y: number }[], step: number) => {
  const simplified: { x: number; y: number }[] = [];
  for (let i = 0; i < points.length; i += step) {
    simplified.push(points[i]);
  }
  if (simplified[simplified.length - 1] !== points[points.length - 1]) {
    simplified.push(points[points.length - 1]);
  }
  return simplified;
};

const isCorner = (points: { x: number; y: number }[], index: number, threshold: number) => {
  const prev = points[index - 1];
  const current = points[index];
  const next = points[index + 1];
  if (!prev || !current || !next) return false;
  const a = Math.hypot(current.x - prev.x, current.y - prev.y);
  const b = Math.hypot(next.x - current.x, next.y - current.y);
  const c = Math.hypot(next.x - prev.x, next.y - prev.y);
  if (a === 0 || b === 0) return false;
  const cos = (a * a + b * b - c * c) / (2 * a * b);
  return cos < threshold;
};
