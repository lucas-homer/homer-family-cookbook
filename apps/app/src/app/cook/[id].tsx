import { router, useLocalSearchParams } from "expo-router";
import { useKeepAwake } from "expo-keep-awake";
import * as React from "react";
import { Platform, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRecipe } from "@/components/recipe-detail";
import { LoadError, Loading, useTopInset } from "@/components/screen";
import { STACK_MAX, TimersList, TimerStack } from "@/components/timers-list";
import { Button, Glass, IconButton, IngredientRow, StepProgress, SwipePager, Text, TimerChip, Toolbar } from "@/components/ui";
import { recipeStepsOf } from "@/lib/api";
import { useCooking } from "@/lib/cooking";
import { useTimers } from "@/lib/timers";

// Cook mode: one step at a time in big type, swipe or tap Next. The screen
// stays on while it's open. Times in a step become timer chips; running
// timers sit above the Back / Next buttons and go off as notifications.
export default function Cook() {
  useKeepAwake();
  const { id } = useLocalSearchParams<{ id: string }>();
  const top = useTopInset();
  const bottom = useSafeAreaInsets().bottom;
  const { q } = useRecipe(id);
  const { session, start, update, finish } = useCooking();
  const [panel, setPanel] = React.useState<"steps" | "ingredients" | "timers">("steps");
  const showIngredients = panel === "ingredients";
  const timers = useTimers();
  // The control panel grows by one bar per stacked timer; leave room above it.
  const stackRoom = Math.min(timers.timers.length, STACK_MAX) * 58 + (timers.timers.length > STACK_MAX ? 36 : 0);

  const data = q.data;
  // Opened from a link with no session yet: start one.
  React.useEffect(() => {
    if (data && session?.recipeId !== id) start(id, data.recipe.title);
  }, [data, id, session?.recipeId, start]);

  const close = () => (router.canGoBack() ? router.back() : router.replace(`/recipe/${id}`));
  const steps = data ? recipeStepsOf(data.recipe) : [];
  const ours = session?.recipeId === id ? session : null;
  const step = Math.min(ours?.step ?? 0, Math.max(0, steps.length - 1));
  const checked = new Set(ours?.checked ?? []);
  const last = step >= steps.length - 1;
  const go = (next: number) => update({ step: next });

  // Wide browser windows: ingredients stay beside the step, and the keyboard
  // works (arrows or space for the next step, Escape to close).
  const { width } = useWindowDimensions();
  const wide = Platform.OS === "web" && width >= 1024;
  const keys = React.useRef({ go, close, step, last, count: steps.length });
  React.useEffect(() => {
    keys.current = { go, close, step, last, count: steps.length };
  });
  React.useEffect(() => {
    if (Platform.OS !== "web") return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      const k = keys.current;
      if ((e.key === "ArrowRight" || e.key === " ") && !k.last && k.count) {
        e.preventDefault();
        k.go(k.step + 1);
      } else if (e.key === "ArrowLeft" && k.step > 0) {
        k.go(k.step - 1);
      } else if (e.key === "Escape") {
        k.close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggle = (ingredientId: string) => {
    const n = new Set(checked);
    if (n.has(ingredientId)) n.delete(ingredientId);
    else n.add(ingredientId);
    update({ checked: [...n] });
  };

  return (
    <View className="flex-1 bg-background">
      <View className="px-[22px]" style={{ paddingTop: top }}>
        <Toolbar
          left={<IconButton icon="x" label="Close cook mode" onPress={close} />}
          title={
            data ? (
              <Text variant="subhead" numberOfLines={1} className="flex-1 text-center font-semibold">
                {data.recipe.title}
              </Text>
            ) : null
          }
          right={
            data?.recipe.ingredients.length && !wide ? (
              <IconButton
                icon={showIngredients ? "pot" : "book"}
                label={showIngredients ? "Show steps" : "Show ingredients"}
                onPress={() => setPanel(showIngredients ? "steps" : "ingredients")}
              />
            ) : null
          }
        />
      </View>

      {q.isPending ? (
        <Loading />
      ) : q.isError && !data ? (
        <LoadError error={q.error} onRetry={() => q.refetch()} />
      ) : !data ? null : panel === "timers" ? (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 16, paddingBottom: 140 + stackRoom + bottom }}>
          <Text variant="title2" className="mb-3">
            Timers
          </Text>
          {timers.timers.length ? (
            <TimersList />
          ) : (
            <Text variant="callout" className="text-muted-foreground">
              No timers running.
            </Text>
          )}
          {Platform.OS === "web" ? (
            <Text variant="footnote" className="mt-3 text-muted-foreground">
              Timers ring while this page is open. Keep the tab open, or use the iPhone app for alerts on the lock screen.
            </Text>
          ) : null}
          <Button label="Back to the steps" variant="text" size="sm" className="mt-3" onPress={() => setPanel("steps")} />
        </ScrollView>
      ) : showIngredients ? (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 16, paddingBottom: 140 + stackRoom + bottom }}>
          <Text variant="title2" className="mb-3">
            Ingredients
          </Text>
          <View className="overflow-hidden rounded-card bg-card">
            {data.recipe.ingredients.map((ing) => (
              <IngredientRow
                key={ing.id}
                quantity={ing.quantity ?? undefined}
                name={ing.name}
                checked={checked.has(ing.id)}
                onToggle={() => toggle(ing.id)}
              />
            ))}
          </View>
        </ScrollView>
      ) : steps.length ? (
        wide ? (
          <View className="flex-1 flex-row self-center" style={{ width: "100%", maxWidth: 1180 }}>
            {data.recipe.ingredients.length ? (
              <ScrollView style={{ width: 360, flexGrow: 0 }} contentContainerStyle={{ paddingLeft: 32, paddingRight: 8, paddingTop: 16, paddingBottom: 140 + stackRoom + bottom }}>
                <Text variant="title2" className="mb-3">
                  Ingredients
                </Text>
                <View className="overflow-hidden rounded-card bg-card">
                  {data.recipe.ingredients.map((ing) => (
                    <IngredientRow key={ing.id} quantity={ing.quantity ?? undefined} name={ing.name} checked={checked.has(ing.id)} onToggle={() => toggle(ing.id)} />
                  ))}
                </View>
              </ScrollView>
            ) : null}
            <View className="flex-1 px-6">
              <SwipePager index={step} count={steps.length} onChange={go} className="flex-1">
                <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 16, paddingBottom: 140 + stackRoom + bottom }}>
                  <StepProgress total={steps.length} current={step + 1} />
                  <Text className="mt-6 text-subhead font-semibold text-primary">
                    Step {step + 1} of {steps.length}
                  </Text>
                  <Text variant="step" className="mt-2">
                    {steps[step]?.text}
                  </Text>
                  {steps[step]?.timers.length ? (
                    <View className="mt-5 flex-row flex-wrap gap-2">
                      {steps[step]!.timers.map((t) => (
                        <TimerChip
                          key={t.seconds}
                          label={t.label}
                          onPress={() =>
                            void timers.start({ label: `Step ${step + 1} · ${t.label}`, seconds: t.seconds, recipeId: id, recipeTitle: data.recipe.title })
                          }
                        />
                      ))}
                    </View>
                  ) : null}
                </ScrollView>
              </SwipePager>
            </View>
          </View>
        ) : (
        <SwipePager index={step} count={steps.length} onChange={go} className="flex-1">
          <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 16, paddingBottom: 140 + stackRoom + bottom }}>
            <StepProgress total={steps.length} current={step + 1} />
            <Text className="mt-6 text-subhead font-semibold text-primary">
              Step {step + 1} of {steps.length}
            </Text>
            <Text variant="step" className="mt-2">
              {steps[step]?.text}
            </Text>
            {steps[step]?.timers.length ? (
              <View className="mt-5 flex-row flex-wrap gap-2">
                {steps[step]!.timers.map((t) => (
                  <TimerChip
                    key={t.seconds}
                    label={t.label}
                    onPress={() =>
                      void timers.start({ label: `Step ${step + 1} · ${t.label}`, seconds: t.seconds, recipeId: id, recipeTitle: data.recipe.title })
                    }
                  />
                ))}
              </View>
            ) : null}
          </ScrollView>
        </SwipePager>
        )
      ) : (
        <View className="px-[22px] pt-6">
          <Text variant="callout" className="text-muted-foreground">
            This recipe has no steps yet.
          </Text>
        </View>
      )}

      {data && steps.length && panel === "steps" ? (
        <Glass
          className="absolute left-2.5 right-2.5 gap-3 rounded-[40px] px-5 pb-[18px] pt-4"
          style={[{ bottom: Math.max(bottom, 12) }, wide ? { left: "50%", right: undefined, width: 640, transform: [{ translateX: -320 }] } : null]}
        >
          <TimerStack recipeId={id} onShowAll={() => setPanel("timers")} />
          <View className="flex-row gap-2.5">
          <View className="flex-1">
            <Button label="Back" variant="secondary" block disabled={step === 0} onPress={() => go(step - 1)} />
          </View>
          <View className="flex-[2]">
            <Button
              label={last ? "Done cooking" : "Next step"}
              icon={last ? "check" : undefined}
              block
              onPress={() => {
                if (!last) return go(step + 1);
                finish();
                close();
              }}
            />
          </View>
          </View>
        </Glass>
      ) : null}
    </View>
  );
}
