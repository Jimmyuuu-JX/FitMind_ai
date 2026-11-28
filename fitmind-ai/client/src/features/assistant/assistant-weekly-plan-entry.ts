/**
 * Detects a direct request to create a weekly plan.
 *
 * The coach page uses this only to send a typed request down the same plan
 * flow as the 「帮我排一下下周计划」 suggestion: plan from the training profile,
 * or open the settings sheet when there is none. Broader plan discussion stays
 * in ordinary chat routing.
 */
export function isWeeklyPlanCreationRequest(message: string): boolean {
  const normalized = message
    .trim()
    .toLowerCase()
    .replace(/[\s，。！？、,.!?]/gu, "");

  return /(?:给我|帮我|生成|制定|安排|排|做|定)(?:一下)?(?:一份|一个|个|份)?(?:本周|下周)(?:的)?(?:训练|健身)?计划/u.test(
    normalized,
  );
}
