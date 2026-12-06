import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { Modal, Pressable, ScrollView, TextInput, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { durationLabel, MAX_TIMERS_PER_STEP, MAX_TIMER_SECONDS, MIN_TIMER_SECONDS } from "@shared/recipe-steps";
import { PhotoDragScrollLock } from "@/components/photo-grid";
import { AddRow, autoGrowProps, Icon, SegmentedTabs, SheetSurface, SwipeRow, TagField, TagPicker, Text, TextAction, TextField, Toast, useAutoGrow } from "@/components/ui";
import { api, ApiError, toTag, type ApiTag } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  newIngredient,
  newStep,
  parseIngredientList,
  SECTIONS,
  stepTimers,
  type Draft,
  type DraftIngredient,
  type DraftStep,
  type Section,
} from "@/lib/recipe-draft";
import { cleanTagName, TAG_NAME_MAX } from "@/lib/tag-names";
import { CHOOSABLE_GROUPS, hasRequiredTag, suggestTagGroup, TAG_GROUP_HINTS, tagGroupLabel, type Tag, type TagGroup } from "@/lib/tags";
import { cn } from "@/lib/utils";
import { useTheme } from "@/theme/use-theme";

// The recipe form: Basics, Ingredients and Steps. Tabs on iPhone; on iPad and
// other wide windows the three sections sit side by side, as in the designs.
// The screen (new or edit) owns the draft and saving; this only draws it.

export const WIDE_FORM_MIN_WIDTH = 900;

export type SetDraft = (update: (d: Draft) => Draft) => void;

export function useTags() {
  return useQuery({ queryKey: ["tags"], queryFn: api.tags, select: (r) => r.tags.map(toTag) });
}

type FormProps = {
  draft: Draft;
  setDraft: SetDraft;
  section: Section;
  onSection: (s: Section) => void;
  errors: Record<string, string>;
  /** Basics, above the title: the photo area. */
  photos?: React.ReactNode;
  /** Under the last section, e.g. Delete recipe. */
  footer?: React.ReactNode;
  /** Room to leave at the bottom, e.g. for the voice bar. */
  bottomInset?: number;
  /** Fields (by name) and rows (by key) just filled by voice: butter until they fade. */
  fresh?: ReadonlySet<string>;
};

const NONE: ReadonlySet<string> = new Set();

export function RecipeForm({ draft, setDraft, section, onSection, errors, photos, footer, bottomInset = 0, fresh = NONE }: FormProps) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const wide = width >= WIDE_FORM_MIN_WIDTH;
  const tabError = (s: Section) => Object.keys(errors).some((k) => sectionFor(k) === s);
  const bottom = insets.bottom + 40 + bottomInset;
  // Off while a photo is dragged to a new place, so the page holds still.
  const [scrollLocked, setScrollLocked] = React.useState(false);

  const parts: Record<Section, React.ReactNode> = {
    Basics: <BasicsSection draft={draft} setDraft={setDraft} errors={errors} photos={photos} fresh={fresh} />,
    Ingredients: <IngredientsSection draft={draft} setDraft={setDraft} errors={errors} fresh={fresh} />,
    Steps: <StepsSection draft={draft} setDraft={setDraft} errors={errors} fresh={fresh} />,
  };

  if (wide) {
    return (
      <PhotoDragScrollLock.Provider value={setScrollLocked}>
        <ScrollView
          scrollEnabled={!scrollLocked}
          automaticallyAdjustKeyboardInsets
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 8, paddingBottom: bottom }}
        >
          <View className="flex-row items-start gap-5">
            {SECTIONS.map((s) => (
              <View key={s} className="min-w-0 flex-1 gap-3">
                <Text variant="title2" className={cn(tabError(s) && "text-destructive")}>
                  {s}
                </Text>
                {parts[s]}
              </View>
            ))}
          </View>
          {footer ? <View className="mt-8 items-center">{footer}</View> : null}
        </ScrollView>
      </PhotoDragScrollLock.Provider>
    );
  }

  return (
    <View className="flex-1">
      <View className="px-4 pb-3">
        <SegmentedTabs options={SECTIONS} value={section} onChange={onSection} />
        {Object.keys(errors).length && !tabError(section) ? (
          <Text variant="footnote" className="mt-2 text-center text-destructive">
            Check {SECTIONS.filter(tabError).join(" and ")}
          </Text>
        ) : null}
      </View>
      <PhotoDragScrollLock.Provider value={setScrollLocked}>
        <ScrollView
          key={section}
          scrollEnabled={!scrollLocked}
          automaticallyAdjustKeyboardInsets
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottom }}
        >
          {parts[section]}
          {footer && section === "Basics" ? <View className="mt-8 items-center">{footer}</View> : null}
        </ScrollView>
      </PhotoDragScrollLock.Provider>
    </View>
  );
}

function sectionFor(field: string): Section {
  if (field.startsWith("ingredients")) return "Ingredients";
  if (field === "instructions" || field.startsWith("stepTimers")) return "Steps";
  return "Basics";
}

// ---------- Basics ----------

function BasicsSection({ draft, setDraft, errors, photos, fresh }: { draft: Draft; setDraft: SetDraft; errors: Record<string, string>; photos?: React.ReactNode; fresh: ReadonlySet<string> }) {
  const tags = useTags();
  const [picking, setPicking] = React.useState(false);
  const all = tags.data ?? [];
  const picked = draft.categoryIds.map((id) => all.find((t) => String(t.id) === id)).filter((t): t is Tag => !!t);
  const toggle = (t: Tag) =>
    setDraft((d) => {
      const id = String(t.id);
      return { ...d, categoryIds: d.categoryIds.includes(id) ? d.categoryIds.filter((c) => c !== id) : [...d.categoryIds, id] };
    });

  return (
    <View className="gap-3">
      {photos}
      <TextField
        label="Title"
        placeholder="Recipe name"
        value={draft.title}
        onChangeText={(title) => setDraft((d) => ({ ...d, title }))}
        tone={fresh.has("title") ? "heard" : "default"}
        error={errors.title}
        autoCapitalize="words"
        returnKeyType="done"
        wrap
      />
      <View className="gap-1">
        <TagField tags={picked} onAdd={() => setPicking(true)} onRemove={toggle} />
        {errors.categoryIds ? (
          <Text variant="footnote" className="text-destructive">
            {errors.categoryIds}
          </Text>
        ) : null}
      </View>
      <TextField
        label="Makes"
        placeholder="e.g. 12, or 6 to 8 servings"
        value={draft.servings}
        onChangeText={(servings) => setDraft((d) => ({ ...d, servings }))}
        tone={fresh.has("servings") ? "heard" : "default"}
        error={errors.servings}
      />
      <TextField
        label="The story"
        placeholder="Where it came from…"
        multiline
        value={draft.background}
        onChangeText={(background) => setDraft((d) => ({ ...d, background }))}
        tone={fresh.has("background") ? "heard" : "default"}
        error={errors.background}
      />
      <TagSheet
        visible={picking}
        tags={all}
        selected={new Set(draft.categoryIds)}
        onToggle={toggle}
        onDone={() => setPicking(false)}
        ingredientNames={draft.ingredients.map((i) => i.name)}
      />
    </View>
  );
}

function TagSheet({
  visible,
  tags,
  selected,
  onToggle,
  onDone,
  ingredientNames,
}: {
  visible: boolean;
  tags: Tag[];
  selected: Set<string>;
  onToggle: (t: Tag) => void;
  onDone: () => void;
  /** For guessing a new tag's group: an ingredient of this recipe is an Ingredient tag. */
  ingredientNames: readonly string[];
}) {
  const { colors } = useTheme();
  const { token } = useAuth();
  const client = useQueryClient();
  const ids = React.useMemo(() => new Set<Tag["id"]>(tags.filter((t) => selected.has(String(t.id))).map((t) => t.id)), [tags, selected]);
  const pickedTags = tags.filter((t) => ids.has(t.id));
  // Making a new tag: the sheet shows its name and group instead of the list.
  // tagGroup starts as our guess (suggested); null = none picked, which Add treats as Skip.
  const [making, setMaking] = React.useState<NewTag | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [toast, setToast] = React.useState<string | null>(null);
  // Kept here so going Back (or swiping the New tag step away) keeps what was typed.
  const [query, setQuery] = React.useState("");

  React.useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  // The word rules had no guess: ask the model. Its answer only fills in if
  // the person hasn't picked a group (or changed the name) meanwhile.
  const askModel = async (name: string) => {
    if (!token) return;
    try {
      const { tagGroup } = await api.suggestTagGroup(token, name);
      const group = CHOOSABLE_GROUPS.find((g) => g.id === tagGroup)?.id;
      if (group) setMaking((m) => (m && m.name === name && !m.tagGroup && !m.suggested ? { ...m, tagGroup: group, suggested: group } : m));
    } catch {
      // No suggestion; the person picks or skips.
    }
  };

  const close = () => {
    setMaking(null);
    setErrors({});
    setQuery("");
    onDone();
  };

  const add = async (skip = false) => {
    if (!making || !token) return;
    setBusy(true);
    setErrors({});
    try {
      const { tag: made, created } = await api.createTag(token, { name: making.name, tagGroup: skip ? null : making.tagGroup });
      const tag = toTag({ ...made, recipeCount: tags.find((t) => String(t.id) === made.id)?.count ?? 0 });
      // Into the list at once, so it shows as picked before the refetch.
      client.setQueryData<{ tags: ApiTag[] }>(["tags"], (old) =>
        old && !old.tags.some((t) => t.id === made.id) ? { ...old, tags: [...old.tags, { ...made, recipeCount: 0 }] } : old,
      );
      void client.invalidateQueries({ queryKey: ["tags"] });
      if (!selected.has(made.id)) onToggle(tag);
      setToast(created ? `Added ${made.name} to ${tagGroupLabel(made.tagGroup)}` : `${made.name} is already a tag, so it’s picked`);
      setMaking(null);
      setQuery("");
    } catch (e) {
      setErrors(e instanceof ApiError && Object.keys(e.fieldErrors).length ? e.fieldErrors : { form: e instanceof ApiError && e.status === 0 ? "You’re offline. Try again when you’re back online." : "Couldn’t make the tag. Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={making ? () => setMaking(null) : close}>
      <View className="flex-1" style={{ backgroundColor: colors.grouped }}>
        {making ? (
          <SheetSurface
            title="New tag"
            cancel={{ label: "Back", onPress: () => setMaking(null) }}
            confirm={{ label: busy ? "Adding…" : "Add", onPress: () => add(), disabled: busy || !making.name.trim() }}
            fill
          >
            <NewTagForm value={making} onChange={setMaking} errors={errors} onSubmit={() => add()} onSkip={() => add(true)} busy={busy} />
          </SheetSurface>
        ) : (
          <SheetSurface title="Tags" confirm={{ label: "Done", onPress: close }} fill>
            <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: 40 }}>
              {!hasRequiredTag(pickedTags) ? (
                <Text variant="footnote" className="mb-3">
                  Every recipe needs a Course, like Breads or Mains.
                </Text>
              ) : null}
              <TagPicker
                query={query}
                onQueryChange={setQuery}
                tags={tags}
                selected={ids}
                onToggle={onToggle}
                onCreate={
                  token
                    ? (name) => {
                        const suggested = suggestTagGroup(name, ingredientNames);
                        const clean = cleanTagName(name);
                        setMaking({ name: clean, tagGroup: suggested, suggested });
                        if (!suggested) void askModel(clean);
                      }
                    : undefined
                }
              />
            </ScrollView>
          </SheetSurface>
        )}
        {toast ? (
          <View pointerEvents="none" className="absolute inset-x-0 bottom-10 items-center">
            <Toast message={toast} />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

type NewTag = { name: string; tagGroup: TagGroup | null; suggested: TagGroup | null };

/**
 * The new tag's name and group. Our guess is picked to start with and marked
 * Suggested; Skip (or Add with nothing picked) puts the tag in Other.
 * Groups are a list on iPhone and a 2-column grid in wider sheets.
 */
function NewTagForm({
  value,
  onChange,
  errors,
  onSubmit,
  onSkip,
  busy,
}: {
  value: NewTag;
  onChange: (v: NewTag) => void;
  errors: Record<string, string>;
  onSubmit: () => void;
  onSkip: () => void;
  busy: boolean;
}) {
  const grid = useWindowDimensions().width >= 600;
  return (
    <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: 40, gap: 16 }}>
      <TextField
        label="Name"
        value={value.name}
        onChangeText={(name) => onChange({ ...value, name })}
        error={errors.name}
        autoCapitalize="words"
        maxLength={TAG_NAME_MAX}
        returnKeyType="done"
        onSubmitEditing={() => value.name.trim() && onSubmit()}
      />
      <View className="gap-2">
        <View className="flex-row items-baseline justify-between">
          <Text variant="label" className={errors.tagGroup ? "text-destructive" : undefined}>
            What kind of tag is it?
          </Text>
          <TextAction label="Skip" onPress={onSkip} disabled={busy || !value.name.trim()} />
        </View>
        <View accessibilityRole="radiogroup" className={grid ? "flex-row flex-wrap justify-between gap-y-2.5" : "overflow-hidden rounded-[20px] bg-card"}>
          {CHOOSABLE_GROUPS.map((g, i) => {
            const on = value.tagGroup === g.id;
            const { hint, examples } = TAG_GROUP_HINTS[g.id];
            if (grid) {
              return (
                <Pressable
                  key={g.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${g.label}${value.suggested === g.id ? ", suggested" : ""}. ${hint}. For example ${examples}`}
                  onPress={() => onChange({ ...value, tagGroup: g.id })}
                  className={cn("w-[49%] gap-0.5 rounded-2xl px-3.5 py-3", on ? "border-2 border-primary bg-primary/5" : "border border-border/10 bg-card")}
                >
                  <View className="flex-row items-center gap-2">
                    <Text className={cn("font-semibold", on && "text-primary")}>{g.label}</Text>
                    {value.suggested === g.id ? <SuggestedBadge /> : null}
                  </View>
                  <Text variant="footnote" className="text-muted-foreground">
                    {hint}
                    {"\n"}
                    {examples}
                  </Text>
                </Pressable>
              );
            }
            return (
              <Pressable
                key={g.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${g.label}${value.suggested === g.id ? ", suggested" : ""}. ${hint}. For example ${examples}`}
                onPress={() => onChange({ ...value, tagGroup: g.id })}
                className={cn("min-h-[56px] flex-row items-center gap-3 px-3.5 py-2.5 active:bg-border/5", i < CHOOSABLE_GROUPS.length - 1 && "border-b border-border/10")}
              >
                {on ? (
                  <View className="h-[24px] w-[24px] items-center justify-center rounded-full bg-primary">
                    <Icon name="check" size={14} strokeWidth={3} color="primaryForeground" />
                  </View>
                ) : (
                  <View className="h-[24px] w-[24px] rounded-full border-2 border-border/25" />
                )}
                <View className="flex-1">
                  <View className="flex-row items-center gap-2">
                    <Text className={on ? "font-semibold" : undefined}>{g.label}</Text>
                    {value.suggested === g.id ? <SuggestedBadge /> : null}
                  </View>
                  <Text variant="footnote" className="text-muted-foreground">
                    {hint} · {examples}
                  </Text>
                </View>
              </Pressable>
            );
          })}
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
      <Text variant="footnote" className="text-muted-foreground">
        Not sure? Skip it and the tag goes in Other. Everyone in the family will see this tag and can use it on their recipes.
      </Text>
    </ScrollView>
  );
}

function SuggestedBadge() {
  return (
    <View className="rounded-full bg-accent-soft px-2 py-0.5">
      <Text variant="caption" className="font-semibold text-foreground">
        Suggested
      </Text>
    </View>
  );
}

// ---------- Ingredients ----------

function IngredientsSection({ draft, setDraft, errors, fresh }: { draft: Draft; setDraft: SetDraft; errors: Record<string, string>; fresh: ReadonlySet<string> }) {
  // Wide enough for "2 tablespoons" without breaking the word, where there's room.
  const roomy = useWindowDimensions().width >= WIDE_FORM_MIN_WIDTH;
  const [focusKey, setFocusKey] = React.useState<string | null>(null);
  const update = (key: string, patch: Partial<DraftIngredient>) =>
    setDraft((d) => ({ ...d, ingredients: d.ingredients.map((i) => (i.key === key ? { ...i, ...patch } : i)) }));
  const remove = (key: string) =>
    setDraft((d) => {
      const rest = d.ingredients.filter((i) => i.key !== key);
      return { ...d, ingredients: rest.length ? rest : [newIngredient()] };
    });
  const move = (index: number, by: -1 | 1) =>
    setDraft((d) => {
      const target = index + by;
      if (target < 0 || target >= d.ingredients.length) return d;
      const list = [...d.ingredients];
      [list[index], list[target]] = [list[target]!, list[index]!];
      return { ...d, ingredients: list };
    });
  const add = () => {
    const row = newIngredient();
    setDraft((d) => ({ ...d, ingredients: [...d.ingredients, row] }));
    setFocusKey(row.key);
  };
  // Pasting a whole list into a name splits it into rows.
  const onName = (row: DraftIngredient, text: string) => {
    if (!text.includes("\n")) return update(row.key, { name: text });
    const parsed = parseIngredientList(text);
    if (!parsed.length) return update(row.key, { name: "" });
    setDraft((d) => {
      const at = d.ingredients.findIndex((i) => i.key === row.key);
      const first = { ...row, quantity: row.quantity || parsed[0]!.quantity, name: parsed[0]!.name };
      const more = parsed.slice(1).map((p) => newIngredient(p.quantity, p.name));
      const list = [...d.ingredients];
      list.splice(at, 1, first, ...more);
      return { ...d, ingredients: list };
    });
  };

  return (
    <View className="gap-2">
      <View className="overflow-hidden rounded-card bg-card">
        {draft.ingredients.map((row, i) => (
          <SwipeRow
            key={row.key}
            trailing={[{ label: "Delete", icon: "trash", tone: "destructive", onPress: () => remove(row.key) }]}
            leading={[
              ...(i > 0 ? [{ label: "Move up", icon: "chevronUp" as const, tone: "neutral" as const, onPress: () => move(i, -1) }] : []),
              ...(i < draft.ingredients.length - 1 ? [{ label: "Move down", icon: "chevronDown" as const, tone: "neutral" as const, onPress: () => move(i, 1) }] : []),
            ]}
          >
            <View className={cn("min-h-[52px] flex-row items-center gap-2 px-3", i > 0 && "border-t border-border/10", fresh.has(row.key) && "bg-accent/20")}>
              <PlainInput
                label={`Amount ${i + 1}`}
                placeholder="Amount"
                value={row.quantity}
                onChangeText={(quantity) => update(row.key, { quantity })}
                multiline
                blurOnSubmit
                className={cn(roomy ? "w-[116px]" : "w-[92px]", "font-sans-semibold")}
              />
              <PlainInput
                label={`Ingredient ${i + 1}`}
                placeholder={i === 0 ? "Flour" : "Ingredient"}
                value={row.name}
                onChangeText={(t) => onName(row, t)}
                autoFocus={focusKey === row.key}
                multiline
                blurOnSubmit
                returnKeyType="next"
                onSubmitEditing={i === draft.ingredients.length - 1 ? add : undefined}
                className="flex-1"
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${row.name || `ingredient ${i + 1}`}`}
                hitSlop={8}
                onPress={() => remove(row.key)}
                className="h-6 w-6 items-center justify-center rounded-full bg-primary active:opacity-70"
              >
                <Icon name="minus" size={14} strokeWidth={3} color="primaryForeground" />
              </Pressable>
            </View>
          </SwipeRow>
        ))}
        <View className="border-t border-border/10">
          <AddRow label="Add ingredient" onPress={add} />
        </View>
      </View>
      {errors.ingredients ? (
        <Text variant="footnote" className="px-1.5 text-destructive">
          {errors.ingredients}
        </Text>
      ) : null}
      <Text variant="footnote" className="px-1.5">
        Tip: paste a whole list and it splits into rows. Swipe a row to move or delete it.
      </Text>
    </View>
  );
}

/** Ingredient and step text: grows to show all of it, so the page scrolls, never the field. */
function PlainInput({ label, className, style, ...props }: React.ComponentProps<typeof TextInput> & { label: string; className?: string }) {
  const { colors } = useTheme();
  const ref = useAutoGrow(props.value);
  return (
    <TextInput
      ref={ref}
      numberOfLines={autoGrowProps.numberOfLines}
      testID={label}
      accessibilityLabel={label}
      placeholderTextColor={colors.placeholder}
      selectionColor={colors.primary}
      cursorColor={colors.primary}
      className={cn("min-h-[44px] py-2.5 font-sans text-body text-foreground", className)}
      {...props}
      style={[{ outlineStyle: "none" } as object, autoGrowProps.style, style]}
    />
  );
}

// ---------- Steps ----------

function StepsSection({ draft, setDraft, errors, fresh }: { draft: Draft; setDraft: SetDraft; errors: Record<string, string>; fresh: ReadonlySet<string> }) {
  const [focusKey, setFocusKey] = React.useState<string | null>(null);
  const update = (key: string, patch: Partial<DraftStep>) =>
    setDraft((d) => ({ ...d, steps: d.steps.map((s) => (s.key === key ? { ...s, ...patch } : s)) }));
  const remove = (key: string) =>
    setDraft((d) => {
      const rest = d.steps.filter((s) => s.key !== key);
      return { ...d, steps: rest.length ? rest : [newStep()] };
    });
  const move = (index: number, by: -1 | 1) =>
    setDraft((d) => {
      const target = index + by;
      if (target < 0 || target >= d.steps.length) return d;
      const list = [...d.steps];
      [list[index], list[target]] = [list[target]!, list[index]!];
      return { ...d, steps: list };
    });
  const add = () => {
    const step = newStep();
    setDraft((d) => ({ ...d, steps: [...d.steps, step] }));
    setFocusKey(step.key);
  };
  // A new line in a step starts the next step.
  const onText = (step: DraftStep, text: string) => {
    if (!text.includes("\n")) return update(step.key, { text });
    const [first, ...rest] = text.split(/\r?\n/);
    const more = rest.map((t) => t.trim()).filter(Boolean).map((t) => newStep(t));
    const fresh = more.length ? more : [newStep()];
    setDraft((d) => {
      const at = d.steps.findIndex((s) => s.key === step.key);
      const list = [...d.steps];
      list.splice(at, 1, { ...step, text: first ?? "" }, ...fresh);
      return { ...d, steps: list };
    });
    setFocusKey(fresh.at(-1)!.key);
  };

  return (
    <View className="gap-2">
      <View className="overflow-hidden rounded-card bg-card">
        {draft.steps.map((step, i) => (
          <SwipeRow
            key={step.key}
            trailing={[{ label: "Delete", icon: "trash", tone: "destructive", onPress: () => remove(step.key) }]}
            leading={[
              ...(i > 0 ? [{ label: "Move up", icon: "chevronUp" as const, tone: "neutral" as const, onPress: () => move(i, -1) }] : []),
              ...(i < draft.steps.length - 1 ? [{ label: "Move down", icon: "chevronDown" as const, tone: "neutral" as const, onPress: () => move(i, 1) }] : []),
            ]}
          >
            <View className={cn("flex-row gap-3 p-3", i > 0 && "border-t border-border/10", fresh.has(step.key) && "bg-accent/15")}>
              <View className="mt-2 h-[26px] w-[26px] items-center justify-center rounded-full bg-primary">
                <Text className="text-footnote font-bold text-primary-foreground">{i + 1}</Text>
              </View>
              <View className="flex-1 gap-1">
                <PlainInput
                  label={`Step ${i + 1}`}
                  placeholder={i === 0 ? "Heat the oven to 350°F…" : "Then…"}
                  value={step.text}
                  onChangeText={(t) => onText(step, t)}
                  autoFocus={focusKey === step.key}
                  multiline
                  className="text-callout leading-[22px]"
                />
                <StepTimers step={step} index={i} onChange={(timers) => update(step.key, { timers })} />
              </View>
            </View>
          </SwipeRow>
        ))}
        <View className="border-t border-border/10">
          <AddRow label="Add step" onPress={add} />
        </View>
      </View>
      {errors.instructions || errors.stepTimers ? (
        <Text variant="footnote" className="px-1.5 text-destructive">
          {errors.instructions ?? errors.stepTimers}
        </Text>
      ) : null}
      <Text variant="footnote" className="px-1.5">
        Timers are found in what you write. Tap one to take it off, or add your own.
      </Text>
    </View>
  );
}

/** A step's timer chips: tap to remove, "Add timer" to type one in minutes. */
function StepTimers({ step, index, onChange }: { step: DraftStep; index: number; onChange: (timers: number[]) => void }) {
  const timers = stepTimers(step);
  const [adding, setAdding] = React.useState(false);
  const [minutes, setMinutes] = React.useState("");
  const commit = () => {
    const seconds = Math.round(Number(minutes.replace(",", ".")) * 60);
    if (seconds >= MIN_TIMER_SECONDS && seconds <= MAX_TIMER_SECONDS) onChange([...timers, seconds]);
    setMinutes("");
    setAdding(false);
  };
  if (!step.text.trim() && !timers.length) return null;
  return (
    <View className="flex-row flex-wrap items-center gap-2 pb-1">
      {timers.map((seconds, t) => (
        <Pressable
          key={`${seconds}-${t}`}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${durationLabel(seconds)} timer from step ${index + 1}`}
          onPress={() => onChange(timers.filter((_, j) => j !== t))}
          className="flex-row items-center gap-1.5 rounded-full bg-accent px-2.5 py-[5px] active:opacity-80"
        >
          <Icon name="timer" size={14} color="accentForeground" />
          <Text className="text-footnote font-semibold text-accent-foreground">{durationLabel(seconds)}</Text>
          <Icon name="x" size={11} strokeWidth={2.8} color="accentForeground" />
        </Pressable>
      ))}
      {adding ? (
        <View className="flex-row items-center gap-1.5 rounded-full border border-primary px-2.5">
          <Icon name="timer" size={14} color="primary" />
          <PlainInput
            label={`Timer minutes for step ${index + 1}`}
            placeholder="Minutes"
            value={minutes}
            onChangeText={setMinutes}
            keyboardType="decimal-pad"
            autoFocus
            onBlur={commit}
            onSubmitEditing={commit}
            className="min-h-[30px] w-[72px] py-1 text-footnote"
          />
        </View>
      ) : timers.length < MAX_TIMERS_PER_STEP ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Add timer to step ${index + 1}`} hitSlop={6} onPress={() => setAdding(true)} className="flex-row items-center gap-1 py-1 active:opacity-70">
          <Icon name="plus" size={14} strokeWidth={2.4} color="primary" />
          <Text className="text-footnote font-semibold text-primary">Add timer</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// ---------- Header ----------

/** Cancel · title · Save, as in the designs. `status` sits under the title (e.g. Listening). */
export function FormHeader({ title, onCancel, onSave, saving, status }: { title: string; onCancel: () => void; onSave: () => void; saving?: boolean; status?: React.ReactNode }) {
  return (
    <View className="min-h-[44px] flex-row items-center justify-between px-4 pb-3">
      <TextAction label="Cancel" tone="foreground" onPress={onCancel} />
      <View className="items-center gap-px">
        <Text variant="headline">{title}</Text>
        {status}
      </View>
      <View className="min-w-[60px] items-end">
        {saving ? <Text className="text-muted-foreground">Saving…</Text> : <TextAction label="Save" bold onPress={onSave} />}
      </View>
    </View>
  );
}

export function DeleteRecipeButton({ onPress, busy }: { onPress: () => void; busy?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={busy} onPress={onPress} className={cn("h-11 flex-row items-center gap-2 px-4 active:opacity-70", busy && "opacity-50")}>
      <Icon name="trash" size={18} color="destructive" />
      <Text className="font-semibold text-destructive">{busy ? "Deleting…" : "Delete recipe"}</Text>
    </Pressable>
  );
}
