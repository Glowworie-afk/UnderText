import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  icons: { icon: "/open-hills.svg" },
  title: "UnderText · 写作工作区",
  description: "从一个问题开始，阅读、取材、写作。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
