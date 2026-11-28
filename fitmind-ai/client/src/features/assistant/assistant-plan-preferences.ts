import type { AthleteProfile } from "../profile/athlete-profile-api";
import type { AssistantPlanPreferencesWire } from "./assistant-types";

/** Plan settings the setup sheet starts from when there is no profile. */
export const DEFAULT_PLAN_PREFERENCES: AssistantPlanPreferencesWire = {
  weekly_days: 3,
  session_duration_minutes: 60,
  available_equipment: ["bodyweight"],
  readiness: "ready",
  focus_areas: [],
};

/**
 * Plan settings taken straight from the training profile, used when 「帮我排
 * 一下下周计划」 skips the setup sheet: training days and equipment from the
 * profile, a 60-minute session, ready, no focus areas.
 *
 * @param profile - The saved training profile
 * @returns `plan_preferences` for the request
 */
export function preferencesFromProfile(
  profile: Pick<AthleteProfile, "availableEquipment" | "weeklyDays">,
): AssistantPlanPreferencesWire {
  return {
    weekly_days: profile.weeklyDays,
    session_duration_minutes: 60,
    available_equipment:
      profile.availableEquipment.length > 0
        ? profile.availableEquipment
        : ["bodyweight"],
    readiness: "ready",
    focus_areas: [],
  };
}
