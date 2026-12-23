"use client";

import { useEffect, useState } from "react";
import PracticeTrainer from "../PracticeTrainer";
import { SiteFooter, SiteHeader, useSiteLanguage } from "../SiteChrome";
import { getCopy } from "../i18n";

export default function PracticePage() {
  const { language, setLanguage, ready } = useSiteLanguage();
  const [running, setRunning] = useState(false);
  const copy = getCopy(language);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = `${copy.practicePageTitle} — SpokojnePrawko`;
  }, [copy.practicePageTitle, language]);

  return (
    <>
      {!running && <SiteHeader language={language} onLanguageChange={setLanguage} />}
      <main>
        <PracticeTrainer language={language} languageReady={ready} running={running} onRunningChange={setRunning} />
      </main>
      {!running && <SiteFooter language={language} />}
    </>
  );
}
