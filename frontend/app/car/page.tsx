"use client";

import { useEffect } from "react";
import { SiteHeader, useSiteLanguage } from "../SiteChrome";
import { getCopy } from "../i18n";
import CarTrainer from "./CarTrainer";

export default function CarPage() {
  const { language, setLanguage } = useSiteLanguage();
  const copy = getCopy(language);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = `${copy.carTitle} — SpokojnePrawko`;
  }, [copy.carTitle, language]);

  return (
    <>
      <SiteHeader language={language} onLanguageChange={setLanguage} />
      <main>
        <CarTrainer language={language} />
      </main>
    </>
  );
}
