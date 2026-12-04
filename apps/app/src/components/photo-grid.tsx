import * as React from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Image,
  LayoutAnimation,
  PanResponder,
  Platform,
  Pressable,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
} from "react-native";
import { Icon, Text } from "@/components/ui";
import { useTheme } from "@/theme/use-theme";

// The recipe form's Photos: a grid of thumbnails. Tap one to crop it (videos
// play instead), press and hold then drag to change the order (on the web, just
// drag), x removes. The first photo is the cover. Built on PanResponder +
// Animated like the swipe rows, so it needs no native module and runs on the
// web. Every gesture is also a VoiceOver action.

export type GridItem = {
  key: string;
  uri: string;
  kind: "photo" | "video";
  /** A video that plays when tapped (saved ones; a new recipe's videos don't yet). */
  playable?: boolean;
  /** Uploading or cropping: shows a spinner and can't be dragged. */
  busy?: boolean;
};

type Props = {
  items: GridItem[];
  onTap: (item: GridItem) => void;
  onRemove: (item: GridItem) => void;
  /** The whole list in its new order, after a drag or a Move action. */
  onReorder: (keys: string[]) => void;
  onAdd?: () => void;
  /** Shown on the add tile while something uploads. */
  adding?: boolean;
  max?: number;
};

/** The scrolling screen around a grid: told when a drag starts and ends, so the
 *  page doesn't scroll away under the finger (see RecipeForm). */
export const PhotoDragScrollLock = React.createContext<(dragging: boolean) => void>(() => {});

const GAP = 10;
const HOLD_MS = 280;
const SLOP = 8;

const move = <T,>(list: T[], from: number, to: number) => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
};

const animateNext = () => {
  if (Platform.OS !== "web") LayoutAnimation.configureNext(LayoutAnimation.create(180, "easeInEaseOut", "opacity"));
};

export function PhotoGrid({ items, onTap, onRemove, onReorder, onAdd, adding, max = 12 }: Props) {
  const [width, setWidth] = React.useState(0);
  const lockScroll = React.useContext(PhotoDragScrollLock);
  // While dragging, the grid shows this order (the dragged one as an empty
  // slot) and a lifted copy follows the finger. The order goes to onReorder on release.
  const orderRef = React.useRef<string[] | null>(null);
  const [order, setOrder] = React.useState<string[] | null>(null);
  const [dragging, setDragging] = React.useState<string | null>(null);
  const [drag] = React.useState(() => new Animated.ValueXY());
  const [lift] = React.useState(() => new Animated.Value(0));
  const shown = React.useMemo(() => {
    if (!order) return items;
    const byKey = new Map(items.map((i) => [i.key, i]));
    return order.map((k) => byKey.get(k)).filter((i): i is GridItem => !!i);
  }, [items, order]);

  const cols = width ? Math.max(3, Math.floor((width + GAP) / 130)) : 3;
  // Floor it: an exact fit can round a hair over the width, and flex-wrap then
  // puts the last tile of a row on the next one, out of step with slot().
  const size = width ? Math.floor((width - GAP * (cols - 1)) / cols) : 0;
  const height = Math.round(size * 0.78);
  const slot = (i: number) => ({ x: (i % cols) * (size + GAP), y: Math.floor(i / cols) * (height + GAP) });
  const coverKey = shown.find((i) => i.kind === "photo")?.key;
  const lifted = dragging ? items.find((i) => i.key === dragging) : undefined;

  const moveBy = (item: GridItem, by: -1 | 1) => {
    const from = items.findIndex((i) => i.key === item.key);
    const to = from + by;
    if (to < 0 || to >= items.length) return;
    animateNext();
    onReorder(move(items, from, to).map((i) => i.key));
    AccessibilityInfo.announceForAccessibility?.(`Moved to ${to + 1} of ${items.length}`);
  };

  const startDrag = (item: GridItem, startIndex: number) => {
    orderRef.current = items.map((i) => i.key);
    setOrder(orderRef.current);
    setDragging(item.key);
    lockScroll(true);
    drag.setValue(slot(startIndex));
    Animated.spring(lift, { toValue: 1, useNativeDriver: false, speed: 30 }).start();
  };
  const dragTo = (item: GridItem, startIndex: number, dx: number, dy: number) => {
    const start = slot(startIndex);
    drag.setValue({ x: start.x + dx, y: start.y + dy });
    const cx = start.x + size / 2 + dx;
    const cy = start.y + height / 2 + dy;
    const col = Math.min(cols - 1, Math.max(0, Math.floor((cx + GAP / 2) / (size + GAP))));
    const row = Math.max(0, Math.floor((cy + GAP / 2) / (height + GAP)));
    const target = Math.min(items.length - 1, row * cols + col);
    const o = orderRef.current;
    if (!o) return;
    const from = o.indexOf(item.key);
    if (from === target) return;
    animateNext();
    orderRef.current = move(o, from, target);
    setOrder(orderRef.current);
  };
  const endDrag = (item: GridItem) => {
    lockScroll(false);
    const o = orderRef.current;
    const at = o ? o.indexOf(item.key) : 0;
    Animated.parallel([
      Animated.spring(drag, { toValue: slot(Math.max(0, at)), useNativeDriver: false, speed: 24, overshootClamping: true }),
      Animated.timing(lift, { toValue: 0, duration: 140, useNativeDriver: false }),
    ]).start(() => {
      orderRef.current = null;
      setDragging(null);
      setOrder(null);
    });
    if (o && o.join() !== items.map((i) => i.key).join()) onReorder(o);
  };

  return (
    <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
      {width ? (
        <View className="flex-row flex-wrap" style={{ gap: GAP }}>
          {shown.map((item, index) => (
            <Thumb
              key={item.key}
              item={item}
              index={index}
              count={shown.length}
              width={size}
              height={height}
              cover={item.key === coverKey}
              dragging={dragging === item.key}
              onTap={() => onTap(item)}
              onRemove={() => onRemove(item)}
              onMoveBy={(by) => moveBy(item, by)}
              onDragStart={(startIndex) => startDrag(item, startIndex)}
              onDragMove={(startIndex, dx, dy) => dragTo(item, startIndex, dx, dy)}
              onDragEnd={() => endDrag(item)}
            />
          ))}
          {onAdd && items.length < max ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={items.length ? "Add another photo or video" : "Add a photo or video"}
              onPress={onAdd}
              disabled={adding}
              className="items-center justify-center rounded-card border-2 border-dashed border-border/20 active:opacity-70"
              style={{ width: size, height }}
            >
              {adding ? <ActivityIndicator /> : <Icon name="plus" size={22} color="mutedForeground" />}
            </Pressable>
          ) : null}
          {lifted ? (
            <Animated.View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: size,
                height,
                zIndex: 20,
                transform: [{ translateX: drag.x }, { translateY: drag.y }, { scale: lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }],
                shadowColor: "#000",
                shadowOpacity: 0.3,
                shadowRadius: 14,
                shadowOffset: { width: 0, height: 10 },
                elevation: 8,
              }}
            >
              <Face item={lifted} cover={lifted.key === coverKey} />
            </Animated.View>
          ) : null}
        </View>
      ) : null}
      {items.length ? (
        <Text variant="caption" className="mt-2.5 font-normal">
          {items.length > 1
            ? Platform.OS === "web"
              ? "Click a photo to crop it. Drag to change the order. The first photo is the cover."
              : "Tap a photo to crop it. Hold and drag to change the order. The first photo is the cover."
            : Platform.OS === "web"
              ? "Click the photo to crop it."
              : "Tap the photo to crop it."}
        </Text>
      ) : null}
    </View>
  );
}

/** A thumbnail's picture, cover label and busy spinner. */
function Face({ item, cover }: { item: GridItem; cover: boolean }) {
  const { colors } = useTheme();
  return (
    <View className="h-full w-full overflow-hidden rounded-card bg-muted">
      {item.kind === "photo" ? (
        <Image source={{ uri: item.uri }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
      ) : (
        <View className="h-full w-full items-center justify-center bg-foreground/80">
          <Icon name="play" size={22} color="#ffffff" filled />
        </View>
      )}
      {item.busy ? (
        <View className="absolute inset-0 items-center justify-center bg-black/35">
          <ActivityIndicator color={colors.primaryForeground} />
        </View>
      ) : null}
      {cover ? (
        <View className="absolute bottom-1.5 left-1.5 rounded-full bg-black/60 px-2 py-0.5">
          <Text className="text-[11px] font-semibold text-white">Cover</Text>
        </View>
      ) : null}
    </View>
  );
}

type ThumbProps = {
  item: GridItem;
  index: number;
  count: number;
  width: number;
  height: number;
  cover: boolean;
  dragging: boolean;
  onTap: () => void;
  onRemove: () => void;
  onMoveBy: (by: -1 | 1) => void;
  onDragStart: (startIndex: number) => void;
  onDragMove: (startIndex: number, dx: number, dy: number) => void;
  onDragEnd: () => void;
};

function Thumb(props: ThumbProps) {
  const { item, index, count, width, height, cover, dragging } = props;
  // The latest props, for the responder made once below.
  const latest = React.useRef(props);
  React.useLayoutEffect(() => {
    latest.current = props;
  });
  const state = React.useRef({ timer: null as ReturnType<typeof setTimeout> | null, active: false, moved: false, startIndex: 0 });

  const begin = () => {
    const s = state.current;
    s.active = true;
    s.startIndex = latest.current.index;
    latest.current.onDragStart(s.startIndex);
  };
  const finish = (tap: boolean) => {
    const s = state.current;
    if (s.timer) clearTimeout(s.timer);
    s.timer = null;
    if (s.active) {
      s.active = false;
      latest.current.onDragEnd();
    } else if (tap && !s.moved && !latest.current.item.busy) {
      latest.current.onTap();
    }
  };

  const responder = React.useMemo(
    () =>
      // The refs are read only in the gesture callbacks, never during render.
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          const s = state.current;
          s.moved = false;
          if (latest.current.item.busy || latest.current.count < 2 || Platform.OS === "web") return;
          s.timer = setTimeout(begin, HOLD_MS);
        },
        onPanResponderMove: (_e, g) => {
          const s = state.current;
          if (!s.active) {
            if (Math.abs(g.dx) > SLOP || Math.abs(g.dy) > SLOP) {
              s.moved = true;
              if (s.timer) clearTimeout(s.timer);
              s.timer = null;
              // A mouse drags at once; a finger that moves before the hold scrolls the page instead.
              if (Platform.OS === "web" && !latest.current.item.busy && latest.current.count > 1) begin();
            }
            if (!s.active) return;
          }
          latest.current.onDragMove(s.startIndex, g.dx, g.dy);
        },
        onPanResponderRelease: () => finish(true),
        onPanResponderTerminate: () => finish(false),
        // Once dragging, keep the finger: the page mustn't scroll away under it.
        onPanResponderTerminationRequest: () => !state.current.active,
        onShouldBlockNativeResponder: () => true,
      }),
    // Made once; reads the latest props through refs.
    [],
  );

  const name = item.kind === "video" ? "Video" : "Photo";
  const actions = [
    ...(item.kind === "photo" ? [{ name: "activate", label: "Crop" }] : item.playable ? [{ name: "activate", label: "Play" }] : []),
    ...(index > 0 ? [{ name: "earlier", label: "Move earlier" }] : []),
    ...(index < count - 1 ? [{ name: "later", label: "Move later" }] : []),
    { name: "remove", label: "Remove" },
  ];
  const onAction = (e: AccessibilityActionEvent) => {
    const a = e.nativeEvent.actionName;
    if (a === "activate") props.onTap();
    else if (a === "earlier") props.onMoveBy(-1);
    else if (a === "later") props.onMoveBy(1);
    else if (a === "remove") props.onRemove();
  };

  return (
    <View
      style={{ width, height, ...(Platform.OS === "web" ? ({ cursor: "grab", userSelect: "none" } as object) : null) }}
      accessible
      accessibilityRole="button"
      accessibilityLabel={`${name} ${index + 1} of ${count}${cover ? ", cover" : ""}`}
      accessibilityHint={item.kind === "photo" ? "Crops the photo" : undefined}
      accessibilityActions={actions}
      onAccessibilityAction={onAction}
      {...responder.panHandlers}
    >
      {/* Stays mounted while dragging, only hidden: the finger's touch began on
          one of these views, and iOS stops sending its moves and release if
          that view goes away, which left the photo stuck lifted. */}
      <View style={{ width: "100%", height: "100%", opacity: dragging ? 0 : 1 }} pointerEvents={dragging ? "none" : "auto"}>
        <Face item={item} cover={cover} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${name.toLowerCase()} ${index + 1}`}
          hitSlop={8}
          onPress={props.onRemove}
          className="absolute right-1.5 top-1.5 h-7 w-7 items-center justify-center rounded-full bg-black/55"
        >
          <Icon name="x" size={14} strokeWidth={2.6} color="#ffffff" />
        </Pressable>
      </View>
      {dragging ? (
        // Where it will land.
        <View pointerEvents="none" className="absolute inset-0 rounded-card border-2 border-dashed border-primary/50 bg-primary/5" />
      ) : null}
    </View>
  );
}
