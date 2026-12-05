import type { Metadata } from "next";
import type { ReactNode } from "react";

// Placeholder app of the template (task 4i, Q4): one layout and one page, no auth, no database calls. It exists so
// that `npm run build` writes a client bundle and verify.sh's bundle scan runs from the first PR. Replace it with
// your app in your first tasks.
export const metadata: Metadata = {
  title: "New project",
  description: "Made from the agent team framework template.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
