import type { Metadata } from "next";
import "./globals.css";
import Footer from "./components/Footer";

const cfToken = process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN;

export const metadata: Metadata = {
  title: "Blythar Bazaar - Dark and Darker Marketplace",
  description: "Live marketplace data from Dark and Darker",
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
        <link
          href="https://fonts.googleapis.com/css2?family=Solmoe+KimDaeGeon:wght@400;700&display=swap"
          rel="stylesheet"
        />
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
