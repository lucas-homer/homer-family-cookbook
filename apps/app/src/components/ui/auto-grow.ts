import * as React from "react";
import { Platform, type TextInput } from "react-native";

/**
 * Multiline fields grow to fit their text, so long titles, ingredients and steps
 * show in full and the page scrolls instead of the field.
 *
 * iOS and Android already size a multiline TextInput to its text. On the web it
 * is a <textarea> with a fixed height that scrolls inside itself, so there we set
 * its height from scrollHeight whenever the text or the field's width changes
 * (a ResizeObserver also catches a field that was hidden on another tab).
 *
 * Pass the returned ref to the TextInput, with `autoGrowProps`.
 */
export function useAutoGrow(value: string | undefined) {
  const ref = React.useRef<React.ComponentRef<typeof TextInput>>(null);

  const fit = React.useCallback(() => {
    const node = ref.current as unknown as HTMLTextAreaElement | null;
    if (!node?.style || node.clientWidth === 0) return;
    node.style.height = "auto";
    // scrollHeight leaves out the border; offsetHeight - clientHeight adds it back.
    node.style.height = `${node.scrollHeight + node.offsetHeight - node.clientHeight}px`;
  }, []);

  React.useLayoutEffect(() => {
    if (Platform.OS === "web") fit();
  }, [value, fit]);

  React.useEffect(() => {
    if (Platform.OS !== "web" || typeof ResizeObserver === "undefined") return;
    const node = ref.current as unknown as HTMLTextAreaElement | null;
    if (!node?.style) return;
    let width = node.clientWidth;
    const observer = new ResizeObserver(() => {
      if (node.clientWidth === width) return;
      width = node.clientWidth;
      fit();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [fit]);

  return ref;
}

/**
 * Web: start at one row (a textarea defaults to two) and never show an inner
 * scrollbar. Native multiline fields already grow, so nothing changes there.
 */
export const autoGrowProps: { numberOfLines?: number; style?: object } =
  Platform.OS === "web" ? { numberOfLines: 1, style: { overflow: "hidden", resize: "none" } } : {};
