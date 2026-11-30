import { useMutation, useQueryClient } from "@tanstack/react-query";
import type * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import * as React from "react";
import { Alert, View } from "react-native";
import { RecipeMediaGallery } from "@/components/recipe-media";
import { DeleteRecipeButton, FormHeader, PendingPhotos, RecipeForm, useTags } from "@/components/recipe-form";
import { useTopInset } from "@/components/screen";
import { api, ApiError, type RecipeMedia } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { uploadMedia } from "@/lib/media";
import { checkDraft, sameDraft, sectionOf, toInput, type Draft, type Section } from "@/lib/recipe-draft";
import { hasRequiredTag } from "@/lib/tags";

// New recipe and Edit recipe: the form, Cancel and Save. Saving sends the
// whole recipe; field errors (ours or the server's) jump to their tab.

type Props =
  | { mode: "new"; initial: Draft }
  | { mode: "edit"; recipeId: string; initial: Draft; title: string; media: RecipeMedia[] };

export function RecipeEditor(props: Props) {
  const top = useTopInset(8);
  const { token } = useAuth();
  const client = useQueryClient();
  const tags = useTags();
  const [draft, setDraftState] = React.useState(props.initial);
  const [section, setSection] = React.useState<Section>("Basics");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [photos, setPhotos] = React.useState<ImagePicker.ImagePickerAsset[]>([]);
  const setDraft = React.useCallback((update: (d: Draft) => Draft) => setDraftState(update), []);

  const refreshLists = (id: string) => {
    for (const key of ["library", "recipe", "tag", "tags", "favorites", "recent", "search"]) void client.invalidateQueries({ queryKey: [key] });
    void client.invalidateQueries({ queryKey: ["recipe", id] });
  };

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
    if (sameDraft(draft, props.initial) && !photos.length) return router.back();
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
      <FormHeader title={props.mode === "new" ? "New recipe" : "Edit recipe"} onCancel={cancel} onSave={() => save.mutate()} saving={save.isPending} />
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
      />
    </View>
  );
}
