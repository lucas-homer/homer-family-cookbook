import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { Platform } from "react-native";
import { API_URL, ApiError, type RecipeMedia } from "./api";

// Adding a photo or video to a recipe: pick or shoot it, then send the file
// itself to POST /api/v1/recipes/:id/media. Limits match the server's.

export const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 95 * 1024 * 1024;

export type Source = "library" | "camera";

const options: ImagePicker.ImagePickerOptions = {
  mediaTypes: ["images", "videos"],
  // Full quality here: photos are resized and compressed once, in shrinkPhoto.
  quality: 1,
  // HEIC photos become JPEG, so they show everywhere, the website included.
  preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  // Keep videos small enough to upload: 720p, up to two minutes.
  videoExportPreset: ImagePicker.VideoExportPreset.H264_1280x720,
  videoQuality: ImagePicker.UIImagePickerControllerQualityType.IFrame1280x720,
  videoMaxDuration: 120,
};

/** Opens the photo library or camera. Returns null if cancelled or permission was refused. */
export async function pickMedia(source: Source): Promise<ImagePicker.ImagePickerAsset | null> {
  if (source === "camera") {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new ApiError(0, "NoPermission", { form: "Allow camera access in Settings to take a photo." });
  }
  const result = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  return result.canceled ? null : (result.assets[0] ?? null);
}

const typeFor = (asset: ImagePicker.ImagePickerAsset) => {
  if (asset.mimeType) return asset.mimeType === "video/mov" ? "video/quicktime" : asset.mimeType;
  if (asset.type === "video") return asset.uri.toLowerCase().endsWith(".mov") ? "video/quicktime" : "video/mp4";
  return asset.uri.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";
};

// Long edge for uploaded photos. Plenty for a phone or iPad screen, and a
// few hundred KB instead of a 4–5 MB camera original.
export const PHOTO_MAX_EDGE = 2000;

/** Resizes a photo to PHOTO_MAX_EDGE on its long edge and re-saves it as JPEG. Videos pass through. */
export async function shrinkPhoto(asset: ImagePicker.ImagePickerAsset): Promise<ImagePicker.ImagePickerAsset> {
  if (asset.type === "video" || !asset.width || !asset.height) return asset;
  const long = Math.max(asset.width, asset.height);
  const scale = Math.min(1, PHOTO_MAX_EDGE / long);
  const context = ImageManipulator.manipulate(asset.uri);
  if (scale < 1) {
    context.resize(asset.width >= asset.height ? { width: Math.round(asset.width * scale) } : { height: Math.round(asset.height * scale) });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
  return { ...asset, uri: saved.uri, width: saved.width, height: saved.height, mimeType: "image/jpeg", fileSize: undefined };
}

// Each step of an upload, in the Metro log, to find where one gets stuck.
const t0 = { at: 0 };
const step = (what: string, extra?: object) => console.log(`upload ${Date.now() - t0.at}ms ${what}`, extra ? JSON.stringify(extra) : "");

export function uploadMedia(token: string, recipeId: string, picked: ImagePicker.ImagePickerAsset): Promise<RecipeMedia> {
  return sendMedia(token, `recipes/${encodeURIComponent(recipeId)}/media`, "POST", picked);
}

/** A cropped photo in place of a saved one. Returns the new media (it has a new id). */
export function replaceMedia(token: string, recipeId: string, mediaId: string, cropped: ImagePicker.ImagePickerAsset): Promise<RecipeMedia> {
  // cropPhoto already sized and saved it; don't compress it twice.
  return sendMedia(token, `recipes/${encodeURIComponent(recipeId)}/media/${encodeURIComponent(mediaId)}`, "PUT", cropped, false);
}

async function sendMedia(token: string, path: string, method: "POST" | "PUT", picked: ImagePicker.ImagePickerAsset, shrink = true): Promise<RecipeMedia> {
  t0.at = Date.now();
  step("picked", { type: picked.type, mimeType: picked.mimeType, width: picked.width, height: picked.height, fileSize: picked.fileSize, uri: picked.uri.slice(-40) });
  const asset = shrink ? await shrinkPhoto(picked) : picked;
  step("shrunk", { width: asset.width, height: asset.height, uri: asset.uri.slice(-40) });
  const video = asset.type === "video";
  const max = video ? MAX_VIDEO_BYTES : MAX_PHOTO_BYTES;
  if (asset.fileSize && asset.fileSize > max) {
    throw new ApiError(400, "TooBig", { form: video ? "That video is too big. Try a shorter clip." : "That photo is too big (over 20 MB)." });
  }
  const q = new URLSearchParams();
  if (asset.width) q.set("width", String(Math.round(asset.width)));
  if (asset.height) q.set("height", String(Math.round(asset.height)));
  const url = `${API_URL}/api/v1/${path}?${q}`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": typeFor(asset), Accept: "application/json" };

  let status: number;
  let text: string;
  try {
    step("sending", { url: url.replace(/\?.*/, "") });
    // fetch with the file as a Blob, on every platform. expo-file-system's
    // legacy uploadAsync crashed the app on iOS (a Swift isolation trap in
    // its background session), before the request ever left the phone.
    const blob = await (await fetch(asset.uri)).blob();
    const res = await fetch(url, { method, headers, body: blob });
    status = res.status;
    text = await res.text();
    step("sent", { status });
  } catch (e) {
    step("failed", { error: String(e) });
    throw new ApiError(0, "Offline", { form: "Couldn't upload. Check your connection and try again." });
  }
  const data = (() => {
    try {
      return JSON.parse(text) as { media?: RecipeMedia; error?: string; fieldErrors?: Record<string, string> };
    } catch {
      return {};
    }
  })();
  if (status !== (method === "POST" ? 201 : 200) || !data.media) {
    const fieldErrors = data.fieldErrors ?? {};
    const message = fieldErrors.file ?? fieldErrors.contentType ?? fieldErrors.form ?? (status === 413 ? "That file is too big." : "Couldn't upload. Try again.");
    throw new ApiError(status, data.error ?? "ServerError", { form: message });
  }
  return data.media;
}

// Long edge for photos sent to be read. Enough for handwriting, and small
// enough that four pages upload quickly on a phone connection.
const READ_EDGE = 1600;

/** A picked photo resized and re-saved as JPEG, with its base64 for the request. */
export async function photoForReading(asset: ImagePicker.ImagePickerAsset): Promise<{ uri: string; base64: string; asset: ImagePicker.ImagePickerAsset }> {
  const context = ImageManipulator.manipulate(asset.uri);
  if (asset.width && asset.height) {
    const scale = Math.min(1, READ_EDGE / Math.max(asset.width, asset.height));
    if (scale < 1) context.resize(asset.width >= asset.height ? { width: Math.round(asset.width * scale) } : { height: Math.round(asset.height * scale) });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: 0.75, format: SaveFormat.JPEG, base64: true });
  const base64 = (saved.base64 ?? "").replace(/^data:[^,]*,/, "");
  return {
    uri: saved.uri,
    base64,
    // The same smaller photo is what gets kept with the recipe, if the cook wants it.
    asset: { ...asset, uri: saved.uri, width: saved.width, height: saved.height, mimeType: "image/jpeg", fileSize: undefined, type: "image" },
  };
}

export type CropRect = { originX: number; originY: number; width: number; height: number };

/**
 * A file the image tools can open. Saved photos are on the server; the native
 * image tools want a local file, so download it to the cache first.
 */
export async function localImage(uri: string): Promise<string> {
  if (Platform.OS === "web" || !/^https?:/.test(uri)) return uri;
  const dir = new Directory(Paths.cache, "crop");
  if (!dir.exists) dir.create({ intermediates: true });
  const file = await File.downloadFileAsync(uri, new File(dir, `${Date.now()}.img`), { idempotent: true });
  return file.uri;
}

/** Turns a photo a quarter turn clockwise. */
export async function rotatePhoto(uri: string): Promise<{ uri: string; width: number; height: number }> {
  const image = await ImageManipulator.manipulate(uri).rotate(90).renderAsync();
  const saved = await image.saveAsync({ compress: 0.92, format: SaveFormat.JPEG });
  return { uri: saved.uri, width: saved.width, height: saved.height };
}

/** Cuts the photo to rect (in the photo's pixels), sized and saved like an upload. */
export async function cropPhoto(uri: string, rect: CropRect): Promise<ImagePicker.ImagePickerAsset> {
  const r = { originX: Math.round(rect.originX), originY: Math.round(rect.originY), width: Math.round(rect.width), height: Math.round(rect.height) };
  const context = ImageManipulator.manipulate(uri).crop(r);
  const scale = Math.min(1, PHOTO_MAX_EDGE / Math.max(r.width, r.height));
  if (scale < 1) context.resize(r.width >= r.height ? { width: Math.round(r.width * scale) } : { height: Math.round(r.height * scale) });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
  return { uri: saved.uri, width: saved.width, height: saved.height, mimeType: "image/jpeg", type: "image", fileSize: undefined } as ImagePicker.ImagePickerAsset;
}
