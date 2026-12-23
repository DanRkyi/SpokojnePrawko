import type { getCopy } from "../i18n";

type CopyKey = keyof ReturnType<typeof getCopy>;

/**
 * The checks listed in the examination regulation (Dz.U. 2023 poz. 2659, annex 1, table 3, item 1).
 * The exam computer draws one from group A (1–5) and one from group B (6–13).
 */
export const carItems = [
  { id: "oil", group: "a", name: "carOil", where: "carOilWhere", how: "carOilHow" },
  { id: "coolant", group: "a", name: "carCoolant", where: "carCoolantWhere", how: "carCoolantHow" },
  { id: "brakeFluid", group: "a", name: "carBrakeFluid", where: "carBrakeFluidWhere", how: "carBrakeFluidHow" },
  { id: "washer", group: "a", name: "carWasher", where: "carWasherWhere", how: "carWasherHow" },
  { id: "horn", group: "a", name: "carHorn", where: "carHornWhere", how: "carHornHow" },
  { id: "position", group: "b", name: "carPosition", where: "carPositionWhere", how: "carPositionHow" },
  { id: "low", group: "b", name: "carLow", where: "carLowWhere", how: "carLowHow" },
  { id: "high", group: "b", name: "carHigh", where: "carHighWhere", how: "carHighHow" },
  { id: "stop", group: "b", name: "carStop", where: "carStopWhere", how: "carStopHow" },
  { id: "reverse", group: "b", name: "carReverse", where: "carReverseWhere", how: "carReverseHow" },
  { id: "indicators", group: "b", name: "carIndicators", where: "carIndicatorsWhere", how: "carIndicatorsHow" },
  { id: "hazard", group: "b", name: "carHazard", where: "carHazardWhere", how: "carHazardHow" },
  { id: "fog", group: "b", name: "carFog", where: "carFogWhere", how: "carFogHow" },
] as const satisfies readonly { id: string; group: "a" | "b"; name: CopyKey; where: CopyKey; how: CopyKey }[];

export type CarItemId = (typeof carItems)[number]["id"];
export type CarView = "engine" | "front" | "rear" | "cabin";

export type EngineItemId = Extract<CarItemId, "oil" | "coolant" | "brakeFluid" | "washer">;

export const isEngineItem = (id: CarItemId): id is EngineItemId =>
  id === "oil" || id === "coolant" || id === "brakeFluid" || id === "washer";

/** Where each item can be seen; the first view opens when the item is chosen. */
export const itemViews: Record<CarItemId, CarView[]> = {
  oil: ["engine"],
  coolant: ["engine"],
  brakeFluid: ["engine"],
  washer: ["engine"],
  horn: ["cabin"],
  position: ["front", "rear", "cabin"],
  low: ["front", "cabin"],
  high: ["front", "cabin"],
  stop: ["rear", "cabin"],
  reverse: ["rear", "cabin"],
  indicators: ["front", "rear", "cabin"],
  hazard: ["cabin", "front", "rear"],
  fog: ["rear", "front", "cabin"],
};

/**
 * The learner's reference film by "ABC Prawo Jazdy", in seconds, from the chapters its author set.
 * It is only loaded from YouTube after a click.
 */
export const FILM_ID = "yZHD2PYOyRc";
export const filmChapters: Record<CarItemId, [start: number, end: number]> = {
  oil: [95, 111],
  coolant: [83, 95],
  brakeFluid: [41, 61],
  washer: [61, 83],
  horn: [122, 130],
  position: [130, 160],
  low: [160, 178],
  high: [178, 215],
  indicators: [215, 252],
  hazard: [252, 279],
  fog: [279, 298],
  reverse: [298, 318],
  stop: [318, 334],
};

/** Where every control in the cabin stands. Numbers, so the scene can move smoothly between steps. */
export const restPose = { key: 0, ring: 0, fogRing: 0, push: 0, tilt: 0, hazard: 0, brake: 0, clutch: 0, gear: 0, horn: 0 };
export type Pose = typeof restPose;
export type Closeup = "key" | "stalk" | "above" | "cluster" | "hazard" | "gear" | "pedals" | "horn";
export type Hint = "key" | "ring" | "fogRing" | "push" | "down" | "up" | "hazard" | "gear" | "brake" | "horn";
export type DemoStep = { text: CopyKey; closeup: Closeup; pose?: Partial<Pose>; hint?: Hint };

const ignition: DemoStep = { text: "carStepIgnition", closeup: "key", pose: { key: 1 }, hint: "key" };
const ringToPosition: DemoStep = { text: "carStepPosition", closeup: "stalk", pose: { ring: 1 }, hint: "ring" };
const ringToLow: DemoStep = { text: "carStepLow", closeup: "stalk", pose: { ring: 2 }, hint: "ring" };

/** How each item is switched on from the driver's seat, one movement at a time. */
export const demoSteps: Partial<Record<CarItemId, DemoStep[]>> = {
  horn: [{ text: "carStepHorn", closeup: "horn", pose: { horn: 1 }, hint: "horn" }],
  position: [ignition, ringToPosition, { text: "carStepGreen", closeup: "cluster" }],
  low: [ignition, ringToPosition, ringToLow, { text: "carStepGreen", closeup: "cluster" }],
  high: [
    ignition, ringToPosition, ringToLow,
    { text: "carStepHigh", closeup: "above", pose: { push: 1 }, hint: "push" },
    { text: "carStepBlue", closeup: "cluster" },
  ],
  fog: [
    ignition, ringToPosition, ringToLow,
    { text: "carStepFog", closeup: "stalk", pose: { fogRing: 1 }, hint: "fogRing" },
    { text: "carStepFogLamps", closeup: "cluster" },
  ],
  indicators: [
    ignition,
    { text: "carStepLeft", closeup: "stalk", pose: { tilt: -1 }, hint: "down" },
    { text: "carStepLeftArrow", closeup: "cluster" },
    { text: "carStepRight", closeup: "stalk", pose: { tilt: 1 }, hint: "up" },
    { text: "carStepRightArrow", closeup: "cluster" },
  ],
  hazard: [
    { text: "carStepHazard", closeup: "hazard", pose: { hazard: 1 }, hint: "hazard" },
    { text: "carStepBothArrows", closeup: "cluster" },
  ],
  stop: [{ text: "carStepBrake", closeup: "pedals", pose: { brake: 1 }, hint: "brake" }],
  reverse: [
    ignition,
    { text: "carStepClutch", closeup: "pedals", pose: { clutch: 1 } },
    { text: "carStepReverse", closeup: "gear", pose: { gear: 1 }, hint: "gear" },
  ],
};

/** The controls after the given number of steps. */
export function poseAfter(item: CarItemId, count: number): Pose {
  return Object.assign({ ...restPose }, ...(demoSteps[item] ?? []).slice(0, count).map((step) => step.pose ?? {}));
}
