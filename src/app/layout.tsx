import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import "@/styles/globals.css";
import { BottomNav, SideNav } from "@/components/nav";

export const metadata: Metadata = {
  title: { default: "HAIRCUT", template: "%s · HAIRCUT" },
  description:
    "Solana collateral intelligence: displayed value versus estimated recovery, with every number labelled by its source.",
};

export const viewport: Viewport = {
  themeColor: "#0b1015",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="bg-bg text-text-primary antialiased">
        <div className="flex min-h-dvh">
          <SideNav />
          <main className="min-w-0 flex-1 px-4 pt-6 pb-24 md:px-10 md:pt-10 md:pb-12">
            <div className="mx-auto w-full max-w-6xl">{children}</div>
          </main>
        </div>
        <BottomNav />
      </body>
    </html>
  );
}
