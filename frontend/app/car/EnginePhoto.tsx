import Image from "next/image";
import { getCopy, type Language } from "../i18n";
import enginePhoto from "../../public/car/engine-bay.jpg";
import { carItems, isEngineItem, type CarItemId, type EngineItemId } from "./items";

const PHOTO_URL = "https://commons.wikimedia.org/wiki/File:Hyundai-1.2Kappa.jpg";
const LICENCE_URL = "https://creativecommons.org/licenses/by/4.0/";
const ZOOM = 2;

/** Positions in the photo, in percent. */
const spots: Record<EngineItemId, { x: number; y: number }> = {
  coolant: { x: 8.6, y: 46.3 },
  washer: { x: 12.5, y: 62.6 },
  oil: { x: 35.5, y: 77 },
  brakeFluid: { x: 69.5, y: 40.8 },
};
const engineItems = carItems.flatMap(({ id, name }) => (isEngineItem(id) ? [{ id, name }] : []));

/** A real engine bay with the same points as the model. Choosing one moves the photo closer to it. */
export function EnginePhoto({ language, item, searching, onPick }: {
  language: Language;
  item: CarItemId | null;
  /** During a task the points have no names. */
  searching: boolean;
  onPick: (id: EngineItemId) => void;
}) {
  const copy = getCopy(language);
  const polish = getCopy("pl");
  const spot = item && isEngineItem(item) ? spots[item] : null;
  const zoom = spot ? ZOOM : 1;
  // Keep the photo's edges at or beyond the frame.
  const limit = 50 - 50 / zoom;
  const shift = (at: number) => Math.max(-limit, Math.min(limit, 50 - at));

  return (
    <div className="@container-size absolute inset-0 grid place-items-center overflow-hidden bg-ink">
      <div
        className="relative transition-transform duration-500 motion-reduce:transition-none"
        style={{
          width: `min(100cqw, 100cqh * ${enginePhoto.width / enginePhoto.height})`,
          transform: spot ? `scale(${zoom}) translate(${shift(spot.x)}%, ${shift(spot.y)}%)` : undefined,
        }}
      >
        <Image src={enginePhoto} alt={copy.carPhotoAlt} sizes="(min-width: 1024px) 130vw, 200vw" className="h-auto w-full" />
        {engineItems.map(({ id, name }) => {
          const chosen = item === id;
          return (
            <button
              key={id}
              type="button"
              lang={searching ? undefined : "pl"}
              aria-label={searching ? copy.carPoint : polish[name]}
              onClick={() => onPick(id)}
              className={`absolute -mt-5 -ml-5 grid size-10 place-items-center ${chosen ? "z-10" : ""}`}
              style={{ left: `${spots[id].x}%`, top: `${spots[id].y}%`, transform: `scale(${1 / zoom})` }}
            >
              <span className={`block rounded-full border-[3px] border-white shadow-[0_0_0_2px_#1c2125] ${chosen && !searching ? "size-5 bg-sign" : "size-4 bg-ink"}`} />
              {!searching && (chosen || !item) && (
                <span lang="pl" className={`absolute w-max rounded-md bg-ink px-2 py-1 text-xs leading-tight font-bold text-white sm:text-sm ${id === "brakeFluid" ? "bottom-full left-1/2 -translate-x-1/2" : "left-9"}`}>{polish[name]}</span>
              )}
            </button>
          );
        })}
      </div>
      <p className="absolute right-3 bottom-3 max-w-[60%] rounded-md bg-ink px-2 py-1 text-right text-xs text-white sm:right-5 sm:bottom-5">
        {copy.carPhotoCredit}{" "}
        <a href={PHOTO_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2">Iamjosemom, Wikimedia Commons</a>,{" "}
        <a href={LICENCE_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2">CC BY 4.0</a>, {copy.carPhotoCropped}
      </p>
    </div>
  );
}
