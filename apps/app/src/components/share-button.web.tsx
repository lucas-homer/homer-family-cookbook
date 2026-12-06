import * as React from "react";
import { Alert, Linking, Pressable, View } from "react-native";
import { Button, Glass, Icon, IconButton, Text, Toast, type IconName } from "@/components/ui";
import { recipeUrl, shareTitle } from "@/lib/api";
import { useHasSidebar } from "@/lib/layout";

// Share a recipe on the website. Phone browsers open the phone's own share
// sheet. On a computer, Share opens a small menu: Copy link, Email, and the
// computer's share menu where the browser has one.

const canSystemShare = () => typeof navigator !== "undefined" && typeof navigator.share === "function";

async function systemShare(title: string, url: string) {
  try {
    await navigator.share({ title, url });
  } catch {
    // Closed without sharing, or the browser said no: nothing to do.
  }
}

export function ShareButton({ id, title: name, author }: { id: string; title: string; author?: string }) {
  const url = recipeUrl(id);
  // "Snowballs by June Homer": what the share sheet, the email and the menu show.
  const title = shareTitle(name, author);
  const computer = useHasSidebar() || !canSystemShare();
  const [open, setOpen] = React.useState(false);
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  React.useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(t);
  }, [copied]);

  if (!computer) return <IconButton icon="share" label="Share" onPress={() => void systemShare(title, url)} />;

  const copy = async () => {
    setOpen(false);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // No clipboard access (an old browser, or a page without focus): the
      // system menu where there is one, else show the link to copy by hand.
      if (canSystemShare()) void systemShare(title, url);
      else Alert.alert("Couldn't copy the link", url);
    }
  };
  const email = () => {
    setOpen(false);
    void Linking.openURL(`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${title}\n${url}`)}`);
  };
  const more = () => {
    setOpen(false);
    void systemShare(title, url);
  };

  return (
    <View style={{ position: "relative", zIndex: 20 }}>
      <Button
        label={copied ? "Copied" : "Share"}
        icon={copied ? "check" : "share"}
        variant="secondary"
        size="md"
        aria-expanded={open}
        aria-haspopup="menu"
        onPress={() => setOpen((o) => !o)}
      />
      {open ? (
        <>
          <Pressable accessibilityLabel="Close" onPress={() => setOpen(false)} style={{ position: "fixed" as "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
          <View role="menu" aria-label="Share" style={{ position: "absolute", top: 52, right: 0, width: 320 }}>
            <Glass variant="strong" className="gap-1 rounded-panel p-3.5" style={{ boxShadow: "0 20px 60px rgba(29,26,23,0.22)" }}>
              <View className="mb-1 border-b border-border/10 px-1 pb-3">
                <Text className="font-semibold" numberOfLines={1}>
                  {title}
                </Text>
                <Text variant="footnote" className="text-muted-foreground" numberOfLines={1}>
                  {url.replace(/^https?:\/\//, "")}
                </Text>
              </View>
              <MenuItem icon="link" label="Copy link" onPress={copy} />
              <MenuItem icon="mail" label="Email" onPress={email} />
              {canSystemShare() ? <MenuItem icon="share" label="More options…" onPress={more} /> : null}
            </Glass>
          </View>
        </>
      ) : null}
      {copied ? (
        <View pointerEvents="none" style={{ position: "fixed" as "absolute", left: 0, right: 0, bottom: 32, alignItems: "center", zIndex: 1000 }}>
          <Toast icon="check" message="Link copied. Paste it in a text or email." />
        </View>
      ) : null}
    </View>
  );
}

function MenuItem({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable role="menuitem" accessibilityLabel={label} onPress={onPress} className="flex-row items-center gap-3 rounded-xl px-2.5 py-3 hover:bg-foreground/5">
      <Icon name={icon} size={20} />
      <Text className="flex-1">{label}</Text>
    </Pressable>
  );
}
