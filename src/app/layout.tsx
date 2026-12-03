import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";

import { TooltipProvider } from "@/components/ui/tooltip";
import { SIGNATURE_FONT_VARIABLES_CLASSNAME } from "@/lib/signature-fonts-loader";

import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-ui",
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: "SignuDoc",
  description:
    "Software gratuito de assinatura eletrônica para pequenas empresas. Envie, compartilhe e assine — sem complicação corporativa.",
  icons: {
    icon: "/icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html className={SIGNATURE_FONT_VARIABLES_CLASSNAME} lang="pt-BR">
      <body className={`${plusJakartaSans.variable} antialiased`}>
        <TooltipProvider>{children}</TooltipProvider>
      </body>
    </html>
  );
}
