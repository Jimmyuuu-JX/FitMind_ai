import type { AssistantStructuredAnswer } from "./assistant-answer-composer.js";

/**
 * 数字匹配的相对容差（覆盖大数 toLocaleString / 显示侧的轻微取整）。
 * 例：1RM 102.5 kg 与工具原始值之间允许 1% 漂移。
 */
const NUMERIC_RELATIVE_TOLERANCE = 0.01;
/**
 * 数字匹配的绝对容差下限（覆盖 toFixed(0)/toFixed(1) 的四舍五入）。
 * 例：ratio 0.5499 → formatPercent toFixed(0) = "55"，与 54.99 相差 0.01。
 */
const NUMERIC_ABSOLUTE_TOLERANCE = 0.5;
/** ratio（0~1）在文案里常以百分比呈现：contribution_ratio 0.4 → "40.0%"。 */
const RATIO_PERCENT_MULTIPLIER = 100;
/**
 * 抽取答案数字前先剥离的"纯序号"模式（第N步 / 第N位）。
 * 这些是结构性序号，不是绑定到工具数据的事实声明，校验它们会制造噪声。
 */
const ORDINAL_STRIP_PATTERN = /第\s*\d+/gu;
/** The "1." or "2、" opening a list line; "2.5 kg" is not one. */
const LIST_MARKER_STRIP_PATTERN = /^\s*\d+(?:[、)]|\.(?!\d))/gmu;
/** After the number, only wording that says it is the user's own counts. */
const OWN_RECORD_PATTERN = /是你|你的|你做|你练/u;
/** 「最近 30 天」 names the period looked at, not something in it. */
const PERIOD_PATTERN =
  /(?:最近|近|过去|前)(?:这|的)?\s*\d+\s*(?:天|周|个月|年)/gu;
const SENTENCE_END_PATTERN = /[。；;！!？?]/u;
/** "1RM" names a measure; its 1 is not a claim. */
const UNIT_NAME_STRIP_PATTERN = /\b(?:e)?1\s*RM\b/giu;
/** UUID 形态的引用 id（workout/set/source）。 */
const UUID_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu;
/** 文案中的数字 token：支持千分位逗号、小数、尾随百分号或「吨」。 */
const NUMBER_TOKEN_PATTERN = /(\d[\d,]*(?:\.\d+)?)(%|\s*吨)?/gu;
/** 工具里的训练量是 kg，文案可能写成「10.4 吨」。 */
const KG_PER_TONNE = 1_000;
/** 字符串值里内嵌的数字（如日期 "2026-06-01"、"102.5 kg"）。 */
const EMBEDDED_NUMBER_PATTERN = /\d+(?:\.\d+)?/gu;

/**
 * 运行时 faithfulness 校验结果。
 *
 * `status` 仅作标注，不拦截答案；`unverifiedClaims` 列出在本轮工具输出里
 * 找不到来源的数字 / 引用 token。
 */
export interface AnswerFaithfulnessResult {
  status: "verified" | "flagged";
  checkedNumbers: number;
  unverifiedClaims: string[];
  /**
   * 教练建议或常识里的数字（下次的重量、蛋白质克数），不来自用户记录，也没有冒充
   * 记录。只在 `allowAdvice` 时出现，不计入 `unverifiedClaims`。
   */
  suggestedNumbers?: string[] | undefined;
}

/**
 * 说的是用户练过什么：其后的数字必须能在记录里找到。
 */
const RECORD_MARKER_PATTERN =
  /记录|记下|练了|练过|做了|做过|做到|举起|推起|完成了|累计|共|总训练量|上次|上回|上周|上个月|昨天|前天|最近|近期|过去|之前|此前|目前|现在是|已经|一直|停在|涨到|涨了|从\s*\d|估算|最大重量|最高重量|最好成绩|最好(?=\s*\d)|你的[^，。；,;]{0,12}(?:是|有|为)/gu;
/** 说的是接下来怎么做，或一般常识：其后的数字是建议，不是记录。 */
const ADVICE_MARKER_PATTERN =
  /建议|可以|不妨|试试|试着|尝试|下次|下回|下周|下一|接下来|以后|之后|目标|直接上|退回|加到|加重到|提到|降到|减到|改成|换成|安排|每公斤|每天|每日|每晚|一般|通常|大约需要|推荐|参考|左右就|如果|先做|再做|热身|休息/gu;

/** Words that place a sentence in the past; it then stays about the records. */
const PAST_PATTERN =
  /上次|上回|上周|上个月|昨天|前天|之前|此前|已经|曾|后来|最近|近期|过去|一直/u;
/** Says what to do next, unless the sentence is about the past. */
const NEXT_STEP_MARKER_PATTERN = /再(?:上|升)(?!了)|直接试(?!了)|争取/gu;
/**
 * Record markers that say something else in these phrases, unless the sentence
 * is about the user or the past.
 */
const PLANNED_MARKER_PATTERN = new RegExp(
  [
    /(?<=争取[^，。；,;了]{0,8})做到/u, // 争取做到 8 次
    /做到(?=[^，。；,;k公了]{0,12}次[^。；;了]{0,4}再(?:上|升)(?!了))/u, // 做到 6 次后再上 80 kg
    /(?<=同(?:样|一个重量)[^。；;]{0,16}从\s*\d+\s*次)做到(?=\s*\d+\s*次)/u, // 同样 60 kg，从 8 次做到 10 次
    /(?<=同(?:样|一个重量)[^。；;]{0,16})从(?=\s*\d+\s*次做到\s*\d+\s*次)/u,
    /从(?=\s*\d[^，。；,;]{0,14}起步)/u, // 从 90 kg 起步
    /(?<=先)从/u, // 先从 3 个动作开始
    /最大重量(?=的\s*\d[^，。；,;]{0,8}%)/u, // 最大重量的 70%
  ]
    .map((pattern) => pattern.source)
    .join("|"),
  "gu",
);

/**
 * 确定性校验：结构化答案文本里出现的「数字与引用」是否都能在本轮工具输出里找到。
 *
 * 这是把"证据绑定"从设计口号变成被强制校验的不变量的护栏：真实模型会编造数字，
 * mock 不会，护栏先于真实模型就位。默认只标注不拦截。
 *
 * @param answer - 即将返回给用户的结构化答案
 * @param toolOutputs - 本轮实际执行过的工具结果对象集合（agent 路径为聚合后的结果集）
 * @param carriedNumbers - 模型在本轮上下文里看得到、此前已核对过的数字，
 *   见 {@link verifiedNumbersIn}；默认没有
 * @param options - `allowAdvice`：教练可以给建议数字时开启。对不上的数字按它前面
 *   最近的说法区分：说的是练过什么 → 仍算未验证；说的是建议或常识 → 记入
 *   `suggestedNumbers`
 * @returns 校验结果：status + 已核对数字数量 + 未验证声明列表
 *
 * @remarks
 * 思路：从所有工具输出深度遍历收集「可接受数字集合」（原始值 + 数组长度 + 字符串
 * 内嵌数字 + ratio×100 的百分比），加上 `carriedNumbers`，再从答案
 * summary/bullets/conclusion/recommendation 抽取数字 token 逐个带容差比对。
 * 任何匹配不上的数字 → unverifiedClaims。
 * 文本中出现的 UUID 引用若不在 evidence / sources 中也计入。
 */
export function verifyAnswerFaithfulness(
  answer: AssistantStructuredAnswer,
  toolOutputs: unknown[],
  carriedNumbers: readonly number[] = [],
  options: { allowAdvice?: boolean | undefined } = {},
): AnswerFaithfulnessResult {
  const acceptableNumbers: number[] = [...carriedNumbers];
  for (const output of toolOutputs) {
    collectAcceptableNumbers(output, acceptableNumbers);
  }

  const allowedIds = new Set<string>([
    ...answer.evidence.workout_ids,
    ...answer.evidence.set_ids,
    ...answer.sources.map((source) => source.id),
  ]);

  const rawText = [
    answer.summary,
    ...answer.bullets,
    answer.conclusion,
    answer.recommendation,
  ].join("\n");

  const unverifiedClaims: string[] = [];

  // 1) 先核对引用 id，再把 UUID 从文本剥离（避免 UUID 里的数字被当成数字 token）。
  for (const id of extractUuids(rawText)) {
    if (!allowedIds.has(id.toLowerCase())) {
      unverifiedClaims.push(id);
    }
  }

  // 2) 逐个核对数字 token。
  let checkedNumbers = 0;
  const advised: { matched: boolean; token: NumberToken }[] = [];
  const recordValues = new Set<number>();
  for (const line of rawText.split("\n")) {
    const claimText =
      options.allowAdvice === true
        ? claimTextOf(line).replace(PERIOD_PATTERN, "最近")
        : claimTextOf(line);

    for (const token of extractNumberTokens(claimText)) {
      checkedNumbers += 1;
      const matched = isNumberAcceptable(token.value, acceptableNumbers);
      const context =
        options.allowAdvice === true
          ? numberContext(claimText, token.index)
          : "record";

      if (context === "advice" || (context === "unmarked" && !matched)) {
        advised.push({ matched, token });
      } else if (matched) {
        recordValues.add(token.value);
      } else {
        unverifiedClaims.push(token.raw);
      }
    }
  }

  // 建议「试 80 kg」可能碰巧等于某个统计数；只有这条回答也把它当记录说过，才不算建议。
  const suggestedNumbers = advised
    .filter(({ matched, token }) => !matched || !recordValues.has(token.value))
    .map(({ token }) => token.raw);

  return {
    status: unverifiedClaims.length === 0 ? "verified" : "flagged",
    checkedNumbers,
    unverifiedClaims,
    ...(suggestedNumbers.length === 0 ? {} : { suggestedNumbers }),
  };
}

/**
 * What the number at `index` is said about: the user's own training, or what
 * to do next and general knowledge.
 *
 * The nearest marker before the number in the same sentence decides; without
 * one, a record marker later in the same clause does (「82.5kg 是你的最大重量」).
 * Phrases that could belong to either count as advice only in a sentence with
 * no word about the past.
 */
function numberContext(
  line: string,
  index: number,
): "record" | "advice" | "unmarked" {
  const start =
    lastMatchIndex(
      line.slice(0, index),
      new RegExp(SENTENCE_END_PATTERN, "gu"),
    ) + 1;
  const before = line.slice(start, index);
  const isPast = PAST_PATTERN.test(before);
  // Blanked to the same length, so positions still compare.
  const claims =
    isPast || /[你了]/u.test(before)
      ? before
      : line
          .slice(start)
          .replace(PLANNED_MARKER_PATTERN, (marker) =>
            "　".repeat(marker.length),
          )
          .slice(0, index - start);
  const record = lastMatchIndex(claims, RECORD_MARKER_PATTERN);
  const advice = Math.max(
    lastMatchIndex(before, ADVICE_MARKER_PATTERN),
    isPast ? -1 : lastMatchIndex(before, NEXT_STEP_MARKER_PATTERN),
  );

  if (record !== -1 || advice !== -1) {
    return record > advice ? "record" : "advice";
  }

  const clauseRest = line.slice(index).split(/[，。；,;！？!?]/u)[0] ?? "";

  return OWN_RECORD_PATTERN.test(clauseRest) ? "record" : "unmarked";
}

function lastMatchIndex(text: string, pattern: RegExp): number {
  let last = -1;

  for (const match of text.matchAll(pattern)) {
    last = match.index;
  }

  return last;
}

/**
 * An earlier answer's numbers that passed its own check, for a later turn that
 * has that answer in its conversation history.
 *
 * @param text - The earlier answer as the model saw it in the history
 * @param unverifiedClaims - That answer's `unverifiedClaims`
 * @returns Numbers in `text` other than the ones that answer could not back
 *
 * @remarks
 * A follow-up only gets the earlier answers as text, not the tool results
 * behind them, so a date or weight the coach repeats from its last answer
 * would otherwise be flagged although it came from the user's records. A
 * number that answer flagged stays out: repeating it does not make it true.
 */
export function verifiedNumbersIn(
  text: string,
  unverifiedClaims: readonly string[],
): number[] {
  const flagged = new Set(unverifiedClaims);

  return extractClaimNumbers(text)
    .filter((token) => !flagged.has(token.raw))
    .map((token) => token.value);
}

/** Number tokens of answer text, without ids, ordinals and the 1 of 1RM. */
function extractClaimNumbers(text: string): NumberToken[] {
  return extractNumberTokens(claimTextOf(text));
}

function claimTextOf(text: string): string {
  return text
    .replace(LIST_MARKER_STRIP_PATTERN, " ")
    .replace(UUID_PATTERN, " ")
    .replace(ORDINAL_STRIP_PATTERN, " ")
    .replace(UNIT_NAME_STRIP_PATTERN, " ");
}

/**
 * 是否在 dev 自查模式下对 flagged 结果抛错。
 *
 * 默认关闭（生产 / 测试安全）；仅当显式设置 `FAITHFULNESS_STRICT=1` 且非 production 时开启。
 *
 * @returns 是否启用严格抛错
 */
export function shouldStrictlyVerify(): boolean {
  return (
    process.env.FAITHFULNESS_STRICT === "1" &&
    process.env.NODE_ENV !== "production"
  );
}

/**
 * dev 自查：在严格模式下，flagged 结果直接抛错以便尽早发现编造。
 *
 * @param result - faithfulness 校验结果
 * @throws 当 {@link shouldStrictlyVerify} 为真且 status 为 flagged
 */
export function enforceFaithfulnessInDev(
  result: AnswerFaithfulnessResult,
): void {
  if (shouldStrictlyVerify() && result.status === "flagged") {
    throw new Error(
      `Answer faithfulness check flagged unverified claims: ${result.unverifiedClaims.join(", ")}`,
    );
  }
}

interface NumberToken {
  /** Offset in the scanned text. */
  index: number;
  raw: string;
  value: number;
}

function extractNumberTokens(text: string): NumberToken[] {
  const tokens: NumberToken[] = [];

  for (const match of text.matchAll(NUMBER_TOKEN_PATTERN)) {
    const [, digits, unit] = match;
    if (digits === undefined) {
      continue;
    }

    const value = Number(digits.replace(/,/gu, ""));
    if (Number.isFinite(value)) {
      tokens.push({
        index: match.index,
        raw: unit === "%" ? `${digits}%` : digits,
        value: unit?.endsWith("吨") === true ? value * KG_PER_TONNE : value,
      });
    }
  }

  return tokens;
}

function extractUuids(text: string): string[] {
  return text.match(UUID_PATTERN) ?? [];
}

function isNumberAcceptable(value: number, acceptable: number[]): boolean {
  return acceptable.some((candidate) => {
    const tolerance = Math.max(
      NUMERIC_ABSOLUTE_TOLERANCE,
      NUMERIC_RELATIVE_TOLERANCE * Math.abs(candidate),
    );

    return Math.abs(value - candidate) <= tolerance;
  });
}

function collectAcceptableNumbers(value: unknown, acc: number[]): void {
  if (typeof value === "number") {
    addNumberVariants(value, acc);
    return;
  }

  if (typeof value === "string") {
    for (const match of value.matchAll(EMBEDDED_NUMBER_PATTERN)) {
      const parsed = Number(match[0]);
      if (Number.isFinite(parsed)) {
        addNumberVariants(parsed, acc);
      }
    }
    return;
  }

  if (Array.isArray(value)) {
    // 数组长度本身常被文案当作计数（如 "X 条 workout"）。
    addNumberVariants(value.length, acc);
    for (const item of value) {
      collectAcceptableNumbers(item, acc);
    }
    return;
  }

  if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) {
      collectAcceptableNumbers(item, acc);
    }
  }
}

function addNumberVariants(value: number, acc: number[]): void {
  if (!Number.isFinite(value)) {
    return;
  }

  acc.push(value);

  // ratio（0~1）在文案里常以百分比出现，预先加入 value×100。
  if (value >= 0 && value <= 1) {
    acc.push(value * RATIO_PERCENT_MULTIPLIER);
  }
}
