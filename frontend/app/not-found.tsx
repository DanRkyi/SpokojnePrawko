"use client";

import Link from "next/link";
import { useEffect } from "react";
import { SiteFooter, SiteHeader, useSiteLanguage } from "./SiteChrome";
import { getCopy } from "./i18n";

export default function NotFound() {
  const { language, setLanguage } = useSiteLanguage();
  const copy = getCopy(language);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = `${copy.notFoundTitle} — SpokojnePrawko`;
  }, [copy.notFoundTitle, language]);

  return (
    <>
      <SiteHeader language={language} onLanguageChange={setLanguage} />
      <main className="mx-auto w-full max-w-[88rem] px-5 pt-10 pb-16 sm:px-8 lg:pt-16">
        <h1 className="text-4xl leading-none font-extrabold text-balance sm:text-6xl">{copy.notFoundTitle}</h1>
        <p className="mt-4 text-lg text-ink/75">{copy.notFoundLead}</p>
        <Link href="/" className="action mt-8">{copy.goHome}</Link>
      </main>
      <SiteFooter language={language} />
    </>
  );
}
