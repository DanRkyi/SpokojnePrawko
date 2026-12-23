import type { getCopy, Language } from "./i18n";

type CopyKey = keyof ReturnType<typeof getCopy>;

export const practiceTopics = [
  "railway_crossings",
  "pedestrian_safety",
  "intersections",
  "right_of_way",
  "overtaking",
  "signs_and_signals",
  "speed_and_distance",
  "alcohol_and_fitness",
] as const;

export type PracticeTopic = (typeof practiceTopics)[number];

export const topicCopy = {
  right_of_way: { title: "topicRightOfWay", guide: "theoryRightOfWay" },
  pedestrian_safety: { title: "topicPedestrians", guide: "theoryPedestrians" },
  intersections: { title: "topicIntersections", guide: "theoryIntersections" },
  railway_crossings: { title: "topicRailway", guide: "theoryRailway" },
  signs_and_signals: { title: "topicSigns", guide: "theorySigns" },
  speed_and_distance: { title: "topicSpeed", guide: "theorySpeed" },
  overtaking: { title: "topicOvertaking", guide: "theoryOvertaking" },
  alcohol_and_fitness: { title: "topicAlcohol", guide: "theoryAlcohol" },
} as const satisfies Record<PracticeTopic, { title: CopyKey; guide: CopyKey }>;

export const isPracticeTopic = (value: unknown): value is PracticeTopic =>
  typeof value === "string" && Object.hasOwn(topicCopy, value);

/** Stills taken from the official question footage. */
export const topicImage = (topic: PracticeTopic) => `/road/${topic}.webp`;

export type TopicOverview = {
  available: number;
  explained: number;
  topics: { id: PracticeTopic; available: number }[];
  categories: Record<"B" | "A" | "A1" | "A2", number>;
  catalogue: { filename: string; sha256: string };
};

const questionForms: Record<Language, Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }> = {
  pl: { one: "pytanie", few: "pytania", many: "pytań", other: "pytania" },
  uk: { one: "запитання", few: "запитання", many: "запитань", other: "запитання" },
  en: { one: "question", other: "questions" },
};

export function questionCount(count: number, language: Language) {
  const form = new Intl.PluralRules(language).select(count);
  return `${count.toLocaleString(language)} ${questionForms[language][form] ?? questionForms[language].other}`;
}
