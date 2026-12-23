"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, errorText } from "./errors";
import QuestionMedia, { loadFilm, type Media } from "./QuestionMedia";
import QuestionExplanation, { type Explanation } from "./QuestionExplanation";
import { getCopy, type Language } from "./i18n";
import { EXAM_KEY, readStored } from "./storage";

type Question = {
  id: number;
  question_pl: string;
  text: string;
  language: Language;
  points: number;
  basic: boolean;
  options: { id: string; text: string }[];
  media: Media;
};
type Review = Question & {
  answer: string | null;
  correct_answer: string;
  awarded: number;
  explanation: Explanation | null;
};
type Exam = {
  id: string;
  category: string;
  language: Language;
  position: number;
  finished: boolean;
  server_now: number;
  deadline: number;
  question?: Question;
  selected?: string | null;
  video_at?: number;
  answer_at?: number;
  question_deadline?: number;
  score?: number;
  passed?: boolean;
  ended_early?: boolean;
  review?: Review[];
};
type Category = "B" | "A" | "A1" | "A2";
const categories: Category[] = ["B", "A", "A1", "A2"];
const categoryLabels: Record<Category, Record<Language, string>> = {
  B: { pl: "B — samochód", uk: "B — автомобіль", en: "B — car" },
  A: { pl: "A — motocykl", uk: "A — мотоцикл", en: "A — motorcycle" },
  A1: { pl: "A1 — motocykl", uk: "A1 — мотоцикл", en: "A1 — motorcycle" },
  A2: { pl: "A2 — motocykl", uk: "A2 — мотоцикл", en: "A2 — motorcycle" },
};
// The server always builds the paper in this order: basic questions first, then specialist.
const BASIC_COUNT = 20;
const SPECIALIST_COUNT = 12;
const formatTime = (seconds: number) => {
  const total = Math.ceil(Math.max(0, seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

export default function ExamTrainer({
  language,
  running,
  onRunningChange,
}: {
  language: Language;
  running: boolean;
  onRunningChange: (running: boolean) => void;
}) {
  const copy = getCopy(language);
  const [category, setCategory] = useState<Category>("B");
  const [exam, setExam] = useState<Exam | null>(null);
  const [syncedAt, setSyncedAt] = useState(0);
  const [clock, setClock] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mediaError, setMediaError] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [leaving, setLeaving] = useState(false);
  // Shown immediately; the server copy arrives with the next response.
  const [choice, setChoice] = useState<{ position: number; answer: string } | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const waiting = useRef(0);
  const activeId = useRef<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const send = useCallback(async (forId: string | null, url: string, body?: object) => {
    // Skip a queued request if the learner left its attempt while it was waiting.
    if (activeId.current !== forId) return;
    try {
      const response = await fetch(url, body
        ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) }
        : { cache: "no-store", signal: AbortSignal.timeout(15000) });
      if (!response.headers.get("content-type")?.includes("application/json")) {
        throw new ApiError(copy.apiNotJson.replace("{status}", String(response.status)));
      }
      const data = await response.json() as Exam & { detail?: unknown };
      if (response.status === 404 && forId && activeId.current === forId) {
        // The saved attempt no longer exists, so do not ask for it again on every visit.
        try {
          sessionStorage.removeItem(EXAM_KEY);
        } catch {
          // Session storage is optional.
        }
      }
      if (!response.ok) {
        throw new ApiError(typeof data.detail === "string" ? data.detail : copy.questionLoadError);
      }
      // The learner may have left this attempt while the request was on its way.
      if (activeId.current !== forId) return;
      const time = Date.now();
      activeId.current = data.id;
      setExam(data);
      setSyncedAt(time);
      setClock(time);
      setError("");
      try {
        sessionStorage.setItem(EXAM_KEY, data.id);
      } catch {
        // Session storage is optional; the exam remains active on the server.
      }
    } catch (failure) {
      if (activeId.current === forId) {
        setError(errorText(failure, copy));
      }
    } finally {
      setRestoring(false);
    }
  }, [copy]);

  // Requests run one after another, so a click during a clock sync waits instead of getting lost.
  const request = useCallback((url: string, body?: object) => {
    waiting.current += 1;
    // Remember the attempt now, not when the queue gets here: otherwise a click made just before
    // leaving would run after the reset and bring the abandoned exam back.
    const forId = activeId.current;
    const run = queue.current.then(() => send(forId, url, body)).finally(() => {
      waiting.current -= 1;
    });
    queue.current = run;
    return run;
  }, [send]);

  useEffect(() => {
    const timer = setTimeout(() => {
      let id: string | null = null;
      try {
        id = readStored(sessionStorage, EXAM_KEY);
      } catch {
        // Session storage is optional.
      }
      if (id) {
        activeId.current = id;
        void request(`/api/exams/${encodeURIComponent(id)}`);
      } else {
        setRestoring(false);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [request]);

  const examId = exam?.id;
  const examFinished = exam?.finished;
  const position = exam?.position;
  useEffect(() => {
    onRunningChange(!!examId && !examFinished);
  }, [examFinished, examId, onRunningChange]);

  useEffect(() => {
    if (!examId || examFinished || mediaError) return;
    const ticker = setInterval(() => setClock(Date.now()), 200);
    const sync = setInterval(() => {
      if (activeId.current && waiting.current === 0) void request(`/api/exams/${activeId.current}`);
    }, 1000);
    return () => {
      clearInterval(ticker);
      clearInterval(sync);
    };
  }, [examId, examFinished, mediaError, request]);

  useEffect(() => {
    if (!examId) return;
    window.scrollTo({ top: 0, behavior: "instant" });
    heading.current?.focus({ preventScroll: true });
  }, [examId, examFinished, position]);

  function reset() {
    activeId.current = null;
    try {
      sessionStorage.removeItem(EXAM_KEY);
    } catch {
      // Session storage is optional.
    }
    setExam(null);
    setChoice(null);
    setError("");
    setMediaError(false);
    setRestoring(false);
    setLeaving(false);
  }

  // Buttons that move the exam forward lock until the server confirms the move.
  async function submit(url: string, body: object) {
    setBusy(true);
    await request(url, body);
    setBusy(false);
  }

  /** The server closes the attempt and returns its answers; with no answers there is nothing to show. */
  function endExam(nothingAnswered: boolean) {
    if (!exam || nothingAnswered) {
      reset();
      return;
    }
    setLeaving(false);
    void submit(`/api/exams/${exam.id}/finish`, { position: exam.position });
  }

  const alert = error && (
    <div role="alert" className="mb-5 rounded-xl bg-white p-4 text-stop">
      {error}{" "}
      <button type="button" onClick={reset} className="min-h-11 font-semibold underline underline-offset-4">{copy.retryStart}</button>
    </div>
  );

  if (restoring) {
    return <p role="status" className="mx-auto w-full max-w-[88rem] px-5 py-10 sm:px-8">{copy.restoring}</p>;
  }

  if (exam && !exam.finished && exam.question && running) {
    const question = exam.question;
    const now = exam.server_now + (clock - syncedAt) / 1000;
    const videoAt = exam.video_at ?? 0;
    const answerAt = exam.answer_at ?? 0;
    const questionDeadline = exam.question_deadline ?? 0;
    const phase = now < videoAt ? "read" : now < answerAt ? "video" : "answer";
    const phaseEnd = phase === "read" ? videoAt : phase === "video" ? answerAt : questionDeadline;
    const phaseLength = phase === "read" ? 20 : phase === "video" ? answerAt - videoAt : question.basic ? 15 : 50;
    const left = Math.max(0, Math.ceil(phaseEnd - now));
    const phaseLabel = phase === "read" ? copy.reading : phase === "video" ? copy.watchingVideo
      : question.basic ? copy.answerTime : copy.readAnswerTime;
    const canAnswer = !busy && !mediaError && phase === "answer" && now < questionDeadline && now < exam.deadline;
    const selected = choice?.position === exam.position ? choice.answer : exam.selected ?? null;
    const url = `/api/exams/${exam.id}`;
    const sections = [
      { name: copy.basicPart, done: Math.min(exam.position + 1, BASIC_COUNT), total: BASIC_COUNT, active: question.basic },
      { name: copy.specialistPart, done: Math.max(0, exam.position + 1 - BASIC_COUNT), total: SPECIALIST_COUNT, active: !question.basic },
    ];

    return (
      <section aria-label={copy.examSection} className="flex min-h-dvh flex-col bg-[#dfe4e8] lg:h-dvh lg:min-h-[640px]">
        <dl className="flex flex-wrap items-center gap-x-6 gap-y-1 bg-ink px-4 py-2.5 text-white sm:px-6 lg:gap-x-10">
          <div className="flex items-baseline gap-2">
            <dt className="text-sm text-white/75 sm:text-base">{copy.pointValue}</dt>
            <dd className="text-lg font-bold tabular-nums">{question.points}</dd>
          </div>
          <div className="flex items-baseline gap-2">
            <dt className="text-sm text-white/75 sm:text-base">{copy.category}</dt>
            <dd className="text-lg font-bold">{exam.category}</dd>
          </div>
          <div className="ml-auto flex items-baseline gap-2">
            <dt className="text-sm text-white/75 sm:text-base">{copy.timeLeft}</dt>
            <dd role="timer" className="min-w-[3.2rem] text-right text-lg font-bold tabular-nums">{formatTime(exam.deadline - now)}</dd>
          </div>
        </dl>

        <div className="mx-auto grid w-full max-w-[100rem] flex-1 content-start gap-x-6 lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[minmax(0,1fr)] lg:p-6">
          <ol aria-label={copy.examParts} className="grid grid-cols-2 lg:hidden">
            {sections.map((section) => (
              <li
                key={section.name}
                aria-current={section.active ? "step" : undefined}
                className={`border-b-4 px-4 py-2 leading-tight ${section.active ? "border-sign bg-white" : "border-transparent text-ink/70"}`}
              >
                <span className="block text-sm">{section.name}</span>
                <span className="font-bold tabular-nums">{section.done} {copy.of} {section.total}</span>
              </li>
            ))}
          </ol>

          <div className="flex min-h-0 min-w-0 flex-col">
            {alert}
            <div className="relative min-h-0 bg-black lg:flex-1 lg:basis-0">
              <QuestionMedia
                key={`${exam.id}-${exam.position}`}
                media={question.media}
                phase={phase}
                language={language}
                videoOffset={Math.max(0, now - videoAt)}
                onError={() => setMediaError(true)}
              />
            </div>
            {mediaError && (
              <div role="alert" className="bg-white p-4 text-stop">
                {copy.mediaError}{" "}
                <button type="button" onClick={reset} className="min-h-11 font-semibold underline underline-offset-4">{copy.retryStart}</button>
              </div>
            )}
            <div className="bg-white px-4 py-4 sm:px-6">
              <h1
                ref={heading}
                tabIndex={-1}
                lang={question.language}
                className={`text-xl leading-snug font-semibold outline-none sm:text-2xl ${question.basic ? "lg:min-h-[2lh]" : ""}`}
              >{question.text}</h1>
              <div
                role="group"
                aria-label={copy.answerOptions}
                className={`mt-4 grid gap-2.5 ${question.basic ? "grid-cols-2 sm:mx-auto sm:max-w-xl" : ""}`}
              >
                {question.options.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    lang={question.language}
                    aria-pressed={selected === option.id}
                    disabled={!canAnswer}
                    onClick={() => {
                      setChoice({ position: exam.position, answer: option.id });
                      void request(`${url}/select`, { position: exam.position, answer: option.id });
                    }}
                    className={`rounded-lg border-2 disabled:cursor-not-allowed ${
                      question.basic ? "min-h-16 px-4 text-2xl font-bold uppercase" : "flex min-h-14 items-center gap-4 px-4 py-2 text-left leading-snug"
                    } ${selected === option.id
                      ? "border-ink bg-sign"
                      : `border-ink/45 bg-white ${phase === "answer" ? "hover:border-ink hover:bg-paper" : "text-ink/45"}`}`}
                  >
                    {!question.basic && <strong className="text-xl">{option.id}</strong>}
                    <span>{option.text}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <aside className="sticky bottom-0 z-10 flex flex-col gap-3 bg-[#dfe4e8] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:static lg:gap-4 lg:p-0">
            <ol aria-label={copy.examParts} className="hidden gap-2 lg:grid">
              {sections.map((section) => (
                <li
                  key={section.name}
                  aria-current={section.active ? "step" : undefined}
                  className={`rounded-lg border-l-8 px-4 py-3 ${section.active ? "border-sign bg-white" : "border-transparent bg-white/45 text-ink/70"}`}
                >
                  <span className="block">{section.name}</span>
                  <span className="text-2xl font-bold tabular-nums">{section.done} {copy.of} {section.total}</span>
                </li>
              ))}
            </ol>
            <div className="lg:rounded-lg lg:bg-white lg:p-4">
              <div className="flex items-baseline justify-between gap-3">
                <span role="status" className="leading-tight">{phaseLabel}</span>
                <span role="timer" className="text-2xl font-bold whitespace-nowrap tabular-nums lg:text-4xl">{left} {copy.seconds}</span>
              </div>
              <div aria-hidden="true" className="mt-2 h-2.5 overflow-hidden rounded-sm bg-ink/20">
                <div className="h-full bg-ink" style={{ width: `${Math.min(100, Math.max(0, ((phaseEnd - now) / phaseLength) * 100))}%` }} />
              </div>
            </div>
            {phase === "read" ? (
              <button type="button" className="action w-full lg:min-h-20! lg:text-2xl!" disabled={busy || mediaError} onClick={() => void submit(`${url}/ready`, { position: exam.position, answer: null })}>
                {copy.startMaterial}
              </button>
            ) : (
              <button type="button" className="primary w-full lg:min-h-20! lg:text-xl!" disabled={!canAnswer} onClick={() => void submit(`${url}/next`, { position: exam.position, answer: selected })}>
                {exam.position === BASIC_COUNT + SPECIALIST_COUNT - 1 ? copy.finishExam : copy.nextQuestion}
              </button>
            )}
            <div className="text-sm lg:mt-auto lg:text-base">
              {leaving ? (
                <div className="flex flex-wrap items-center gap-x-5">
                  <span className="w-full">{copy.leaveQuestion}</span>
                  <button type="button" className="min-h-11 font-bold text-stop underline underline-offset-4" onClick={() => endExam(exam.position === 0 && selected === null)}>{copy.leaveConfirm}</button>
                  <button type="button" className="min-h-11 font-semibold underline underline-offset-4" onClick={() => setLeaving(false)}>{copy.leaveCancel}</button>
                </div>
              ) : (
                <button type="button" className="min-h-11 font-semibold underline underline-offset-4" disabled={busy} onClick={() => setLeaving(true)}>{copy.leaveExam}</button>
              )}
            </div>
          </aside>
        </div>
      </section>
    );
  }

  if (exam?.finished) {
    const review = exam.review ?? [];
    const parts = [
      { name: copy.basicPart, items: review.filter((item) => item.basic), first: 1 },
      { name: copy.specialistPart, items: review.filter((item) => !item.basic), first: BASIC_COUNT + 1 },
    ].map((part) => ({
      ...part,
      score: part.items.reduce((sum, item) => sum + item.awarded, 0),
      maximum: part.items.reduce((sum, item) => sum + item.points, 0),
    })).filter((part) => part.items.length > 0);
    const summary = exam.ended_early ? [
      { name: copy.answeredQuestions, value: `${review.filter((item) => item.answer !== null).length} / ${BASIC_COUNT + SPECIALIST_COUNT}` },
      { name: copy.correctTitle, value: String(review.filter((item) => item.awarded > 0).length) },
    ] : parts.map((part) => ({ name: part.name, value: `${part.score} / ${part.maximum}` }));
    return (
      <section aria-label={copy.examSection} className="mx-auto w-full max-w-[88rem] px-5 pt-8 pb-16 sm:px-8 lg:pt-12">
        {alert}
        <div className="grid gap-8 lg:grid-cols-2 lg:items-end lg:gap-16">
          <div>
            <h1 ref={heading} tabIndex={-1} className={`text-4xl leading-none font-extrabold outline-none sm:text-6xl ${exam.passed ? "text-go" : "text-stop"}`}>
              {exam.passed ? copy.passed : exam.ended_early ? copy.examEnded : copy.failed}
            </h1>
            <p className="mt-5 text-2xl"><strong className="text-6xl font-extrabold tabular-nums sm:text-7xl">{exam.score}</strong> / 74</p>
            <p className="mt-2 text-ink/75">{copy.passingScore} {exam.category}.</p>
          </div>
          <dl className="divide-y divide-ink/20 border-y border-ink/20">
            {summary.map((row) => (
              <div key={row.name} className="flex items-baseline justify-between gap-4 py-4 text-xl">
                <dt>{row.name}</dt>
                <dd className="font-bold tabular-nums">{row.value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <button type="button" className="action mt-8" onClick={reset}>{copy.newAttempt}</button>

        <h2 className="mt-14 text-3xl font-bold sm:text-4xl">{copy.answerReview}</h2>
        {exam.ended_early && <p className="mt-2 text-lg text-ink/75">{copy.reviewEarly}</p>}
        {parts.map((part) => (
          <div key={part.name} className="mt-8">
            <h3 className="text-2xl font-bold">{part.name}</h3>
            <div className="mt-3 divide-y divide-line overflow-hidden rounded-xl bg-white">
              {part.items.map((item, index) => (
                <details key={item.id} className="px-4 sm:px-6" onToggle={loadFilm}>
                  <summary className="flex min-h-14 items-baseline gap-4 py-4 leading-snug">
                    <span className="w-7 shrink-0 tabular-nums">{part.first + index}.</span>
                    <span lang={item.language} className="flex-1">{item.text}</span>
                    <span className={`shrink-0 font-bold tabular-nums ${item.awarded ? "text-go" : "text-stop"}`}>
                      <span className="sr-only">{item.awarded ? copy.reviewCorrect : copy.reviewWrong}: </span>{item.awarded}/{item.points}
                    </span>
                  </summary>
                  <div className="max-w-3xl pb-6 sm:pl-11">
                    <QuestionMedia media={item.media} language={language} onError={() => setError(copy.mediaError)} />
                    <p className={`mt-4 ${item.awarded ? "" : "text-stop"}`}>{copy.yourAnswer} <span lang={item.language}>{item.options.find((option) => option.id === item.answer)?.text ?? copy.noAnswer}</span></p>
                    <p className="mt-1 font-semibold text-go">{copy.correctAnswer} <span lang={item.language}>{item.options.find((option) => option.id === item.correct_answer)?.text}</span></p>
                    {item.answer !== null && item.answer !== item.correct_answer && (
                      <QuestionExplanation explanation={item.explanation} language={item.language} />
                    )}
                  </div>
                </details>
              ))}
            </div>
          </div>
        ))}
      </section>
    );
  }

  const examCategory = language === "uk" ? "B" : category;
  const parts = [
    { name: copy.basicPart, count: BASIC_COUNT, answers: copy.basicAnswers, material: copy.basicMaterial, time: copy.basicTime, points: "10 × 3, 6 × 2, 4 × 1" },
    { name: copy.specialistPart, count: SPECIALIST_COUNT, answers: "A / B / C", material: copy.specialistMaterial, time: copy.specialistTime, points: "6 × 3, 4 × 2, 2 × 1" },
  ];
  return (
    <section aria-label={copy.examSection} className="mx-auto w-full max-w-[88rem] px-5 pt-6 pb-12 sm:px-8 lg:pt-10">
      {alert}
      <h1 className="text-4xl leading-none font-extrabold sm:text-6xl">{copy.trialExam}</h1>
      <p className="mt-3 max-w-[60ch] text-lg text-ink/75">{copy.examSummary}</p>

      <div className="mt-7 flex flex-col gap-4 sm:flex-row sm:items-end">
        {language === "uk" ? (
          <p><span className="block font-semibold">{copy.category}</span><span className="flex min-h-[52px] items-center text-xl font-bold">{categoryLabels.B.uk}</span></p>
        ) : (
          <label className="block font-semibold">
            {copy.category}
            <select
              className="mt-1.5 block min-h-[52px] w-full min-w-56 rounded-[10px] border-2 border-ink bg-white px-3 font-bold sm:w-auto"
              value={category}
              disabled={busy}
              onChange={(event) => setCategory(event.target.value as Category)}
            >
              {categories.map((key) => <option value={key} key={key}>{categoryLabels[key][language]}</option>)}
            </select>
          </label>
        )}
        <button type="button" className="action sm:ml-4" disabled={busy} onClick={() => void submit("/api/exams", { category: examCategory, language })}>
          {busy ? copy.preparing : copy.startExam}
        </button>
      </div>

      <ol className="mt-9 grid overflow-hidden rounded-2xl bg-white md:grid-cols-[20fr_12fr] md:divide-x md:divide-line max-md:divide-y max-md:divide-line">
        {parts.map((part) => (
          <li key={part.name} className="p-5 sm:p-8">
            <h2 className="text-2xl font-bold sm:text-3xl">{part.name}</h2>
            <p className="mt-1 text-lg">{copy.partQuestions.replace("{n}", String(part.count))}</p>
            <dl className="mt-5 grid gap-4">
              {[[copy.partAnswers, part.answers], [copy.partMaterial, part.material], [copy.partTime, part.time], [copy.partPoints, part.points]].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-sm text-ink/75">{label}</dt>
                  <dd className="text-lg leading-snug font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ol>
      <div className="mt-6 grid max-w-[75ch] gap-2">
        <p>{copy.noReturnDetails}</p>
        <p>{copy.resultsDetails}</p>
        <p className="text-ink/75">
          {copy.educationalSimulation}{" "}
          <a href="https://www.word.poznan.pl/egzaminy/teoretyczny/" target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-4">{copy.wordRules}</a>
        </p>
      </div>
    </section>
  );
}
