"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import QuestionExplanation, { type Explanation } from "./QuestionExplanation";
import RoadDemo from "./RoadDemo";
import { SiteFooter, SiteHeader, useSiteLanguage } from "./SiteChrome";
import { getCopy, languageIds, type Language } from "./i18n";
import { practiceTopics, questionCount, topicCopy, topicImage, type TopicOverview } from "./topics";

type Sample = { text: string; options: { id: string; text: string }[] };

const EXPLAINED_QUESTION = 3626;
const TRANSLATED_QUESTION = 7141;
const faq = [
  ["faqSource", "faqSourceAnswer"],
  ["faqAccount", "faqAccountAnswer"],
  ["faqReplay", "faqReplayAnswer"],
  ["faqOfficial", "faqOfficialAnswer"],
] as const;

const getJson = async (url: string, init?: RequestInit) => {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
};

function useHomeData(language: Language, ready: boolean) {
  const [overview, setOverview] = useState<TopicOverview | null>(null);
  const [explained, setExplained] = useState<{ question: Sample; correct: string; explanation: Explanation } | null>(null);
  const [translated, setTranslated] = useState<Record<Language, string> | null>(null);

  // Everything below the opening is an enhancement: a failed request leaves its section shorter, never broken.
  useEffect(() => {
    if (!ready) return;
    let active = true;
    getJson(`/api/topics?category=B&language=${language}`).then((data) => active && setOverview(data)).catch(() => {});
    Promise.all([
      getJson(`/api/questions/${EXPLAINED_QUESTION}?language=${language}`),
      getJson("/api/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question_id: EXPLAINED_QUESTION, answer: "A", language }),
      }),
    ]).then(([data, answer]) => {
      if (active && answer.explanation) {
        setExplained({ question: data.question, correct: answer.correct_answer, explanation: answer.explanation });
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [language, ready]);

  useEffect(() => {
    let active = true;
    Promise.all(languageIds.map((item) => getJson(`/api/questions/${TRANSLATED_QUESTION}?language=${item}`)))
      .then(([pl, uk, en]) => active && setTranslated({ pl: pl.question.text, uk: uk.question.text, en: en.question.text }))
      .catch(() => {});
    return () => { active = false; };
  }, []);

  return { overview, explained, translated };
}

const container = "mx-auto w-full max-w-[88rem] px-5 sm:px-8";
const title = "max-w-[20ch] text-4xl leading-[1.02] font-extrabold text-balance sm:text-6xl";

export default function Home() {
  const { language, setLanguage, ready } = useSiteLanguage();
  const copy = getCopy(language);
  const { overview, explained, translated } = useHomeData(language, ready);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = copy.home;
  }, [copy.home, language]);

  return (
    <>
      <SiteHeader dark language={language} onLanguageChange={setLanguage} />
      <main>
        <RoadDemo key={language} language={language} />

        <section className={`${container} py-16 sm:py-24`}>
          <h2 className={title}>{copy.topicsTitle}</h2>
          <p className="mt-4 text-lg text-ink/75">{copy.topicsLead}</p>
          <ul className="mt-8 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            {practiceTopics.map((topic) => {
              const count = overview?.topics.find((item) => item.id === topic)?.available;
              const size = topic === "railway_crossings" ? "col-span-2 lg:row-span-2"
                : topic === "speed_and_distance" ? "col-span-2" : "";
              return (
                <li key={topic} className={size}>
                  <Link href={`/practice?topic=${topic}`} className="group relative block h-full min-h-44 overflow-hidden rounded-xl bg-ink text-white sm:min-h-56">
                    <Image
                      src={topicImage(topic)}
                      alt=""
                      fill
                      sizes={size ? "(min-width: 1024px) 44rem, 100vw" : "(min-width: 1024px) 22rem, 50vw"}
                      className="object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none"
                    />
                    <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/65 to-transparent px-3 pt-14 pb-3 sm:px-4">
                      <span className="font-display block text-xl leading-tight font-bold sm:text-2xl">{copy[topicCopy[topic].title]}</span>
                      <span className="block">{count === undefined ? "\u00a0" : questionCount(count, language)}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="bg-sign">
          <div className={`${container} grid gap-10 py-16 sm:py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center lg:gap-16`}>
            <div>
              <h2 className={title}>{copy.timeTitle}</h2>
              <p className="mt-4 max-w-[40ch] text-lg">{copy.timeLead}</p>
            </div>
            <div className="grid gap-7">
              <div>
                <h3 className="text-2xl font-bold">{copy.basicPart}</h3>
                <p className="mt-1">{copy.basicSummary}</p>
                <div className="mt-2 grid grid-cols-[20fr_12fr_15fr] gap-1 text-sm leading-tight font-semibold sm:text-base">
                  <p className="flex min-h-20 items-end rounded-md bg-ink p-3 text-white">{copy.timeRead}</p>
                  <p className="flex min-h-20 items-end rounded-md border-2 border-dashed border-ink p-2.5">{copy.timeFilm}</p>
                  <p className="flex min-h-20 items-end rounded-md bg-ink p-3 text-white">{copy.timeAnswer}</p>
                </div>
              </div>
              <div>
                <h3 className="text-2xl font-bold">{copy.specialistPart}</h3>
                <p className="mt-1">{copy.specialistSummary}</p>
                <p className="mt-2 flex min-h-20 items-end rounded-md bg-ink p-3 text-sm leading-tight font-semibold text-white sm:text-base">{copy.timeAll}</p>
              </div>
            </div>
          </div>
        </section>

        <section className={`${container} grid gap-8 py-16 sm:py-24 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16`}>
          <div>
            <h2 className={title}>{copy.whyTitle}</h2>
            {overview && (
              <p className="mt-4 max-w-[44ch] text-lg text-ink/75">
                {copy.whyLead.replace("{explained}", String(overview.explained)).replace("{available}", String(overview.available))}
              </p>
            )}
          </div>
          {explained && (
            <div>
              <p className="text-2xl leading-snug font-semibold">{explained.question.text}</p>
              <ul className="mt-4 grid gap-2 text-lg">
                {explained.question.options.map((option) => (
                  <li key={option.id} className={`rounded-lg px-4 py-3 ${option.id === explained.correct ? "bg-go font-bold text-white" : "border border-ink/30"}`}>
                    <strong className="mr-3">{option.id}</strong>{option.text}
                  </li>
                ))}
              </ul>
              <QuestionExplanation explanation={explained.explanation} language={language} />
            </div>
          )}
        </section>

        <section className="on-dark bg-ink text-white">
          <div className="mx-auto grid max-w-[100rem] lg:grid-cols-2">
            <div className="relative aspect-video lg:aspect-auto lg:min-h-[34rem]">
              <Image src="/road/overtaking.webp" alt="" fill sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
            </div>
            <div className="px-5 py-12 sm:px-12 lg:py-16">
              <h2 className={title}>{copy.languagesTitle}</h2>
              <p className="mt-4 max-w-[44ch] text-lg text-white/80">{copy.languagesLead}</p>
              {translated && (
                <div className="mt-8 grid gap-5 text-xl leading-snug sm:text-2xl">
                  <p lang="pl">{translated.pl}</p>
                  <p lang="uk" className="text-sign">{translated.uk}</p>
                  <p lang="en">{translated.en}</p>
                </div>
              )}
              {overview && (
                <dl className="mt-10 grid grid-cols-2 gap-x-8 gap-y-5 sm:grid-cols-4">
                  {Object.entries(overview.categories).map(([name, count]) => (
                    <div key={name}>
                      <dt className="font-display text-4xl font-extrabold">{name}</dt>
                      <dd className="text-white/80">{questionCount(count, language)}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </div>
        </section>

        <section className={`${container} grid gap-8 py-16 sm:py-24 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16`}>
          <h2 className={title}>{copy.faqTitle}</h2>
          <div className="divide-y divide-ink/20 border-y border-ink/20">
            {faq.map(([question, answer]) => (
              <details key={question} className="group">
                <summary className="font-display flex min-h-16 items-center justify-between gap-4 text-2xl font-bold">
                  {copy[question]}
                  <span aria-hidden="true" className="text-3xl font-normal group-open:rotate-45">+</span>
                </summary>
                <p className="max-w-[60ch] pb-5 text-lg">{copy[answer]}</p>
              </details>
            ))}
          </div>
        </section>

        <section className={container}>
          <div className="on-dark relative grid min-h-[26rem] content-end overflow-hidden rounded-2xl bg-ink p-6 text-white sm:p-12">
            <Image src="/road/open-road.webp" alt="" fill sizes="88rem" className="object-cover object-bottom" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 to-black/20" />
            <div className="relative">
              <h2 className={title}>{copy.closingTitle}</h2>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                <Link href="/practice" className="action">{copy.goPractice}</Link>
                <Link href="/exam" className="primary">{copy.goExam}</Link>
              </div>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter language={language} />
    </>
  );
}
