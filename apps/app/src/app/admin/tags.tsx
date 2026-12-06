import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { Alert, Pressable, View } from "react-native";
import { AdminPage, Section } from "@/components/admin/admin-page";
import { LoadError, Loading } from "@/components/screen";
import { Button, Chip, Icon, Text, TextField } from "@/components/ui";
import { adminApi, ApiError, type AdminTag } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { TAG_GROUPS, type TagGroup } from "@/lib/tags";

type Errors = Record<string, string>;
type Fields = { name: string; description: string; tagGroup: TagGroup };

// Manage tags: add, rename, describe and move tags between groups. Recipes keep their tags.
export default function AdminTags() {
  const { token } = useAuth();
  const q = useQuery({ queryKey: ["admin", "tags"], queryFn: () => adminApi.tags(token!), enabled: !!token });
  const [editing, setEditing] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  return (
    <AdminPage
      title="Tags"
      intro="Every recipe needs a Course tag. Renaming or moving a tag changes it on every recipe that has it. Anyone can make a tag from the recipe form; tags no recipe uses can be deleted here."
      right={adding ? null : <Button label="New tag" icon="plus" size="sm" onPress={() => setAdding(true)} />}
    >
      {adding ? <TagForm onDone={() => setAdding(false)} /> : null}
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError error={q.error} onRetry={() => q.refetch()} />
      ) : (
        TAG_GROUPS.map((g) => {
          const tags = q.data.tags.filter((t) => t.tagGroup === g.id);
          return (
            <Section key={g.id} title={g.label}>
              <View className="overflow-hidden rounded-card bg-card">
                {tags.length ? (
                  tags.map((t, i) => (
                    <View key={t.id} className={i ? "border-t border-border/10" : undefined}>
                      {editing === t.id ? (
                        <View className="p-4">
                          <TagForm tag={t} onDone={() => setEditing(null)} />
                        </View>
                      ) : (
                        <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${t.name}`} onPress={() => setEditing(t.id)} className="min-h-[50px] flex-row items-center gap-3 px-4 py-2.5 active:bg-border/5">
                          <View className="flex-1">
                            <Text className="font-semibold">{t.name}</Text>
                            {t.description ? (
                              <Text variant="footnote" className="text-muted-foreground" numberOfLines={1}>
                                {t.description}
                              </Text>
                            ) : null}
                          </View>
                          <Text variant="footnote" className="text-muted-foreground">
                            {t.recipeCount} {t.recipeCount === 1 ? "recipe" : "recipes"}
                          </Text>
                          <Icon name="edit" size={16} color="mutedForeground" />
                        </Pressable>
                      )}
                    </View>
                  ))
                ) : (
                  <Text variant="callout" className="px-4 py-3 text-muted-foreground">
                    No tags yet.
                  </Text>
                )}
              </View>
            </Section>
          );
        })
      )}
    </AdminPage>
  );
}

function TagForm({ tag, onDone }: { tag?: AdminTag; onDone: () => void }) {
  const { token } = useAuth();
  const client = useQueryClient();
  const [fields, setFields] = React.useState<Fields>({
    name: tag?.name ?? "",
    description: tag?.description ?? "",
    tagGroup: (tag?.tagGroup as TagGroup) ?? "course",
  });
  const [errors, setErrors] = React.useState<Errors>({});
  const [busy, setBusy] = React.useState(false);
  const set = (patch: Partial<Fields>) => setFields((f) => ({ ...f, ...patch }));

  // Only tags no recipe uses can go (e.g. made on the recipe form, then the recipe was cancelled).
  const remove = () =>
    Alert.alert(`Delete ${tag!.name}?`, "No recipe uses this tag.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          try {
            await adminApi.deleteTag(token!, tag!.id);
            void client.invalidateQueries({ queryKey: ["admin", "tags"] });
            void client.invalidateQueries({ queryKey: ["tags"] });
            onDone();
          } catch (e) {
            setErrors(e instanceof ApiError && Object.keys(e.fieldErrors).length ? e.fieldErrors : { form: "Couldn't delete the tag. Try again." });
          } finally {
            setBusy(false);
          }
        },
      },
    ]);

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      if (tag) await adminApi.updateTag(token!, tag.id, fields);
      else await adminApi.createTag(token!, fields);
      void client.invalidateQueries({ queryKey: ["admin", "tags"] });
      void client.invalidateQueries({ queryKey: ["tags"] });
      onDone();
    } catch (e) {
      setErrors(e instanceof ApiError && Object.keys(e.fieldErrors).length ? e.fieldErrors : { form: "Couldn't save the tag. Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className={tag ? "gap-3" : "gap-3 rounded-card bg-card p-4"}>
      {tag ? null : <Text variant="title3">New tag</Text>}
      <TextField label="Name" value={fields.name} onChangeText={(name) => set({ name })} error={errors.name} autoFocus />
      <TextField label="Description (optional)" value={fields.description} onChangeText={(description) => set({ description })} error={errors.description} />
      <View className="gap-1.5">
        <Text variant="label" className={errors.tagGroup ? "text-destructive" : undefined}>
          Group
        </Text>
        <View className="flex-row flex-wrap gap-2">
          {TAG_GROUPS.map((g) => (
            <Chip key={g.id} label={g.label} surface="solid" selected={fields.tagGroup === g.id} onPress={() => set({ tagGroup: g.id })} />
          ))}
        </View>
        {errors.tagGroup ? (
          <Text variant="footnote" className="text-destructive">
            {errors.tagGroup}
          </Text>
        ) : null}
      </View>
      {errors.form ? (
        <Text variant="footnote" className="text-destructive">
          {errors.form}
        </Text>
      ) : null}
      <View className="flex-row gap-2">
        <Button label={tag ? "Save" : "Add tag"} size="sm" loading={busy} disabled={!fields.name.trim()} onPress={save} />
        <Button label="Cancel" size="sm" variant="secondary" onPress={onDone} />
        {tag && tag.recipeCount === 0 ? <Button label="Delete" size="sm" variant="destructive" disabled={busy} onPress={remove} /> : null}
      </View>
    </View>
  );
}
