"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, errorText } from "./errors";
import QuestionMedia, { loadFilm, type Media } from "./QuestionMedia";
import QuestionExplanation, { type Explanation } from "./QuestionExplanation";
import TopicRoad, { type LaneChoice } from "./TopicRoad";
import { getCopy, isLanguage, type Language } from "./i18n";
import { PROGRESS_KEY, readStored } from "./storage";
import { isPracticeTopic, topicCopy, type PracticeTopic, type TopicOverview } from "./topics";

type Option = { id: string; text: string };
type PracticeQuestion = {
  id: number;
  text: string;
  language: Language;
  practice_topic: PracticeTopic | null;
  points: number;
  basic: boolean;
  options: Option[];
  media: Media;
};
type Batch = {
  questions: PracticeQuestion[];
  available: number;
  catalogue: { sha256: string };
};
type AnswerResult = { correct: boolean; correct_answer: string; explanation: Explanation | null };
type PracticeAttempt = {
  category: string;
  correct: boolean;
  language: Language;
  questionId: number;
  topic: PracticeTopic | null;
  /** Missing in attempts saved before the exam-part filter existed. */
  basic?: boolean;
};
const categories = ["B", "A", "A1", "A2"] as const;
type Category = (typeof categories)[number];
const sections = [
  { id: "all", label: "sectionAll" },
  { id: "basic", label: "sectionBasic" },
  { id: "specialist", label: "sectionSpecialist" },
] as const;
type Section = (typeof sections)[number]["id"];
// Enough to cover every question of a category more than once.
const MAX_SAVED_ATTEMPTS = 5000;
// Ukrainian keyboards type Т/Н/А/В/С for the options T/N/A/B/C, and "Yes" starts with Y.
const otherKeys: Record<string, string> = { Y: "T", Т: "T", Н: "N", А: "A", В: "B", С: "C" };

function isPracticeAttempt(value: unknown): value is PracticeAttempt {
  if (!value || typeof value !== "object") return false;
  const attempt = value as Partial<PracticeAttempt>;
  return (
    typeof attempt.category === "string"
    && typeof attempt.correct === "boolean"
    && isLanguage(attempt.language)
    && typeof attempt.questionId === "number"
    && (attempt.topic === null || isPracticeTopic(attempt.topic))
  );
}

async function readJson<T>(response: Response, copy: ReturnType<typeof getCopy>): Promise<T> {
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new ApiError(copy.apiNotJson.replace("{status}", String(response.status)));
  }
  const data = await response.json();
  if (!response.ok) {
    throw new ApiError(typeof data.detail === "string" ? data.detail : copy.questionLoadError);
  }
  return data as T;
}

export default function PracticeTrainer({
  language,
  languageReady,
  running,
  onRunningChange,
}: {
  language: Language;
  languageReady: boolean;
  running: boolean;
  onRunningChange: (running: boolean) => void;
}) {
  const copy = getCopy(language);
  const [category, setCategory] = useState<Category>("B");
  const [section, setSection] = useState<Section>("all");
  const [lane, setLane] = useState<LaneChoice>("all");
  const [overview, setOverview] = useState<TopicOverview | null>(null);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [position, setPosition] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [answers, setAnswers] = useState<{ selected: string; result: AnswerResult }[]>([]);
  const [endedEarly, setEndedEarly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<PracticeAttempt[]>([]);
  const [progressLoaded, setProgressLoaded] = useState(false);
  const [progressMessage, setProgressMessage] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  const question = batch?.questions[position];
  const finished = !!batch && (endedEarly || position >= batch.questions.length);
  const result = answers[position]?.result ?? null;
  const selectedCategory = language === "uk" ? "B" : category;

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = readStored(localStorage, PROGRESS_KEY);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (!Array.isArray(parsed) || !parsed.every(isPracticeAttempt)) {
            throw new Error("Saved practice progress has an invalid format.");
          }
          setHistory(parsed.slice(-MAX_SAVED_ATTEMPTS));
        }
      } catch {
        setError(copy.progressReadFailed);
      } finally {
        setProgressLoaded(true);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [copy.progressReadFailed]);

  useEffect(() => {
    if (!languageReady) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ category: selectedCategory, language });
    if (section !== "all") params.set("section", section);
    fetch(`/api/topics?${params}`, { signal: controller.signal })
      .then((response) => readJson<TopicOverview>(response, getCopy(language)))
      .then((data) => {
        setOverview(data);
        // The server answers again, so drop an old connection error but keep the progress warning.
        setError((current) => (current === copy.progressReadFailed ? current : ""));
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(errorText(failure, copy));
      });
    return () => controller.abort();
  }, [copy, language, languageReady, section, selectedCategory]);

  const startPractice = useCallback(async (choice: LaneChoice) => {
    setLane(choice);
    setLoading(true);
    setError("");
    setProgressMessage("");
    try {
      const params = new URLSearchParams({ category: selectedCategory, limit: "10", language });
      if (choice !== "all") params.set("topic", choice);
      if (section !== "all") params.set("section", section);
      const response = await fetch(`/api/questions?${params}`, { cache: "no-store" });
      const nextBatch = await readJson<Batch>(response, getCopy(language));
      if (nextBatch.questions.length === 0) {
        throw new ApiError(choice === "all" ? copy.questionLoadError : copy.noTopicQuestions);
      }
      setBatch(nextBatch);
      setPosition(0);
      setSelected(null);
      setAnswers([]);
      setEndedEarly(false);
      onRunningChange(true);
      window.scrollTo({ top: 0, behavior: "instant" });
    } catch (failure) {
      setError(errorText(failure, copy));
    } finally {
      setLoading(false);
    }
  }, [copy, language, onRunningChange, section, selectedCategory]);

  // The homepage links straight to a topic: /practice?topic=overtaking
  // Next.js keeps this page alive between visits, so every visit checks the address again.
  useEffect(() => {
    if (!languageReady || !progressLoaded) return;
    const timer = setTimeout(() => {
      const linked = new URLSearchParams(window.location.search).get("topic");
      if (!isPracticeTopic(linked)) return;
      window.history.replaceState(null, "", window.location.pathname);
      void startPractice(linked);
    }, 0);
    return () => clearTimeout(timer);
  }, [languageReady, progressLoaded, startPractice]);

  useEffect(() => {
    if (batch) heading.current?.focus({ preventScroll: true });
  }, [batch, endedEarly, position]);

  useEffect(() => {
    // Ignore keys while an answer is being checked, or the marked option could differ from the sent one.
    if (!running || !question || result || loading) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toUpperCase();
      const option = question.options.find((item) => item.id === (otherKeys[key] ?? key));
      if (option) setSelected(option.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [loading, question, result, running]);

  const relevantAttempts = history.filter((attempt) => attempt.category === selectedCategory);
  const isWeak = (topic: PracticeTopic) => {
    const lastFive = relevantAttempts.filter((item) => item.topic === topic).slice(-5);
    return lastFive.length === 5 && lastFive.filter((item) => !item.correct).length >= 3;
  };
  // A question counts once, by its most recent answer.
  const latest = new Map(relevantAttempts.map((attempt) => [attempt.questionId, attempt]));
  const known = (choice: LaneChoice) => [...latest.values()].filter(
    (attempt) => attempt.correct
      && (choice === "all" || attempt.topic === choice)
      && (section === "all" || attempt.basic === (section === "basic")),
  ).length;

  async function checkAnswer() {
    if (!batch || !question || !selected || loading) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question_id: question.id,
          answer: selected,
          language: question.language,
          dataset_sha256: batch.catalogue.sha256,
        }),
      });
      const answer = await readJson<AnswerResult>(response, copy);
      setAnswers((current) => [...current, { selected, result: answer }]);
      const attempt: PracticeAttempt = {
        category: selectedCategory,
        correct: answer.correct,
        language,
        questionId: question.id,
        topic: question.practice_topic,
        basic: question.basic,
      };
      const nextHistory = [...history, attempt].slice(-MAX_SAVED_ATTEMPTS);
      setHistory(nextHistory);
      try {
        localStorage.setItem(PROGRESS_KEY, JSON.stringify(nextHistory));
      } catch {
        setError(copy.progressSaveFailed);
      }
    } catch (failure) {
      setError(errorText(failure, copy));
    } finally {
      setLoading(false);
    }
  }

  function nextQuestion() {
    if (batch && position + 1 === batch.questions.length) onRunningChange(false);
    setPosition((current) => current + 1);
    setSelected(null);
    setError("");
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function leaveSet() {
    setBatch(null);
    setPosition(0);
    setSelected(null);
    setAnswers([]);
    setEndedEarly(false);
    setError("");
    onRunningChange(false);
  }

  /** Ending a set early still shows what was answered; without any answer there is nothing to show. */
  function endSet() {
    if (answers.length === 0) {
      leaveSet();
      return;
    }
    setEndedEarly(true);
    setSelected(null);
    setError("");
    onRunningChange(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function clearProgress() {
    try {
      localStorage.removeItem(PROGRESS_KEY);
      setHistory([]);
      setProgressMessage(copy.progressCleared);
      setError("");
    } catch {
      setError(copy.progressSaveFailed);
    }
  }

  const questionMedia = (item: PracticeQuestion) => item.media && (
    <details className="mt-2" onToggle={loadFilm}>
      <summary lang={language} className="flex min-h-11 w-fit items-center font-semibold underline underline-offset-4">
        {item.media.kind === "image" ? copy.showPhoto : copy.showFilm}
      </summary>
      <QuestionMedia media={item.media} language={language} onError={() => setError(copy.mediaError)} />
    </details>
  );
  const optionText = (item: PracticeQuestion, id: string) =>
    item.options.find((option) => option.id === id)?.text ?? id;

  if (batch && question && !finished) {
    return (
      <section aria-label={copy.practicePageTitle} className="on-dark flex min-h-dvh flex-col bg-ink text-white">
        <div className="flex h-[68px] items-center gap-4 px-4 sm:px-8">
          <button type="button" onClick={endSet} className="min-h-11 rounded-lg px-2 font-semibold underline-offset-4 hover:underline">
            {copy.endSet}
          </button>
          <div className="flex flex-1 gap-1.5 sm:mx-auto sm:max-w-xl" role="img" aria-label={`${copy.setProgress}: ${position + 1}/${batch.questions.length}`}>
            {batch.questions.map((item, index) => (
              <span
                key={item.id}
                className={`h-1.5 flex-1 rounded-sm ${
                  answers[index] ? (answers[index].result.correct ? "bg-[#35c98a]" : "bg-[#ff6b70]")
                    : index === position ? "bg-white" : "bg-white/25"
                }`}
              />
            ))}
          </div>
          <span className="font-semibold tabular-nums">{position + 1}/{batch.questions.length}</span>
        </div>

        <div className={question.media
          ? "grid flex-1 content-start lg:grid-cols-[minmax(0,1fr)_minmax(23rem,29rem)] lg:content-center lg:gap-10 lg:px-8 lg:pb-8"
          : "mx-auto grid w-full max-w-3xl flex-1 content-start sm:content-center"}>
          {question.media && (
            <div className="bg-black lg:self-start lg:justify-self-end lg:w-full lg:max-w-[calc((100dvh-8rem)*16/9)] lg:overflow-hidden lg:rounded-xl">
              <QuestionMedia key={question.id} focus media={question.media} language={language} onError={() => setError(copy.mediaError)} />
            </div>
          )}
          <div className="flex flex-col px-4 pt-5 sm:px-8 lg:px-0 lg:pt-0">
            <h1
              ref={heading}
              tabIndex={-1}
              lang={question.language}
              className={`font-semibold leading-snug outline-none text-balance ${question.media ? "text-[1.375rem] sm:text-2xl lg:text-[1.75rem]" : "text-2xl sm:text-4xl"}`}
            >{question.text}</h1>
            <p className="mt-2 text-white/70">{question.basic ? copy.basicPart : copy.specialistPart}, {copy.points.toLowerCase()}: {question.points}</p>
            <div
              role="group"
              aria-label={copy.answerOptions}
              className={`mt-5 grid gap-3 ${question.options.length === 2 ? "grid-cols-2" : ""}`}
            >
              {question.options.map((option) => {
                const isCorrect = result?.correct_answer === option.id;
                const isWrong = !!result && selected === option.id && !result.correct;
                const short = question.options.length === 2;
                return (
                  <button
                    key={option.id}
                    type="button"
                    lang={question.language}
                    aria-pressed={selected === option.id}
                    disabled={!!result || loading}
                    onClick={() => setSelected(option.id)}
                    className={`min-h-16 rounded-xl border-2 px-4 py-3 disabled:cursor-default ${short ? "font-display text-center text-2xl font-bold" : "text-left leading-snug"} ${
                      isCorrect ? "border-go bg-go"
                        : isWrong ? "border-stop bg-stop"
                          : selected === option.id ? "border-white bg-white text-ink"
                            : `border-white/35 ${result ? "opacity-55" : "hover:border-white hover:bg-white/10"}`
                    }`}
                  >
                    {!short && <strong className="mr-3">{option.id}</strong>}
                    {option.text}
                  </button>
                );
              })}
            </div>

            <div role="status">
              {result && (
                <p className="mt-5 text-lg leading-snug">
                  <strong className="font-display text-2xl">{result.correct ? copy.correct : copy.incorrect}</strong>{" "}
                  {!result.correct && <>{copy.practiceCorrect}: <span lang={question.language}>{optionText(question, result.correct_answer)}</span></>}
                </p>
              )}
            </div>
            {result && !result.correct && (
              <QuestionExplanation explanation={result.explanation} language={question.language} />
            )}
            {error && <p role="alert" className="mt-4 rounded-xl bg-white p-4 text-stop">{error}</p>}

            <div className="sticky bottom-0 -mx-4 mt-auto bg-ink px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:static sm:mx-0 sm:mt-3 sm:px-0">
              <button
                type="button"
                className="action w-full"
                disabled={!selected}
                aria-busy={loading}
                onClick={() => (result ? nextQuestion() : void checkAnswer())}
              >
                {!result ? copy.checkAnswer : position + 1 === batch.questions.length ? copy.showResult : copy.nextPractice}
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (batch && finished) {
    const answered = answers.map((answer, index) => ({ item: batch.questions[index], ...answer }));
    const correct = answered.filter((entry) => entry.result.correct);
    const mistakes = answered.filter((entry) => !entry.result.correct);
    const weakTopics = [...new Set(mistakes.map((entry) => entry.item.practice_topic))]
      .filter((topic): topic is PracticeTopic => topic !== null && isWeak(topic));
    return (
      <section className="mx-auto grid w-full max-w-[88rem] gap-10 px-5 pt-8 pb-16 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:pt-14">
        <div>
          <h1 ref={heading} tabIndex={-1} className="text-5xl font-extrabold leading-none outline-none sm:text-7xl text-balance">
            {copy.resultHeading.replace("{correct}", String(correct.length)).replace("{total}", String(answered.length))}
          </h1>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row lg:flex-col xl:flex-row">
            <button type="button" className="action" disabled={loading} onClick={() => void startPractice(lane)}>{copy.nextSet}</button>
            <button type="button" className="primary" onClick={leaveSet}>{copy.otherTopic}</button>
          </div>
          {error && <p role="alert" className="mt-5 text-stop">{error}</p>}
        </div>
        <div>
          {mistakes.length === 0 ? <p className="text-2xl">{answered.length < batch.questions.length ? copy.noMistakesEarly : copy.noMistakes}</p> : (
            <>
              <h2 className="text-3xl font-bold">{copy.mistakesTitle}</h2>
              <ul className="mt-4 divide-y divide-line border-y border-line">
                {mistakes.map(({ item, selected: chosen, result: outcome }) => (
                  <li key={item.id} lang={item.language} className="py-5">
                    <p className="text-lg font-semibold leading-snug">{item.text}</p>
                    <p className="mt-2 text-stop"><span lang={language}>{copy.yourAnswer}</span> {optionText(item, chosen)}</p>
                    <p className="text-go"><span lang={language}>{copy.correctAnswer}</span> {optionText(item, outcome.correct_answer)}</p>
                    {questionMedia(item)}
                  </li>
                ))}
              </ul>
            </>
          )}
          {correct.length > 0 && (
            <>
              <h2 className="mt-10 text-3xl font-bold">{copy.correctTitle}</h2>
              <ul className="mt-4 divide-y divide-line border-y border-line">
                {correct.map(({ item, selected: chosen }) => (
                  <li key={item.id} lang={item.language} className="py-5">
                    <p className="text-lg font-semibold leading-snug">{item.text}</p>
                    <p className="mt-2 text-go"><span lang={language}>{copy.yourAnswer}</span> {optionText(item, chosen)}</p>
                    {questionMedia(item)}
                  </li>
                ))}
              </ul>
            </>
          )}
          {weakTopics.map((topic) => (
            <aside key={topic} className="mt-6 rounded-xl bg-white p-5">
              <h3 className="text-xl font-bold">{copy.weakTopicTitle}: {copy[topicCopy[topic].title]}</h3>
              <p className="mt-2">{copy.weakTopicDescription}</p>
              <p className="mt-2">{copy[topicCopy[topic].guide]}</p>
              <a className="mt-3 inline-block font-semibold underline underline-offset-4" href="https://www.gov.pl/web/infrastruktura/prawo-jazdy" target="_blank" rel="noreferrer">
                {copy.theorySource}
              </a>
            </aside>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto w-full max-w-[88rem] px-5 pt-6 pb-12 sm:px-8 lg:pt-10">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <div>
          <h1 className="text-4xl font-extrabold leading-none sm:text-6xl">{copy.practiceHeading}</h1>
          <p className="mt-3 text-lg text-ink/75">{copy.practiceLead}</p>
        </div>
        <div className="flex flex-wrap gap-x-8 gap-y-4">
          <fieldset disabled={loading}>
            <legend className="mb-1.5 font-semibold">{copy.sectionLabel}</legend>
            <div className="flex flex-wrap gap-1.5">
              {sections.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={section === id}
                  onClick={() => setSection(id)}
                  className={`min-h-12 rounded-lg border-2 border-ink px-3 font-bold ${section === id ? "bg-ink text-white" : "hover:bg-ink/10"}`}
                >{copy[label]}</button>
              ))}
            </div>
          </fieldset>
          {language === "uk" ? (
            <p><span className="mb-1.5 block font-semibold">{copy.category}</span><span className="flex min-h-12 items-center text-xl font-bold">B</span></p>
          ) : (
            <fieldset disabled={loading}>
              <legend className="mb-1.5 font-semibold">{copy.category}</legend>
              <div className="flex gap-1.5">
                {categories.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={selectedCategory === value}
                    onClick={() => setCategory(value)}
                    className={`font-display min-h-12 min-w-14 rounded-lg border-2 border-ink px-3 text-xl font-bold ${selectedCategory === value ? "bg-ink text-white" : "hover:bg-ink/10"}`}
                  >{value}</button>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      </div>

      {error && <p role="alert" className="mt-6 rounded-xl bg-white p-4 text-stop">{error}</p>}

      <TopicRoad
        language={language}
        overview={overview}
        known={known}
        isWeak={isWeak}
        disabled={loading || !progressLoaded}
        onStart={(choice) => void startPractice(choice)}
      />

      <div className="mt-5 flex flex-wrap items-start justify-between gap-x-10 gap-y-3 text-sm text-ink/75">
        <p className="max-w-[65ch]">{copy.topicClassificationNote}</p>
        {history.length > 0 && (
          <button type="button" className="min-h-11 font-semibold text-ink underline underline-offset-4" onClick={clearProgress}>{copy.clearProgress}</button>
        )}
        <p role="status" className="font-semibold text-go">{progressMessage}</p>
      </div>
    </section>
  );
}
