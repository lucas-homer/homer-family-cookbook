import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import * as React from "react";
import { FlatList, Pressable, RefreshControl, View } from "react-native";
import { SplitView, useRecipeOpener } from "@/components/split";
import { Empty, LoadError, Loading, useTopInset, TabScreen } from "@/components/screen";
import { useTimerRoom } from "@/components/timers-list";
import { Avatar, Chip, EdgeScroll, IconButton, RecipeCard, RecipeRow, Text, Toolbar } from "@/components/ui";
import { addedAgo } from "@/lib/added-ago";
import { api, authorName, coverOf, type LibraryRecipe } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useHasSidebar } from "@/lib/layout";

const WHATS_NEW = 10;

// Library: Recently viewed, What's new and Suggested for you, then every recipe A to Z, filtered by Course.
export default function Library() {
  const { split, selected, open } = useRecipeOpener();
  const top = useTopInset();
  // Wide web windows have Account, Tags and New recipe in the sidebar.
  const sidebar = useHasSidebar();
  const timerRoom = useTimerRoom();
  const { user, token } = useAuth();
  const q = useQuery({ queryKey: ["library", user?.id ?? null], queryFn: () => api.library(token) });
  const recent = useQuery({ queryKey: ["recent", user?.id], queryFn: () => api.recentlyViewed(token!), enabled: !!token });
  const suggested = useQuery({ queryKey: ["suggestions", user?.id], queryFn: () => api.suggestions(token!), enabled: !!token });
  const [course, setCourse] = React.useState<string | null>(null);

  const courses = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of q.data?.recipes ?? []) for (const c of r.courses) counts.set(c, (counts.get(c) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  }, [q.data]);
  const recipes = (q.data?.recipes ?? []).filter((r) => !course || r.courses.includes(course));
  const newest = React.useMemo(
    () =>
      (q.data?.recipes ?? [])
        .filter((r): r is LibraryRecipe & { createdAt: string } => !!r.createdAt)
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
        .slice(0, WHATS_NEW),
    [q.data],
  );
  const suggestions = suggested.data?.recipes ?? [];
  // Coming back to the Library (iPhone), drop suggestions you've since opened or
  // hearted. Only on focus: on iPad the Library stays focused beside the open
  // recipe, and its card shouldn't vanish while you read it.
  const client = useQueryClient();
  const userId = user?.id;
  useFocusEffect(
    React.useCallback(() => {
      const key = ["suggestions", userId];
      if (token && client.getQueryState(key)?.isInvalidated) void client.refetchQueries({ queryKey: key, exact: true });
    }, [client, token, userId]),
  );
  const refresh = () => {
    void q.refetch();
    if (token) {
      void recent.refetch();
      void suggested.refetch();
    }
  };

  const header = (
    <View style={{ paddingTop: top }}>
      {sidebar ? null : <Toolbar
        left={
          <Pressable accessibilityRole="button" accessibilityLabel={user ? "Account" : "Sign in"} onPress={() => router.push("/sign-in")}>
            {user ? <Avatar name={authorName(user)} /> : <Text className="font-semibold text-primary">Sign in</Text>}
          </Pressable>
        }
        right={
          <>
            <IconButton icon="tag" label="Browse by tag" onPress={() => router.push("/tags")} />
            {user ? <IconButton icon="plus" label="Add a recipe" onPress={() => router.push("/add-recipe")} /> : null}
          </>
        }
      />}
      <Text variant="largeTitle" className="mb-3.5 mt-3">
        Library
      </Text>
      {recent.data?.recipes.length ? (
        <View className="mb-5 gap-2.5">
          <Text variant="section">Recently viewed</Text>
          <EdgeScroll gap={12}>
            {recent.data.recipes.slice(0, 8).map((r) => (
              <View key={r.id} style={{ width: 150 }}>
                <RecipeCard title={r.title} photo={coverOf(r)} meta={authorName(r)} photoHeight={110} onPress={() => open(r.id)} />
              </View>
            ))}
          </EdgeScroll>
        </View>
      ) : null}
      {newest.length ? (
        <View className="mb-5 gap-2.5">
          <Text variant="section">{"What's new"}</Text>
          <EdgeScroll gap={12}>
            {newest.map((r) => (
              <View key={r.id} style={{ width: 150 }}>
                <RecipeCard title={r.title} photo={coverOf(r)} meta={`${r.firstName} · ${addedAgo(r.createdAt)}`} photoHeight={110} onPress={() => open(r.id)} />
              </View>
            ))}
          </EdgeScroll>
        </View>
      ) : null}
      {suggestions.length ? (
        <View className="mb-5 gap-2.5">
          <View className="flex-row items-baseline justify-between gap-2">
            <Text variant="section">Suggested for you</Text>
            <Text variant="caption" className="font-normal">
              {suggested.data?.basis === "recent" ? "From what you've viewed" : "From your favorites"}
            </Text>
          </View>
          <EdgeScroll gap={12}>
            {suggestions.map((r) => (
              <View key={r.id} style={{ width: 150 }}>
                <RecipeCard title={r.title} photo={coverOf(r)} meta={`Like ${r.because.title}`} metaTone="primary" photoHeight={110} onPress={() => open(r.id)} />
              </View>
            ))}
          </EdgeScroll>
          {suggested.data?.basis === "recent" ? (
            <Text variant="caption" className="font-normal">
              Heart a few recipes and these get better.
            </Text>
          ) : null}
        </View>
      ) : null}
      {courses.length ? (
        <EdgeScroll contentContainerStyle={{ paddingBottom: 8 }}>
          <Chip label="All" selected={!course} onPress={() => setCourse(null)} />
          {courses.map((c) => (
            <Chip key={c} label={c} selected={course === c} onPress={() => setCourse(course === c ? null : c)} />
          ))}
        </EdgeScroll>
      ) : null}
    </View>
  );

  return (
    <TabScreen>
    <SplitView split={split} selected={selected}>
    <FlatList<LibraryRecipe>
      data={recipes}
      keyExtractor={(r) => r.id}
      ListHeaderComponent={header}
      contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 120 + timerRoom }}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={refresh} />}
      ListEmptyComponent={
        q.isPending ? <Loading /> : q.isError ? <LoadError error={q.error} onRetry={() => q.refetch()} /> : <Empty title="No recipes yet" message="Recipes the family adds show up here." />
      }
      renderItem={({ item }) => (
        <RecipeRow title={item.title} photo={coverOf(item)} meta={[item.courses.join(", "), authorName(item)].filter(Boolean).join(" · ")} onPress={() => open(item.id)} />
      )}
    />
    </SplitView>
    </TabScreen>
  );
}
