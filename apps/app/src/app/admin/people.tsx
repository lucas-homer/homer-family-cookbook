import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { Alert, View } from "react-native";
import { AdminPage, shortDate } from "@/components/admin/admin-page";
import { LoadError, Loading } from "@/components/screen";
import { Avatar, Button, Text, TextField } from "@/components/ui";
import { adminApi, ApiError, authorName, type AdminPerson } from "@/lib/api";
import { useAuth } from "@/lib/auth";

// People: everyone with an account, and what an admin can do for them.
export default function AdminPeople() {
  const { token } = useAuth();
  const q = useQuery({ queryKey: ["admin", "people"], queryFn: () => adminApi.people(token!), enabled: !!token });
  const [find, setFind] = React.useState("");
  const needle = find.trim().toLowerCase();
  const people = (q.data?.people ?? []).filter((p) => !needle || `${authorName(p)} ${p.email}`.toLowerCase().includes(needle));
  return (
    <AdminPage title="People" intro="Everyone with an account. Admins can invite people, manage tags and use these tools.">
      <TextField label="Find someone" value={find} onChangeText={setFind} placeholder="Name or email" autoCapitalize="none" />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <View className="flex-row flex-wrap gap-3">
          {people.map((p) => (
            <PersonCard key={p.id} person={p} />
          ))}
        </View>
      )}
    </AdminPage>
  );
}

function PersonCard({ person: p }: { person: AdminPerson }) {
  const { token, user } = useAuth();
  const client = useQueryClient();
  const me = user?.id === p.id;
  const refresh = () => void client.invalidateQueries({ queryKey: ["admin", "people"] });
  const fail = (e: unknown) =>
    Alert.alert("That didn't work", e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : "Try again in a moment.");

  const ask = (title: string, message: string, label: string, run: () => Promise<unknown>, done?: string) =>
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel" },
      {
        text: label,
        onPress: async () => {
          try {
            await run();
            refresh();
            if (done) Alert.alert(done);
          } catch (e) {
            fail(e);
          }
        },
      },
    ]);

  const name = authorName(p);
  return (
    <View className="min-w-[300px] flex-1 gap-3 rounded-card bg-card p-4" style={{ maxWidth: 460 }}>
      <View className="flex-row items-center gap-3">
        <Avatar name={name} size={44} />
        <View className="flex-1">
          <Text className="font-semibold" numberOfLines={1}>
            {name}
            {me ? " (you)" : ""}
          </Text>
          <Text variant="footnote" className="text-muted-foreground" numberOfLines={1} selectable>
            {p.email}
          </Text>
        </View>
        <View className={`rounded-full px-2.5 py-1 ${p.role === "ADMIN" ? "bg-primary/10" : "bg-muted"}`}>
          <Text className={`text-[12px] font-semibold ${p.role === "ADMIN" ? "text-primary" : "text-muted-foreground"}`}>{p.role === "ADMIN" ? "Admin" : "Member"}</Text>
        </View>
      </View>
      <Text variant="footnote" className="text-muted-foreground">
        {[
          `Joined ${shortDate(p.createdAt)}`,
          `active ${shortDate(p.lastActiveAt)}`,
          `${p.recipeCount} ${p.recipeCount === 1 ? "recipe" : "recipes"}`,
          `${p.favoriteCount} favorites`,
          `signed in on ${p.sessionCount} ${p.sessionCount === 1 ? "device" : "devices"}`,
        ].join(" · ")}
      </Text>
      {me ? null : (
        <View className="flex-row flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            label={p.role === "ADMIN" ? "Make member" : "Make admin"}
            onPress={() =>
              p.role === "ADMIN"
                ? ask(`Make ${p.firstName} a member?`, "They can still read, add and edit their own recipes, but not use the admin tools.", "Make member", () => adminApi.setRole(token!, p.id, "MEMBER"))
                : ask(`Make ${p.firstName} an admin?`, "Admins can invite people, change anyone's recipes, manage tags and use these tools.", "Make admin", () => adminApi.setRole(token!, p.id, "ADMIN"))
            }
          />
          <Button
            size="sm"
            variant="secondary"
            label="Email a reset link"
            onPress={() =>
              ask(`Email ${p.firstName} a reset link?`, `A link to choose a new password goes to ${p.email}. It works for 1 hour.`, "Send", () => adminApi.sendPasswordReset(token!, p.id), "Reset link sent")
            }
          />
          {p.sessionCount ? (
            <Button
              size="sm"
              variant="text"
              label="Sign out everywhere"
              onPress={() =>
                ask(`Sign ${p.firstName} out everywhere?`, "For a lost phone or a shared computer. They can sign back in with their password.", "Sign out", () => adminApi.signOutEverywhere(token!, p.id))
              }
            />
          ) : null}
          <Button
            size="sm"
            variant="text"
            label="Remove from the cookbook"
            onPress={() =>
              ask(
                `Remove ${p.firstName} from the cookbook?`,
                `${p.firstName} is signed out everywhere and can't sign in again. Their email, password and favorites are erased. Recipes they added stay unless you delete them.`,
                "Remove",
                () => adminApi.removeMember(token!, p.id),
                `${p.firstName} was removed`,
              )
            }
          />
        </View>
      )}
    </View>
  );
}
