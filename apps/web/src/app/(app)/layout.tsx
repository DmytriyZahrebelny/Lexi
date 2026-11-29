import type { ReactNode } from "react";

import { AppHeader } from "./app-header";

// Shared by the signed-in pages; /login and /register sit outside this route group.
export default function SignedInLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AppHeader />
      <main>{children}</main>
    </>
  );
}
