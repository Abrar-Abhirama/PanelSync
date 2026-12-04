import type { Metadata } from "next";
import { Instrument_Sans } from "next/font/google";
import "./globals.css";

const instrument = Instrument_Sans({ variable: "--font-instrument", subsets: ["latin"] });

export const metadata: Metadata = {
  // Absolute base for preview images in shared links; set SITE_URL in production.
  metadataBase: new URL(process.env.SITE_URL || "http://localhost:3000"),
  title: "Comicly",
  description: "Read manga, manhwa and manhua from several sites in one place.",
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

import Header from "./components/Header";
import { AuthProvider } from "./contexts/AuthContext";
import GlobalLoginModal from "./components/GlobalLoginModal";
import { Suspense } from "react";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${instrument.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans">
        <AuthProvider>
          <Suspense fallback={<div className="h-14 border-b border-line" />}>
            <Header />
          </Suspense>
          {children}
          <GlobalLoginModal />
        </AuthProvider>
      </body>
    </html>
  );
}
