import * as ImagePicker from "expo-image-picker";
import { Redirect, router } from "expo-router";
import * as React from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ImportHeader, Problem, Reading, useOpenImported } from "@/components/import-parts";
import { useTopInset } from "@/components/screen";
import { Button, Icon, Photo, Text } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { photoForReading } from "@/lib/media";
import { importApi } from "@/lib/api";
import { importProblem, MAX_IMPORT_PHOTOS } from "@/lib/recipe-import";
import { useTheme } from "@/theme/use-theme";

// Scan a recipe: up to four pages from the camera or the library, read by the
// server and opened in the New recipe form. The photos can be kept with the
// recipe (on by default): they upload when the cook saves.

type Page = Awaited<ReturnType<typeof photoForReading>>;
type Phase = { kind: "pick" } | { kind: "reading" } | { kind: "problem"; title: string; detail: string };

const pickerOptions: ImagePicker.ImagePickerOptions = {
  mediaTypes: ["images"],
  quality: 1,
  // HEIC becomes JPEG, which the resize step and the server both read.
  preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
};

export default function ImportPhotosScreen() {
  const { user, ready, token } = useAuth();
  const top = useTopInset(8);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [pages, setPages] = React.useState<Page[]>([]);
  const [keep, setKeep] = React.useState(true);
  const [preparing, setPreparing] = React.useState(0);
  const [phase, setPhase] = React.useState<Phase>({ kind: "pick" });
  const abort = React.useRef<AbortController | null>(null);
  const openImported = useOpenImported();
  React.useEffect(() => () => abort.current?.abort(), []);

  if (!ready) return null;
  if (!user) return <Redirect href="/sign-in" />;

  const room = MAX_IMPORT_PHOTOS - pages.length - preparing;

  const addAssets = async (assets: ImagePicker.ImagePickerAsset[]) => {
    const take = assets.slice(0, room);
    if (!take.length) return;
    setPreparing((n) => n + take.length);
    try {
      // One at a time, so pages stay in the order they were picked.
      for (const asset of take) {
        const page = await photoForReading(asset);
        setPages((p) => (p.length < MAX_IMPORT_PHOTOS ? [...p, page] : p));
        setPreparing((n) => n - 1);
      }
    } catch {
      setPreparing(0);
      Alert.alert("Couldn't add that photo", "Try another one.");
    }
  };

  const takePhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return Alert.alert("Camera is off", "Allow camera access in Settings to take a photo.");
    const result = await ImagePicker.launchCameraAsync(pickerOptions);
    if (!result.canceled) await addAssets(result.assets);
  };

  const choosePhotos = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ ...pickerOptions, allowsMultipleSelection: true, selectionLimit: room, orderedSelection: true });
    if (!result.canceled) await addAssets(result.assets);
  };

  const read = async () => {
    if (!token || !pages.length) return;
    const controller = new AbortController();
    abort.current = controller;
    setPhase({ kind: "reading" });
    try {
      const { recipe } = await importApi.photos(token, pages.map((p) => p.base64), controller.signal);
      await openImported(recipe, { pages: pages.length, photos: keep ? pages.map((p) => p.asset) : [] });
    } catch (e) {
      if (controller.signal.aborted) return;
      setPhase({ kind: "problem", ...importProblem(e, "photos") });
    }
  };

  const cancel = () => {
    if (phase.kind === "reading") {
      abort.current?.abort();
      return setPhase({ kind: "pick" });
    }
    router.back();
  };

  return (
    <View className="flex-1 bg-grouped" style={{ paddingTop: top }}>
      <ImportHeader title="Scan a recipe" onCancel={cancel} />
      {/* On iPad the screen keeps a phone-ish width, centred. */}
      <View className="w-full max-w-[640px] flex-1 self-center">
        {phase.kind === "reading" ? (
          <Reading>
            <View className="flex-row gap-3">
              {pages.slice(0, 3).map((p, i) => (
                <Photo key={p.uri} source={{ uri: p.uri }} alt={`Page ${i + 1}`} width={72} height={96} />
              ))}
            </View>
          </Reading>
        ) : phase.kind === "problem" ? (
          <Problem
            title={phase.title}
            detail={phase.detail}
            actions={[
              { label: "Try again", icon: "camera", onPress: () => setPhase({ kind: "pick" }) },
              { label: "Type or dictate it myself", icon: "keyboard", onPress: () => router.replace("/new-recipe") },
            ]}
          />
        ) : (
          <>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 16, gap: 14, paddingBottom: 24 }}>
              <Text variant="subhead" className="text-muted-foreground">
                Add every page of the recipe, in order. Handwriting works.
              </Text>
              <View className="flex-row flex-wrap gap-3">
                {pages.map((p, i) => (
                  <View key={p.uri} className="h-[150px] w-[31%] items-center justify-center overflow-hidden rounded-[16px] bg-card">
                    <Photo source={{ uri: p.uri }} alt={`Page ${i + 1}`} width={84} height={112} />
                    <View className="absolute left-2 top-2 h-[22px] w-[22px] items-center justify-center rounded-full bg-primary">
                      <Text className="text-[12px] font-bold leading-[14px] text-primary-foreground">{i + 1}</Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove page ${i + 1}`}
                      hitSlop={6}
                      onPress={() => setPages((all) => all.filter((x) => x !== p))}
                      className="absolute right-1 top-1 h-[30px] w-[30px] items-center justify-center rounded-full bg-black/55"
                    >
                      <Icon name="x" size={14} strokeWidth={2.4} color="#ffffff" />
                    </Pressable>
                  </View>
                ))}
                {Array.from({ length: preparing }, (_, i) => (
                  <View key={`busy-${i}`} className="h-[150px] w-[31%] items-center justify-center rounded-[16px] bg-card">
                    <ActivityIndicator color={colors.primary} />
                  </View>
                ))}
                {room > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Add page"
                    onPress={() => void choosePhotos()}
                    className="h-[150px] w-[31%] items-center justify-center gap-1.5 rounded-[16px] border-2 border-dashed border-border/20 active:opacity-70"
                  >
                    <Icon name="plus" size={22} color="mutedForeground" />
                    <Text className="text-[13px] font-semibold text-muted-foreground">Add page</Text>
                  </Pressable>
                ) : null}
              </View>
              <View className="flex-row gap-2.5">
                <View className="flex-1">
                  <Button label="Take photo" icon="camera" variant="secondary" size="md" block disabled={room <= 0} onPress={() => void takePhoto()} />
                </View>
                <View className="flex-1">
                  <Button label="Choose photos" icon="photo" variant="secondary" size="md" block disabled={room <= 0} onPress={() => void choosePhotos()} />
                </View>
              </View>
              <Pressable
                accessibilityRole="switch"
                accessibilityLabel="Keep these photos with the recipe"
                accessibilityHint="Nice for remembering a handwritten recipe card. You can remove them later, if you want."
                accessibilityState={{ checked: keep }}
                onPress={() => setKeep((k) => !k)} className="flex-row items-center gap-3 rounded-[18px] bg-card p-3.5">
                <View className="flex-1 gap-0.5">
                  <Text variant="headline">Keep these photos with the recipe</Text>
                  <Text variant="footnote">Nice for remembering a handwritten recipe card. You can remove them later, if you want.</Text>
                </View>
                {/* The row is the switch for VoiceOver; this one is only drawn. */}
                <Switch accessibilityElementsHidden importantForAccessibility="no-hide-descendants" value={keep} onValueChange={setKeep} trackColor={{ true: colors.success, false: colors.muted }} thumbColor="#ffffff" />
              </Pressable>
            </ScrollView>
            <View className="items-center gap-2 px-4" style={{ paddingBottom: insets.bottom + 12 }}>
              <Button
                label={pages.length ? `Read recipe · ${pages.length === 1 ? "1 page" : `${pages.length} pages`}` : "Read recipe"}
                block
                disabled={!pages.length || preparing > 0}
                onPress={() => void read()}
              />
              <Text variant="caption" className="font-normal">
                Up to {MAX_IMPORT_PHOTOS} pages
              </Text>
            </View>
          </>
        )}
      </View>
    </View>
  );
}
