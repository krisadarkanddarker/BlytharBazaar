import type { Metadata } from "next";
import "./globals.css";
import Footer from "./components/Footer";

const cfToken = process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN;

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://blytharbazaar.com'),
  title: "Blythar Bazaar - Dark and Darker Market Metric & Game Companion",
  description: "Dark and Darker Market Metric & Game Companion: live market data, maps, kits, crafting and more",
  icons: { icon: "/logo.png", apple: "/logo.png" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/fonts/solmoe-kimdaegeon-medium.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Cinzel:wght@600;700&family=Inter:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        {cfToken && (
          <script
            defer
            src="https://static.cloudflareinsights.com/beacon.min.js"
            data-cf-beacon={`{"token": "${cfToken}"}`}
          />
        )}
      </head>
      <body className="antialiased">
        <div aria-hidden className="bb-bg" />
        {children}
        <Footer />
      </body>
    </html>
  );
}
