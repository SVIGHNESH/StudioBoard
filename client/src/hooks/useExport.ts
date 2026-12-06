import { useCallback } from "react";
import type { Primitive } from "shared/primitives";
import { boardBounds } from "../lib/geometry";
import { renderScene } from "../lib/render";

const PAPER = "#FBFBF9";
const DOT = "rgba(17, 17, 17, 0.10)";
const DOT_MAJOR = "rgba(17, 17, 17, 0.22)";
const STEP = 20;
const PADDING = 40;
const PIXEL_RATIO = 2;

/** The same dots as the board, aligned to board coordinates so they line up with the drawings. */
const paintDots = (ctx: CanvasRenderingContext2D, originX: number, originY: number, width: number, height: number) => {
  const major = STEP * 5;
  const startX = Math.ceil(originX / STEP) * STEP;
  const startY = Math.ceil(originY / STEP) * STEP;
  for (let x = startX; x <= originX + width; x += STEP) {
    for (let y = startY; y <= originY + height; y += STEP) {
      const isMajor = x % major === 0 && y % major === 0;
      ctx.fillStyle = isMajor ? DOT_MAJOR : DOT;
      ctx.beginPath();
      ctx.arc(x - originX, y - originY, isMajor ? 1.6 : 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
};

export const useExport = () => {
  return useCallback((primitives: Primitive[], withGrid: boolean) => {
    const bounds = boardBounds(primitives) ?? { minX: 0, minY: 0, maxX: 1000, maxY: 700 };
    const originX = bounds.minX - PADDING;
    const originY = bounds.minY - PADDING;
    const width = Math.max(1, bounds.maxX - bounds.minX + PADDING * 2);
    const height = Math.max(1, bounds.maxY - bounds.minY + PADDING * 2);

    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(width * PIXEL_RATIO);
    canvas.height = Math.ceil(height * PIXEL_RATIO);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(PIXEL_RATIO, 0, 0, PIXEL_RATIO, 0, 0);
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, width, height);
    if (withGrid) paintDots(ctx, originX, originY, width, height);

    renderScene(ctx, primitives, { scale: 1, offsetX: -originX, offsetY: -originY });

    canvas.toBlob((blob) => {
      if (!blob) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "studio-board.png";
      link.click();
      // Give the download a moment to start before the URL goes away.
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
  }, []);
};
