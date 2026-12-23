"use client";

import { useEffect, useState } from "react";
import ExamTrainer from "../ExamTrainer";
import { SiteFooter, SiteHeader, useSiteLanguage } from "../SiteChrome";
import { getCopy } from "../i18n";

export default function ExamPage() {
  const { language, setLanguage } = useSiteLanguage();
  const [running, setRunning] = useState(false);
  const copy = getCopy(language);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = `${copy.examPageTitle} — SpokojnePrawko`;
  }, [copy.examPageTitle, language]);

  return (
    <>
      {!running && <SiteHeader language={language} onLanguageChange={setLanguage} />}
      <main>
        <ExamTrainer language={language} running={running} onRunningChange={setRunning} />
      </main>
      {!running && <SiteFooter language={language} />}
    </>
  );
}
