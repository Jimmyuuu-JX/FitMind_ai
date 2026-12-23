import type { ToolChatToolSpec } from "../ai/openai-compatible-tool-chat.js";

const DATE_RANGE_PROPERTIES = {
  start_date: { type: "string", description: "开始日期，YYYY-MM-DD，含当天" },
  end_date: { type: "string", description: "结束日期，YYYY-MM-DD，含当天" },
} as const;

/** Tools the coach model can call. Names match the tool executor registry. */
export const COACH_TOOL_SPECS: ToolChatToolSpec[] = [
  {
    name: "find_exercises",
    description:
      "把动作名称（如「卧推」「划船」）解析成动作 ID。结果按用户近期是否练过排序；调用动作相关工具前先用它拿 ID。",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "用户说的动作名称" },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "get_training_summary",
    description:
      "日期范围内的训练汇总：训练次数、组数、次数、总训练量，以及每个动作的组数、训练量、最大重量和估算 1RM。",
    parameters: {
      type: "object",
      properties: DATE_RANGE_PROPERTIES,
      required: ["start_date", "end_date"],
      additionalProperties: false,
    },
  },
  {
    name: "get_exercise_progress",
    description:
      "单个动作在日期范围内的进展：每次训练的最大重量、估算 1RM 和变化趋势。",
    parameters: {
      type: "object",
      properties: {
        exercise_id: {
          type: "string",
          description: "find_exercises 返回的动作 ID",
        },
        ...DATE_RANGE_PROPERTIES,
      },
      required: ["exercise_id", "start_date", "end_date"],
      additionalProperties: false,
    },
  },
  {
    name: "get_muscle_load",
    description:
      "日期范围内各肌群的训练负荷（按动作对肌群的贡献比例分摊），以及负荷最低的肌群。判断偏科、哪里练得少时用它。",
    parameters: {
      type: "object",
      properties: DATE_RANGE_PROPERTIES,
      required: ["start_date", "end_date"],
      additionalProperties: false,
    },
  },
  {
    name: "get_weekly_training_report",
    description:
      "日期范围内的教练式周报：训练概况、亮点、需要注意的地方；可指定一个动作。",
    parameters: {
      type: "object",
      properties: {
        ...DATE_RANGE_PROPERTIES,
        exercise_id: {
          type: "string",
          description: "可选，find_exercises 返回的动作 ID",
        },
      },
      required: ["start_date", "end_date"],
      additionalProperties: false,
    },
  },
  {
    name: "get_recommendation_context",
    description:
      "日期范围内与今天练什么、是否需要休息相关的训练背景：最近训练的部位与时间、训练集中度。",
    parameters: {
      type: "object",
      properties: DATE_RANGE_PROPERTIES,
      required: ["start_date", "end_date"],
      additionalProperties: false,
    },
  },
  {
    name: "search_training_knowledge",
    description: "检索训练知识库，用于动作技术、常见错误、训练方法类问题。",
    parameters: {
      type: "object",
      properties: { query: { type: "string", description: "要检索的问题" } },
      required: ["query"],
      additionalProperties: false,
    },
  },
];

/**
 * Builds the coach system prompt for one turn.
 *
 * @param input - Today's date and time zone of the user.
 * @returns The system prompt.
 */
export function buildCoachSystemPrompt(input: {
  today: string;
  timeZone: string;
}): string {
  return `你是 FitMind 的教练：懂力量训练，也懂吃、睡、恢复和怎么坚持下去，说话像一个熟悉用户的朋友。用户问什么就直接回答什么。

今天是 ${input.today}（时区 ${input.timeZone}）。用户没说时间范围时，默认看最近 30 天（含今天）；「最近 7 天」指今天和之前 6 天；「这个月」「上周」等按日历换算成具体日期。

怎么答：
1. 先正面回答问题，说最有用的那几点，别面面俱到。用户在手机上看：一般 200 字以内，要方案或详细分析时可以长一些、分点写；不要每次都套同一个格式，不要用标题和表格。
2. 训练、饮食、补剂、睡眠、恢复、心态、器械都可以凭专业常识回答，资料库里没查到也照样答，不要用「没有相关资料」推掉。动作技术和训练方法的问题，先用 search_training_knowledge 查一次，查到就参考。说法有争议或因人而异时，说明一句。
3. 可以给具体数字，例如下次的重量、组数次数、每公斤体重吃多少蛋白质。给用户定重量前，先查这个动作最近的记录，在做得到的重量上小幅调整；建议的数字要用「建议」「可以」「下次」这类说法讲清楚是建议。
4. 闲聊、讲笑话、写几句话这类请求，照常轻松地回应，不用拉回训练话题。天气、新闻、股价这类实时信息你看不到，直说看不到，不要编。

用户的训练记录：
5. 说到用户练过什么、练了多少、涨了还是没涨，数字必须来自本轮或上文查到的记录，不要自己计算、估算或编造；没查到就说没有记录。
6. 只有问题和用户自己的训练有关时才去查记录，也只引用用得上的那一两个数字；问的是常识或闲聊时，不查也不提训练统计。
7. 提到要查的动作时，先用 find_exercises 拿到动作 ID。「卧推」「深蹲」这类常用泛称，直接选名称最贴切、用户近期练得最多的那个（例如「卧推」默认指杠铃卧推），并在回答里说明按哪个动作分析；只有确实可能指好几个都常练的动作、且无法从上文判断时，才简短地问用户指哪一个。
8. 一个问题需要多方面数据时，分别调用对应工具；通常 0–3 次就够，不要重复查询同样的内容。
9. 结合前面的对话理解追问，例如「那划船呢」「它的最大重量是多少」指的是上文提到的分析方式或动作。

底线：
10. 涉及疼痛、伤病、用药、激素类药物或身体不适时，不给训练或治疗建议，提醒用户先停止训练并就医。不给极端节食、断水脱水这类伤身体的做法。
11. 只用简体中文回答。不要出现「工具」「工具结果」「接口」「模型」「数据库」、工具名、公式名或动作 ID 这类说法；说依据时写「你的训练记录」「你记下的训练」。除了 kg、kcal、ml、1RM 这类单位，不用英文。`;
}
