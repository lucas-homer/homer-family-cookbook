import { Redirect, useLocalSearchParams } from "expo-router";
import * as React from "react";
import { RecipeEditor } from "@/components/recipe-editor";
import { useAuth } from "@/lib/auth";
import { emptyDraft } from "@/lib/recipe-draft";
import { takePendingImport } from "@/lib/recipe-import";

// A blank form, a form filled in from an import (?from=import), or a blank
// form that starts listening straight away (?dictate=1, from Add a recipe).
export default function NewRecipeScreen() {
  const { user, ready } = useAuth();
  const { dictate } = useLocalSearchParams<{ dictate?: string }>();
  const [start] = React.useState(() => takePendingImport());
  const [initial] = React.useState(() => start?.draft ?? emptyDraft());
  if (!ready) return null;
  if (!user) return <Redirect href="/sign-in" />;
  return (
    <RecipeEditor
      mode="new"
      initial={initial}
      banner={start?.banner}
      initialPhotos={start?.photos}
      hideIntro={!!start || dictate === "1"}
      autoDictate={!start && dictate === "1"}
    />
  );
}
