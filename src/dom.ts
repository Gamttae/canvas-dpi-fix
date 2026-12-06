/**
 * The narrow slices of the DOM that canvas-dpi-fix touches.
 *
 * They are declared structurally so the library keeps working with mocks,
 * custom elements, and server-side renderers, and so tests need no DOM
 * implementation.
 */

export interface StyleDeclarationLike {
  paddingTop?: string | null;
  paddingRight?: string | null;
  paddingBottom?: string | null;
  paddingLeft?: string | null;
  borderTopWidth?: string | null;
  borderRightWidth?: string | null;
  borderBottomWidth?: string | null;
  borderLeftWidth?: string | null;
  boxSizing?: string | null;
  width?: string | null;
  height?: string | null;
  objectFit?: string | null;
  objectPosition?: string | null;
}

export interface MediaQueryListLike {
  media: string;
  matches: boolean;
  addEventListener?: (type: "change", listener: () => void) => void;
  removeEventListener?: (type: "change", listener: () => void) => void;
  addListener?: (listener: () => void) => void;
  removeListener?: (listener: () => void) => void;
}

export interface ResizeObserverEntryLike {
  contentRect: { width: number; height: number };
}

export interface ResizeObserverLike {
  observe(target: unknown): void;
  unobserve(target: unknown): void;
  disconnect(): void;
}

export interface ResizeObserverConstructorLike {
  new (callback: (entries: ResizeObserverEntryLike[]) => void): ResizeObserverLike;
}

export interface WindowLike {
  devicePixelRatio?: number;
  getComputedStyle?: (element: unknown) => StyleDeclarationLike;
  matchMedia?: (query: string) => MediaQueryListLike;
  ResizeObserver?: ResizeObserverConstructorLike;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
  PointerEvent?: unknown;
}

interface DocumentLike {
  defaultView?: WindowLike | null;
}

interface CanvasHostLike {
  ownerDocument?: DocumentLike | null;
}

/**
 * Find the window that owns an element.
 *
 * Returns `null` outside a browser (Node, workers) instead of falling back to
 * `globalThis`, which in Node is an `EventTarget` with unrelated semantics.
 */
export function getWindow(host: unknown): WindowLike | null {
  const hostObject = host as CanvasHostLike | null | undefined;
  const view = hostObject?.ownerDocument?.defaultView;
  if (view && typeof view === "object") {
    return view;
  }

  const globalWindow = (globalThis as { window?: unknown }).window;
  if (globalWindow && typeof globalWindow === "object") {
    return globalWindow as WindowLike;
  }

  return null;
}
