import { Register } from "@/components/install";
import type { Metadata, Viewport } from "next";
import "@fontsource-variable/space-grotesk/index.css";
import "./globals.css";

export const viewport: Viewport = {
  themeColor: "#10101b",
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export const metadata: Metadata = {
  icons: { apple: "/laia-180.png" },
  appleWebApp: { capable: true, title: "LaIAMAP" },
  title: "LaIAMAP",
  robots: { index: false, follow: false, nocache: true },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      data-installable={
        process.env.VERCEL_ENV === "production" || !process.env.VERCEL
          ? "true"
          : undefined
      }
      lang="pt-BR"
      className="dark"
      suppressHydrationWarning
    >
      <head>
        <meta name="darkreader-lock" />
      </head>
      <body className={`font-sans antialiased`}>
        {children}
        <Register />
      </body>
    </html>
  );
}
