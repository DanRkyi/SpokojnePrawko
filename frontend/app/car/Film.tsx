"use client";

import { useState } from "react";
import { getCopy, type Language } from "../i18n";
import { FILM_ID, filmChapters, type CarItemId } from "./items";

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** The film, at the moment that shows this item. Give it a key per item, so a new item closes the old clip. */
export function Film({ language, item }: { language: Language; item: CarItemId | null }) {
  const copy = getCopy(language);
  const [open, setOpen] = useState(false);
  const [start, end] = item ? filmChapters[item] : [0, 0];
  const query = new URLSearchParams({ autoplay: "1", playsinline: "1", rel: "0", ...(item && { start: String(start), end: String(end) }) });

  return (
    <div className="mt-5">
      {open ? (
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${FILM_ID}?${query}`}
          title={copy.carFilmTitle}
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="aspect-video w-full rounded-lg bg-ink"
        />
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg bg-ink px-4 py-2.5 text-left font-semibold text-white hover:bg-asphalt">
          <span>{item ? copy.carFilmItem : copy.carFilmAll}</span>
          <span className="shrink-0 tabular-nums">{item ? `${clock(start)}–${clock(end)}` : "5:50"}</span>
        </button>
      )}
      <p className="mt-1.5 text-sm text-ink/75">
        {copy.carFilmNote}{" "}
        <a href={`https://www.youtube.com/watch?v=${FILM_ID}${item ? `&t=${start}s` : ""}`} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-4">ABC Prawo Jazdy</a>
      </p>
    </div>
  );
}
