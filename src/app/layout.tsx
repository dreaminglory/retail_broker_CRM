import type { Metadata } from "next";
import { Sofia_Sans, Sofia_Sans_Semi_Condensed } from "next/font/google";
import "./globals.css";
import { Toaster } from "sonner";
import { cookies } from "next/headers";
import { parseTheme, SYSTEM_THEME_SCRIPT, THEME_COOKIE, themeClass } from "@/lib/theme";

const sofiaSans = Sofia_Sans({
  variable: "--font-sofia-sans",
  subsets: ["latin", "cyrillic"],
});

const sofiaSansCondensed = Sofia_Sans_Semi_Condensed({
  variable: "--font-sofia-sans-condensed",
  subsets: ["latin", "cyrillic"],
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Metadata.root");
  return {
    title: t("title"),
    description: t("description"),
  };
}

import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages, getTranslations } from 'next-intl/server';

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale();
  const messages = await getMessages();
  const t = await getTranslations("ui");
  // AD-079: the theme cookie sets `dark` on <html> before paint; `system` resolves in <head>.
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <html
      lang={locale}
      className={`${sofiaSans.variable} ${sofiaSansCondensed.variable} h-full antialiased ${themeClass(theme)}`}
      data-theme={theme}
      // The system script may add `dark` before hydration.
      suppressHydrationWarning
    >
      {theme === "system" && (
        <head>
          <script dangerouslySetInnerHTML={{ __html: SYSTEM_THEME_SCRIPT }} />
        </head>
      )}
      <body className="min-h-full flex flex-col">
        <NextIntlClientProvider messages={messages}>
          {children}
          <Toaster position="bottom-right" containerAriaLabel={t("notifications")} theme={theme} />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
