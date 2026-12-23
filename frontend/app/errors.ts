import type { getCopy } from "./i18n";

/** An error whose message was written for the learner. */
export class ApiError extends Error {}

/** Browser errors ("Failed to fetch", timeouts) are technical and untranslated, so they get our own text. */
export const errorText = (failure: unknown, copy: ReturnType<typeof getCopy>) =>
  failure instanceof ApiError ? failure.message : copy.connectionError;
