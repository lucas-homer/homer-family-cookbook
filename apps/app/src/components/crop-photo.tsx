import { StatusBar } from "expo-status-bar";
import * as React from "react";
import { ActivityIndicator, Alert, Image, Modal, PanResponder, Platform, Pressable, View, type GestureResponderEvent, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, Text } from "@/components/ui";
import { cropPhoto, localImage, rotatePhoto } from "@/lib/media";
import type * as ImagePicker from "expo-image-picker";

// Crop a photo: the whole photo fits the screen and a box marks what's kept.
// Drag inside the box to move it, a corner to resize it, pinch to zoom (the box
// gets smaller as you spread your fingers). Shapes lock the box's proportions.
// Rotate turns the photo a quarter turn; Reset goes back to the whole photo.
// PanResponder only, so it runs the same on the web (drag with the mouse,
// scroll or pinch the trackpad to zoom).

type Shape = "Free" | "Original" | "Square" | "4:3" | "16:9";
const SHAPES: Shape[] = ["Free", "Original", "Square", "4:3", "16:9"];
type Rect = { x: number; y: number; w: number; h: number };
type Source = { uri: string; width: number; height: number };

const HANDLE = 34;
const MIN = 60;

const ratioOf = (shape: Shape, src: Source) =>
  shape === "Free" ? null : shape === "Original" ? src.width / src.height : shape === "Square" ? 1 : shape === "4:3" ? 4 / 3 : 16 / 9;

/** The biggest box of this ratio, centered on the photo (the whole photo for Free). */
const fullBox = (src: Source, ratio: number | null): Rect => {
  if (!ratio) return { x: 0, y: 0, w: src.width, h: src.height };
  let w = src.width;
  let h = w / ratio;
  if (h > src.height) {
    h = src.height;
    w = h * ratio;
  }
  return { x: (src.width - w) / 2, y: (src.height - h) / 2, w, h };
};

const clampBox = (r: Rect, src: Source): Rect => {
  const w = Math.min(r.w, src.width);
  const h = Math.min(r.h, src.height);
  return { w, h, x: Math.min(Math.max(0, r.x), src.width - w), y: Math.min(Math.max(0, r.y), src.height - h) };
};

const distance = (e: GestureResponderEvent) => {
  const [a, b] = e.nativeEvent.touches;
  return a && b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0;
};

type Props = {
  /** The photo to crop: a local file, or a saved photo's original on the server. */
  uri: string | null;
  onCancel: () => void;
  onDone: (cropped: ImagePicker.ImagePickerAsset) => void | Promise<void>;
};

export function CropPhoto({ uri, onCancel, onDone }: Props) {
  return (
    <Modal visible={!!uri} animationType="slide" presentationStyle="fullScreen" onRequestClose={onCancel} supportedOrientations={["portrait", "landscape"]}>
      <StatusBar style="light" />
      {uri ? <Cropper key={uri} uri={uri} onCancel={onCancel} onDone={onDone} /> : null}
    </Modal>
  );
}

function Cropper({ uri, onCancel, onDone }: { uri: string; onCancel: () => void; onDone: Props["onDone"] }) {
  const insets = useSafeAreaInsets();
  const [original, setOriginal] = React.useState<Source | null>(null);
  const [src, setSrc] = React.useState<Source | null>(null);
  const [shape, setShape] = React.useState<Shape>("Free");
  const [box, setBox] = React.useState<Rect>({ x: 0, y: 0, w: 1, h: 1 });
  const [area, setArea] = React.useState({ width: 0, height: 0 });
  const [busy, setBusy] = React.useState<"rotate" | "save" | null>(null);

  // Read through a ref: the parent passes a new function on every render (a
  // rotation re-renders it), and loading again would reset the box.
  const cancel = React.useRef(onCancel);
  React.useLayoutEffect(() => {
    cancel.current = onCancel;
  });

  React.useEffect(() => {
    let live = true;
    localImage(uri)
      .then(
        (local) =>
          new Promise<Source>((resolve, reject) => Image.getSize(local, (width, height) => resolve({ uri: local, width, height }), reject)),
      )
      .then((s) => {
        if (!live) return;
        setOriginal(s);
        setSrc(s);
        setBox(fullBox(s, null));
      })
      .catch(() => {
        if (!live) return;
        Alert.alert("Couldn't open the photo", "Check your connection and try again.");
        cancel.current();
      });
    return () => {
      live = false;
    };
  }, [uri]);

  // The photo fits the area; scale turns photo pixels into points on screen.
  const scale = src && area.width ? Math.min(area.width / src.width, area.height / src.height) : 0;
  const shownW = src ? src.width * scale : 0;
  const shownH = src ? src.height * scale : 0;
  const left = (area.width - shownW) / 2;
  const top = (area.height - shownH) / 2;

  // The responder is made once; it reads what it needs through this ref.
  const live = React.useRef({ src, box, scale, left, top, ratio: null as number | null });
  React.useLayoutEffect(() => {
    live.current = { src, box, scale, left, top, ratio: src ? ratioOf(shape, src) : null };
  });
  const gesture = React.useRef({ mode: "none" as "none" | "move" | "nw" | "ne" | "sw" | "se" | "pinch", start: box, dist: 0 });

  const pan = React.useMemo(
    () =>
      // The refs are read only in the gesture callbacks, never during render.
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          const { box: b, scale: s, left: l, top: t } = live.current;
          const g = gesture.current;
          g.start = b;
          if (e.nativeEvent.touches.length >= 2) {
            g.mode = "pinch";
            g.dist = distance(e);
            return;
          }
          const px = e.nativeEvent.locationX;
          const py = e.nativeEvent.locationY;
          // Corners first (a generous target), then inside the box.
          const bx = l + b.x * s;
          const by = t + b.y * s;
          const bw = b.w * s;
          const bh = b.h * s;
          const near = (x: number, y: number) => Math.abs(px - x) < HANDLE && Math.abs(py - y) < HANDLE;
          g.mode = near(bx, by) ? "nw" : near(bx + bw, by) ? "ne" : near(bx, by + bh) ? "sw" : near(bx + bw, by + bh) ? "se" : "move";
        },
        onPanResponderMove: (e, d) => {
          const { src: s0, scale: s, ratio } = live.current;
          if (!s0 || !s) return;
          const g = gesture.current;
          if (e.nativeEvent.touches.length >= 2) {
            if (g.mode !== "pinch") {
              g.mode = "pinch";
              g.start = live.current.box;
              g.dist = distance(e);
              return;
            }
            const now = distance(e);
            if (!g.dist || !now) return;
            // Spreading zooms in: the box shrinks around its middle.
            const f = g.dist / now;
            const min = MIN / s;
            const w = Math.max(min, Math.min(s0.width, g.start.w * f));
            const h = ratio ? w / ratio : Math.max(min, Math.min(s0.height, g.start.h * f));
            const fitted = ratio && h > s0.height ? { w: s0.height * ratio, h: s0.height } : { w, h };
            const cx = g.start.x + g.start.w / 2;
            const cy = g.start.y + g.start.h / 2;
            setBox(clampBox({ x: cx - fitted.w / 2, y: cy - fitted.h / 2, w: fitted.w, h: fitted.h }, s0));
            return;
          }
          if (g.mode === "pinch" || g.mode === "none") return;
          const dx = d.dx / s;
          const dy = d.dy / s;
          const b = g.start;
          if (g.mode === "move") {
            setBox(clampBox({ ...b, x: b.x + dx, y: b.y + dy }, s0));
            return;
          }
          // Resize from a corner; the opposite corner stays put.
          const min = MIN / s;
          const west = g.mode === "nw" || g.mode === "sw";
          const north = g.mode === "nw" || g.mode === "ne";
          const fixedX = west ? b.x + b.w : b.x;
          const fixedY = north ? b.y + b.h : b.y;
          const maxW = west ? fixedX : s0.width - fixedX;
          const maxH = north ? fixedY : s0.height - fixedY;
          let w = Math.min(maxW, Math.max(min, b.w + (west ? -dx : dx)));
          let h = Math.min(maxH, Math.max(min, b.h + (north ? -dy : dy)));
          if (ratio) {
            // Follow whichever way the finger went further, then fit.
            if (w / ratio > h) h = w / ratio;
            else w = h * ratio;
            if (w > maxW) {
              w = maxW;
              h = w / ratio;
            }
            if (h > maxH) {
              h = maxH;
              w = h * ratio;
            }
          }
          setBox({ x: west ? fixedX - w : fixedX, y: north ? fixedY - h : fixedY, w, h });
        },
        onPanResponderRelease: () => void (gesture.current.mode = "none"),
        onPanResponderTerminate: () => void (gesture.current.mode = "none"),
        onPanResponderTerminationRequest: () => false,
      }),
    [],
  );

  // A mouse wheel or trackpad pinch zooms on the web.
  const onWheel = (e: { deltaY: number; preventDefault?: () => void }) => {
    if (!src || !scale) return;
    e.preventDefault?.();
    const ratio = ratioOf(shape, src);
    const f = Math.exp(e.deltaY / 400);
    const min = MIN / scale;
    let w = Math.max(min, Math.min(src.width, box.w * f));
    let h = ratio ? w / ratio : Math.max(min, Math.min(src.height, box.h * f));
    if (ratio && h > src.height) {
      h = src.height;
      w = h * ratio;
    }
    setBox(clampBox({ x: box.x + box.w / 2 - w / 2, y: box.y + box.h / 2 - h / 2, w, h }, src));
  };

  const pick = (s: Shape) => {
    if (!src) return;
    setShape(s);
    const ratio = ratioOf(s, src);
    if (!ratio) return;
    // Keep the middle of the current box, as big as fits.
    let w = box.w;
    let h = w / ratio;
    if (h > box.h) {
      h = box.h;
      w = h * ratio;
    }
    if (w < MIN / (scale || 1)) {
      const full = fullBox(src, ratio);
      w = full.w;
      h = full.h;
    }
    setBox(clampBox({ x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h }, src));
  };

  const rotate = async () => {
    if (!src || busy) return;
    setBusy("rotate");
    try {
      const turned = await rotatePhoto(src.uri);
      setSrc(turned);
      setBox(fullBox(turned, ratioOf(shape, turned)));
    } catch {
      Alert.alert("Couldn't rotate it", "Try again.");
    } finally {
      setBusy(null);
    }
  };

  const reset = () => {
    if (!original) return;
    setSrc(original);
    setShape("Free");
    setBox(fullBox(original, null));
  };

  const done = async () => {
    if (!src || busy) return;
    setBusy("save");
    try {
      const cropped = await cropPhoto(src.uri, { originX: box.x, originY: box.y, width: box.w, height: box.h });
      await onDone(cropped);
    } catch {
      Alert.alert("Couldn't crop it", "Try again.");
      setBusy(null);
    }
  };

  const changed = !!src && !!original && (src !== original || box.x > 0.5 || box.y > 0.5 || Math.abs(box.w - src.width) > 0.5 || Math.abs(box.h - src.height) > 0.5);
  const bx = left + box.x * scale;
  const by = top + box.y * scale;
  const bw = box.w * scale;
  const bh = box.h * scale;
  const dim = "rgba(12,9,7,0.62)";
  const corner = (style: object) => <View pointerEvents="none" style={[{ position: "absolute", width: 22, height: 22, borderColor: "#fff" }, style]} />;

  return (
    <View style={{ flex: 1, backgroundColor: "#16110e", paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 16) }}>
      <View className="h-[52px] flex-row items-center justify-between px-5" style={{ paddingLeft: insets.left + 20, paddingRight: insets.right + 20 }}>
        <Pressable accessibilityRole="button" onPress={onCancel} hitSlop={10} disabled={busy === "save"}>
          <Text className="text-[17px] text-[#f3ece2]">Cancel</Text>
        </Pressable>
        <Text accessibilityRole="header" className="text-[17px] font-semibold text-[#f3ece2]">
          Crop
        </Text>
        <Pressable accessibilityRole="button" onPress={() => void done()} hitSlop={10} disabled={!src || !!busy}>
          {busy === "save" ? <ActivityIndicator color="#ff6a4d" /> : <Text className="text-[17px] font-bold text-[#ff6a4d]">Done</Text>}
        </Pressable>
      </View>

      <View
        style={{ flex: 1, margin: 16, marginLeft: insets.left + 16, marginRight: insets.right + 16 }}
        onLayout={(e: LayoutChangeEvent) => setArea({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
        {...pan.panHandlers}
        {...(Platform.OS === "web" ? ({ onWheel } as object) : null)}
        accessible
        accessibilityLabel="Crop area"
        accessibilityHint="Drag the box to move it, drag a corner to resize it, or pinch to zoom"
        accessibilityActions={[
          { name: "increment", label: "Zoom in" },
          { name: "decrement", label: "Zoom out" },
        ]}
        onAccessibilityAction={(e) => onWheel({ deltaY: e.nativeEvent.actionName === "increment" ? -120 : 120 })}
        accessibilityRole="adjustable"
      >
        {src && scale ? (
          <>
            <Image pointerEvents="none" source={{ uri: src.uri }} style={{ position: "absolute", left, top, width: shownW, height: shownH }} resizeMode="stretch" />
            {/* Everything outside the box is dimmed. */}
            <View pointerEvents="none" style={{ position: "absolute", left, top, width: shownW, height: by - top, backgroundColor: dim }} />
            <View pointerEvents="none" style={{ position: "absolute", left, top: by + bh, width: shownW, height: top + shownH - by - bh, backgroundColor: dim }} />
            <View pointerEvents="none" style={{ position: "absolute", left, top: by, width: bx - left, height: bh, backgroundColor: dim }} />
            <View pointerEvents="none" style={{ position: "absolute", left: bx + bw, top: by, width: left + shownW - bx - bw, height: bh, backgroundColor: dim }} />
            <View pointerEvents="none" style={{ position: "absolute", left: bx, top: by, width: bw, height: bh, borderWidth: 1, borderColor: "rgba(255,255,255,0.9)" }}>
              {[1, 2].map((k) => (
                <React.Fragment key={k}>
                  <View style={{ position: "absolute", left: (bw * k) / 3, top: 0, bottom: 0, width: 1, backgroundColor: "rgba(255,255,255,0.4)" }} />
                  <View style={{ position: "absolute", top: (bh * k) / 3, left: 0, right: 0, height: 1, backgroundColor: "rgba(255,255,255,0.4)" }} />
                </React.Fragment>
              ))}
              {corner({ left: -3, top: -3, borderLeftWidth: 4, borderTopWidth: 4 })}
              {corner({ right: -3, top: -3, borderRightWidth: 4, borderTopWidth: 4 })}
              {corner({ left: -3, bottom: -3, borderLeftWidth: 4, borderBottomWidth: 4 })}
              {corner({ right: -3, bottom: -3, borderRightWidth: 4, borderBottomWidth: 4 })}
            </View>
          </>
        ) : (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator color="#f3ece2" />
          </View>
        )}
      </View>

      <Text className="mb-3 text-center text-[13px] text-[#b9ada0]">
        {Platform.OS === "web" ? "Drag a corner to resize, drag inside to move. Scroll to zoom." : "Pinch to zoom. Drag the box to move it, or a corner to resize."}
      </Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Shape" className="mb-4 flex-row flex-wrap justify-center gap-2 px-3">
        {SHAPES.map((s) => {
          const on = s === shape;
          return (
            <Pressable
              key={s}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => pick(s)}
              className="h-[34px] items-center justify-center rounded-full px-3.5"
              style={{ backgroundColor: on ? "#ffffff" : "rgba(255,255,255,0.12)" }}
            >
              <Text className="text-[14px] font-semibold" style={{ color: on ? "#1d1a17" : "#f3ece2" }}>
                {s}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View className="flex-row justify-between px-5" style={{ paddingLeft: insets.left + 20, paddingRight: insets.right + 20 }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => void rotate()}
          disabled={!src || !!busy}
          className="h-10 flex-row items-center gap-2 rounded-full px-3.5"
          style={{ backgroundColor: "rgba(255,255,255,0.12)" }}
        >
          {busy === "rotate" ? <ActivityIndicator color="#f3ece2" /> : <Icon name="rotate" size={18} color="#f3ece2" />}
          <Text className="text-[15px] font-semibold text-[#f3ece2]">Rotate</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={reset}
          disabled={!changed || !!busy}
          className="h-10 items-center justify-center rounded-full px-3.5"
          style={{ backgroundColor: "rgba(255,255,255,0.12)", opacity: changed ? 1 : 0.45 }}
        >
          <Text className="text-[15px] font-semibold text-[#f3ece2]">Reset</Text>
        </Pressable>
      </View>
    </View>
  );
}
