import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import * as React from "react";
import { Alert, View } from "react-native";
import { AdminPage, Section, shortDate } from "@/components/admin/admin-page";
import { Empty, LoadError, Loading } from "@/components/screen";
import { Button, Group, ListRow, Text } from "@/components/ui";
import { adminApi, ApiError, REPORT_REASONS, type AdminReport } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const reasonLabel = (r: AdminReport["reason"]) => REPORT_REASONS.find((x) => x.value === r)?.label ?? r;
const statusLabel: Record<AdminReport["status"], string> = { open: "Open", dismissed: "Dismissed", "recipe-deleted": "Deleted", "member-removed": "Removed" };

// Reports: recipes people reported. Admins get an email for each, and act here.
export default function AdminReports() {
  const { token } = useAuth();
  const q = useQuery({ queryKey: ["admin", "reports"], queryFn: () => adminApi.reports(token!), enabled: !!token });
  const reports = q.data?.reports ?? [];
  const open = reports.filter((r) => r.status === "open");
  const handled = reports.filter((r) => r.status !== "open");
  return (
    <AdminPage title="Reports" intro="Recipes people reported. Admins get an email for each report. Act on it here.">
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <>
          {open.length ? (
            <View className="flex-row flex-wrap gap-3">
              {open.map((r) => (
                <ReportCard key={r.id} report={r} />
              ))}
            </View>
          ) : (
            <Empty title="Nothing to look at" message="When someone reports a recipe, it shows up here." />
          )}
          {handled.length ? (
            <Section title="Handled">
              <Group>
                {handled.map((r) => (
                  <ListRow key={r.id} label={`${reasonLabel(r.reason)} · ${r.recipeTitle}`} detail={statusLabel[r.status]} chevron={false} />
                ))}
              </Group>
            </Section>
          ) : null}
        </>
      )}
    </AdminPage>
  );
}

function ReportCard({ report: r }: { report: AdminReport }) {
  const { token } = useAuth();
  const client = useQueryClient();
  const author = r.authorName?.split(" ")[0] ?? "them";

  const act = (title: string, message: string, label: string, action: "dismiss" | "delete-recipe" | "remove-member") =>
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel" },
      {
        text: label,
        style: action === "dismiss" ? "default" : "destructive",
        onPress: async () => {
          try {
            await adminApi.resolveReport(token!, r.id, action);
            await Promise.all(["admin", "library", "tag", "search", "recipe"].map((k) => client.invalidateQueries({ queryKey: [k] })));
          } catch (e) {
            Alert.alert("That didn't work", e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : "Try again in a moment.");
          }
        },
      },
    ]);

  return (
    <View className="min-w-[300px] flex-1 gap-2 rounded-card bg-card p-4" style={{ maxWidth: 460 }}>
      <Text variant="footnote" className="font-semibold uppercase tracking-wide text-primary">
        {reasonLabel(r.reason)}
      </Text>
      <Text variant="headline">{r.recipeTitle}</Text>
      <Text variant="footnote" className="text-muted-foreground">
        {[r.authorName ? `By ${r.authorName}` : null, r.reporterName ? `reported by ${r.reporterName}` : null, shortDate(r.createdAt)].filter(Boolean).join(" · ")}
      </Text>
      {r.details ? <Text variant="callout">{`“${r.details}”`}</Text> : null}
      <View className="mt-1 flex-row flex-wrap gap-2">
        {r.recipeId ? <Button size="sm" variant="secondary" label="Open recipe" onPress={() => router.push(`/recipe/${r.recipeId}`)} /> : null}
        <Button size="sm" variant="secondary" label="Dismiss" onPress={() => act("Dismiss this report?", "The recipe stays as it is.", "Dismiss", "dismiss")} />
        {r.recipeId ? (
          <Button
            size="sm"
            variant="secondary"
            label="Delete recipe"
            onPress={() => act(`Delete ${r.recipeTitle}?`, "It's removed from the cookbook for everyone, with its photos and notes. This can't be undone.", "Delete", "delete-recipe")}
          />
        ) : null}
        {r.authorId ? (
          <Button
            size="sm"
            variant="text"
            label={`Remove ${author}`}
            onPress={() =>
              act(
                `Remove ${author} from the cookbook?`,
                `${author} is signed out everywhere and can't sign in again. Their account details are erased. Recipes they added stay unless you delete them.`,
                "Remove",
                "remove-member",
              )
            }
          />
        ) : null}
      </View>
    </View>
  );
}
