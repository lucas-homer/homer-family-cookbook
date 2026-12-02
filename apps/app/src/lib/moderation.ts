import { useQueryClient } from "@tanstack/react-query";
import { Alert } from "react-native";
import { api, ApiError } from "./api";
import { useAuth } from "./auth";

// Hiding a person (App Store guideline 1.2 "block"): their recipes leave your
// Library, search and tags. Only you see the difference, and they aren't told.

/** Every list that leaves out hidden people, plus open recipes (their menus say Hide or Show). */
const AFFECTED = ["library", "tag", "search", "recipe", "hidden", "favorites", "recent"];

export function useHidePerson() {
  const { token } = useAuth();
  const client = useQueryClient();
  const refresh = () => Promise.all(AFFECTED.map((k) => client.invalidateQueries({ queryKey: [k] })));
  const fail = (e: unknown) =>
    Alert.alert("That didn't work", e instanceof ApiError && e.status === 0 ? "You're offline. Try again when you're connected." : "Try again in a moment.");

  /** Asks first, then hides. `done` runs after it's hidden. */
  const hide = (person: { id: string; firstName: string }, done?: () => void) =>
    Alert.alert(
      `Hide ${person.firstName}'s recipes?`,
      `You won't see recipes ${person.firstName} adds in the Library, search or tags. ${person.firstName} won't be told. You can show them again from Account.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Hide",
          onPress: async () => {
            try {
              await api.hidePerson(token!, person.id);
              await refresh();
              done?.();
            } catch (e) {
              fail(e);
            }
          },
        },
      ],
    );

  const show = async (person: { id: string }) => {
    try {
      await api.showPerson(token!, person.id);
      await refresh();
    } catch (e) {
      fail(e);
    }
  };

  return { hide, show };
}
