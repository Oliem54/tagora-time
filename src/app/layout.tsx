import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import "./globals.css";
import "./lib/brand/horora-system.css";

export const metadata: Metadata = {
  title: {
    default: "TAGORA HORORA",
    template: "%s | TAGORA HORORA",
  },
  description: "TAGORA HORORA — pointage, heures et opérations.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="fr"
      className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}
    >
      <body suppressHydrationWarning className="flex min-h-full min-w-0 flex-col overflow-x-clip">
        {children}
      </body>
    </html>
  );
}
