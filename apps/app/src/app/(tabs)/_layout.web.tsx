import { Slot } from "expo-router";
import * as React from "react";

// On the web the four tabs are plain pages (/, /favorites, /cooking, /search).
// The sidebar or bottom tab bar around them is drawn by WebShell in the root layout.
export default function TabsLayout() {
  return <Slot />;
}
