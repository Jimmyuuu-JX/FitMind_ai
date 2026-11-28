/** How the app picks light or dark: the system's choice, or a fixed one. */
export type AppearancePreference = "system" | "light" | "dark";

export const APPEARANCE_OPTIONS: ReadonlyArray<{
  label: string;
  value: AppearancePreference;
}> = [
  { label: "跟随系统", value: "system" },
  { label: "浅色", value: "light" },
  { label: "深色", value: "dark" },
];

/** Kept on this device only; nothing is sent to the server. */
export const APPEARANCE_STORAGE_KEY = "fitmind:appearance";

/**
 * Reads a stored value back; anything unknown means 跟随系统.
 *
 * @param value - What storage returned
 * @returns The preference it stands for
 */
export function parseAppearancePreference(
  value: string | null,
): AppearancePreference {
  return value === "light" || value === "dark" ? value : "system";
}

/**
 * Whether the app is dark for a preference and the system's current scheme.
 *
 * @param preference - The lifter's choice
 * @param systemDark - Whether the system asks for dark right now
 * @returns True for the dark theme
 */
export function resolveIsDark(
  preference: AppearancePreference,
  systemDark: boolean,
): boolean {
  return preference === "system" ? systemDark : preference === "dark";
}

/**
 * The label shown for a preference.
 *
 * @param preference - The lifter's choice
 * @returns Its Chinese label
 */
export function getAppearanceLabel(preference: AppearancePreference): string {
  return (
    APPEARANCE_OPTIONS.find((option) => option.value === preference)?.label ??
    "跟随系统"
  );
}

/**
 * The preference saved on this device.
 *
 * @returns 跟随系统 when nothing (or nothing readable) is stored
 */
export function readAppearancePreference(): AppearancePreference {
  if (typeof window === "undefined") {
    return "system";
  }

  try {
    return parseAppearancePreference(
      window.localStorage.getItem(APPEARANCE_STORAGE_KEY),
    );
  } catch {
    return "system";
  }
}

/**
 * Saves the preference on this device. 跟随系统 is the default, so it is
 * stored as nothing.
 *
 * @param preference - The lifter's choice
 */
export function saveAppearancePreference(
  preference: AppearancePreference,
): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    if (preference === "system") {
      window.localStorage.removeItem(APPEARANCE_STORAGE_KEY);
      return;
    }

    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, preference);
  } catch {
    // Storage can be blocked (private mode); the choice still applies now.
  }
}
