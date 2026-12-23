"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Media } from "./QuestionMedia";
import { getCopy, type Language } from "./i18n";

type DemoQuestion = { id: number; text: string; language: Language; options: { id: string; text: string }[]; media: Media };
type Loaded = { question: DemoQuestion; sha256: string };
type Result = { correct: boolean; correct_answer: string };

// Official category B questions whose footage reads clearly at any size.
const situations = [6123, 7141, 2472, 8564, 7282];

export default function RoadDemo({ language }: { language: Language }) {
  const copy = getCopy(language);
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [failed, setFailed] = useState(false);
  const [filmIdle, setFilmIdle] = useState(false);
  const film = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      const { signal } = controller;
      const response = await fetch(`/api/questions/${situations[index]}?language=${language}`, { signal });
      if (response.ok) {
        const data = await response.json();
        return { question: data.question, sha256: data.catalogue.sha256 } as Loaded;
      }
      // An updated catalogue may drop a chosen question; any other one still works here.
      const fallback = await fetch(`/api/questions?category=B&limit=1&language=${language}`, { signal });
      const data = await fallback.json();
      if (!fallback.ok || !data.questions.length) throw new Error("No question available");
      return { question: data.questions[0], sha256: data.catalogue.sha256 } as Loaded;
    };
    load().then(setLoaded).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [attempt, index, language]);

  const question = loaded?.question;
  useEffect(() => {
    const element = film.current;
    if (!element) return;
    const start = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? Promise.reject(new Error("Reduced motion"))
      : element.play();
    start.catch(() => setFilmIdle(true));
  }, [question?.id]);

  function reset() {
    setLoaded(null);
    setAnswer(null);
    setResult(null);
    setFailed(false);
    setFilmIdle(false);
  }

  async function submit(choice: string) {
    if (!loaded || answer) return;
    setAnswer(choice);
    try {
      const response = await fetch("/api/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question_id: loaded.question.id, answer: choice, language, dataset_sha256: loaded.sha256 }),
      });
      if (!response.ok) throw new Error("Answer check failed");
      setResult(await response.json());
    } catch {
      setAnswer(null);
      setFailed(true);
    }
  }

  const correctText = question?.options.find((option) => option.id === result?.correct_answer)?.text;

  return (
    <section aria-label={copy.demoLabel} className="on-dark bg-ink text-white">
      <div className="mx-auto grid max-w-[100rem] lg:grid-cols-[minmax(22.5rem,1fr)_minmax(0,calc((100dvh-16.5rem)*16/9))]">
        <div className="flex flex-col justify-end px-5 pt-2 pb-5 sm:px-8 lg:pb-8">
          <h1 className="max-w-[16ch] text-[2.25rem] leading-none font-extrabold text-balance sm:text-6xl lg:text-[3.1rem] 2xl:text-6xl">
            {copy.homeTitle}
          </h1>
          <p className="mt-3 max-w-[34ch] text-white/80 lg:mt-5 lg:text-xl">{copy.homeLead}</p>
        </div>
        <div className="relative aspect-video bg-black lg:self-end">
          {question?.media?.kind === "video" ? (
            <video
              key={question.id}
              ref={film}
              src={question.media.url}
              poster={question.id === situations[0] ? "/road/first-situation.webp" : undefined}
              aria-label={copy.imageAlt}
              muted
              playsInline
              preload="auto"
              className="absolute inset-0 size-full object-contain"
              onPlay={() => setFilmIdle(false)}
              onEnded={() => setFilmIdle(true)}
              onError={() => setFailed(true)}
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- media comes from the API at its final size
            <img
              src={question?.media?.url ?? (index === 0 ? "/road/first-situation.webp" : "/road/open-road.webp")}
              alt={question ? copy.imageAlt : ""}
              className={`absolute inset-0 size-full object-contain ${!question && index > 0 ? "opacity-0" : ""}`}
            />
          )}
          {filmIdle && (
            <button
              type="button"
              className="absolute bottom-3 left-3 min-h-11 rounded-lg bg-ink/90 px-4 font-semibold hover:bg-ink"
              onClick={() => {
                if (film.current) film.current.currentTime = 0;
                void film.current?.play().catch(() => setFilmIdle(true));
              }}
            >{copy.replayFilm}</button>
          )}
        </div>
      </div>

      {/* The dashboard: the question sits below the windscreen, always in reach. */}
      <div className="bg-asphalt">
        <div className="mx-auto grid min-h-[12.25rem] max-w-[100rem] content-center gap-4 px-5 py-5 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(26rem,36rem)] lg:items-center lg:gap-12">
          <div role="status">
            {failed ? <p className="text-xl">{copy.demoError}</p> : (
              <>
                <p lang={question?.language} className={`leading-snug font-semibold text-balance ${result ? "text-lg text-white/75" : "text-xl sm:text-2xl lg:text-3xl"}`}>
                  {question?.text ?? copy.demoLoading}
                </p>
                {result && (
                  <p className="mt-1 text-xl leading-snug sm:text-2xl">
                    <strong className="font-display">{result.correct ? copy.correct : copy.incorrect}</strong>{" "}
                    {copy.practiceCorrect}: <strong lang={question?.language}>{correctText}</strong>
                  </p>
                )}
              </>
            )}
          </div>
          {failed ? (
            <button type="button" className="action" onClick={() => { reset(); setAttempt((count) => count + 1); }}>{copy.tryAgain}</button>
          ) : result ? (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                className="min-h-16 rounded-xl border-2 border-white/40 px-3 text-lg leading-tight font-bold hover:border-white hover:bg-white/10"
                onClick={() => { reset(); setIndex((current) => (current + 1) % situations.length); }}
              >{copy.nextSituation}</button>
              <Link href="/practice" className="action">{copy.goPractice}</Link>
            </div>
          ) : (
            <div className={`grid gap-3 ${question && question.options.length > 2 ? "" : "grid-cols-2"}`} role="group" aria-label={copy.answerOptions}>
              {(question?.options ?? [{ id: "T", text: "" }, { id: "N", text: "" }]).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  lang={question?.language}
                  disabled={!question || !!answer}
                  onClick={() => void submit(option.id)}
                  className="font-display min-h-16 rounded-xl bg-white px-4 text-2xl font-extrabold text-ink hover:bg-sign disabled:opacity-60 lg:min-h-24 lg:text-4xl"
                >{option.text}</button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
