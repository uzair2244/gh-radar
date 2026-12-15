import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { AdSenseScript, ConsentBanner } from "@/components/ConsentAndAds";
import { AskRadarChat } from "@/components/AskRadarChat";
import { SITE_NAME, siteUrl } from "@/lib/site";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: {
    default: "GH Radar, open source tool discovery",
    template: "%s | GH Radar",
  },
  description:
    "Newly created open source GitHub repositories that ship developer tools, indexed daily.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "GH Radar, open source tool discovery",
    description:
      "Newly created open source GitHub repositories that ship developer tools, indexed daily.",
    url: siteUrl(),
    siteName: SITE_NAME,
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "GH Radar, open source tool discovery",
    description:
      "Newly created open source GitHub repositories that ship developer tools, indexed daily.",
  },
  robots: { index: true, follow: true },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrains.variable}`}>
      <body>
        <div className="grid-backdrop" aria-hidden="true" />
        <div className="glow-cyan fixed inset-0 -z-10" aria-hidden="true" />
        <div className="glow-violet fixed inset-0 -z-10" aria-hidden="true" />
        {children}
        <AskRadarChat />
        <ConsentBanner />
        <AdSenseScript />
        <Analytics />
      </body>
    </html>
  );
}
