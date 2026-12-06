import { getWindow, type StyleDeclarationLike, type WindowLike } from "./dom.ts";
import type {
  BoxEdges,
  CanvasLike,
  CanvasMetrics,
  CanvasMetricsOptions,
  CanvasObjectFit,
} from "./types.ts";

/** One axis of a CSS `object-position` value: a percentage of the free space plus a pixel offset. */
export interface PositionTerm {
  percent: number;
  offset: number;
}

export interface ObjectPosition {
  x: PositionTerm;
  y: PositionTerm;
}

const CENTER: PositionTerm = { percent: 0.5, offset: 0 };

function toPx(value: string | null | undefined, fallback = 0): number {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (trimmed === "") return fallback;
  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function isObjectFit(value: unknown): value is CanvasObjectFit {
  return (
    value === "fill" ||
    value === "contain" ||
    value === "cover" ||
    value === "none" ||
    value === "scale-down"
  );
}

function readStyle(canvas: CanvasLike, win: WindowLike | null): StyleDeclarationLike | null {
  if (!win || typeof win.getComputedStyle !== "function") return null;
  try {
    return win.getComputedStyle(canvas) ?? null;
  } catch {
    // A detached or foreign element can throw; measurements still work from
    // the client rect and the offset/client sizes.
    return null;
  }
}

function readStyleBox(style: StyleDeclarationLike | null): {
  border: BoxEdges;
  padding: BoxEdges;
} {
  return {
    border: {
      top: toPx(style?.borderTopWidth),
      right: toPx(style?.borderRightWidth),
      bottom: toPx(style?.borderBottomWidth),
      left: toPx(style?.borderLeftWidth),
    },
    padding: {
      top: toPx(style?.paddingTop),
      right: toPx(style?.paddingRight),
      bottom: toPx(style?.paddingBottom),
      left: toPx(style?.paddingLeft),
    },
  };
}

/**
 * Size of the border box in layout CSS px, i.e. before any CSS transform.
 *
 * Computed styles give sub-pixel precision, `offsetWidth`/`offsetHeight` are
 * rounded integers, and the client rect is the last resort (which also means
 * "assume no transform").
 */
function readBorderBox(
  canvas: CanvasLike,
  style: StyleDeclarationLike | null,
  border: BoxEdges,
  padding: BoxEdges,
): { width: number; height: number } {
  const styleWidth = style ? toPx(style.width, Number.NaN) : Number.NaN;
  const styleHeight = style ? toPx(style.height, Number.NaN) : Number.NaN;

  if (Number.isFinite(styleWidth) && Number.isFinite(styleHeight) && styleWidth > 0 && styleHeight > 0) {
    if ((style?.boxSizing ?? "content-box") === "border-box") {
      return { width: styleWidth, height: styleHeight };
    }
    return {
      width: styleWidth + border.left + border.right + padding.left + padding.right,
      height: styleHeight + border.top + border.bottom + padding.top + padding.bottom,
    };
  }

  const offsetWidth = canvas.offsetWidth;
  const offsetHeight = canvas.offsetHeight;
  if (
    typeof offsetWidth === "number" &&
    typeof offsetHeight === "number" &&
    offsetWidth > 0 &&
    offsetHeight > 0
  ) {
    return { width: offsetWidth, height: offsetHeight };
  }

  const clientWidth = canvas.clientWidth;
  const clientHeight = canvas.clientHeight;
  if (
    typeof clientWidth === "number" &&
    typeof clientHeight === "number" &&
    clientWidth > 0 &&
    clientHeight > 0
  ) {
    return {
      width: clientWidth + border.left + border.right,
      height: clientHeight + border.top + border.bottom,
    };
  }

  const rect = canvas.getBoundingClientRect();
  return {
    width: Number.isFinite(rect.width) ? rect.width : 0,
    height: Number.isFinite(rect.height) ? rect.height : 0,
  };
}

const KEYWORD_PATTERN = /^[a-z]+$/i;

function isVerticalKeyword(token: string | undefined): boolean {
  if (typeof token !== "string") return false;
  const lowered = token.toLowerCase();
  return lowered === "top" || lowered === "bottom";
}

function parsePositionTerm(token: string): PositionTerm | null {
  const lowered = token.trim().toLowerCase();
  if (lowered === "") return null;
  if (lowered === "left" || lowered === "top") return { percent: 0, offset: 0 };
  if (lowered === "center") return { percent: 0.5, offset: 0 };
  if (lowered === "right" || lowered === "bottom") return { percent: 1, offset: 0 };

  if (lowered.endsWith("%")) {
    const percent = Number.parseFloat(lowered);
    return Number.isFinite(percent) ? { percent: percent / 100, offset: 0 } : null;
  }
  if (lowered.endsWith("px")) {
    const offset = Number.parseFloat(lowered);
    return Number.isFinite(offset) ? { percent: 0, offset } : null;
  }
  if (KEYWORD_PATTERN.test(lowered)) return null;
  const percent = Number.parseFloat(lowered);
  return Number.isFinite(percent) ? { percent: percent / 100, offset: 0 } : null;
}

/**
 * Parse a CSS `object-position` into per-axis terms.
 *
 * Supports the one- and two-value forms with keywords, percentages and pixel
 * lengths (`"50% 50%"`, `"left bottom"`, `"20px 0"`). The four-value
 * `<edge> <length>` form and `calc()` fall back to centering.
 */
export function parseObjectPosition(value: string | null | undefined): ObjectPosition {
  const fallback: ObjectPosition = { x: CENTER, y: CENTER };
  if (typeof value !== "string") return fallback;
  const tokens = value.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 2) return fallback;

  const first = tokens[0];
  if (first === undefined) return fallback;
  const firstTerm = parsePositionTerm(first);
  if (!firstTerm) return fallback;

  if (tokens.length === 1) {
    return isVerticalKeyword(first) ? { x: CENTER, y: firstTerm } : { x: firstTerm, y: CENTER };
  }

  const second = tokens[1];
  if (second === undefined) return fallback;
  const secondTerm = parsePositionTerm(second);
  if (!secondTerm) return fallback;

  // `object-position: top left` is legal and means "left top".
  if (isVerticalKeyword(first) && !isVerticalKeyword(second)) {
    return { x: secondTerm, y: firstTerm };
  }
  return { x: firstTerm, y: secondTerm };
}

function computeObjectBox(
  fit: CanvasObjectFit,
  bitmapWidth: number,
  bitmapHeight: number,
  contentWidth: number,
  contentHeight: number,
  position: ObjectPosition,
): { x: number; y: number; width: number; height: number } {
  let width = contentWidth;
  let height = contentHeight;

  if (bitmapWidth > 0 && bitmapHeight > 0) {
    switch (fit) {
      case "contain": {
        const scale = Math.min(contentWidth / bitmapWidth, contentHeight / bitmapHeight);
        width = bitmapWidth * scale;
        height = bitmapHeight * scale;
        break;
      }
      case "cover": {
        const scale = Math.max(contentWidth / bitmapWidth, contentHeight / bitmapHeight);
        width = bitmapWidth * scale;
        height = bitmapHeight * scale;
        break;
      }
      case "none": {
        width = bitmapWidth;
        height = bitmapHeight;
        break;
      }
      case "scale-down": {
        const scale = Math.min(1, Math.min(contentWidth / bitmapWidth, contentHeight / bitmapHeight));
        width = bitmapWidth * scale;
        height = bitmapHeight * scale;
        break;
      }
      case "fill":
      default:
        break;
    }
  }

  const freeX = contentWidth - width;
  const freeY = contentHeight - height;
  return {
    x: position.x.percent * freeX + position.x.offset,
    y: position.y.percent * freeY + position.y.offset,
    width,
    height,
  };
}

/**
 * Measure a canvas once: its layout box, CSS transform scale, content box,
 * `object-fit` placement and backing-store ratio.
 *
 * Throws a `TypeError` when the argument has no `getBoundingClientRect()`.
 */
export function getCanvasMetrics(
  canvas: CanvasLike,
  options: CanvasMetricsOptions = {},
): CanvasMetrics {
  if (!canvas || typeof canvas.getBoundingClientRect !== "function") {
    throw new TypeError(
      "canvas-dpi-fix: expected a canvas-like object with getBoundingClientRect()",
    );
  }

  const win = getWindow(canvas);
  const style = readStyle(canvas, win);
  const styleBox = readStyleBox(style);
  const rect = canvas.getBoundingClientRect();
  const rectWidth = Number.isFinite(rect.width) ? rect.width : 0;
  const rectHeight = Number.isFinite(rect.height) ? rect.height : 0;

  const border: BoxEdges = {
    top: options.border?.top ?? styleBox.border.top,
    right: options.border?.right ?? styleBox.border.right,
    bottom: options.border?.bottom ?? styleBox.border.bottom,
    left: options.border?.left ?? styleBox.border.left,
  };
  const padding: BoxEdges = {
    top: options.padding?.top ?? styleBox.padding.top,
    right: options.padding?.right ?? styleBox.padding.right,
    bottom: options.padding?.bottom ?? styleBox.padding.bottom,
    left: options.padding?.left ?? styleBox.padding.left,
  };

  const borderBox = readBorderBox(canvas, style, border, padding);
  const transformScaleX = borderBox.width > 0 ? rectWidth / borderBox.width : 1;
  const transformScaleY = borderBox.height > 0 ? rectHeight / borderBox.height : 1;

  const contentWidth = Math.max(
    0,
    borderBox.width - border.left - border.right - padding.left - padding.right,
  );
  const contentHeight = Math.max(
    0,
    borderBox.height - border.top - border.bottom - padding.top - padding.bottom,
  );

  const contentLeft = rect.left + (border.left + padding.left) * transformScaleX;
  const contentTop = rect.top + (border.top + padding.top) * transformScaleY;

  const computedFit = style?.objectFit;
  const objectFit: CanvasObjectFit =
    options.objectFit ??
    (typeof computedFit === "string" && isObjectFit(computedFit.trim().toLowerCase())
      ? (computedFit.trim().toLowerCase() as CanvasObjectFit)
      : "fill");

  const objectPosition = parseObjectPosition(options.objectPosition ?? style?.objectPosition);

  const bitmapWidth = Number.isFinite(canvas.width) ? canvas.width : 0;
  const bitmapHeight = Number.isFinite(canvas.height) ? canvas.height : 0;

  const objectBox = computeObjectBox(
    objectFit,
    bitmapWidth,
    bitmapHeight,
    contentWidth,
    contentHeight,
    objectPosition,
  );

  return {
    rect: {
      left: Number.isFinite(rect.left) ? rect.left : 0,
      top: Number.isFinite(rect.top) ? rect.top : 0,
      width: rectWidth,
      height: rectHeight,
    },
    border,
    padding,
    contentWidth,
    contentHeight,
    contentLeft,
    contentTop,
    contentClientWidth: contentWidth * transformScaleX,
    contentClientHeight: contentHeight * transformScaleY,
    objectFit,
    objectBox,
    drawnLeft: contentLeft + objectBox.x * transformScaleX,
    drawnTop: contentTop + objectBox.y * transformScaleY,
    drawnWidth: objectBox.width * transformScaleX,
    drawnHeight: objectBox.height * transformScaleY,
    bitmapWidth,
    bitmapHeight,
    pixelRatioX: objectBox.width > 0 ? bitmapWidth / objectBox.width : 0,
    pixelRatioY: objectBox.height > 0 ? bitmapHeight / objectBox.height : 0,
    transformScaleX,
    transformScaleY,
  };
}
