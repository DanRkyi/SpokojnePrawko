import type { Metadata } from "next";
import { Overpass } from "next/font/google";
import "./globals.css";

// Highway-sign lettering with standard Ukrainian letterforms. Check all languages before changing it:
// some families (Sofia Sans, for one) show Bulgarian shapes for Ukrainian text.
const road = Overpass({
  variable: "--font-road",
  subsets: ["latin", "latin-ext", "cyrillic"],
});

export const metadata: Metadata = {
  title: "SpokojnePrawko — przygotowanie do egzaminu na prawo jazdy w Polsce",
  description:
    "Przygotuj się do egzaminu teoretycznego WORD po polsku, ukraińsku lub angielsku.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pl" className={`${road.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
