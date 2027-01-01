import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI News · Newsletter studio",
  description: "Collect sources, edit stories and prepare a newsletter draft.",
  icons: { icon: "/wave.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body className="antialiased">{children}</body></html>;
}
