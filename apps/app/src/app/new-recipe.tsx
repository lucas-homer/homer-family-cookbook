import { Redirect } from "expo-router";
import * as React from "react";
import { RecipeEditor } from "@/components/recipe-editor";
import { useAuth } from "@/lib/auth";
import { emptyDraft } from "@/lib/recipe-draft";

export default function NewRecipeScreen() {
  const { user, ready } = useAuth();
  const [initial] = React.useState(emptyDraft);
  if (!ready) return null;
  if (!user) return <Redirect href="/sign-in" />;
  return <RecipeEditor mode="new" initial={initial} />;
}
