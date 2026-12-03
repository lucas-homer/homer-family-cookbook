import * as React from "react";
import { findNodeHandle, Platform, Share, View } from "react-native";
import { IconButton } from "@/components/ui";
import { recipeUrl } from "@/lib/api";

// Share a recipe: the system share sheet (a popover from the button on iPad).
// The website's version is share-button.web.tsx.
export function ShareButton({ id, title }: { id: string; title: string }) {
  const ref = React.useRef<React.ComponentRef<typeof View>>(null);
  const share = () => {
    const url = recipeUrl(id);
    const anchor = ref.current ? (findNodeHandle(ref.current) ?? undefined) : undefined;
    // iOS: the address alone, so Messages and the sheet build a link card with
    // the photo. Android has no such card: send the title with the link.
    void Share.share(Platform.OS === "ios" ? { url } : { title, message: `${title}\n${url}` }, { subject: title, anchor }).catch(() => {});
  };
  return (
    <View ref={ref} collapsable={false}>
      <IconButton icon="share" label="Share" onPress={share} />
    </View>
  );
}
