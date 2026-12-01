import * as React from "react";
import { Alert, type AlertButton, Pressable, View } from "react-native";
import { Button, Text } from "@/components/ui";

// react-native-web's Alert.alert does nothing, and the app uses it for every
// "Delete this?" and "Couldn't save" message. On the web it's replaced with
// this in-page dialog, so those calls work unchanged. Rendered by WebShell.

type Dialog = { title: string; message?: string; buttons: AlertButton[] };
let current: Dialog | null = null;
const listeners = new Set<() => void>();
const set = (d: Dialog | null) => {
  current = d;
  listeners.forEach((l) => l());
};

Alert.alert = (title: string, message?: string, buttons?: AlertButton[]) => {
  set({ title, message, buttons: buttons?.length ? buttons : [{ text: "OK" }] });
};

export function DialogHost() {
  const dialog = React.useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => current,
  );
  const press = React.useCallback((b?: AlertButton) => {
    set(null);
    b?.onPress?.();
  }, []);

  React.useEffect(() => {
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") press(dialog.buttons.find((b) => b.style === "cancel"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog, press]);

  if (!dialog) return null;
  return (
    <View className="absolute inset-0 items-center justify-center px-5" style={{ position: "fixed" as "absolute", zIndex: 1000 }}>
      <Pressable
        accessibilityLabel="Close"
        className="absolute inset-0 bg-black/30"
        onPress={() => press(dialog.buttons.find((b) => b.style === "cancel"))}
      />
      <View accessibilityRole="alert" aria-modal className="w-full gap-3 rounded-panel bg-card p-6" style={{ maxWidth: 420, boxShadow: "0 24px 60px rgba(0,0,0,0.25)" }}>
        <Text variant="title3">{dialog.title}</Text>
        {dialog.message ? (
          <Text variant="callout" className="text-muted-foreground">
            {dialog.message}
          </Text>
        ) : null}
        <View className="mt-2 flex-row flex-wrap justify-end gap-2">
          {dialog.buttons.map((b, i) => (
            <Button
              key={i}
              label={b.text ?? "OK"}
              size="sm"
              variant={b.style === "destructive" ? "destructive" : b.style === "cancel" ? "secondary" : "primary"}
              onPress={() => press(b)}
            />
          ))}
        </View>
      </View>
    </View>
  );
}
