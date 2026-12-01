import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import * as React from "react";
import { AdminPage } from "@/components/admin/admin-page";
import { Empty, LoadError, Loading } from "@/components/screen";
import { Group, ListRow } from "@/components/ui";
import { adminApi, authorName } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { shortDate } from "@/components/admin/admin-page";

// Recipes that have no photo yet, newest first. Open one to add a picture.
export default function RecipesWithoutPhotos() {
  const { token } = useAuth();
  const q = useQuery({ queryKey: ["admin", "no-photos"], queryFn: () => adminApi.recipesWithoutPhotos(token!), enabled: !!token });
  return (
    <AdminPage title="Recipes without photos" intro="A photo makes a recipe easier to find. Open one and add a picture from the top of the recipe.">
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.recipes.length ? (
        <Group>
          {q.data.recipes.map((r) => (
            <ListRow key={r.id} label={r.title} detail={`${authorName(r)} · added ${shortDate(r.createdAt)}`} onPress={() => router.push(`/recipe/${r.id}`)} />
          ))}
        </Group>
      ) : (
        <Empty title="Every recipe has a photo" message="Nice work." />
      )}
    </AdminPage>
  );
}
