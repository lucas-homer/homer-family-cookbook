import { useQuery } from "@tanstack/react-query";
import { Redirect, router } from "expo-router";
import * as React from "react";
import { ScrollView, View } from "react-native";
import { Empty, LoadError, Loading } from "@/components/screen";
import { Avatar, Button, Group, SheetSurface, Text } from "@/components/ui";
import { api, authorName } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useHidePerson } from "@/lib/moderation";

// Account › Hidden people: whose recipes you've hidden, with Show to undo it.
export default function HiddenPeople() {
  const { user, token, ready } = useAuth();
  const q = useQuery({ queryKey: ["hidden", user?.id ?? null], queryFn: () => api.hiddenPeople(token!), enabled: !!token });
  const { show } = useHidePerson();
  if (!ready) return null;
  if (!user) return <Redirect href="/sign-in" />;
  const close = () => (router.canGoBack() ? router.back() : router.replace("/"));
  const people = q.data?.people ?? [];

  return (
    <SheetSurface title="Hidden people" confirm={{ label: "Done", onPress: close }} fill>
      <ScrollView contentContainerClassName="gap-3 px-4 pt-2">
        {q.isPending ? (
          <Loading />
        ) : q.isError ? (
          <LoadError error={q.error} onRetry={() => q.refetch()} />
        ) : people.length ? (
          <>
            <Text variant="callout" className="text-muted-foreground">
              {"You don’t see recipes from these people. They aren’t told."}
            </Text>
            <Group>
              {people.map((p) => (
                <View key={p.id} className="min-h-[56px] flex-row items-center gap-3 px-4 py-2">
                  <Avatar name={authorName(p)} />
                  <Text className="flex-1">{authorName(p)}</Text>
                  <Button label="Show" size="sm" variant="secondary" accessibilityLabel={`Show ${authorName(p)}'s recipes`} onPress={() => void show(p)} />
                </View>
              ))}
            </Group>
          </>
        ) : (
          <Empty title="No one is hidden" message="To hide someone's recipes, open one of their recipes and tap More." />
        )}
      </ScrollView>
    </SheetSurface>
  );
}
