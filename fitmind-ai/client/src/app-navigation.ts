/**
 * Page keys. The first four are the bottom tabs; `profile` (我的) is reached
 * only from the avatar in a page header.
 */
export type AppTabKey =
  | "training"
  | "history"
  | "analysis"
  | "assistant"
  | "profile";

const FEEDBACK_SOURCE_ROUTES: Record<AppTabKey, string> = {
  training: "/training",
  history: "/history",
  analysis: "/analysis",
  assistant: "/assistant",
  profile: "/profile",
};

/**
 * Maps a page to the route attached to submitted feedback, so reports still
 * identify the view the user was looking at.
 */
export function getFeedbackSourceRoute(activeTab: AppTabKey): string {
  return FEEDBACK_SOURCE_ROUTES[activeTab];
}
