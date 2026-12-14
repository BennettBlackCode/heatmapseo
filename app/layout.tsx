import type { Metadata } from "next";
import { Geist, Geist_Mono, Inter_Tight } from "next/font/google";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const interTight = Inter_Tight({ variable: "--font-inter-tight", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "HeatmapSEO",
  description: "Local SEO heatmaps: see where a business ranks on Google Maps, block by block.",
  // Nothing in the app belongs in a search engine. The X-Robots-Tag header (next.config.ts) says so too.
  robots: { index: false, follow: false },
  // The app has its own light and dark themes. This stops the Dark Reader extension recolouring them.
  other: { "darkreader-lock": "true" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: next-themes sets data-theme before React hydrates.
    <html lang="en" suppressHydrationWarning className={`${interTight.variable} ${geistSans.variable} ${geistMono.variable} antialiased`}>
      <body className="min-h-screen">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
