import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import * as React from "react";
import { View } from "react-native";
import { RecipeEditor } from "@/components/recipe-editor";
import { useRecipe } from "@/components/recipe-detail";
import { LoadError, Loading, useTopInset } from "@/components/screen";
import { TextAction } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { draftFromRecipe } from "@/lib/recipe-draft";

// Always loads the recipe fresh: editing an old cached copy would undo
// someone else's changes when it's saved.
export default function EditRecipeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token } = useAuth();
  const top = useTopInset(8);
  const q = useQuery({
    queryKey: ["recipe-edit", id],
    queryFn: () => api.recipeForEdit(token!, id),
    enabled: !!token,
    gcTime: 0,
    staleTime: 0,
    networkMode: "online",
  });
  const { q: recipe } = useRecipe(id);
  const initial = React.useMemo(() => (q.data ? draftFromRecipe(q.data.recipe) : null), [q.data]);

  if (!initial || !q.data) {
    return (
      <View className="flex-1 bg-grouped" style={{ paddingTop: top }}>
        <View className="px-4">
          <TextAction label="Cancel" tone="foreground" onPress={() => router.back()} />
        </View>
        {q.isError ? <LoadError error={q.error} onRetry={() => q.refetch()} /> : <Loading />}
      </View>
    );
  }
  return <RecipeEditor key={id} mode="edit" recipeId={id} initial={initial} title={q.data.recipe.title} media={recipe.data?.recipe.media ?? []} />;
}
