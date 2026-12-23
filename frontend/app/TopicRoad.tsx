import Image from "next/image";
import { getCopy, type Language } from "./i18n";
import { practiceTopics, questionCount, topicCopy, topicImage, type PracticeTopic, type TopicOverview } from "./topics";

export type LaneChoice = PracticeTopic | "all";

function Car() {
  return (
    <svg viewBox="0 0 46 22" className="h-5 w-[42px] fill-sign" aria-hidden="true">
      <path d="M6 1h31c5 0 8 4 8 10s-3 10-8 10H6c-3 0-5-3-5-10S3 1 6 1Z" />
      <path className="fill-asphalt" d="M28 4c4 0 6 3 6 7s-2 7-6 7l-3-2V6l3-2ZM8 5l4 1v10l-4 1c-1-2-1-10 0-12Z" />
    </svg>
  );
}

export default function TopicRoad({
  language,
  overview,
  known,
  isWeak,
  disabled,
  onStart,
}: {
  language: Language;
  overview: TopicOverview | null;
  known: (choice: LaneChoice) => number;
  isWeak: (topic: PracticeTopic) => boolean;
  disabled: boolean;
  onStart: (choice: LaneChoice) => void;
}) {
  const copy = getCopy(language);
  const lanes: LaneChoice[] = ["all", ...practiceTopics.filter(
    (topic) => overview?.topics.find((item) => item.id === topic)?.available !== 0,
  )];

  return (
    <ul className="on-dark mt-7 overflow-hidden rounded-2xl bg-asphalt text-white">
      {lanes.map((choice) => {
        const total = choice === "all"
          ? overview?.available
          : overview?.topics.find((topic) => topic.id === choice)?.available;
        // The catalogue can shrink after an update, so never show more than is available.
        const done = Math.min(known(choice), total ?? 0);
        const share = total ? done / total : 0;
        const name = choice === "all" ? copy.allQuestions : copy[topicCopy[choice].title];
        return (
          <li key={choice} className="lane">
            <button
              type="button"
              disabled={disabled || !total}
              onClick={() => onStart(choice)}
              aria-label={`${copy.laneStart.replace("{topic}", name)}. ${total === undefined ? "" : questionCount(total, language)}. ${copy.laneProgress.replace("{known}", String(done)).replace("{total}", String(total ?? 0))}`}
              className="grid w-full grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-4 px-3 py-3 text-left outline-offset-[-4px] hover:bg-white/10 disabled:cursor-wait sm:grid-cols-[7rem_minmax(12rem,17rem)_minmax(0,1fr)_auto] sm:gap-x-6 sm:px-4"
            >
              <Image
                src={choice === "all" ? "/road/open-road.webp" : topicImage(choice)}
                alt=""
                width={224}
                height={126}
                loading="eager"
                className="row-span-3 aspect-video w-full rounded-md object-cover sm:row-span-1"
              />
              <span>
                <span className="font-display block text-xl font-bold leading-tight sm:text-2xl">{name}</span>
                {choice === "all" && <span className="mt-1.5 inline-block rounded-lg bg-sign px-3 py-1.5 font-bold text-ink">{copy.laneRandom}</span>}
                {choice !== "all" && isWeak(choice) && <span className="block font-semibold text-sign">{copy.laneReview}</span>}
              </span>
              <span aria-hidden="true" className="relative col-start-2 mt-1 block h-5 pr-[42px] sm:col-start-auto sm:mt-0">
                <span className="relative block h-full">
                  <span className="absolute top-1/2 left-0 h-[3px] -translate-y-1/2 rounded bg-sign" style={{ width: `${share * 100}%` }} />
                  <span className="lane-car absolute top-0" style={{ left: `${share * 100}%` }}><Car /></span>
                </span>
              </span>
              <span className="col-start-2 text-white/85 tabular-nums sm:col-start-auto sm:min-w-36 sm:text-right">
                {total === undefined ? "\u00a0" : copy.laneProgress.replace("{known}", String(done)).replace("{total}", total.toLocaleString(language))}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
