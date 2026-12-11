import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import * as React from "react";
import { ActionSheetIOS, Alert, Platform, ScrollView, View } from "react-native";
import { RecipeMediaGallery } from "@/components/recipe-media";
import { LoadError, Loading, useTopInset } from "@/components/screen";
import { ShareButton } from "@/components/share-button";
import { Button, Chip, IconButton, IngredientRow, StepRow, Text, Toolbar } from "@/components/ui";
import { api, authorName, recipeStepsOf, type RecipeResponse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useHidePerson } from "@/lib/moderation";
import { useTimerRoom } from "@/components/timers-list";
import { useCooking } from "@/lib/cooking";
import { useTimers } from "@/lib/timers";
import { compareTags } from "@/lib/tags";

/** One recipe from the API, cached on the device. Shared by the recipe and cook screens. */
export function useRecipe(id: string) {
  const { token, ready, user } = useAuth();
  const client = useQueryClient();
  // Keyed by user id, never the token: the cache is saved to plain device storage.
  const key = ["recipe", id, user?.id ?? null];
  const q = useQuery({
    queryKey: key,
    queryFn: async () => {
      const res = await api.recipe(id, token);
      // A signed-in read is recorded server side; refresh Recently viewed.
      if (token) {
        void client.invalidateQueries({ queryKey: ["recent"] });
        // Suggestions leave out what you just viewed. Mark them stale without
        // refetching (on iPad the card stays put beside the open recipe); the
        // Library refetches them when you come back to it.
        void client.invalidateQueries({ queryKey: ["suggestions"], refetchType: "none" });
      }
      return res;
    },
    // Wait for the saved session so the first fetch uses the right key (and,
    // offline, finds this person's cached copy).
    enabled: ready,
  });
  return { q, key };
}

const TWO_COLUMN_MIN = 860;
const MAX_WIDTH = 1080;

// One recipe: its own screen on iPhone, the right-hand pane on iPad.
// `onBack` is left out in the iPad pane, which has no Back button.
export function RecipeDetail({ id, onBack }: { id: string; onBack?: () => void }) {
  const top = useTopInset();
  const { token } = useAuth();
  const client = useQueryClient();
  const { q, key } = useRecipe(id);
  const cooking = useCooking();
  const timers = useTimers();
  const timerRoom = useTimerRoom();
  const [checked, setChecked] = React.useState<Set<string>>(new Set());
  // Wide panes (desktop browsers, a big iPad in landscape) put the ingredients
  // beside the steps, and cap the line length.
  const [width, setWidth] = React.useState(0);
  const twoColumn = width >= TWO_COLUMN_MIN;
  const pad = width >= TWO_COLUMN_MIN ? 40 : 18;

  const favorite = useMutation({
    mutationFn: (next: boolean) => api.setFavorite(token!, id, next),
    onMutate: (next) => {
      client.setQueryData<RecipeResponse>(key, (old) => (old ? { ...old, viewer: { ...old.viewer, isFavorite: next } } : old));
    },
    onError: () => client.invalidateQueries({ queryKey: key }),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["favorites"] });
      // Suggestions come from favorites. Mark them stale without refetching, so a
      // card doesn't vanish from the Library beside this recipe (iPad) mid-tap.
      void client.invalidateQueries({ queryKey: ["suggestions"], refetchType: "none" });
    },
  });

  const data = q.data;
  const isFavorite = data?.viewer.isFavorite ?? false;
  const steps = data ? recipeStepsOf(data.recipe) : [];

  const { hide, show } = useHidePerson();
  // More: report the recipe, or hide (or show again) the person who added it.
  // Only for signed-in people looking at someone else's recipe.
  const openMore = () => {
    if (!data?.viewer.authorId) return;
    const author = { id: data.viewer.authorId, firstName: data.recipe.firstName };
    const hidden = data.viewer.isAuthorHidden;
    const hideLabel = hidden ? `Show ${author.firstName}'s recipes` : `Hide ${author.firstName}'s recipes`;
    const run = (i: number) => {
      if (i === 0) router.push(`/report/${id}`);
      else if (i === 1) void (hidden ? show(author) : hide(author));
    };
    const options = ["Report recipe", hideLabel, "Cancel"];
    if (Platform.OS === "ios") ActionSheetIOS.showActionSheetWithOptions({ options, cancelButtonIndex: 2, destructiveButtonIndex: 0 }, run);
    else Alert.alert(data.recipe.title, undefined, [{ text: options[0], onPress: () => run(0) }, { text: options[1], onPress: () => run(1) }, { text: "Cancel", style: "cancel" }]);
  };

  const startCooking = (title: string) => {
    cooking.start(id, title);
    router.push(`/cook/${id}`);
  };

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        contentContainerStyle={{ paddingTop: top, paddingHorizontal: pad, paddingBottom: 80 + timerRoom, width: "100%", maxWidth: MAX_WIDTH + pad * 2, alignSelf: "center" }}
      >
        <Toolbar
          // Above the photo that follows, so the website's Share menu draws on top of it.
          className="z-10"
          left={onBack ? <IconButton icon="back" label="Back" onPress={onBack} /> : null}
          right={
            data ? (
              <>
                {data.viewer.canEditRecipe ? <IconButton icon="edit" label="Edit recipe" onPress={() => router.push(`/edit-recipe/${id}`)} /> : null}
                <ShareButton id={id} title={data.recipe.title} />
                <IconButton
                  icon="heart"
                  label={isFavorite ? "Remove from favorites" : "Add to favorites"}
                  variant={isFavorite ? "primary" : "glass"}
                  onPress={() => (token ? favorite.mutate(!isFavorite) : router.push("/sign-in"))}
                />
                {data.viewer.canReport && data.viewer.authorId ? <IconButton icon="more" label="More" onPress={openMore} /> : null}
              </>
            ) : null
          }
        />
        {q.isPending ? (
          <Loading />
        ) : q.isError && !q.data ? (
          <LoadError error={q.error} onRetry={() => q.refetch()} />
        ) : data ? (
          <View className="gap-4 pt-3">
            <RecipeMediaGallery recipeId={id} title={data.recipe.title} media={data.recipe.media ?? []} canEdit={data.viewer.canEditRecipe} />
            <View className="gap-1">
              <Text variant="title1">{data.recipe.title}</Text>
              <Text variant="subhead" className="text-muted-foreground">
                {[authorName(data.recipe), data.recipe.servings && `Makes ${data.recipe.servings}`].filter(Boolean).join(" · ")}
              </Text>
            </View>
            {steps.length ? (
              <Button
                label={cooking.session?.recipeId === id ? `Keep cooking · step ${cooking.session.step + 1}` : "Start cooking"}
                icon="pot"
                block={!twoColumn}
                className={twoColumn ? "self-start px-8" : undefined}
                onPress={() => startCooking(data.recipe.title)}
              />
            ) : null}
            {data.recipe.categories.length ? (
              <View className="flex-row flex-wrap gap-2">
                {[...data.recipe.categories].sort(compareTags).map((t) => (
                  <Chip key={t.id} label={t.name} surface="solid" onPress={() => router.push(`/tag/${t.id}`)} />
                ))}
              </View>
            ) : null}
            {data.recipe.background ? <Text variant="callout">{data.recipe.background}</Text> : null}

            {twoColumn ? (
              <View className="mt-2 flex-row items-start gap-10">
                <View style={{ width: 340 }} className="gap-4">
            {data.recipe.ingredients.length ? (
              <>
                <Text variant="title2" className="mt-0">
                  Ingredients
                </Text>
                <View className="overflow-hidden rounded-card bg-card">
                  {data.recipe.ingredients.map((ing) => (
                    <IngredientRow
                      key={ing.id}
                      quantity={ing.quantity ?? undefined}
                      name={ing.name}
                      checked={checked.has(ing.id)}
                      onToggle={() =>
                        setChecked((s) => {
                          const n = new Set(s);
                          if (n.has(ing.id)) n.delete(ing.id);
                          else n.add(ing.id);
                          return n;
                        })
                      }
                    />
                  ))}
                </View>
              </>
            ) : null}

                </View>
                <View className="flex-1 gap-4">
            <Text variant="title2" className="mt-0">
              Steps
            </Text>
            <View className="gap-3">
              {steps.map((step, i) => (
                <StepRow
                  key={i}
                  number={i + 1}
                  text={step.text}
                  timer={step.timers[0]?.label}
                  onTimerPress={() => {
                    const t = step.timers[0];
                    if (t) void timers.start({ label: `Step ${i + 1} · ${t.label}`, seconds: t.seconds, recipeId: id, recipeTitle: data.recipe.title });
                  }}
                />
              ))}
            </View>
                </View>
              </View>
            ) : (
              <>
            {data.recipe.ingredients.length ? (
              <>
                <Text variant="title2" className="mt-2">
                  Ingredients
                </Text>
                <View className="overflow-hidden rounded-card bg-card">
                  {data.recipe.ingredients.map((ing) => (
                    <IngredientRow
                      key={ing.id}
                      quantity={ing.quantity ?? undefined}
                      name={ing.name}
                      checked={checked.has(ing.id)}
                      onToggle={() =>
                        setChecked((s) => {
                          const n = new Set(s);
                          if (n.has(ing.id)) n.delete(ing.id);
                          else n.add(ing.id);
                          return n;
                        })
                      }
                    />
                  ))}
                </View>
              </>
            ) : null}

            <Text variant="title2" className="mt-2">
              Steps
            </Text>
            <View className="gap-3">
              {steps.map((step, i) => (
                <StepRow
                  key={i}
                  number={i + 1}
                  text={step.text}
                  timer={step.timers[0]?.label}
                  onTimerPress={() => {
                    const t = step.timers[0];
                    if (t) void timers.start({ label: `Step ${i + 1} · ${t.label}`, seconds: t.seconds, recipeId: id, recipeTitle: data.recipe.title });
                  }}
                />
              ))}
            </View>
              </>
            )}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}
