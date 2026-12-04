import * as React from "react";
import { Animated, Dimensions, Keyboard, Platform, View, type KeyboardEvent, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";

// A list's last row ("Add ingredient", "Add step") sticks to the bottom of the
// screen while the rest of the list runs below the fold, like CSS
// `position: sticky; bottom: 0`, and settles back under the list once you scroll
// to its end. One implementation for iOS and web: the row moves up with a
// transform driven by the scroll position.

type Scope = {
  scrollY: Animated.Value;
  /** Height of the scroll view. */
  viewport: number;
  /** Space at the bottom of the scroll view that something else covers (Dictate pill, home bar). */
  floor: number;
  /** The scroll view's content, which list positions are measured against. */
  content: React.ComponentRef<typeof View> | null;
  /** Off while the keyboard is up, so the row never covers the field being typed in. */
  on: boolean;
  /** Push the last known scroll offset again, so a newly attached transform starts from it. */
  refresh: () => void;
};

const StickyScope = React.createContext<Scope | null>(null);

const native = Platform.OS !== "web";

/** For the screen's scroll view: spread `scrollProps` on an Animated.ScrollView, pass `setContent` as the ref of a View that wraps all of its content and `setFrame` as the ref of a View that wraps the scroll view itself, and wrap it in `<StickyScope.Provider value={scope}>`. */
export function useStickyFooterScope(floor: number) {
  const [scrollY] = React.useState(() => new Animated.Value(0));
  const [content, setContent] = React.useState<React.ComponentRef<typeof View> | null>(null);
  const [frame, setFrame] = React.useState<React.ComponentRef<typeof View> | null>(null);
  const [viewport, setViewport] = React.useState(0);
  const keyboard = useKeyboardShown();

  // JS-driven on purpose: the transform is rebuilt whenever the list, the window
  // or the keyboard changes, and a natively driven value only reaches a new
  // transform on the next scroll event, which left the row in the wrong place
  // after rotating or hiding the keyboard. One translate per frame is cheap.
  const onScroll = React.useMemo(() => Animated.event<NativeSyntheticEvent<NativeScrollEvent>>([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: false }), [scrollY]);
  const lastY = React.useRef(0);
  React.useEffect(() => {
    const id = scrollY.addListener(({ value }) => {
      lastY.current = value;
    });
    return () => scrollY.removeListener(id);
  }, [scrollY]);
  // iOS can move the page without a scroll event (the keyboard going away, a
  // rotation), so read the real offset from where the content sits in the window.
  const sync = React.useCallback(() => {
    if (!frame || !content) return;
    frame.measureInWindow((_x, top) =>
      content.measureInWindow((_cx, contentTop) => {
        const y = top - contentTop;
        if (Number.isFinite(y)) scrollY.setValue(y);
      }),
    );
  }, [frame, content, scrollY]);
  React.useEffect(() => {
    if (keyboard || !native) return;
    sync();
    const later = setTimeout(sync, 350);
    return () => clearTimeout(later);
  }, [keyboard, viewport, sync]);
  const reset = React.useCallback(() => {
    lastY.current = 0;
    scrollY.setValue(0);
  }, [scrollY]);
  const onLayout = React.useCallback((e: LayoutChangeEvent) => setViewport(e.nativeEvent.layout.height), []);
  const refresh = React.useCallback(() => scrollY.setValue(lastY.current), [scrollY]);

  const scope = React.useMemo<Scope>(
    () => ({ scrollY, viewport, floor, content, on: !keyboard && viewport > 0, refresh }),
    [scrollY, viewport, floor, content, keyboard, refresh],
  );

  return { scope, setContent, setFrame, scrollProps: { onScroll, onLayout, scrollEventThrottle: 16 }, reset };
}

export { StickyScope };

/** A card whose `footer` sticks to the bottom of the screen while the card runs past it. */
export function StickyFooterCard({ children, footer, className }: { children: React.ReactNode; footer: React.ReactNode; className?: string }) {
  const scope = React.useContext(StickyScope);
  const card = React.useRef<React.ComponentRef<typeof View>>(null);
  const [box, setBox] = React.useState<{ top: number; bottom: number } | null>(null);
  const [footerHeight, setFooterHeight] = React.useState(0);

  const measure = React.useCallback(() => {
    const target = scope?.content;
    if (!target || !card.current) return;
    card.current.measureLayout(target, (_x, y, _w, h) =>
      setBox((b) => (b && Math.abs(b.top - y) < 0.5 && Math.abs(b.bottom - (y + h)) < 0.5 ? b : { top: y, bottom: y + h })),
    );
  }, [scope?.content]);
  // Measure again once the scroll content is known, and when the footer turns back on (rows may have grown while typing).
  // Also after the window changes size (rotation): rows rewrap over a few layout
  // passes, so look again once they've settled.
  const on = scope?.on;
  const viewport = scope?.viewport;
  React.useEffect(() => {
    if (on === false) return;
    measure();
    const later = setTimeout(measure, 350);
    return () => clearTimeout(later);
  }, [measure, on, viewport]);

  const motion = React.useMemo(() => {
    if (!scope) return null;
    // Resting (keyboard up, or the card fits): still an animated node that is 0,
    // because swapping a natively driven transform for a plain 0 can leave the
    // row where it last was.
    const rest = { translateY: scope.scrollY.interpolate({ inputRange: [0, 1], outputRange: [0, 0] }), lifted: scope.scrollY.interpolate({ inputRange: [0, 1], outputRange: [0, 0] }) };
    if (!scope.on || !box || !footerHeight) return rest;
    // How far the footer may rise: up to the top of the card, never above it.
    const rise = box.bottom - box.top - footerHeight;
    if (rise < 1) return rest;
    // Scroll position at which the card's bottom meets the visible bottom.
    const settled = box.bottom - (scope.viewport - scope.floor);
    return {
      translateY: scope.scrollY.interpolate({ inputRange: [settled - rise, settled], outputRange: [-rise, 0], extrapolate: "clamp" }),
      lifted: scope.scrollY.interpolate({ inputRange: [settled - 6, settled], outputRange: [1, 0], extrapolate: "clamp" }),
    };
  }, [scope, box, footerHeight]);
  // A new transform (after rotating, opening a filled form, rows growing) only
  // takes effect on the next scroll event, so send the current offset now.
  const refresh = scope?.refresh;
  React.useEffect(() => {
    refresh?.();
  }, [motion, refresh]);

  return (
    <View ref={card} collapsable={false} onLayout={measure} className={className}>
      {children}
      {/* className does not apply to Animated.View, so the surfaces are inner Views. */}
      <Animated.View onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)} style={{ zIndex: 1, transform: [{ translateY: motion?.translateY ?? 0 }] }}>
        {/* A soft shadow above the row while it floats over the list. */}
        <Animated.View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: motion?.lifted ?? 0 }}>
          <View className="flex-1 bg-card" style={{ boxShadow: "0 -6px 14px rgba(0,0,0,0.12)" }} />
        </Animated.View>
        <View className="border-t border-border/10 bg-card">{footer}</View>
      </Animated.View>
    </View>
  );
}

function useKeyboardShown() {
  const [shown, setShown] = React.useState(false);
  React.useEffect(() => {
    if (!native) return;
    // Up means it covers a real part of the screen: the iPad hide-keyboard key can
    // leave the field focused with only a thin bar (or nothing) showing, and that
    // case doesn't always send keyboardDidHide.
    const update = (e?: KeyboardEvent) => {
      const end = e?.endCoordinates;
      const covers = end ? Dimensions.get("window").height - end.screenY : 0;
      setShown(covers > 120);
    };
    const subs = (["keyboardWillShow", "keyboardDidShow", "keyboardDidHide", "keyboardDidChangeFrame"] as const).map((name) => Keyboard.addListener(name, update));
    return () => subs.forEach((sub) => sub.remove());
  }, []);
  return shown;
}
