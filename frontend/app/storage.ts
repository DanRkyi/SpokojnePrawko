const PREFIX = "spokojneprawko.";
// Keys saved before the project was renamed. Kept so that learners do not lose their progress.
const LEGACY_PREFIX = "prawoai.";

export const PROGRESS_KEY = `${PREFIX}practice.progress.v1`;
export const EXAM_KEY = `${PREFIX}exam`;
export const LANGUAGE_KEY = `${PREFIX}language`;

/** Reads a saved value, first moving it from the old key if it is still there. May throw if storage is blocked. */
export function readStored(storage: Storage, key: string) {
  const legacyKey = key.replace(PREFIX, LEGACY_PREFIX);
  const legacy = storage.getItem(legacyKey);
  if (legacy !== null) {
    // Remove the old copy only after the new one is saved; a newer value always wins.
    if (storage.getItem(key) === null) storage.setItem(key, legacy);
    storage.removeItem(legacyKey);
  }
  return storage.getItem(key);
}
