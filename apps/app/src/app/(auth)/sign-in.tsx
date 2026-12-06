import { router, useLocalSearchParams, useNavigation } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import * as React from "react";
import { Alert, BackHandler, Linking, Platform, ScrollView, View } from "react-native";
import { Button, Group, ListRow, SheetSurface, Text, TextField } from "@/components/ui";
import { api, API_URL, ApiError, authorName, inviteTokenFrom, recipeUrl } from "@/lib/api";
import { useRecipe } from "@/components/recipe-detail";
import { useAuth } from "@/lib/auth";

// Sign in (or, when signed in, the account sheet with Sign out). Signup is
// invite-only and happens from the invite link.
export default function SignIn() {
  const { user, signIn } = useAuth();
  // Opened from a shared recipe link while signed out (see web-shell.tsx).
  const { recipe } = useLocalSearchParams<{ recipe?: string }>();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [invite, setInvite] = React.useState("");
  const inviteToken = inviteTokenFrom(invite);
  const [resetSent, setResetSent] = React.useState(false);

  const forgot = async () => {
    if (!email.trim()) return setErrors({ email: "Enter your email, then tap Forgot password again." });
    setErrors({});
    try {
      await api.requestPasswordReset(email.trim());
      setResetSent(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) setErrors({ form: "You're offline. Check your connection and try again." });
      else if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      else setErrors({ form: "Couldn't send the reset email. Try again." });
    }
  };

  const close = () => (router.canGoBack() ? router.back() : router.replace("/"));
  // The iPhone and iPad app needs an account (the website stays open to read),
  // so signed out there's nothing behind this sheet to go back to.
  const required = Platform.OS !== "web";
  // No swiping the sheet away while signed out. The sheet belongs to the
  // (auth) group, so the option goes on the group's screen in the root stack.
  const navigation = useNavigation();
  React.useEffect(() => {
    navigation.getParent()?.setOptions({ gestureEnabled: !(required && !user) });
  }, [navigation, required, user]);
  // Android's back button would close it too: leave the app instead, as Home does.
  React.useEffect(() => {
    if (Platform.OS !== "android" || !required || user) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      BackHandler.exitApp();
      return true;
    });
    return () => sub.remove();
  }, [required, user]);

  if (user) return <AccountSheet onClose={close} />;

  const submit = async () => {
    setBusy(true);
    setErrors({});
    try {
      await signIn(email, password);
      close();
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) setErrors({ form: "You're offline. Check your connection and try again." });
      else if (e instanceof ApiError) setErrors(Object.keys(e.fieldErrors).length ? e.fieldErrors : { form: "Couldn't sign in. Try again." });
      else setErrors({ form: "Couldn't sign in. Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SheetSurface title="Sign in" cancel={required ? undefined : { label: "Cancel", onPress: close }} fill>
      <View className="flex-1">
        <ScrollView contentContainerClassName="gap-3 px-4 pt-2 pb-8" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive">
          {required ? <SignInTitle recipeId={recipe} /> : null}
          <Text variant="callout" className="text-muted-foreground">
            {required
              ? "The app is for family and friends. Sign in with the email and password you use on homerfamilycookbook.com, or join with the invite link a family admin sent you."
              : "Use the email and password you use on homerfamilycookbook.com."}
          </Text>
          <TextField
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="username"
            error={errors.email}
          />
          <TextField
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            onSubmitEditing={submit}
            error={errors.password}
          />
          {errors.form ? (
            <Text variant="footnote" className="text-destructive">
              {errors.form}
            </Text>
          ) : null}
          <Button label="Sign in" block loading={busy} disabled={!email || !password} onPress={submit} />
          {resetSent ? (
            <Text variant="footnote" className="pt-2 text-muted-foreground">
              If {email.trim()} has an account, we sent it a link to choose a new password. It works for 1 hour.
            </Text>
          ) : (
            <Button label="Forgot password?" variant="text" size="sm" onPress={forgot} />
          )}
          {required && recipe ? (
            <>
              <Text variant="section" className="pt-5">
                No account?
              </Text>
              <Button
                label="Read it on the website"
                icon="link"
                variant="secondary"
                block
                onPress={() => void WebBrowser.openBrowserAsync(recipeUrl(recipe)).catch(() => {})}
              />
            </>
          ) : null}
          <Text variant="section" className="pt-5">
            New to the cookbook?
          </Text>
          <TextField
            label="Invite link"
            value={invite}
            onChangeText={setInvite}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Paste the link from your invite"
            returnKeyType="go"
            onSubmitEditing={() => inviteToken && router.replace(`/join/${inviteToken}`)}
            error={invite && !inviteToken ? "That doesn't look like an invite link." : undefined}
          />
          <Button label="Use invite" variant="secondary" block disabled={!inviteToken} onPress={() => inviteToken && router.replace(`/join/${inviteToken}`)} />
        </ScrollView>
      </View>
    </SheetSurface>
  );
}

// Signed in: who you are, Sign out, the privacy policy, and Delete account
// (App Store guideline 5.1.1(v)). Deleting asks for the password, then confirms.
function AccountSheet({ onClose }: { onClose: () => void }) {
  const { user, token, signOut } = useAuth();
  const [deleting, setDeleting] = React.useState(false);
  const [password, setPassword] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  if (!user) return null;

  const remove = async () => {
    if (!token) return;
    setBusy(true);
    setErrors({});
    try {
      await api.deleteAccount(token, password);
      await signOut();
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) setErrors({ form: "You're offline. Check your connection and try again." });
      else if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      else setErrors({ form: "Couldn't delete your account. Try again." });
    } finally {
      setBusy(false);
    }
  };

  const confirm = () =>
    Alert.alert("Delete your account?", "This can't be undone.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: remove },
    ]);

  return (
    <SheetSurface title="Account" confirm={{ label: "Done", onPress: onClose }} fill>
      <View className="flex-1">
        <ScrollView contentContainerClassName="gap-2 px-4 pt-2 pb-8" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive">
          <Text variant="title2">{authorName(user)}</Text>
          <Text variant="subhead" className="text-muted-foreground">
            {user.email}
          </Text>
          <Group>
            <ListRow
              label="Sign out"
              destructive
              chevron={false}
              onPress={async () => {
                await signOut();
                onClose();
              }}
            />
          </Group>
          {user.role === "ADMIN" ? (
            <Group>
              <ListRow
                label="Admin"
                icon="gear"
                onPress={() => {
                  onClose();
                  router.push("/admin");
                }}
              />
            </Group>
          ) : null}
          <Group>
            <ListRow
              label="Hidden people"
              onPress={() => {
                onClose();
                router.push("/hidden-people");
              }}
            />
            <ListRow label="Privacy policy" onPress={() => Linking.openURL(`${API_URL}/privacy`)} />
            {deleting ? null : <ListRow label="Delete account" destructive chevron={false} onPress={() => setDeleting(true)} />}
          </Group>
          {deleting ? (
            <View className="gap-3 pt-4">
              <Text variant="section">Delete account</Text>
              <Text variant="callout" className="text-muted-foreground">
                This removes your email, password, favorites and recently viewed, and signs you out everywhere. Recipes,
                notes and photos you added stay in the cookbook under your name.
              </Text>
              <TextField
                label="Password"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoComplete="current-password"
                textContentType="password"
                error={errors.password}
              />
              {errors.form ? (
                <Text variant="footnote" className="text-destructive">
                  {errors.form}
                </Text>
              ) : null}
              <Button label="Delete my account" variant="destructive" block loading={busy} disabled={!password} onPress={confirm} />
              <Button label="Cancel" variant="text" size="sm" onPress={() => setDeleting(false)} />
            </View>
          ) : null}
        </ScrollView>
      </View>
    </SheetSurface>
  );
}

/** "Sign in to open <recipe>" when a shared recipe link brought you here. */
function SignInTitle({ recipeId }: { recipeId?: string }) {
  if (!recipeId) return <Text variant="title2">Welcome to the Homer Family Cookbook</Text>;
  return <RecipeSignInTitle id={recipeId} />;
}

function RecipeSignInTitle({ id }: { id: string }) {
  const { q } = useRecipe(id);
  const title = q.data?.recipe.title;
  return <Text variant="title2">{title ? `Sign in to open ${title}` : "Welcome to the Homer Family Cookbook"}</Text>;
}
