import * as React from "react";

/** Native apps use the system tab bar; the web shell is in web-shell.web.tsx. */
export function WebShell({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
