import type { Metadata } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/layout/ThemeProvider";
import { THEME_STORAGE_KEY } from "@/lib/themeStorage";

const THEME_SCRIPT = `try{if(localStorage.getItem("${THEME_STORAGE_KEY}")==="dark")document.documentElement.classList.add("dark")}catch(e){}`;

export const metadata: Metadata = {
  title: "Z-Note",
  description: "A local-first, zero-cost markdown & rich-text notes editor with BYOK AI.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The theme script below may add "dark" before React loads.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Applies the theme this browser last used before the first paint,
            so dark mode doesn't flash light on every load. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="font-sans">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
