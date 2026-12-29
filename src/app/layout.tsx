import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { Barlow_Condensed, Archivo, JetBrains_Mono } from "next/font/google";
import { SITE_URL } from "@/lib/site";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { PwaRegister } from "@/components/pwa-register";
import "./globals.css";

const display = Barlow_Condensed({
  variable: "--font-barlow",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const sans = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
});

const mono = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
});

const description =
  "A science-based mesocycle planner and workout ledger. Plan blocks, log sets, let double progression decide the next load.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Mitora — Training Ledger",
    template: "%s · Mitora",
  },
  description,
  applicationName: "Mitora",
  appleWebApp: {
    capable: true,
    title: "Mitora",
    statusBarStyle: "black-translucent",
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  keywords: [
    "training log",
    "workout tracker",
    "mesocycle planner",
    "double progression",
    "RIR",
    "strength training",
  ],
  authors: [{ name: "Pranav" }],
  creator: "Pranav",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: "Mitora",
    title: "Mitora — The bar does not move on vibes.",
    description,
    url: "/",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: "Mitora — The bar does not move on vibes.",
    description,
  },
  robots: {
    index: true,
    follow: true,
  },
};

export const viewport: Viewport = {
  themeColor: "#0b0c0a",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await connection();
  return (
    <html
      lang="en"
      className={`${display.variable} ${sans.variable} ${mono.variable}`}
    >
      <body>
        <a className="skip" href="#main">Skip to content</a>
        {children}
        <PwaRegister />
        <SpeedInsights />
      </body>
    </html>
  );
}
