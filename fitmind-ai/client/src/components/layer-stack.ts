import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";

/**
 * Surfaces that are open over one another, in the order they opened. The
 * last one is in front.
 */
export interface LayerStack {
  /** Adds a layer on top; the returned function takes it out again. */
  push: (id: symbol) => () => void;
  subscribe: (listener: () => void) => () => void;
  /** The frontmost layer, or null when none is open. */
  top: () => symbol | null;
}

/**
 * Creates an independent stack of layers.
 *
 * @returns An empty stack
 */
export function createLayerStack(): LayerStack {
  let layers: readonly symbol[] = [];
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());

  return {
    push(id) {
      layers = [...layers, id];
      emit();

      return () => {
        layers = layers.filter((layer) => layer !== id);
        emit();
      };
    },
    subscribe(listener) {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    top() {
      return layers[layers.length - 1] ?? null;
    },
  };
}

/**
 * Keeps this component on `stack` while it is mounted. It joins before
 * paint, so the first frame already shows who is in front.
 *
 * @param stack - Stack to join
 * @returns True while this component is the frontmost layer
 */
export function useLayer(stack: LayerStack): boolean {
  const [id] = useState(() => Symbol("layer"));
  const top = useSyncExternalStore(stack.subscribe, stack.top, stack.top);

  useLayoutEffect(() => stack.push(id), [id, stack]);

  return top === id;
}

/** Every open sheet and slide-up page, so Escape reaches the front one only. */
const surfaces = createLayerStack();

/**
 * Escape closes the frontmost open sheet or page and nothing beneath it.
 *
 * A surface that cannot be closed right now (`onEscape` is null, e.g. while
 * it is saving) still holds its place in front, so the key does nothing
 * rather than closing whatever lies under it. Escape that ends an IME
 * composition, or that an inner control already handled, is left alone.
 *
 * @param open - Whether the surface is open
 * @param onEscape - Close handler, or null while closing is unavailable
 */
export function useEscapeToClose(
  open: boolean,
  onEscape: (() => void) | null,
): void {
  const [id] = useState(() => Symbol("surface"));
  const handleEscape = useEffectEvent((event: KeyboardEvent) => {
    if (onEscape) {
      event.preventDefault();
      onEscape();
    }
  });

  useEffect(() => {
    if (!open) {
      return;
    }

    const pop = surfaces.push(id);
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.isComposing &&
        !event.defaultPrevented &&
        surfaces.top() === id
      ) {
        handleEscape(event);
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      pop();
    };
  }, [id, open]);
}
