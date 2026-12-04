import { useQuery } from "@tanstack/react-query";
import type * as ImagePicker from "expo-image-picker";
import * as React from "react";
import { ActionSheetIOS, Alert, Animated, Modal, Platform, Pressable, ScrollView, TextInput, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { durationLabel, MAX_TIMERS_PER_STEP, MAX_TIMER_SECONDS, MIN_TIMER_SECONDS } from "@shared/recipe-steps";
import { StickyFooterCard, StickyScope, useStickyFooterScope } from "@/components/sticky-footer";
import { AddPhoto, AddRow, autoGrowProps, Icon, Photo, SegmentedTabs, SheetSurface, SwipeRow, TagField, TagPicker, Text, TextAction, TextField, useAutoGrow } from "@/components/ui";
import { api, toTag } from "@/lib/api";
import { pickMedia, type Source } from "@/lib/media";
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
import { hasRequiredTag, type Tag } from "@/lib/tags";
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
  // Add ingredient / Add step stay in reach above the Dictate pill when a list runs past the screen.
  const { scope, scrollProps, setContent, reset } = useStickyFooterScope(insets.bottom + bottomInset + 8);
  React.useEffect(() => reset(), [section, wide, reset]);

  const parts: Record<Section, React.ReactNode> = {
    Basics: <BasicsSection draft={draft} setDraft={setDraft} errors={errors} photos={photos} fresh={fresh} />,
    Ingredients: <IngredientsSection draft={draft} setDraft={setDraft} errors={errors} fresh={fresh} />,
    Steps: <StepsSection draft={draft} setDraft={setDraft} errors={errors} fresh={fresh} />,
  };

  if (wide) {
    return (
      <StickyScope.Provider value={scope}>
      <Animated.ScrollView {...scrollProps} automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: bottom }}>
        <View ref={setContent} collapsable={false} style={{ paddingTop: 8 }}>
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
        </View>
      </Animated.ScrollView>
      </StickyScope.Provider>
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
      <StickyScope.Provider value={scope}>
        <Animated.ScrollView
          key={section}
          {...scrollProps}
          automaticallyAdjustKeyboardInsets
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottom }}
        >
          <View ref={setContent} collapsable={false}>
            {parts[section]}
            {footer && section === "Basics" ? <View className="mt-8 items-center">{footer}</View> : null}
          </View>
        </Animated.ScrollView>
      </StickyScope.Provider>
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
      <TagSheet visible={picking} tags={all} selected={new Set(draft.categoryIds)} onToggle={toggle} onDone={() => setPicking(false)} />
    </View>
  );
}

function TagSheet({ visible, tags, selected, onToggle, onDone }: { visible: boolean; tags: Tag[]; selected: Set<string>; onToggle: (t: Tag) => void; onDone: () => void }) {
  const { colors } = useTheme();
  const ids = React.useMemo(() => new Set<Tag["id"]>(tags.filter((t) => selected.has(String(t.id))).map((t) => t.id)), [tags, selected]);
  const pickedTags = tags.filter((t) => ids.has(t.id));
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onDone}>
      <View className="flex-1" style={{ backgroundColor: colors.grouped }}>
        <SheetSurface title="Tags" confirm={{ label: "Done", onPress: onDone }} fill>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>
            {!hasRequiredTag(pickedTags) ? (
              <Text variant="footnote" className="mb-3">
                Every recipe needs a Course, like Breads or Mains.
              </Text>
            ) : null}
            <TagPicker tags={tags} selected={ids} onToggle={onToggle} />
          </ScrollView>
        </SheetSurface>
      </View>
    </Modal>
  );
}

// ---------- Photos (new recipes) ----------

/**
 * Photos picked before the recipe exists. They upload after it's saved.
 * (Editing a recipe uses the recipe page's gallery, which uploads at once.)
 */
export function PendingPhotos({ assets, onChange }: { assets: ImagePicker.ImagePickerAsset[]; onChange: (a: ImagePicker.ImagePickerAsset[]) => void }) {
  const add = async (source: Source) => {
    try {
      const asset = await pickMedia(source);
      if (asset) onChange([...assets, asset]);
    } catch (e) {
      Alert.alert("Couldn't add that", e instanceof Error ? e.message : "Something went wrong. Try again.");
    }
  };
  const choose = () => {
    if (Platform.OS !== "ios") return void add("library");
    ActionSheetIOS.showActionSheetWithOptions(
      { options: ["Take Photo or Video", "Choose from Library", "Cancel"], cancelButtonIndex: 2 },
      (i) => (i === 0 ? void add("camera") : i === 1 ? void add("library") : undefined),
    );
  };
  if (!assets.length) return <AddPhoto onPress={choose} note="Photos upload when you save" />;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }} className="-mx-4 px-4">
      {assets.map((a, i) => (
        <View key={a.uri}>
          <Photo source={{ uri: a.uri }} alt={`Photo ${i + 1}`} width={120} height={96} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove photo ${i + 1}`}
            hitSlop={8}
            onPress={() => onChange(assets.filter((x) => x !== a))}
            className="absolute right-1.5 top-1.5 h-7 w-7 items-center justify-center rounded-full bg-black/55"
          >
            <Icon name="x" size={14} strokeWidth={2.6} color="#ffffff" />
          </Pressable>
        </View>
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add another photo"
        onPress={choose}
        className="h-24 w-24 items-center justify-center rounded-card border-2 border-dashed border-border/20 active:opacity-70"
      >
        <Icon name="plus" size={22} color="mutedForeground" />
      </Pressable>
    </ScrollView>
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
      <StickyFooterCard className="overflow-hidden rounded-card bg-card" footer={<AddRow label="Add ingredient" onPress={add} />}>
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
      </StickyFooterCard>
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
      <StickyFooterCard className="overflow-hidden rounded-card bg-card" footer={<AddRow label="Add step" onPress={add} />}>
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
      </StickyFooterCard>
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
