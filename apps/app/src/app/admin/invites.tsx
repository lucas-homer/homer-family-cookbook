import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { Alert, View } from "react-native";
import { AdminPage, futureDate, Section, shareLink, shortDate } from "@/components/admin/admin-page";
import { LoadError, Loading } from "@/components/screen";
import { Button, Chip, SegmentedTabs, Text, TextField } from "@/components/ui";
import { adminApi, ApiError, type AdminInvite, type InviteSendResult, type Role } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type Errors = Record<string, string>;
const ROLES = ["Member", "Admin"] as const;
const roleOf = (r: (typeof ROLES)[number]): Role => (r === "Admin" ? "ADMIN" : "MEMBER");

const errorsFrom = (e: unknown, fallback: string): Errors =>
  e instanceof ApiError && Object.keys(e.fieldErrors).length ? e.fieldErrors : { form: e instanceof ApiError && e.status === 0 ? "You're offline. Try again." : fallback };

function useRefreshInvites() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: ["admin", "invites"] });
    void client.invalidateQueries({ queryKey: ["admin", "overview"] });
  };
}

// Invites: signing up needs one. Links are shown once, right after they're made
// (only a hash of the token is stored).
export default function AdminInvites() {
  const { token } = useAuth();
  const q = useQuery({ queryKey: ["admin", "invites"], queryFn: () => adminApi.invites(token!), enabled: !!token });
  return (
    <AdminPage
      title="Invites"
      intro="Signing up needs an invite. Invite links open the app if it's installed, and are only shown here right after you make them."
    >
      <View className="flex-row flex-wrap gap-6">
        <View className="min-w-[300px] flex-1">
          <FamilyLink />
        </View>
        <View className="min-w-[300px] flex-1">
          <OnePersonLink />
        </View>
      </View>
      <EmailInvites />
      <Section title="All invites">
        {q.isPending ? <Loading /> : q.isError ? <LoadError error={q.error} onRetry={() => q.refetch()} /> : <InviteList invites={q.data.invites} />}
      </Section>
    </AdminPage>
  );
}

function FormErrors({ errors }: { errors: Errors }) {
  const list = Object.values(errors).filter(Boolean);
  if (!list.length) return null;
  return (
    <View className="gap-1">
      {list.map((m) => (
        <Text key={m} variant="footnote" className="text-destructive">
          {m}
        </Text>
      ))}
    </View>
  );
}

function LinkResult({ url, note }: { url: string; note: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <View className="gap-2 rounded-card bg-accent-soft p-4">
      <Text selectable className="font-semibold" numberOfLines={2}>
        {url}
      </Text>
      <Text variant="footnote" className="text-muted-foreground">
        {note}
      </Text>
      <Button label={copied ? "Copied" : "Copy link"} icon={copied ? "check" : "link"} size="sm" variant="butter" onPress={async () => setCopied(await shareLink(url))} />
    </View>
  );
}

function FamilyLink() {
  const { token } = useAuth();
  const refresh = useRefreshInvites();
  const [people, setPeople] = React.useState("20");
  const [days, setDays] = React.useState("14");
  const [errors, setErrors] = React.useState<Errors>({});
  const make = useMutation({
    mutationFn: () => adminApi.createInvite(token!, { email: "", role: "MEMBER", expiresInDays: Number(days), maxUses: Number(people) }),
    onMutate: () => setErrors({}),
    onSuccess: refresh,
    onError: (e) => setErrors(errorsFrom(e, "Couldn't make the link. Try again.")),
  });
  return (
    <Section title="Family link" footer="One link for the family group chat. Anyone with it can join as a member until it expires or that many people have joined.">
      <View className="gap-3 rounded-card bg-card p-4">
        <View className="flex-row gap-3">
          <TextField label="People" value={people} onChangeText={setPeople} keyboardType="number-pad" className="flex-1" error={errors.maxUses} />
          <TextField label="Days" value={days} onChangeText={setDays} keyboardType="number-pad" className="flex-1" error={errors.expiresInDays} />
        </View>
        <FormErrors errors={{ form: errors.form ?? "", role: errors.role ?? "", email: errors.email ?? "" }} />
        <Button label="Make family link" size="md" loading={make.isPending} onPress={() => make.mutate()} />
        {make.data ? <LinkResult url={make.data.url} note={`Up to ${people} people can join with it until ${futureDate(make.data.expiresAt)}.`} /> : null}
      </View>
    </Section>
  );
}

function OnePersonLink() {
  const { token } = useAuth();
  const refresh = useRefreshInvites();
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<(typeof ROLES)[number]>("Member");
  const [days, setDays] = React.useState("14");
  const [errors, setErrors] = React.useState<Errors>({});
  const make = useMutation({
    mutationFn: () => adminApi.createInvite(token!, { email: email.trim(), role: roleOf(role), expiresInDays: Number(days), maxUses: 1 }),
    onMutate: () => setErrors({}),
    onSuccess: refresh,
    onError: (e) => setErrors(errorsFrom(e, "Couldn't make the link. Try again.")),
  });
  return (
    <Section title="One-person link" footer="Nothing is emailed. Copy the link and send it by text. It works once.">
      <View className="gap-3 rounded-card bg-card p-4">
        <TextField label="Email (optional)" value={email} onChangeText={setEmail} placeholder="Only this address can use it" autoCapitalize="none" keyboardType="email-address" error={errors.email} />
        <View className="flex-row items-end gap-3">
          <View className="flex-1 gap-1.5">
            <Text variant="label">Role</Text>
            <SegmentedTabs options={ROLES} value={role} onChange={setRole} />
          </View>
          <TextField label="Days" value={days} onChangeText={setDays} keyboardType="number-pad" className="w-24" error={errors.expiresInDays} />
        </View>
        <FormErrors errors={{ form: errors.form ?? "", role: errors.role ?? "" }} />
        <Button label="Make link" size="md" variant="secondary" loading={make.isPending} onPress={() => make.mutate()} />
        {make.data ? <LinkResult url={make.data.url} note={`Works once, until ${futureDate(make.data.expiresAt)}.`} /> : null}
      </View>
    </Section>
  );
}

const sendStatusText: Record<InviteSendResult["status"], string> = {
  sent: "Emailed",
  "not-sent": "Not emailed: send the link yourself",
  "has-account": "Already has an account",
  invalid: "Not an email address",
};

function EmailInvites() {
  const { token } = useAuth();
  const refresh = useRefreshInvites();
  const [emails, setEmails] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [role, setRole] = React.useState<(typeof ROLES)[number]>("Member");
  const [days, setDays] = React.useState("14");
  const [errors, setErrors] = React.useState<Errors>({});
  const send = useMutation({
    mutationFn: () => adminApi.sendInvites(token!, { emails, role: roleOf(role), expiresInDays: Number(days), message }),
    onMutate: () => setErrors({}),
    onSuccess: () => {
      setEmails("");
      setMessage("");
      refresh();
    },
    onError: (e) => setErrors(errorsFrom(e, "Couldn't send the invites. Try again.")),
  });
  return (
    <Section title="Email invites" footer="Each person gets their own link by email. It works once, only for that address.">
      <View className="gap-3 rounded-card bg-card p-4">
        <TextField label="Email addresses" value={emails} onChangeText={setEmails} multiline placeholder="One per line, or separated by commas" autoCapitalize="none" error={errors.emails} />
        <TextField label="Note (optional)" value={message} onChangeText={setMessage} multiline placeholder="Added to the email" error={errors.message} />
        <View className="flex-row items-end gap-3">
          <View className="flex-1 gap-1.5" style={{ maxWidth: 280 }}>
            <Text variant="label">Role</Text>
            <SegmentedTabs options={ROLES} value={role} onChange={setRole} />
          </View>
          <TextField label="Days" value={days} onChangeText={setDays} keyboardType="number-pad" className="w-24" error={errors.expiresInDays} />
        </View>
        <FormErrors errors={{ form: errors.form ?? "", role: errors.role ?? "" }} />
        <Button label="Send invites" icon="mail" size="md" loading={send.isPending} disabled={!emails.trim()} onPress={() => send.mutate()} />
        {send.data ? (
          <View className="gap-2">
            {send.data.results.map((r) => (
              <View key={r.email} className="gap-1 border-t border-border/10 pt-2">
                <Text className="font-semibold">{r.email}</Text>
                <Text variant="footnote" className={r.status === "sent" ? "text-success-foreground" : "text-muted-foreground"}>
                  {sendStatusText[r.status]}
                </Text>
                {r.status === "not-sent" ? <LinkResult url={r.link} note={`Works once, until ${futureDate(r.expiresAt)}.`} /> : null}
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </Section>
  );
}

const STATUS = ["pending", "used", "expired"] as const;

function InviteList({ invites }: { invites: AdminInvite[] }) {
  const { token } = useAuth();
  const refresh = useRefreshInvites();
  const [filter, setFilter] = React.useState<(typeof STATUS)[number] | null>("pending");
  const shown = invites.filter((i) => !filter || i.status === filter);
  const revoke = (i: AdminInvite) =>
    Alert.alert("Revoke this invite?", "The link stops working straight away.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Revoke",
        style: "destructive",
        onPress: async () => {
          try {
            await adminApi.revokeInvite(token!, i.id);
          } catch (e) {
            Alert.alert("Couldn't revoke it", errorsFrom(e, "Try again in a moment.").form ?? "That invite is already used, expired or gone.");
          }
          refresh();
        },
      },
    ]);
  return (
    <View className="gap-3">
      <View className="flex-row flex-wrap gap-2">
        <Chip label="All" selected={!filter} surface="solid" onPress={() => setFilter(null)} />
        {STATUS.map((s) => (
          <Chip key={s} label={s[0]!.toUpperCase() + s.slice(1)} count={invites.filter((i) => i.status === s).length} selected={filter === s} surface="solid" onPress={() => setFilter(s)} />
        ))}
      </View>
      {shown.length ? (
        <View className="overflow-hidden rounded-card bg-card">
          {shown.map((i, n) => (
            <View key={i.id} className={`flex-row items-center gap-3 px-4 py-3 ${n ? "border-t border-border/10" : ""}`}>
              <View className="flex-1 gap-0.5">
                <Text className="font-semibold">
                  {i.maxUses > 1 ? "Family link" : (i.email ?? "Anyone with the link")}
                  {i.role === "ADMIN" ? " · Admin" : ""}
                </Text>
                <Text variant="footnote" className="text-muted-foreground">
                  {[
                    i.maxUses > 1 ? `${i.useCount} of ${i.maxUses} joined` : i.usedByName ? `Used by ${i.usedByName}` : null,
                    i.status === "pending" ? `expires ${futureDate(i.expiresAt)}` : i.status === "expired" ? "expired" : i.usedAt ? `used ${shortDate(i.usedAt)}` : null,
                    i.createdByName ? `made by ${i.createdByName}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
              {i.status === "pending" ? <Button label="Revoke" size="sm" variant="text" onPress={() => revoke(i)} /> : null}
            </View>
          ))}
        </View>
      ) : (
        <Text variant="callout" className="text-muted-foreground">
          No {filter ?? ""} invites.
        </Text>
      )}
    </View>
  );
}
