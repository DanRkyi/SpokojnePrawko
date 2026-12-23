"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { getCopy, type Language } from "./i18n";

export type Media = { url: string; kind: "image" | "video"; duration: number } | null;

/** A review holds up to 32 films, so each one loads its first frame only when its question is opened. */
export function loadFilm(event: SyntheticEvent<HTMLDetailsElement>) {
  const film = event.currentTarget.querySelector("video");
  if (film) film.preload = "metadata";
}

export default function QuestionMedia({ media, phase, videoOffset = 0, onError, language = "pl", focus = false }: {
  media: Media;
  phase?: "read" | "video" | "answer";
  videoOffset?: number;
  onError: () => void;
  language?: Language;
  /** Large, uncropped, edge-to-edge presentation used by untimed practice. */
  focus?: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const started = useRef(false);
  const [blocked, setBlocked] = useState(false);
  const copy = getCopy(language);

  useEffect(() => {
    const element = video.current;
    if (!element || started.current || (phase !== "video" && phase !== "answer")) return;
    const resume = () => {
      started.current = true;
      if (phase === "answer") {
        element.currentTime = Math.max(0, element.duration - 0.05);
      } else {
        element.currentTime = Math.min(Math.max(0, videoOffset), Math.max(0, element.duration - 0.05));
        element.play().catch(() => setBlocked(true));
      }
    };
    if (element.readyState >= 1) resume();
    else element.addEventListener("loadedmetadata", resume, { once: true });
    return () => element.removeEventListener("loadedmetadata", resume);
  }, [phase, videoOffset]);

  useEffect(() => {
    if (!focus || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Muted autoplay can still be refused; the visible controls remain the fallback.
    video.current?.play().catch(() => {});
  }, [focus]);

  const frame = "relative grid aspect-video w-full place-items-center overflow-hidden bg-black lg:absolute lg:inset-0 lg:aspect-auto lg:h-full";
  const note = "max-w-[34ch] px-6 text-center text-lg text-white/85";
  if (!media) return phase ? <div className={`${frame} max-lg:aspect-auto max-lg:py-8`}><p className={note}>{copy.noMaterial}</p></div> : null;
  if (focus) return media.kind === "image"
    ? <Image className="aspect-video w-full object-contain" src={media.url} alt={copy.imageAlt} width={1280} height={720} loading="eager" unoptimized onError={onError} />
    : <video ref={video} src={media.url} controls muted playsInline preload="auto" className="aspect-video w-full object-contain" onError={onError} />;
  if (!phase) return media.kind === "image"
    ? <Image className="aspect-video w-full rounded-lg bg-black object-contain" src={media.url} alt={copy.imageAlt} width={1280} height={720} unoptimized onError={onError} />
    : <video src={media.url} controls playsInline preload="none" className="aspect-video w-full rounded-lg bg-black object-contain" onError={onError} />;

  // Exam: the material stays hidden while the question is being read, then plays once.
  const hidden = phase === "read" ? "invisible" : "";
  return (
    <div className={frame}>
      {media.kind === "image"
        ? <Image className={`absolute inset-0 size-full object-contain ${hidden}`} src={media.url} alt={copy.imageAlt} width={1280} height={720} loading="eager" unoptimized onError={onError} />
        : <video ref={video} src={media.url} playsInline preload="auto" className={`absolute inset-0 size-full object-contain ${hidden}`}
            onError={onError} disablePictureInPicture onContextMenu={(event) => event.preventDefault()} />}
      {phase === "read" && <p className={note}>{media.kind === "image" ? copy.imageSoon : copy.videoOnce}</p>}
      {blocked && phase === "video" && <button type="button" className="action absolute" onClick={() => {
        video.current?.play().then(() => setBlocked(false)).catch(onError);
      }}>{copy.enableVideo}</button>}
    </div>
  );
}
