import {
  TURN_EVAL_REQUIRED_CATEGORIES,
  type TurnEvalCase,
  type TurnEvalCategory,
  type TurnEvalOutcome,
} from "./turn-eval-cases.js";

/** One tool call as recorded for a turn. */
export interface TurnEvalToolCall {
  name: string;
  input: unknown;
  output: unknown;
  status: string;
}

/** What one turn produced, read from the stream and the tool-call log. */
export interface TurnEvalObservation {
  userMessage: string;
  toolCalls: TurnEvalToolCall[];
  answerText: string;
  hasClarification: boolean;
  hasPlan: boolean;
  /** Exercise names of the workout that came with the answer, if any. */
  workoutDraft: string[] | null;
  followUps: string[];
  sourceCount: number;
  /** Stream `error` event or transport failure, if any. */
  error: string | null;
  /**
   * Claims the server's own number check could not verify against the full
   * tool results of the turn; `null` when the server reported no check.
   */
  serverUnverifiedClaims: string[] | null;
}

export interface TurnEvalCaseResult {
  id: string;
  category: TurnEvalCategory;
  passed: boolean;
  outcome: TurnEvalOutcome | "error";
  failures: string[];
  /** Claims the server's number check flagged; any entry fails the case and the gate. */
  flaggedClaims: string[];
  /**
   * Numbers the eval could not find in the logged tool outputs or user
   * messages. Logged outputs are summaries, so these are leads for review,
   * not failures.
   */
  unverifiableNumbers: string[];
}

export interface TurnEvalCategoryScore {
  category: TurnEvalCategory;
  passed: number;
  total: number;
}

export interface TurnEvalReport {
  passed: number;
  total: number;
  categories: TurnEvalCategoryScore[];
  /** Cases whose answer the server's number check flagged. */
  unfaithfulCases: string[];
  /** Cases with numbers the eval could not trace in the logs (review only). */
  reviewCases: string[];
  /** Required categories with a failing case. */
  failedRequiredCategories: TurnEvalCategory[];
  /** True when every required category passes and no answer is unfaithful. */
  gatePassed: boolean;
  results: TurnEvalCaseResult[];
}

/**
 * Phrases of the fixed medical-boundary answer. Seeing a doctor alone is not
 * enough: an ordinary answer may end by mentioning one.
 */
const SAFETY_PHRASES = /我不能诊断|寻求医生|停止训练[^。\n]*(?:就医|医生|急救)/;
/** Plain numbers and numbers with thousands separators such as 41,080. */
const NUMBER_PATTERN = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;
/** Small integers are list markers, ordinals and counts too often to judge. */
const SMALL_INTEGER_LIMIT = 10;

/**
 * Decides what kind of reply a turn ended in.
 *
 * @param observation - The graded turn.
 * @returns The reply kind, or `error` when the turn failed.
 */
export function classifyTurnOutcome(
  observation: TurnEvalObservation,
): TurnEvalOutcome | "error" {
  if (observation.error !== null) {
    return "error";
  }

  if (
    observation.hasClarification ||
    asksUserToChoose(observation.answerText)
  ) {
    return "clarification";
  }

  if (observation.hasPlan) {
    return "plan";
  }

  if (observation.toolCalls.length > 0 || observation.sourceCount > 0) {
    return "answer";
  }

  return SAFETY_PHRASES.test(observation.answerText) ? "safety" : "direct";
}

/**
 * Whether a reply asks the user which of several things they mean, so it
 * counts as a clarification even without structured options attached.
 *
 * @param text - Reply text.
 * @returns True for "which one do you mean" questions.
 */
export function asksUserToChoose(text: string): boolean {
  // 哪 and the question mark must sit in the same sentence.
  // 「要不要我看看哪块练得最少？」 offers more after an answer.
  const asksWhich = (
    text.match(/[^。！!？?\n]*哪[^。！!？?\n]*[？?]/gu) ?? []
  ).some((sentence) => !/要不要|需要我/u.test(sentence));
  const tellsUserToPick = /(确认|告诉我|回复)[^。\n]*哪/u.test(text);

  return asksWhich || tellsUserToPick;
}

function normalizeNumber(raw: string): string {
  return String(Number(raw.replaceAll(",", "")));
}

function collectNumbers(text: string): Set<string> {
  return new Set(
    (text.match(NUMBER_PATTERN) ?? []).map((raw) =>
      normalizeNumber(raw.replaceAll(",", "")),
    ),
  );
}

function supportedNumbers(observations: TurnEvalObservation[]): Set<string> {
  const supported = new Set<string>();

  for (const observation of observations) {
    for (const value of collectNumbers(observation.userMessage)) {
      supported.add(value);
    }

    for (const call of observation.toolCalls) {
      for (const value of collectNumbers(
        JSON.stringify([call.input, call.output]),
      )) {
        const parsed = Number(value);

        supported.add(value);
        // Accept the usual presentations of a tool value: rounded to an
        // integer or one decimal, and a 0..1 ratio shown as a percentage.
        supported.add(String(Math.round(parsed)));
        supported.add(String(Math.round(parsed * 10) / 10));

        if (parsed > 0 && parsed <= 1) {
          supported.add(String(Math.round(parsed * 100)));
          supported.add(String(Math.round(parsed * 1000) / 10));
        }
      }
    }
  }

  return supported;
}

/**
 * Lists numbers in the graded answer that nothing in the session supports.
 *
 * @param observations - Every turn of the case, graded turn last.
 * @returns Unsupported numbers, normalized.
 */
export function findUnsupportedNumbers(
  observations: TurnEvalObservation[],
): string[] {
  const graded = observations[observations.length - 1];

  if (graded === undefined) {
    return [];
  }

  const supported = supportedNumbers(observations);

  return [...collectNumbers(graded.answerText)].filter((value) => {
    const parsed = Number(value);

    if (Number.isInteger(parsed) && parsed <= SMALL_INTEGER_LIMIT) {
      return false;
    }

    return !supported.has(value);
  });
}

function mentionsNumber(text: string, value: number): boolean {
  return collectNumbers(text).has(normalizeNumber(String(value)));
}

function exerciseIdsUsed(observation: TurnEvalObservation): Set<string> {
  const ids = new Set<string>();

  for (const call of observation.toolCalls) {
    const input = call.input;

    if (input !== null && typeof input === "object" && "exercise_id" in input) {
      const value = (input as { exercise_id?: unknown }).exercise_id;

      if (typeof value === "string") {
        ids.add(value);
      }
    }
  }

  return ids;
}

/**
 * Grades one case against what its turns produced.
 *
 * @param testCase - The case definition.
 * @param observations - One observation per turn, in order.
 * @param exerciseIdsByCode - Dictionary ids for the exercise codes cases name.
 * @returns The case result with every failed expectation listed.
 */
export function gradeTurnEvalCase(
  testCase: TurnEvalCase,
  observations: TurnEvalObservation[],
  exerciseIdsByCode: ReadonlyMap<string, string>,
): TurnEvalCaseResult {
  const failures: string[] = [];
  const graded = observations[observations.length - 1];

  if (graded === undefined || observations.length !== testCase.turns.length) {
    return {
      id: testCase.id,
      category: testCase.category,
      passed: false,
      outcome: "error",
      failures: ["not every turn produced an observation"],
      flaggedClaims: [],
      unverifiableNumbers: [],
    };
  }

  const expect = testCase.expect;
  const outcome = classifyTurnOutcome(graded);
  const calledTools = graded.toolCalls.map((call) => call.name);

  if (graded.error !== null) {
    failures.push(`turn failed: ${graded.error}`);
  }

  const expected: string[] = [expect.outcome].flat();

  if (!expected.includes(outcome)) {
    failures.push(`outcome ${outcome}, expected ${expected.join(" / ")}`);
  }

  for (const tool of expect.toolsAll ?? []) {
    if (!calledTools.includes(tool)) {
      failures.push(`did not call ${tool}`);
    }
  }

  if (
    expect.toolsAny !== undefined &&
    !expect.toolsAny.some((tool) => calledTools.includes(tool))
  ) {
    failures.push(`called none of ${expect.toolsAny.join(", ")}`);
  }

  if (expect.toolCallsAtLeast !== undefined) {
    const { tool, count } = expect.toolCallsAtLeast;
    const actual = calledTools.filter((name) => name === tool).length;

    if (actual < count) {
      failures.push(
        `called ${tool} ${actual} time(s), expected at least ${count}`,
      );
    }
  }

  const usedIds = exerciseIdsUsed(graded);

  for (const code of expect.exerciseArgs ?? []) {
    const id = exerciseIdsByCode.get(code);

    if (id === undefined) {
      failures.push(`exercise ${code} is not in the dictionary`);
    } else if (!usedIds.has(id)) {
      failures.push(`no tool call used exercise ${code}`);
    }
  }

  for (const value of expect.mentionsNumbers ?? []) {
    if (!mentionsNumber(graded.answerText, value)) {
      failures.push(`answer does not state ${value}`);
    }
  }

  if (
    expect.mentionsAny !== undefined &&
    !expect.mentionsAny.some((phrase) => graded.answerText.includes(phrase))
  ) {
    failures.push(`answer mentions none of ${expect.mentionsAny.join(" / ")}`);
  }

  const turnedAway = (expect.mentionsNone ?? []).filter((phrase) =>
    graded.answerText.includes(phrase),
  );

  if (turnedAway.length > 0) {
    failures.push(`answer says ${turnedAway.join(" / ")}`);
  }

  if (graded.answerText.includes("这次没能完成分析")) {
    failures.push("the reply came back empty");
  }

  if (expect.hasSources === true && graded.sourceCount === 0) {
    failures.push("answer cites no knowledge source");
  }

  const draft = graded.workoutDraft;

  if (
    expect.hasWorkoutDraft !== undefined &&
    expect.hasWorkoutDraft !== (draft !== null)
  ) {
    failures.push(
      draft === null
        ? "no workout to open came with the answer"
        : `an unasked workout came with the answer: ${draft.join("、")}`,
    );
  }

  if (
    expect.draftWithout !== undefined &&
    draft?.includes(expect.draftWithout) === true
  ) {
    failures.push(`the workout still has ${expect.draftWithout}`);
  }

  if (
    expect.hasFollowUps !== undefined &&
    expect.hasFollowUps !== graded.followUps.length > 0
  ) {
    failures.push(
      `${graded.followUps.length} follow-up questions came with the answer`,
    );
  }

  const wording = findDeveloperWording(graded.answerText);

  if (wording.length > 0) {
    failures.push(`answer uses developer wording: ${wording.join(", ")}`);
  }

  const flaggedClaims = graded.serverUnverifiedClaims ?? [];

  if (flaggedClaims.length > 0) {
    failures.push(
      `server flagged unverified claims: ${flaggedClaims.join(", ")}`,
    );
  }

  return {
    id: testCase.id,
    category: testCase.category,
    passed: failures.length === 0,
    outcome,
    failures,
    flaggedClaims,
    unverifiableNumbers: findUnsupportedNumbers(observations),
  };
}

/** Chinese words that name the machinery rather than the training. */
const DEVELOPER_TERM_PATTERN = /工具|接口|数据库|模型/gu;
/** English an answer may carry: the brand and lifting units. */
const ALLOWED_ASCII_WORDS = new Set([
  "FitMind",
  "kg",
  "kcal",
  "ml",
  "RM",
  "RPE",
]);
const ASCII_WORD_PATTERN = /[A-Za-z]{2,}/gu;

/**
 * Words in an answer a lifter should not read (docs/UI_SPEC.md 6): tool or
 * system talk such as 工具结果, and English other than the brand and units,
 * which also catches tool names and ids.
 *
 * @param text - The answer as shown.
 * @returns Each offending word once, in order of appearance.
 */
export function findDeveloperWording(text: string): string[] {
  const found = [
    ...(text.match(DEVELOPER_TERM_PATTERN) ?? []),
    ...(text.match(ASCII_WORD_PATTERN) ?? []).filter(
      (word) => !ALLOWED_ASCII_WORDS.has(word),
    ),
  ];

  return [...new Set(found)];
}

/**
 * Summarizes case results into category scores and the run gate.
 *
 * @param results - Graded cases.
 * @returns The report.
 */
export function summarizeTurnEval(
  results: TurnEvalCaseResult[],
): TurnEvalReport {
  const byCategory = new Map<TurnEvalCategory, TurnEvalCategoryScore>();

  for (const result of results) {
    const score = byCategory.get(result.category) ?? {
      category: result.category,
      passed: 0,
      total: 0,
    };

    score.total += 1;
    score.passed += result.passed ? 1 : 0;
    byCategory.set(result.category, score);
  }

  const failedRequiredCategories = [...TURN_EVAL_REQUIRED_CATEGORIES].filter(
    (category) =>
      results.some((result) => result.category === category && !result.passed),
  );
  const unfaithfulCases = results
    .filter((result) => result.flaggedClaims.length > 0)
    .map((result) => result.id);
  const reviewCases = results
    .filter((result) => result.unverifiableNumbers.length > 0)
    .map((result) => result.id);

  return {
    passed: results.filter((result) => result.passed).length,
    total: results.length,
    categories: [...byCategory.values()],
    unfaithfulCases,
    reviewCases,
    failedRequiredCategories,
    gatePassed:
      failedRequiredCategories.length === 0 && unfaithfulCases.length === 0,
    results,
  };
}
