import { router, usePathname, useSegments } from "expo-router";
import * as React from "react";
import { Image, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar, Button, Icon, TabBar, Text, type IconName } from "@/components/ui";
import { authorName } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { FULL_WINDOW, SIDEBAR_WIDTH, useHasSidebar } from "@/lib/layout";
import { cn } from "@/lib/utils";
import { DialogHost } from "@/components/web-dialogs";
import { useTheme } from "@/theme/use-theme";

type Tab = "index" | "favorites" | "cooking" | "search";
const TABS: { key: Tab; label: string; icon: IconName; href: string }[] = [
  { key: "index", label: "Library", icon: "book", href: "/" },
  { key: "favorites", label: "Favorites", icon: "heart", href: "/favorites" },
  { key: "cooking", label: "Cooking", icon: "pot", href: "/cooking" },
  { key: "search", label: "Search", icon: "search", href: "/search" },
];

function useActiveTab(): Tab | null {
  const segments = useSegments() as string[];
  if (segments[0] !== "(tabs)") return null;
  const tab = segments[1] ?? "index";
  return (TABS.find((t) => t.key === tab)?.key ?? "index") as Tab;
}

/**
 * The web's app chrome. Wide windows get a sidebar (like the iPad app's
 * sidebar) next to every page; phones get the floating glass tab bar at the
 * bottom of the four tab pages, as on iPhone. Cook mode and the recipe form
 * take the whole window.
 */
export function WebShell({ children }: { children: React.ReactNode }) {
  const sidebar = useHasSidebar();
  const segments = useSegments() as string[];
  const full = FULL_WINDOW.has(segments[0] ?? "");
  // Sign in, join and reset are sheets on iPhone. In a wide window they're a
  // card in the middle of the page instead of a full-width slab.
  const sheet = SHEETS.has(segments[0] ?? "");
  const page = sheet && sidebar ? <CenteredSheet>{children}</CenteredSheet> : children;
  const active = useActiveTab();

  return (
    <>
      {full ? (
        children
      ) : sidebar ? (
        <View className="flex-1 flex-row bg-background">
          <Sidebar active={active} />
          <View className="flex-1">{page}</View>
        </View>
      ) : (
        <View className="flex-1 bg-background">
          {children}
          {active ? <BottomTabs active={active} /> : null}
        </View>
      )}
      <DialogHost />
    </>
  );
}

const SHEETS = new Set(["sign-in", "join", "reset-password"]);

function CenteredSheet({ children }: { children: React.ReactNode }) {
  return (
    <View className="flex-1 items-center justify-center bg-background px-8 py-10">
      <View className="w-full flex-1 overflow-hidden rounded-sheet" style={{ maxWidth: 520, maxHeight: 720 }}>
        {children}
      </View>
    </View>
  );
}

function BottomTabs({ active }: { active: Tab }) {
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" className="absolute left-0 right-0 px-3" style={{ bottom: Math.max(insets.bottom, 10) }}>
      <View className="mx-auto w-full" style={{ maxWidth: 520 }}>
        <TabBar
          items={TABS.filter((t) => t.key !== "search")}
          active={active}
          onChange={(key) => router.navigate(TABS.find((t) => t.key === key)!.href as never)}
          searchActive={active === "search"}
          onSearch={() => router.navigate("/search")}
        />
      </View>
    </View>
  );
}

function Sidebar({ active }: { active: Tab | null }) {
  const { user } = useAuth();
  const path = usePathname();
  return (
    <View style={{ width: SIDEBAR_WIDTH }} className="border-r border-border/10 bg-grouped px-4 pb-5 pt-7">
      <Pressable accessibilityRole="link" onPress={() => router.navigate("/")} className="mb-7 flex-row items-center gap-2.5 px-2">
        <SpoonMark />
        <Text serif className="text-[21px] leading-[24px]">
          Homer Family{"\n"}Cookbook
        </Text>
      </Pressable>
      <View className="gap-1" accessibilityRole="tablist">
        {TABS.map((t) => (
          <SidebarItem key={t.key} label={t.label} icon={t.icon} active={active === t.key} onPress={() => router.navigate(t.href as never)} />
        ))}
        <SidebarItem label="Tags" icon="tag" active={path === "/tags" || path.startsWith("/tag/")} onPress={() => router.navigate("/tags")} />
        {user?.role === "ADMIN" ? (
          <SidebarItem label="Admin" icon="gear" active={path.startsWith("/admin")} onPress={() => router.navigate("/admin")} />
        ) : null}
      </View>
      {user ? (
        <View className="mt-5 px-1">
          <Button label="Add a recipe" icon="plus" size="md" block onPress={() => router.push("/add-recipe")} />
        </View>
      ) : null}
      <View className="flex-1" />
      {user ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Account"
          onPress={() => router.push("/sign-in")}
          className="flex-row items-center gap-3 rounded-2xl px-2 py-2 hover:bg-foreground/5"
        >
          <Avatar name={authorName(user)} size={34} />
          <View className="flex-1">
            <Text className="font-semibold" numberOfLines={1}>
              {authorName(user)}
            </Text>
            <Text variant="caption" className="font-normal text-muted-foreground" numberOfLines={1}>
              Account
            </Text>
          </View>
        </Pressable>
      ) : (
        <Button label="Sign in" variant="secondary" size="md" block onPress={() => router.push("/sign-in")} />
      )}
    </View>
  );
}

function SidebarItem({ label, icon, active, onPress }: { label: string; icon: IconName; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      className={cn("flex-row items-center gap-3 rounded-xl px-3 py-2.5", active ? "bg-primary/10" : "hover:bg-foreground/5")}
    >
      <Icon name={icon} size={20} color={active ? "primary" : "foreground"} />
      <Text className={cn("text-[15px] font-semibold", active ? "text-primary" : "text-foreground")}>{label}</Text>
    </Pressable>
  );
}

/** The app icon's spoon, small, for the sidebar. */
function SpoonMark() {
  const { scheme } = useTheme();
  return (
    <Image
      source={scheme === "dark" ? require("../../assets/icon-dark.png") : require("../../assets/icon.png")}
      accessibilityIgnoresInvertColors
      style={{ width: 40, height: 40, borderRadius: 10 }}
    />
  );
}
