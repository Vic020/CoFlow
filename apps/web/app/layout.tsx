import type { Metadata } from "next";
import "./globals.css";
import "./foundation.css";
import "./surfaces.css";
import "./planning.css";
import "./statistics.css";
import "./intelligence.css";
import { I18nProvider } from "@/components/i18n-provider";
export const metadata: Metadata = {
  referrer: "no-referrer",
  description: "Team and Agent progress, deliverables, and collaboration",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}
