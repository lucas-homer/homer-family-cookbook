import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import * as React from "react";
import { Pressable, View } from "react-native";
import { AdminPage, Section, shortDate } from "@/components/admin/admin-page";
import { LoadError, Loading } from "@/components/screen";
import { Group, Icon, ListRow, Text, type IconName } from "@/components/ui";
import { adminApi, authorName } from "@/lib/api";
import { useAuth } from "@/lib/auth";

// Admin dashboard: the cookbook at a glance, and the admin tools.
export default function AdminHome() {
  const { token, user } = useAuth();
  const q = useQuery({ queryKey: ["admin", "overview"], queryFn: () => adminApi.overview(token!), enabled: !!token && user?.role === "ADMIN" });
  const c = q.data?.counts;

  return (
    <AdminPage title="Admin">
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError error={q.error} onRetry={() => q.refetch()} />
      ) : c ? (
        <>
          <View className="flex-row flex-wrap gap-3">
            <Stat label="Recipes" value={c.recipes} note={c.recipesThisMonth ? `${c.recipesThisMonth} added this month` : undefined} />
            <Stat label="People" value={c.people} onPress={() => router.push("/admin/people")} />
            <Stat label="Photos" value={c.photos} note={c.recipesWithoutPhotos ? `${c.recipesWithoutPhotos} recipes have none` : undefined} onPress={() => router.push("/admin/photos")} />
            <Stat label="Open invites" value={c.openInvites} onPress={() => router.push("/admin/invites")} />
          </View>

          <Section title="Tools">
            <Group>
              <Tool icon="mail" label="Invites" detail="Family link, email invites, revoke" href="/admin/invites" />
              <Tool icon="flag" label="Reports" detail="Recipes people reported" href="/admin/reports" />
              <Tool icon="person" label="People" detail="Roles, password resets, sign out everywhere, remove" href="/admin/people" />
              <Tool icon="tag" label="Tags" detail="Add, rename and regroup tags" href="/admin/tags" />
              <Tool icon="photo" label="Recipes without photos" detail="Find recipes that need a picture" href="/admin/photos" />
            </Group>
          </Section>

          <View className="flex-row flex-wrap gap-6">
            <View className="min-w-[280px] flex-1">
              <Section title="Recently added">
                <Group>
                  {q.data!.recentRecipes.map((r) => (
                    <ListRow key={r.id} label={r.title} detail={`${authorName(r)} · ${shortDate(r.createdAt)}`} onPress={() => router.push(`/recipe/${r.id}`)} />
                  ))}
                </Group>
              </Section>
            </View>
            <View className="min-w-[280px] flex-1">
              <Section title="Newest people">
                <Group>
                  {q.data!.newestPeople.map((p) => (
                    <ListRow key={p.id} label={authorName(p)} detail={`Joined ${shortDate(p.createdAt)}`} chevron={false} />
                  ))}
                </Group>
              </Section>
            </View>
          </View>
        </>
      ) : null}
    </AdminPage>
  );
}

function Stat({ label, value, note, onPress }: { label: string; value: number; note?: string; onPress?: () => void }) {
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? "button" : undefined}
      className="min-w-[150px] flex-1 gap-1 rounded-card bg-card px-5 py-4 active:opacity-80"
    >
      <Text variant="footnote" className="font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </Text>
      <Text serif className="text-[40px] leading-[46px]">
        {value}
      </Text>
      {note ? (
        <Text variant="footnote" className="text-muted-foreground">
          {note}
        </Text>
      ) : null}
    </Pressable>
  );
}

function Tool({ icon, label, detail, href }: { icon: IconName; label: string; detail: string; href: string }) {
  return (
    <Pressable onPress={() => router.push(href as never)} accessibilityRole="button" className="min-h-[60px] flex-row items-center gap-3 px-4 py-2.5 active:bg-border/5">
      <View className="h-8 w-8 items-center justify-center rounded-[9px] bg-primary">
        <Icon name={icon} size={18} color="primaryForeground" />
      </View>
      <View className="flex-1">
        <Text className="font-semibold">{label}</Text>
        <Text variant="footnote" className="text-muted-foreground">
          {detail}
        </Text>
      </View>
      <Icon name="chevron" size={16} color="chevron" />
    </Pressable>
  );
}
