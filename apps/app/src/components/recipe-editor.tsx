import { useMutation, useQueryClient } from "@tanstack/react-query";
import type * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import * as React from "react";
import { Alert, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { RecipeMediaGallery } from "@/components/recipe-media";
import { DeleteRecipeButton, FormHeader, PendingPhotos, RecipeForm, useTags } from "@/components/recipe-form";
import { useTopInset } from "@/components/screen";
import { CheckTick, DictateIntro, DictatePill, Glass, Icon, ListeningBadge, Text, VoiceBar, VoiceToasts } from "@/components/ui";
import { api, ApiError, type RecipeMedia } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { uploadMedia } from "@/lib/media";
import { checkDraft, sameDraft, sectionOf, stepTimers, toInput, type Draft, type Section } from "@/lib/recipe-draft";
import { hasRequiredTag } from "@/lib/tags";
import { useDictateIntro, useDictation } from "@/lib/use-dictation";

// New recipe and Edit recipe: the form, Cancel and Save. Saving sends the
// whole recipe; field errors (ours or the server's) jump to their tab.

type Props = (
  | { mode: "new"; initial: Draft }
  | { mode: "edit"; recipeId: string; initial: Draft; title: string; media: RecipeMedia[] }
) & {
  /** Skip the one-time "You talk, it types" card (new recipes only), e.g. on an imported, prefilled form. */
  hideIntro?: boolean;
  /** A note above the form, e.g. "Filled in from your 2 photos. …" after an import. */
  banner?: string;
  /** Photos to upload on save, already picked (an import's pages). New recipes only. */
  initialPhotos?: ImagePicker.ImagePickerAsset[];
  /** Start listening as soon as the form opens (Dictate in Add a recipe). */
  autoDictate?: boolean;
};

export function RecipeEditor(props: Props) {
  const top = useTopInset(8);
  const { token } = useAuth();
  const client = useQueryClient();
  const tags = useTags();
  const [draft, setDraftState] = React.useState(props.initial);
  const [section, setSection] = React.useState<Section>("Basics");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [photos, setPhotos] = React.useState<ImagePicker.ImagePickerAsset[]>(() => props.initialPhotos ?? []);
  const [banner, setBanner] = React.useState(props.banner);
  const setDraft = React.useCallback((update: (d: Draft) => Draft) => setDraftState(update), []);
  const insets = useSafeAreaInsets();

  // What voice just filled flashes butter for a moment.
  const [fresh, setFresh] = React.useState<ReadonlySet<string>>(new Set());
  const freshTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = React.useCallback((keys: Set<string>) => {
    if (!keys.size) return;
    setFresh(keys);
    if (freshTimer.current) clearTimeout(freshTimer.current);
    freshTimer.current = setTimeout(() => setFresh(new Set()), 1600);
  }, []);
  React.useEffect(() => () => void (freshTimer.current && clearTimeout(freshTimer.current)), []);

  const intro = useDictateIntro();
  // Only on a new recipe: edit screens already have content, and the card would cover Delete.
  const showIntro = intro.show && props.mode === "new" && !props.hideIntro;
  const talk = useDictation({ token, draft, setDraft, tags: tags.data ?? [], section, setSection, onChanged: flash });
  const autoStarted = React.useRef(false);
  React.useEffect(() => {
    if (!props.autoDictate || autoStarted.current) return;
    autoStarted.current = true;
    intro.dismiss();
    void talk.start();
    // Once, when the form opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshLists = (id: string) => {
    for (const key of ["library", "recipe", "tag", "tags", "favorites", "recent", "search"]) void client.invalidateQueries({ queryKey: [key] });
    void client.invalidateQueries({ queryKey: ["recipe", id] });
  };

  const pickedTags = (tags.data ?? []).filter((t) => draft.categoryIds.includes(String(t.id)));
  const hasCourse = hasRequiredTag(pickedTags);

  const save = useMutation({
    mutationFn: async () => {
      if (!token) throw new ApiError(401, "Unauthenticated");
      const input = toInput(draft);
      const picked = (tags.data ?? []).filter((t) => input.categoryIds.includes(String(t.id)));
      const local = checkDraft(input, tags.data ? hasRequiredTag(picked) : input.categoryIds.length > 0);
      if (Object.keys(local).length) throw new ApiError(400, "InvalidInput", local);
      if (props.mode === "edit") return { ...(await api.updateRecipe(token, props.recipeId, input)), failedPhotos: 0 };
      const { id } = await api.createRecipe(token, input);
      // The recipe is saved; a photo that won't upload can be added later on its page.
      let failedPhotos = 0;
      for (const asset of photos) {
        try {
          await uploadMedia(token, id, asset);
        } catch {
          failedPhotos++;
        }
      }
      return { id, failedPhotos };
    },
    onSuccess: ({ id, failedPhotos }) => {
      refreshLists(id);
      if (failedPhotos) Alert.alert("Saved", failedPhotos === 1 ? "One photo didn't upload. Add it again from the recipe." : `${failedPhotos} photos didn't upload. Add them again from the recipe.`);
      if (props.mode === "new") router.replace(`/recipe/${id}`);
      else router.back();
    },
    onError: (e) => {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length && !e.fieldErrors.form) {
        setErrors(e.fieldErrors);
        const first = Object.keys(e.fieldErrors)[0]!;
        setSection(sectionOf(first));
        return;
      }
      setErrors({});
      const message =
        e instanceof ApiError && e.status === 0
          ? "You're offline. Your recipe is still here: try again when you have signal."
          : e instanceof ApiError && e.status === 403
            ? "Only the person who added this recipe can change it."
            : e instanceof ApiError && e.fieldErrors.form
              ? e.fieldErrors.form
              : "Something went wrong. Try again in a moment.";
      Alert.alert("Couldn't save", message);
    },
  });

  const remove = useMutation({
    mutationFn: () => api.deleteRecipe(token!, props.mode === "edit" ? props.recipeId : ""),
    onSuccess: ({ id }) => {
      client.removeQueries({ queryKey: ["recipe", id] });
      refreshLists(id);
      router.dismissTo("/");
    },
    onError: () => Alert.alert("Couldn't delete", "Something went wrong. Try again in a moment."),
  });

  // An error goes away as soon as its field is fixed.
  const shown = React.useMemo(() => {
    if (!Object.keys(errors).length) return errors;
    const input = toInput(draft);
    const left = { ...errors };
    if (input.title) delete left.title;
    if (input.categoryIds.length) delete left.categoryIds;
    if (input.ingredients.length && input.ingredients.every((i) => i.name)) delete left.ingredients;
    if (input.instructions.length >= 3) delete left.instructions;
    return left;
  }, [errors, draft]);

  const cancel = () => {
    if (sameDraft(draft, props.initial) && photos.length === (props.initialPhotos?.length ?? 0) && !props.banner) return router.back();
    Alert.alert(props.mode === "new" ? "Discard this recipe?" : "Discard your changes?", undefined, [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => router.back() },
    ]);
  };

  const confirmDelete = () =>
    Alert.alert("Delete this recipe?", "It's removed from the cookbook for everyone, with its photos and notes. This can't be undone.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => remove.mutate() },
    ]);

  return (
    <View className="flex-1 bg-grouped" style={{ paddingTop: top }}>
      <FormHeader
        title={props.mode === "new" ? "New recipe" : "Edit recipe"}
        onCancel={() => (talk.pause(), cancel())}
        onSave={() => (talk.listening && talk.pause(), save.mutate())}
        saving={save.isPending}
        status={talk.listening ? <ListeningBadge /> : null}
      />
      {banner ? <ImportBanner text={banner} onDismiss={() => setBanner(undefined)} /> : null}
      <RecipeForm
        draft={draft}
        setDraft={setDraft}
        section={section}
        onSection={setSection}
        errors={shown}
        photos={
          props.mode === "new" ? (
            <PendingPhotos assets={photos} onChange={setPhotos} />
          ) : (
            <RecipeMediaGallery recipeId={props.recipeId} title={props.title} media={props.media} canEdit />
          )
        }
        footer={props.mode === "edit" ? <DeleteRecipeButton onPress={confirmDelete} busy={remove.isPending} /> : null}
        fresh={fresh}
        bottomInset={talk.listening ? 150 : showIntro ? 300 : 70}
      />
      <View pointerEvents="box-none" className="absolute inset-x-2.5" style={{ bottom: insets.bottom + 10 }}>
        <VoiceToasts toasts={talk.toasts} className="mb-2" />
        {talk.listening ? (
          <VoiceBar
            transcript={talk.transcript}
            listening={!talk.busy}
            checklist={section === "Basics" ? basicsChecklist(draft, hasCourse) : undefined}
            summary={section === "Basics" ? undefined : <ListSummary draft={draft} section={section} />}
            onMicPress={talk.pause}
            onKeyboardPress={talk.pause}
          />
        ) : (
          <View className="items-center gap-2">
            {talk.message ? (
              <Glass variant="strong" className="rounded-full px-4 py-2">
                <Text variant="footnote" className="text-center text-foreground">
                  {talk.message}
                </Text>
              </Glass>
            ) : null}
            {showIntro && !talk.message ? (
              <DictateIntro
                onStart={() => (intro.dismiss(), void talk.start())}
                onDismiss={intro.dismiss}
              />
            ) : null}
            <DictatePill onPress={() => (intro.dismiss(), void talk.start())} />
          </View>
        )}
      </View>
    </View>
  );
}

function ImportBanner({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  // The first sentence says what happened; the rest is what to do next.
  const cut = text.indexOf(". ");
  const [lead, rest] = cut > 0 ? [text.slice(0, cut + 1), text.slice(cut + 1)] : [text, ""];
  return (
    <View accessibilityLiveRegion="polite" className="mx-4 mb-3 flex-row items-start gap-2.5 rounded-[18px] border border-accent/70 bg-accent/20 py-3 pl-3.5 pr-2">
      <View className="pt-0.5">
        <Icon name="note" size={18} color="accentForeground" />
      </View>
      <Text variant="subhead" className="flex-1">
        <Text variant="subhead" className="font-semibold">
          {lead}
        </Text>
        {rest}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" hitSlop={8} onPress={onDismiss} className="h-6 w-6 items-center justify-center active:opacity-60">
        <Icon name="x" size={14} strokeWidth={2.4} color="mutedForeground" />
      </Pressable>
    </View>
  );
}

function basicsChecklist(draft: Draft, hasCourse: boolean) {
  return [
    { label: "Title", done: !!draft.title.trim() },
    { label: "Course", done: hasCourse },
    { label: "Makes", done: !!draft.servings.trim() },
    { label: "Story", done: !!draft.background.trim() },
  ];
}

function ListSummary({ draft, section }: { draft: Draft; section: Section }) {
  if (section === "Ingredients") {
    const n = draft.ingredients.filter((i) => i.name.trim()).length;
    return (
      <View className="flex-row items-center gap-2">
        <CheckTick label={n === 1 ? "1 ingredient" : `${n} ingredients`} done={n > 0} />
        <Text variant="caption" className="font-normal">
          Say “next” for the steps
        </Text>
      </View>
    );
  }
  const steps = draft.steps.filter((s) => s.text.trim());
  const timers = steps.reduce((sum, s) => sum + stepTimers(s).length, 0);
  return (
    <View className="flex-row items-center gap-2">
      <CheckTick label={steps.length === 1 ? "1 step" : `${steps.length} steps`} done={steps.length > 0} />
      <CheckTick label={timers === 1 ? "1 timer" : `${timers} timers`} done={timers > 0} />
      <Text variant="caption" className="font-normal">
        Say “next step”
      </Text>
    </View>
  );
}
