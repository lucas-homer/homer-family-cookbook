import { useQueryClient } from "@tanstack/react-query";
import type * as ImagePicker from "expo-image-picker";
import * as React from "react";
import { ActionSheetIOS, Alert, Platform } from "react-native";
import { CropPhoto } from "@/components/crop-photo";
import { MediaViewer } from "@/components/media-viewer";
import { PhotoGrid, type GridItem } from "@/components/photo-grid";
import { AddPhoto } from "@/components/ui";
import { api, ApiError, mediaUrl, originalMediaUrl, type RecipeMedia } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { pickMedia, replaceMedia, uploadMedia, type Source } from "@/lib/media";

// The recipe form's Photos, in New recipe and Edit recipe: tap to crop, hold
// and drag to reorder, x to remove (see PhotoGrid and CropPhoto).

export const MAX_PHOTOS = 12;

/** Camera or library: an action sheet on iOS, the library on the web. */
function chooseSource(add: (source: Source) => void) {
  if (Platform.OS === "web") return add("library");
  if (Platform.OS === "ios") {
    return ActionSheetIOS.showActionSheetWithOptions(
      { options: ["Take Photo or Video", "Choose from Library", "Cancel"], cancelButtonIndex: 2 },
      (i) => (i === 0 ? add("camera") : i === 1 ? add("library") : undefined),
    );
  }
  Alert.alert("Add a photo or video", undefined, [
    { text: "Take Photo or Video", onPress: () => add("camera") },
    { text: "Choose from Library", onPress: () => add("library") },
    { text: "Cancel", style: "cancel" },
  ]);
}

/** Asks before removing; window.confirm on the web, where Alert has no buttons. */
function confirmRemove(kind: "photo" | "video", note: string | undefined, onYes: () => void) {
  const title = kind === "video" ? "Remove this video?" : "Remove this photo?";
  if (Platform.OS === "web") {
    if (window.confirm(note ? `${title}\n\n${note}` : title)) onYes();
    return;
  }
  Alert.alert(title, note, [
    { text: "Cancel", style: "cancel" },
    { text: "Remove", style: "destructive", onPress: onYes },
  ]);
}

const reorderBy = <T,>(list: T[], keyOf: (t: T) => string, keys: string[]) => {
  const byKey = new Map(list.map((t) => [keyOf(t), t]));
  return keys.map((k) => byKey.get(k)).filter((t): t is T => !!t);
};

// ---------- New recipe: photos wait on the phone until Save ----------

export type PendingPhoto = {
  key: string;
  asset: ImagePicker.ImagePickerAsset;
  /** The photo before it was cropped; uploaded too, so a later crop starts from the whole photo. */
  original?: ImagePicker.ImagePickerAsset;
};

let nextKey = 0;
export const pendingPhoto = (asset: ImagePicker.ImagePickerAsset): PendingPhoto => ({ key: `p${++nextKey}`, asset });

/** Uploads a new recipe's photos in order. Returns how many failed. */
export async function uploadPendingPhotos(token: string, recipeId: string, photos: PendingPhoto[]) {
  let failed = 0;
  for (const p of photos) {
    try {
      if (p.original) {
        const first = await uploadMedia(token, recipeId, p.original);
        await replaceMedia(token, recipeId, first.id, p.asset);
      } else {
        await uploadMedia(token, recipeId, p.asset);
      }
    } catch {
      failed++;
    }
  }
  return failed;
}

export function PendingPhotos({ photos, onChange }: { photos: PendingPhoto[]; onChange: (p: PendingPhoto[]) => void }) {
  const [cropping, setCropping] = React.useState<PendingPhoto | null>(null);
  const latest = React.useRef(photos);
  React.useLayoutEffect(() => {
    latest.current = photos;
  });

  const add = async (source: Source) => {
    try {
      const asset = await pickMedia(source);
      if (asset) onChange([...latest.current, pendingPhoto(asset)]);
    } catch (e) {
      Alert.alert("Couldn't add that", e instanceof Error ? e.message : "Something went wrong. Try again.");
    }
  };

  if (!photos.length) return <AddPhoto onPress={() => chooseSource((s) => void add(s))} note="Photos upload when you save" />;

  const items: GridItem[] = photos.map((p) => ({ key: p.key, uri: p.asset.uri, kind: p.asset.type === "video" ? "video" : "photo" }));
  return (
    <>
      <PhotoGrid
        items={items}
        max={MAX_PHOTOS}
        onAdd={() => chooseSource((s) => void add(s))}
        onTap={(item) => {
          const p = photos.find((x) => x.key === item.key);
          if (p && item.kind === "photo") setCropping(p);
        }}
        onRemove={(item) => confirmRemove(item.kind, undefined, () => onChange(latest.current.filter((p) => p.key !== item.key)))}
        onReorder={(keys) => onChange(reorderBy(latest.current, (p) => p.key, keys))}
      />
      <CropPhoto
        uri={cropping ? (cropping.original ?? cropping.asset).uri : null}
        onCancel={() => setCropping(null)}
        onDone={(cropped) => {
          const target = cropping;
          setCropping(null);
          if (!target) return;
          onChange(latest.current.map((p) => (p.key === target.key ? { ...p, asset: cropped, original: p.original ?? p.asset } : p)));
        }}
      />
    </>
  );
}

// ---------- Edit recipe: every change is saved at once ----------

export function SavedPhotos({ recipeId, title, media }: { recipeId: string; title: string; media: RecipeMedia[] }) {
  const { token } = useAuth();
  const client = useQueryClient();
  const [list, setList] = React.useState(media);
  const [busy, setBusy] = React.useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = React.useState(false);
  const [cropping, setCropping] = React.useState<RecipeMedia | null>(null);
  const [viewing, setViewing] = React.useState<number | null>(null);
  const latest = React.useRef(list);
  React.useLayoutEffect(() => {
    latest.current = list;
  });

  // The recipe was refetched (another device, or our own change): follow it.
  const serverKey = media.map((m) => m.id).join();
  const [seen, setSeen] = React.useState(serverKey);
  if (seen !== serverKey) {
    setSeen(serverKey);
    setList(media);
  }

  const refresh = () => {
    for (const key of ["recipe", "library", "recent", "suggestions", "favorites", "tag", "search"]) void client.invalidateQueries({ queryKey: [key] });
  };
  const mark = (id: string, on: boolean) =>
    setBusy((b) => {
      const next = new Set(b);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const failed = (title: string, e: unknown) =>
    Alert.alert(title, e instanceof ApiError && e.status === 0 ? "You're offline. Try again when you're connected." : e instanceof ApiError && e.fieldErrors.form ? e.fieldErrors.form : "Try again in a moment.");

  const add = async (source: Source) => {
    if (!token) return;
    try {
      const asset = await pickMedia(source);
      if (!asset) return;
      setAdding(true);
      const m = await uploadMedia(token, recipeId, asset);
      setList((l) => [...l, m]);
      refresh();
    } catch (e) {
      failed("Couldn't add that", e);
    } finally {
      setAdding(false);
    }
  };

  const remove = (m: RecipeMedia) =>
    confirmRemove(m.kind, "It's removed from the recipe for everyone.", async () => {
      mark(m.id, true);
      try {
        await api.deleteMedia(token!, recipeId, m.id);
        setList((l) => l.filter((x) => x.id !== m.id));
        refresh();
      } catch (e) {
        failed("Couldn't remove it", e);
      } finally {
        mark(m.id, false);
      }
    });

  const reorder = async (ids: string[]) => {
    const before = latest.current;
    setList(reorderBy(before, (m) => m.id, ids));
    try {
      const { media: saved } = await api.reorderMedia(token!, recipeId, ids);
      setList(saved);
      refresh();
    } catch (e) {
      setList(before);
      failed("Couldn't change the order", e);
    }
  };

  const crop = async (target: RecipeMedia, cropped: ImagePicker.ImagePickerAsset) => {
    setCropping(null);
    mark(target.id, true);
    try {
      const m = await replaceMedia(token!, recipeId, target.id, cropped);
      setList((l) => l.map((x) => (x.id === target.id ? m : x)));
      refresh();
    } catch (e) {
      failed("Couldn't save the crop", e);
    } finally {
      mark(target.id, false);
    }
  };

  if (!list.length && !adding) return <AddPhoto label="Add a photo or video" onPress={() => chooseSource((s) => void add(s))} />;

  return (
    <>
      <PhotoGrid
        items={list.map((m) => ({ key: m.id, uri: mediaUrl(m.id), kind: m.kind, playable: true, busy: busy.has(m.id) }))}
        max={MAX_PHOTOS}
        adding={adding}
        onAdd={() => chooseSource((s) => void add(s))}
        onTap={(item) => {
          const m = list.find((x) => x.id === item.key);
          if (!m) return;
          if (m.kind === "photo") setCropping(m);
          else setViewing(list.indexOf(m));
        }}
        onRemove={(item) => {
          const m = list.find((x) => x.id === item.key);
          if (m) remove(m);
        }}
        onReorder={(ids) => void reorder(ids)}
      />
      <CropPhoto uri={cropping ? originalMediaUrl(cropping.id) : null} onCancel={() => setCropping(null)} onDone={(c) => (cropping ? crop(cropping, c) : undefined)} />
      <MediaViewer media={list} index={viewing} title={title} onClose={() => setViewing(null)} />
    </>
  );
}
