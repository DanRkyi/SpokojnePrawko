"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getCopy, isLanguage, type Language } from "./i18n";
import { LANGUAGE_KEY, readStored } from "./storage";

export function useSiteLanguage() {
  const [language, setLanguage] = useState<Language>("pl");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const savedLanguage = readStored(localStorage, LANGUAGE_KEY);
        if (isLanguage(savedLanguage)) setLanguage(savedLanguage);
      } catch {
        // Without storage the site starts in Polish.
      }
      setReady(true);
    }, 0);
    return () => {
      clearTimeout(timer);
      // Next.js keeps a left page alive. On return it must read the language again before it loads anything.
      setReady(false);
    };
  }, []);

  function changeLanguage(nextLanguage: Language) {
    try {
      localStorage.setItem(LANGUAGE_KEY, nextLanguage);
    } catch {
      // Language selection still applies if storage is unavailable.
    }
    setLanguage(nextLanguage);
  }

  return { language, setLanguage: changeLanguage, ready };
}

const languages = [
  { id: "pl", label: "PL", name: "Polski" },
  { id: "uk", label: "UA", name: "Українська" },
  { id: "en", label: "EN", name: "English" },
] as const;

export function SiteHeader({
  language,
  onLanguageChange,
  languageLocked = false,
  dark = false,
}: {
  language: Language;
  onLanguageChange: (language: Language) => void;
  languageLocked?: boolean;
  dark?: boolean;
}) {
  const copy = getCopy(language);
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  const links = [
    { href: "/practice", label: copy.navPractice },
    { href: "/exam", label: copy.navExam },
    { href: "/car", label: copy.navCar },
  ];

  return (
    <header className={`relative z-30 ${dark ? "on-dark bg-ink text-white" : ""}`}>
      <div className={`mx-auto flex h-[68px] items-center gap-2 px-5 max-[359px]:px-4 sm:gap-3 sm:px-8 ${dark ? "max-w-[100rem]" : "max-w-[88rem]"}`}>
        <Link href="/" className="font-display mr-auto text-xl font-extrabold max-[359px]:text-base sm:text-2xl">SpokojnePrawko</Link>
        <nav aria-label={copy.navMain} className="hidden items-center gap-2 md:flex">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={pathname === link.href ? "page" : undefined}
              className={`rounded-lg px-3 py-2.5 font-semibold underline-offset-8 hover:underline ${pathname === link.href ? "underline decoration-sign decoration-[3px]" : ""}`}
            >{link.label}</Link>
          ))}
        </nav>
        <div
          role="group"
          aria-label={copy.language}
          title={languageLocked ? copy.languageLocked : undefined}
          className={`flex rounded-lg border p-0.5 ${dark ? "border-white/30" : "border-ink/25"}`}
        >
          {languages.map((item) => (
            <button
              key={item.id}
              type="button"
              lang={item.id}
              aria-label={item.name}
              aria-pressed={language === item.id}
              disabled={languageLocked}
              onClick={() => onLanguageChange(item.id)}
              className={`min-h-11 min-w-11 max-[359px]:min-w-9 rounded-md text-sm font-bold disabled:cursor-not-allowed ${
                language === item.id
                  ? dark ? "bg-white text-ink" : "bg-ink text-white"
                  : `disabled:opacity-40 ${dark ? "hover:bg-white/15" : "hover:bg-ink/10"}`
              }`}
            >{item.label}</button>
          ))}
        </div>
        <button
          type="button"
          className="-mr-1 min-h-11 min-w-11 rounded-lg px-1 font-semibold md:hidden"
          aria-expanded={menuOpen}
          aria-controls="mobile-site-navigation"
          aria-label={menuOpen ? copy.closeMenu : copy.openMenu}
          onClick={() => setMenuOpen((open) => !open)}
        >{copy.menu}</button>
      </div>
      {menuOpen && (
        <nav
          id="mobile-site-navigation"
          aria-label={copy.navMain}
          className="absolute inset-x-0 top-full bg-ink px-5 pb-4 text-white shadow-card md:hidden"
        >
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={pathname === link.href ? "page" : undefined}
              onClick={() => setMenuOpen(false)}
              className="font-display flex min-h-14 items-center text-2xl font-bold"
            >{link.label}</Link>
          ))}
        </nav>
      )}
    </header>
  );
}

export function SiteFooter({ language }: { language: Language }) {
  const copy = getCopy(language);
  return (
    <footer className="mx-auto mt-auto flex w-full max-w-[88rem] flex-col gap-2 px-5 py-8 text-sm text-ink/70 sm:flex-row sm:justify-between sm:px-8">
      <span className="font-display text-base font-extrabold text-ink">SpokojnePrawko</span>
      <p>{copy.footerDisclaimer}</p>
    </footer>
  );
}
