import { Redirect, router } from "expo-router";
import * as React from "react";
import { ScrollView, View } from "react-native";
import { ImportHeader, Problem, Reading, useOpenImported } from "@/components/import-parts";
import { useTopInset } from "@/components/screen";
import { Button, Icon, Text, TextField } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { importApi } from "@/lib/api";
import { importProblem } from "@/lib/recipe-import";

// Paste a link: the server reads the recipe from the page (its recipe data,
// or the page text) and the New recipe form opens filled in.

type Phase = { kind: "edit"; error?: string } | { kind: "reading" } | { kind: "problem"; title: string; detail: string };

export default function ImportLinkScreen() {
  const { user, ready, token } = useAuth();
  const top = useTopInset(8);
  const [url, setUrl] = React.useState("");
  const [phase, setPhase] = React.useState<Phase>({ kind: "edit" });
  const abort = React.useRef<AbortController | null>(null);
  const openImported = useOpenImported();
  React.useEffect(() => () => abort.current?.abort(), []);

  if (!ready) return null;
  if (!user) return <Redirect href="/sign-in" />;

  const get = async () => {
    if (!token) return;
    if (!url.trim()) return setPhase({ kind: "edit", error: "Paste a link first" });
    const controller = new AbortController();
    abort.current = controller;
    setPhase({ kind: "reading" });
    try {
      const { recipe } = await importApi.link(token, url.trim(), controller.signal);
      await openImported(recipe);
    } catch (e) {
      if (controller.signal.aborted) return;
      const problem = importProblem(e, "link", url.trim());
      // A link that isn't a web address is fixed right in the field.
      if ((e as { status?: number }).status === 400) return setPhase({ kind: "edit", error: problem.detail });
      setPhase({ kind: "problem", ...problem });
    }
  };

  const cancel = () => {
    if (phase.kind === "reading") {
      abort.current?.abort();
      return setPhase({ kind: "edit" });
    }
    router.back();
  };

  return (
    <View className="flex-1 bg-grouped" style={{ paddingTop: top }}>
      <ImportHeader title="Paste a link" onCancel={cancel} />
      {/* On iPad the screen keeps a phone-ish width, centred. */}
      <View className="w-full max-w-[640px] flex-1 self-center">
        {phase.kind === "reading" ? (
          <Reading />
        ) : phase.kind === "problem" ? (
          <Problem
            title={phase.title}
            detail={phase.detail}
            actions={[
              { label: "Scan a screenshot instead", icon: "camera", onPress: () => router.replace("/import-photos") },
              { label: "Try another link", icon: "link", onPress: () => (setUrl(""), setPhase({ kind: "edit" })) },
              { label: "Type or dictate it myself", icon: "keyboard", onPress: () => router.replace("/new-recipe") },
            ]}
          />
        ) : (
          <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ paddingHorizontal: 16, gap: 16, paddingBottom: 24 }}>
            <TextField
              label="Recipe link"
              value={url}
              onChangeText={(t) => (setUrl(t), phase.error && setPhase({ kind: "edit" }))}
              placeholder="https://"
              error={phase.error}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              textContentType="URL"
              returnKeyType="go"
              onSubmitEditing={() => void get()}
            />
            <Button label="Get recipe" block disabled={!url.trim()} onPress={() => void get()} />
            <View className="gap-2.5 rounded-card bg-card p-4">
              <Bullet>We take the title, ingredients, steps and servings, and skip the ads and life story.</Bullet>
              <Bullet>The story says where it came from, with the link.</Bullet>
              <Bullet>{"The site’s photos stay on the site. Add your own after you make it."}</Bullet>
            </View>
            <View className="flex-row gap-2.5 rounded-[18px] border border-accent/70 bg-accent/20 px-3.5 py-3">
              <View className="pt-0.5">
                <Icon name="link" size={18} color="accentForeground" />
              </View>
              <Text variant="subhead" className="flex-1">
                <Text variant="subhead" className="font-semibold">
                  New York Times Cooking?{" "}
                </Text>
                Their recipe links only open for subscribers. Use Give to make a gift link, and paste that here.
              </Text>
            </View>
            <Text variant="footnote" className="mx-1.5">
              Tip: in Safari, tap Share › Copy, then come back here, tap the field and choose Paste.
            </Text>
          </ScrollView>
        )}
        </View>
      </View>
    );
  }

  function Bullet({ children }: { children: string }) {
    return (
      <View className="flex-row gap-2.5">
        <View className="pt-0.5">
          <Icon name="check" size={16} strokeWidth={2.6} color="success" />
      </View>
      <Text variant="subhead" className="flex-1">
        {children}
      </Text>
    </View>
  );
}
