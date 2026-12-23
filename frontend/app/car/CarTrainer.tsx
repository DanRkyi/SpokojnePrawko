"use client";

import { useEffect, useRef, useState } from "react";
import { getCopy, type Language } from "../i18n";
import { EnginePhoto } from "./EnginePhoto";
import { Film } from "./Film";
import { drawIcon, iconColour, type IconId } from "./icons";
import { carItems, demoSteps, itemViews, type CarItemId, type CarView } from "./items";
import type { CarScene, Pin } from "./scene";

const REGULATION_URL = "https://eli.gov.pl/api/acts/DU/2023/2659/text.html";
const views: { id: CarView; label: "carViewEngine" | "carViewFront" | "carViewRear" | "carViewCabin" }[] = [
  { id: "engine", label: "carViewEngine" },
  { id: "front", label: "carViewFront" },
  { id: "rear", label: "carViewRear" },
  { id: "cabin", label: "carViewCabin" },
];
const telltales: Partial<Record<CarItemId, IconId[]>> = {
  horn: ["horn"],
  position: ["position"],
  low: ["low"],
  high: ["high"],
  indicators: ["left", "right"],
  hazard: ["hazard"],
  fog: ["fogRear", "fogFront"],
};
const itemById = Object.fromEntries(carItems.map((item) => [item.id, item])) as Record<CarItemId, (typeof carItems)[number]>;
const groupA = carItems.filter((item) => item.group === "a");
const groupB = carItems.filter((item) => item.group === "b");
const draw = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

function Telltale({ icon }: { icon: IconId }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, 112, 112);
    drawIcon(ctx, icon, 56, 56, 86, iconColour[icon]);
  }, [icon]);
  return <canvas ref={canvas} width={112} height={112} aria-hidden="true" className="size-14 rounded-lg bg-ink" />;
}

/** Finds a free place for each name around its dot; a name with no room is hidden. */
function placeLabels(list: Pin[], pins: Map<CarItemId, HTMLButtonElement>, spots: Map<CarItemId, number>, width: number) {
  type Area = [number, number, number, number];
  const shown = list.filter(({ visible }) => visible);
  const taken: Area[] = shown.map(({ x, y }) => [x - 10, y - 10, x + 10, y + 10]);
  for (const { id, x, y } of shown) {
    const label = pins.get(id)?.querySelector<HTMLElement>("[data-label]");
    if (!label) continue;
    const w = label.offsetWidth;
    const h = label.offsetHeight;
    const places = [
      [-w / 2, -h - 15], [16, -h / 2], [-w - 16, -h / 2], [-w / 2, 15],
      [14, -h - 12], [-w - 14, -h - 12], [14, 12], [-w - 14, 12],
      [-w / 2, -h * 2 - 20], [-w / 2, h + 20],
    ];
    const free = ([dx, dy]: number[]) => {
      const area: Area = [x + dx, y + dy, x + dx + w, y + dy + h];
      return area[0] >= 4 && area[2] <= width - 4 && area[1] >= 68
        && taken.every((other) => area[2] < other[0] || area[0] > other[2] || area[3] < other[1] || area[1] > other[3]);
    };
    // Keep the previous place while it still fits, so names do not jump as the car turns.
    const before = spots.get(id);
    const index = before !== undefined && places[before] && free(places[before]) ? before : places.findIndex(free);
    label.style.visibility = index < 0 ? "hidden" : "inherit";
    if (index < 0) {
      spots.delete(id);
      continue;
    }
    spots.set(id, index);
    const [dx, dy] = places[index];
    label.style.transform = `translate(${Math.round(20 + dx)}px, ${Math.round(20 + dy)}px)`;
    taken.push([x + dx, y + dy, x + dx + w, y + dy + h]);
  }
}

type Quiz = { tasks: CarItemId[]; step: number; wrong: CarItemId | null; solved: boolean };

export default function CarTrainer({ language }: { language: Language }) {
  const copy = getCopy(language);
  const polish = getCopy("pl");
  const [view, setView] = useState<CarView>("front");
  const [item, setItem] = useState<CarItemId | null>(null);
  const [bonnetOpen, setBonnetOpen] = useState(false);
  const [photo, setPhoto] = useState(false);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const stage = useRef<HTMLDivElement>(null);
  const scene = useRef<CarScene | null>(null);
  const pins = useRef(new Map<CarItemId, HTMLButtonElement>());
  const spots = useRef(new Map<CarItemId, number>());
  const panel = useRef<HTMLDivElement>(null);
  const handlers = useRef<{ pick: (items: CarItemId[]) => void; bonnet: () => void }>({ pick: () => {}, bonnet: () => {} });

  const task = quiz && quiz.step < quiz.tasks.length ? quiz.tasks[quiz.step] : null;
  const searching = !!task && !quiz?.solved;

  const steps = view === "cabin" && item ? demoSteps[item] : undefined;
  const demoStep = steps ? step : null;
  const photoShown = photo && view === "engine";

  function play() {
    setStep(0);
    setPlaying(true);
  }

  function show(id: CarItemId, wanted?: CarView) {
    const next = wanted ?? (itemViews[id].includes(view) ? view : itemViews[id][0]);
    play();
    setItem(id);
    setView(next);
    setBonnetOpen(next === "engine");
  }

  function openView(next: CarView) {
    play();
    setView(next);
    setBonnetOpen(next === "engine");
    if (!item || !itemViews[item].includes(next)) setItem(null);
  }

  function pick(items: CarItemId[]) {
    if (!searching) {
      if (!task) show(item && items.includes(item) ? item : items[0]);
      return;
    }
    if (items.includes(task)) {
      setQuiz((current) => current && { ...current, wrong: null, solved: true });
      show(task);
    } else {
      setQuiz((current) => current && { ...current, wrong: items[0] });
    }
  }

  function startQuiz() {
    setQuiz({ tasks: [draw(groupA).id, draw(groupB).id], step: 0, wrong: null, solved: false });
    setItem(null);
    setView("front");
    setBonnetOpen(false);
  }

  function nextTask() {
    setQuiz((current) => current && { ...current, step: current.step + 1, wrong: null, solved: false });
    setItem(null);
  }

  useEffect(() => {
    handlers.current = { pick, bonnet: () => setBonnetOpen((open) => !open) };
  });

  useEffect(() => {
    let active = true;
    import("./scene").then(({ createCarScene }) => {
      if (!active || !stage.current) return;
      scene.current = createCarScene(stage.current, {
        onPick: (items) => handlers.current.pick(items),
        insets: () => stage.current?.parentElement?.querySelectorAll<HTMLElement>("[data-inset]") ?? [],
        onBonnet: () => handlers.current.bonnet(),
        onPins: (list) => {
          const shown = new Set<CarItemId>();
          placeLabels(list, pins.current, spots.current, stage.current?.clientWidth ?? 0);
          for (const { id, x, y, visible } of list) {
            const element = pins.current.get(id);
            if (!element) continue;
            element.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
            element.style.visibility = visible ? "visible" : "hidden";
            shown.add(id);
          }
          for (const [id, element] of pins.current) if (!shown.has(id)) element.style.visibility = "hidden";
        },
      });
      setStatus("ready");
    }).catch(() => {
      if (active) setStatus("failed");
    });
    return () => {
      active = false;
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.update({ view, item, bonnetOpen, step: demoStep });
  }, [bonnetOpen, demoStep, item, status, view]);

  const lastStep = (steps?.length ?? 0) - 1;
  const running = playing && step < lastStep;
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => setStep((current) => current + 1), 4000);
    return () => clearTimeout(timer);
  }, [running, step, item]);

  // New content starts at its top, and keyboard users stay in the panel when their button is gone.
  const content = `${item}|${quiz?.step}|${quiz?.solved}`;
  const shownContent = useRef(content);
  useEffect(() => {
    const element = panel.current;
    if (!element || shownContent.current === content) return;
    shownContent.current = content;
    element.scrollTop = 0;
    const edge = stage.current?.getBoundingClientRect().bottom ?? 0;
    if (window.innerWidth < 1024 && element.getBoundingClientRect().top < edge - 4) element.scrollIntoView();
    if (document.activeElement === document.body) element.focus({ preventScroll: true });
  }, [content]);

  function honk() {
    const audio = new AudioContext();
    const volume = audio.createGain();
    volume.gain.setValueAtTime(0.0001, audio.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.12, audio.currentTime + 0.02);
    volume.gain.setValueAtTime(0.12, audio.currentTime + 0.4);
    volume.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.48);
    volume.connect(audio.destination);
    for (const pitch of [415, 520]) {
      const tone = audio.createOscillator();
      tone.type = "sawtooth";
      tone.frequency.value = pitch;
      tone.connect(volume);
      tone.start();
      tone.stop(audio.currentTime + 0.5);
      tone.onended = () => void audio.close().catch(() => {});
    }
  }

  const selected = item && itemById[item];
  const taskItem = task && itemById[task];
  const finished = !!quiz && !task;
  const pinItems = carItems.filter(({ id }) => itemViews[id].includes(view));

  const details = selected && (
    <div className="mt-4">
      <h2 lang="pl" className="text-3xl leading-tight font-extrabold">{polish[selected.name]}</h2>
      {language !== "pl" && <p className="mt-1 text-lg text-ink/75">{copy[selected.name]}</p>}
      {telltales[selected.id] && (
        <div className="mt-4 flex items-center gap-2">
          {telltales[selected.id]?.map((icon) => <Telltale key={icon} icon={icon} />)}
          <span className="ml-1 text-sm text-ink/75">{copy.carSymbol}</span>
        </div>
      )}
      {steps ? (
        <div className="mt-5">
          <h3 className="font-bold">{copy.carSteps}</h3>
          <ol className="mt-2 grid gap-1">
            {steps.map(({ text }, index) => (
              <li key={index}>
                <button
                  type="button"
                  aria-current={index === step ? "step" : undefined}
                  onClick={() => { setStep(index); setPlaying(false); }}
                  className={`flex min-h-11 w-full gap-3 rounded-lg px-3 py-2.5 text-left leading-snug ${index === step ? "bg-sign font-semibold" : "hover:bg-ink/5"}`}
                >
                  <span className="tabular-nums">{index + 1}.</span>
                  <span>{copy[text]}</span>
                </button>
              </li>
            ))}
          </ol>
          {steps.length > 1 && (
            <button
              type="button"
              className="primary mt-3"
              onClick={() => (running ? setPlaying(false) : step < lastStep ? setPlaying(true) : play())}
            >{running ? copy.carPause : step < lastStep ? copy.carPlay : copy.carReplay}</button>
          )}
        </div>
      ) : demoSteps[selected.id] && (
        <button type="button" className="primary mt-4" onClick={() => show(selected.id, "cabin")}>{copy.carShowHow}</button>
      )}
      <dl className="mt-4 grid gap-3">
        <div><dt className="text-sm text-ink/75">{copy.carWhere}</dt><dd className="leading-snug">{copy[selected.where]}</dd></div>
        <div><dt className="text-sm text-ink/75">{copy.carHow}</dt><dd className="leading-snug">{copy[selected.how]}</dd></div>
      </dl>
      {itemViews[selected.id].length > 1 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {views.filter(({ id }) => itemViews[selected.id].includes(id)).map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => show(selected.id, id)}
              className={`min-h-11 rounded-lg border-2 border-ink px-3 font-semibold ${view === id ? "bg-ink text-white" : "hover:bg-ink/10"}`}
            >{copy[label]}</button>
          ))}
        </div>
      )}
      {selected.id === "horn" && <button type="button" className="primary mt-4" onClick={honk}>{copy.carHonk}</button>}
      <Film key={selected.id} language={language} item={selected.id} />
    </div>
  );

  return (
    <section aria-label={copy.carTitle} className="lg:grid lg:h-[calc(100dvh-68px)] lg:min-h-[600px] lg:grid-cols-[minmax(0,1fr)_25rem]">
      <div className="sticky top-0 z-10 h-[52dvh] min-h-72 overflow-hidden bg-[#dfe4e8] lg:relative lg:h-auto">
        <div ref={stage} className="absolute inset-0" onPointerDown={() => setPlaying(false)} />
        {status !== "ready" && (
          <p role="status" className="absolute inset-0 grid place-items-center px-6 text-center text-lg">
            {status === "loading" ? copy.carLoading : copy.carFailed}
          </p>
        )}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {!photoShown && pinItems.map(({ id, name }) => {
            // The hazard lights are the indicator lamps, so outside the car they share one dot.
            const same = id === "indicators" && view !== "cabin";
            const chosen = item === id || (same && item === "hazard");
            const label = same && item === "hazard" ? "carHazard" : name;
            const labelled = !searching && (chosen || !item);
            return (
              <button
                key={id}
                ref={(element) => {
                  if (element) pins.current.set(id, element);
                  else pins.current.delete(id);
                }}
                type="button"
                // The name is always Polish, also in the Ukrainian interface.
                lang={searching ? undefined : "pl"}
                style={{ visibility: "hidden" }}
                aria-label={searching ? copy.carPoint : polish[label]}
                onClick={() => {
                  // Position lights and low beam sit on the same ring of the stalk.
                  if (searching && view === "cabin" && (id === "position" || id === "low")) pick([id, id === "low" ? "position" : "low"]);
                  else pick(same ? ["indicators", "hazard"] : [id]);
                }}
                className={`pointer-events-auto absolute top-0 left-0 -mt-5 -ml-5 grid size-10 place-items-center ${chosen ? "z-10" : ""}`}
              >
                <span className={`block rounded-full border-[3px] border-white shadow-[0_0_0_2px_#1c2125] ${chosen && !searching ? "size-5 bg-sign" : "size-4 bg-ink"}`} />
                {labelled && (
                  <span data-label lang="pl" className="absolute top-0 left-0 w-max max-w-40 rounded-md sm:max-w-none bg-ink px-2 py-1 text-left text-xs leading-tight font-bold text-white sm:text-sm">{polish[label]}</span>
                )}
              </button>
            );
          })}
        </div>
        {photoShown && <EnginePhoto language={language} item={searching ? null : item} searching={searching} onPick={(id) => pick([id])} />}
        {steps && item && item !== "horn" && (
          <div className="pointer-events-none absolute top-16 right-3 flex gap-2 sm:top-20 sm:right-5">
            {views.filter(({ id }) => (id === "front" || id === "rear") && itemViews[item].includes(id)).map(({ id, label }) => (
              <div key={id} data-inset={id} className="relative h-20 w-28 rounded-sm outline-3 outline-white sm:h-32 sm:w-48">
                <span className="absolute bottom-0 left-0 bg-ink px-1.5 py-0.5 text-xs font-bold text-white sm:text-sm">{copy[label]}</span>
              </div>
            ))}
          </div>
        )}
        <div className="absolute inset-x-3 top-3 flex flex-wrap gap-1.5 sm:inset-x-5 sm:top-5" role="group" aria-label={copy.carViews}>
          {views.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => openView(id)}
              className={`min-h-11 rounded-lg px-2.5 text-sm font-bold sm:px-4 sm:text-base ${view === id ? "bg-sign text-ink" : "bg-ink text-white hover:bg-asphalt"}`}
            >{copy[label]}</button>
          ))}
        </div>
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-end justify-between gap-3 sm:inset-x-5 sm:bottom-5">
          {view !== "cabin" ? (
            <div className="pointer-events-auto flex flex-wrap gap-1.5">
              {view === "engine" && (
                <button type="button" className="min-h-11 rounded-lg bg-white px-4 font-bold text-ink outline-2 outline-ink hover:bg-paper" onClick={() => setPhoto(!photo)}>
                  {photoShown ? copy.carModel : copy.carPhoto}
                </button>
              )}
              {!photoShown && (
                <button type="button" className="min-h-11 rounded-lg bg-ink px-4 font-bold text-white hover:bg-asphalt" onClick={() => setBonnetOpen(!bonnetOpen)}>
                  {bonnetOpen ? copy.carBonnetClose : copy.carBonnetOpen}
                </button>
              )}
            </div>
          ) : <span className={steps ? "max-lg:hidden" : ""} />}
          {steps?.[step] && (
            <p className="w-full rounded-lg bg-ink px-3 py-2 leading-snug font-semibold text-white lg:hidden">{step + 1}. {copy[steps[step].text]}</p>
          )}
          {!photoShown && <p className={`rounded-md bg-ink px-2 py-1 text-sm text-white ${steps ? "max-lg:hidden" : "max-sm:hidden"}`}>{copy.carDrag}</p>}
        </div>
      </div>

      <div ref={panel} tabIndex={-1} className="scroll-mt-[52dvh] bg-paper px-5 py-6 outline-none lg:scroll-mt-0 lg:overflow-y-auto lg:px-6">
        {quiz ? (
          <div aria-live="polite">
            <h1 className="text-lg font-bold">
              {finished ? copy.carDone : copy.carTask.replace("{n}", String(quiz.step + 1))}
            </h1>
            {taskItem && !quiz.solved && (
              <>
                <p className="mt-3">{copy.carShow}</p>
                <p lang="pl" className="mt-1 text-3xl leading-tight font-extrabold">{polish[taskItem.name]}</p>
                {quiz.wrong && (
                  <p className="mt-4 rounded-lg bg-white p-4 text-stop">
                    {copy.carWrong} <strong lang="pl">{polish[itemById[quiz.wrong].name]}</strong>
                  </p>
                )}
                <p className="mt-4 text-ink/75">{copy.carTaskHint}</p>
                <button type="button" className="mt-3 block min-h-11 font-semibold underline underline-offset-4" onClick={() => pick([taskItem.id])}>{copy.carReveal}</button>
              </>
            )}
            {quiz.solved && (
              <>
                {details}
                <button type="button" className="action mt-6 w-full" onClick={nextTask}>{quiz.step + 1 < quiz.tasks.length ? copy.carNextTask : copy.carFinish}</button>
              </>
            )}
            {finished && <button type="button" className="action mt-4 w-full" onClick={startQuiz}>{copy.carDraw}</button>}
            <button type="button" className="mt-3 block min-h-11 font-semibold underline underline-offset-4" onClick={() => { setQuiz(null); setItem(null); }}>{copy.carBack}</button>
          </div>
        ) : (
          <>
            {selected ? (
              <>
                <h1 className="sr-only">{copy.carTitle}</h1>
                <button type="button" className="min-h-11 font-semibold underline underline-offset-4" onClick={() => setItem(null)}>{copy.carAll}</button>
                {details}
                <p className="mt-6 border-t border-line pt-4 text-sm text-ink/75">{copy.carDiffers}</p>
              </>
            ) : (
              <>
                <h1 className="text-3xl leading-tight font-extrabold">{copy.carTitle}</h1>
                <p className="mt-3">{copy.carLead}</p>
                <button type="button" className="action mt-4 w-full" onClick={startQuiz}>{copy.carDraw}</button>
                <Film language={language} item={null} />
                {[{ title: copy.carGroupA, items: groupA }, { title: copy.carGroupB, items: groupB }].map((group) => (
                  <div key={group.title} className="mt-6">
                    <h2 className="text-lg font-bold">{group.title}</h2>
                    <ul className="mt-1 divide-y divide-line border-y border-line">
                      {group.items.map(({ id, name }) => (
                        <li key={id}>
                          <button type="button" onClick={() => show(id)} className="block min-h-12 w-full py-2.5 text-left leading-tight hover:bg-ink/5">
                            <span lang="pl" className="block font-semibold">{polish[name]}</span>
                            {language !== "pl" && <span className="block text-sm text-ink/75">{copy[name]}</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                <p className="mt-5 text-sm text-ink/75">
                  {copy.carDiffers}{" "}
                  <a href={REGULATION_URL} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-4">{copy.carSource}</a>
                </p>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
