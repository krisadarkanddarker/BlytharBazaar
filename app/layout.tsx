import type { Metadata } from "next";
import "./globals.css";
import Footer from "./components/Footer";

const ddbKey = process.env.NEXT_PUBLIC_DDB_TOOLTIP_KEY || '';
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
        <script
          src="https://cdn.darkerdb.com/library/1.6.1/tooltip.min.js"
          data-ddb-key={ddbKey}
          data-ddb-options="!icon !underline"
          async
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
        {children}
        <Footer />
      </body>
    </html>
  );
}
