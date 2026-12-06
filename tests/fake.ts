import type { BoxEdges } from "../src/index.ts";

/**
 * A DOM-free stand-in for `HTMLCanvasElement` + its window.
 *
 * It models exactly what canvas-dpi-fix reads: the client rect, the
 * computed style, `offsetWidth`/`offsetHeight`, event listeners, and a
 * `ResizeObserver` / `matchMedia` that the tests can drive by hand.
 */

export class FakeMediaQueryList {
  media: string;
  matches: boolean;
  listeners = new Set<() => void>();

  constructor(media: string, matches: boolean) {
    this.media = media;
    this.matches = matches;
  }

  addEventListener(_type: string, listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: string, listener: () => void): void {
    this.listeners.delete(listener);
  }

  emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

interface ResizeEntry {
  contentRect: { width: number; height: number };
}

export class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];

  static reset(): void {
    FakeResizeObserver.instances = [];
  }

  callback: (entries: ResizeEntry[]) => void;
  targets = new Set<unknown>();
  disconnected = false;

  constructor(callback: (entries: ResizeEntry[]) => void) {
    this.callback = callback;
    FakeResizeObserver.instances.push(this);
  }

  observe(target: unknown): void {
    this.targets.add(target);
  }

  unobserve(target: unknown): void {
    this.targets.delete(target);
  }

  disconnect(): void {
    this.disconnected = true;
    this.targets.clear();
  }

  emit(width: number, height: number): void {
    this.callback([{ contentRect: { width, height } }]);
  }
}

export interface FakeWindowOptions {
  devicePixelRatio?: number;
  pointerEvents?: boolean;
  resizeObserver?: boolean;
  getComputedStyle?: (() => unknown) | undefined;
}

export class FakeWindow {
  devicePixelRatio: number;
  PointerEvent: unknown;
  ResizeObserver: unknown;
  getComputedStyle: (() => unknown) | undefined;
  mediaQueries: FakeMediaQueryList[] = [];
  listeners = new Map<string, Set<() => void>>();

  constructor(options: FakeWindowOptions = {}) {
    this.devicePixelRatio = options.devicePixelRatio ?? 1;
    this.PointerEvent =
      options.pointerEvents === false
        ? undefined
        : function PointerEvent(): void {
            /* marker only */
          };
    this.ResizeObserver = options.resizeObserver === false ? undefined : FakeResizeObserver;
    this.getComputedStyle = options.getComputedStyle;
  }

  matchMedia(query: string): FakeMediaQueryList {
    const mql = new FakeMediaQueryList(
      query,
      query === `(resolution: ${this.devicePixelRatio}dppx)`,
    );
    this.mediaQueries.push(mql);
    return mql;
  }

  addEventListener(type: string, listener: () => void): void {
    const set = this.listeners.get(type) ?? new Set<() => void>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }

  emit(type: string): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener();
  }
}

export interface FakeCanvasConfig {
  /** Backing-store size, in device pixels. */
  width?: number;
  height?: number;
  /** Content-box size in layout CSS px (before transforms). */
  cssWidth?: number;
  cssHeight?: number;
  /** Client-space position of the transformed border box. */
  left?: number;
  top?: number;
  border?: Partial<BoxEdges>;
  padding?: Partial<BoxEdges>;
  scaleX?: number;
  scaleY?: number;
  boxSizing?: "content-box" | "border-box";
  objectFit?: string;
  objectPosition?: string;
  /** Return a computed style from the fake window. Defaults to true. */
  withComputedStyle?: boolean;
  /** Install `PointerEvent` on the fake window. Defaults to true. */
  withPointerEvents?: boolean;
  /** Install a `ResizeObserver` on the fake window. Defaults to true. */
  withResizeObserver?: boolean;
  devicePixelRatio?: number;
}

export class FakeCanvas {
  width: number;
  height: number;
  style: { touchAction?: string } = {};
  ownerDocument: { defaultView?: unknown } = {};

  /** Client-space (post-transform) rect of the border box. */
  left: number;
  top: number;
  rectWidth: number;
  rectHeight: number;
  /** Layout sizes. */
  offsetWidth: number;
  offsetHeight: number;
  clientWidth: number;
  clientHeight: number;
  paddingBoxWidth: number;
  paddingBoxHeight: number;
  contentWidth: number;
  contentHeight: number;

  capturedPointerIds: number[] = [];

  private listeners = new Map<string, Set<(event: Event) => void>>();

  constructor(config: FakeCanvasConfig = {}) {
    const border: BoxEdges = {
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      ...config.border,
    };
    const padding: BoxEdges = {
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      ...config.padding,
    };

    const contentWidth = config.cssWidth ?? 300;
    const contentHeight = config.cssHeight ?? 150;
    const paddingBoxWidth = contentWidth + padding.left + padding.right;
    const paddingBoxHeight = contentHeight + padding.top + padding.bottom;
    const borderBoxWidth = paddingBoxWidth + border.left + border.right;
    const borderBoxHeight = paddingBoxHeight + border.top + border.bottom;

    this.width = config.width ?? contentWidth;
    this.height = config.height ?? contentHeight;
    this.contentWidth = contentWidth;
    this.contentHeight = contentHeight;
    this.paddingBoxWidth = paddingBoxWidth;
    this.paddingBoxHeight = paddingBoxHeight;
    this.offsetWidth = borderBoxWidth;
    this.offsetHeight = borderBoxHeight;
    this.clientWidth = paddingBoxWidth;
    this.clientHeight = paddingBoxHeight;
    this.left = config.left ?? 0;
    this.top = config.top ?? 0;

    const scaleX = config.scaleX ?? 1;
    const scaleY = config.scaleY ?? 1;
    this.rectWidth = borderBoxWidth * scaleX;
    this.rectHeight = borderBoxHeight * scaleY;

    const win = new FakeWindow({
      devicePixelRatio: config.devicePixelRatio ?? 1,
      pointerEvents: config.withPointerEvents,
      resizeObserver: config.withResizeObserver,
      getComputedStyle:
        config.withComputedStyle === false
          ? undefined
          : () => ({
              paddingTop: `${padding.top}px`,
              paddingRight: `${padding.right}px`,
              paddingBottom: `${padding.bottom}px`,
              paddingLeft: `${padding.left}px`,
              borderTopWidth: `${border.top}px`,
              borderRightWidth: `${border.right}px`,
              borderBottomWidth: `${border.bottom}px`,
              borderLeftWidth: `${border.left}px`,
              boxSizing: config.boxSizing ?? "content-box",
              width: `${config.boxSizing === "border-box" ? borderBoxWidth : contentWidth}px`,
              height: `${config.boxSizing === "border-box" ? borderBoxHeight : contentHeight}px`,
              objectFit: config.objectFit ?? "fill",
              objectPosition: config.objectPosition ?? "50% 50%",
            }),
    });
    this.ownerDocument = { defaultView: win };
  }

  get window(): FakeWindow {
    return this.ownerDocument.defaultView as FakeWindow;
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return {
      left: this.left,
      top: this.top,
      width: this.rectWidth,
      height: this.rectHeight,
    };
  }

  setPointerCapture(pointerId: number): void {
    this.capturedPointerIds.push(pointerId);
  }

  addEventListener(
    type: string,
    listener: (event: Event) => void,
    _options?: boolean | AddEventListenerOptions,
  ): void {
    const set = this.listeners.get(type) ?? new Set<(event: Event) => void>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: (event: Event) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  listenerCount(type?: string): number {
    if (type === undefined) {
      let total = 0;
      for (const set of this.listeners.values()) total += set.size;
      return total;
    }
    return this.listeners.get(type)?.size ?? 0;
  }

  dispatch(type: string, event: Record<string, unknown>): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(event as unknown as Event);
    }
  }
}

/** Build a pointer-like event object for `dispatch`. */export function pointerEvent(
  type: string,
  clientX: number,
  clientY: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  let defaultPrevented = false;
  const event: Record<string, unknown> = {
    type,
    clientX,
    clientY,
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
    pressure: 0.5,
    button: 0,
    buttons: 1,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    timeStamp: 1000,
    preventDefault(): void {
      defaultPrevented = true;
    },
    get defaultPrevented(): boolean {
      return defaultPrevented;
    },
    ...overrides,
  };
  return event;
}

export function touchEvent(
  type: string,
  touches: Array<{ identifier: number; clientX: number; clientY: number }>,
): Record<string, unknown> {
  return {
    type,
    changedTouches: touches,
    touches,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    timeStamp: 1000,
    preventDefault(): void {
      /* noop */
    },
  };
}

/** Convenience factory so tests read like the DOM they imitate. */
export function createFakeCanvas(config: FakeCanvasConfig = {}): FakeCanvas {
  return new FakeCanvas(config);
}

