import type { Metadata, Viewport } from "next";
import { Cairo } from "next/font/google";
import { PwaRegister } from "@/components/PwaRegister";
import { HandoffErrorBanner } from "@/components/HandoffErrorBanner";
import { LanguageProvider } from "@/lib/i18n";
import "./globals.css";

const cairo = Cairo({
  subsets: ["arabic", "latin"],
  weight: ["400", "600", "700", "800", "900"],
  variable: "--font-cairo",
  display: "swap",
});

export const metadata: Metadata = {
  title: "خدعة | Khed3a — تحدي الألغاز الجماعي السريع",
  description:
    "لعبة ويب جماعية تفاعلية للألغاز السريعة والخدع الذكية. العب لوحدك أو على نفس الجهاز من غير نت، أو أنشئ غرفة أونلاين وادعُ أصحابك!",
  applicationName: "Khed3a",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "خدعة",
  },
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#090b14",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ar" dir="rtl" className={`dark ${cairo.variable}`}>
      <body className="font-sans antialiased text-slate-100 selection:bg-violet-500/40 selection:text-white">
        <LanguageProvider>
          <div className="relative min-h-dvh khed3a-grid-bg">
            <main className="relative z-10 mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-4 py-6 sm:px-6 sm:py-8">
              <HandoffErrorBanner />
              {children}
            </main>
          </div>
          <PwaRegister />
        </LanguageProvider>
      </body>
    </html>
  );
}
