import { describe, expect, it } from "vitest";

import { runNextWeekPlanAgent } from "../agent/next-week-plan-agent.js";
import { generateNextWeekPlan } from "../agent/next-week-plan-generator.js";
import type {
  NextWeekPlanAgentDeps,
  NextWeekPlanAgentOutput,
  NextWeekPlanDraft,
  PlanExerciseCatalogItem,
  PlanGoal,
  ProgressionMode,
} from "../agent/react-planner-types.js";
import type { RetrievedKnowledgeChunk } from "../rag/knowledge-retriever.js";
import { trainingKnowledgeChunks } from "../rag/training-knowledge-corpus.js";
import { buildWeeklyReportDigestSnapshot } from "../training/weekly-report-digest-service.js";
import type { WeeklyTrainingReportResponseData } from "../training/weekly-training-report-service.js";
import {
  composeDateRangeClarificationAnswer,
  composeExerciseClarificationAnswer,
  composeKnowledgeAnswer,
  composeMixedToolRagAnswer,
  composeOutOfScopeAnswer,
  composeUnrecognizedAnswer,
  emptyEvidence,
  type AssistantStructuredAnswer,
} from "./assistant-answer-composer.js";
import {
  buildExerciseProgressAnswer,
  buildPlateauDiagnosisAnswer,
  buildProviderErrorFallbackGuidance,
  buildRecommendationContextAnswer,
  buildTrainingOverviewAnswer,
  buildWeeklyTrainingReportAnswer,
  type AssistantAnswerCore,
  type ExerciseProgressResult,
  type RecommendationContextResult,
  type TrainingOverviewResult,
  type WeeklyTrainingReportResult,
} from "./assistant-deterministic-answers.js";
import { composeMedicalSafetyAnswer } from "./assistant-safety.js";

/**
 * ASCII words a coach answer may show: the product name, the weight unit and
 * the training measures users know by these letters.
 */
const ALLOWED_ASCII_WORDS = new Set(["FitMind", "kg", "RM", "RPE"]);
/** Runs of two or more ASCII letters; the RM of 1RM is matched on its own. */
const ASCII_WORD_PATTERN = /[A-Za-z]{2,}/gu;

/** ASCII words of two or more letters that are not on the allowlist. */
function findEnglishWords(text: string): string[] {
  return (text.match(ASCII_WORD_PATTERN) ?? []).filter(
    (word) => !ALLOWED_ASCII_WORDS.has(word),
  );
}

interface LabeledText {
  label: string;
  text: string;
}

function answerTexts(
  label: string,
  answer: AssistantAnswerCore | AssistantStructuredAnswer,
): LabeledText[] {
  const texts = [answer.summary, ...answer.bullets];

  if ("conclusion" in answer) {
    texts.push(
      answer.conclusion,
      answer.recommendation,
      ...answer.limitations,
      ...answer.sources.flatMap((source) => [source.title, source.chunk_text]),
    );
  }

  return texts.map((text) => ({ label, text }));
}

function planTexts(label: string, plan: NextWeekPlanDraft): LabeledText[] {
  return [
    ...plan.notes,
    ...plan.exercises.map((exercise) => exercise.basis),
    ...(plan.sessions ?? []).map((session) => session.title),
  ].map((text) => ({ label, text }));
}

function agentTexts(
  label: string,
  output: NextWeekPlanAgentOutput,
): LabeledText[] {
  return [
    ...answerTexts(label, output.answer),
    ...(output.plan ? planTexts(`${label} plan`, output.plan) : []),
  ];
}

const range = { start_date: "2026-08-01", end_date: "2026-08-07" };
const corpusSources: RetrievedKnowledgeChunk[] = trainingKnowledgeChunks.map(
  (chunk) => ({ ...chunk, score: 1, retrieval_mode: "keyword" }),
);

const overview: TrainingOverviewResult = {
  range,
  totals: {
    workout_count: 2,
    set_count: 8,
    total_reps: 64,
    total_volume: 3200,
  },
  by_exercise: [{ exercise_name: "杠铃卧推", total_volume: 2000 }],
  evidence: { workout_ids: ["w1", "w2"], calculation_rules: ["volume"] },
};

const progress: ExerciseProgressResult = {
  range,
  exercise: { exercise_id: "e1", exercise_name: "杠铃卧推" },
  totals: {
    workout_count: 3,
    set_count: 9,
    total_reps: 45,
    total_volume: 3600,
    max_weight_kg: 80,
    estimated_1rm_kg: 95,
  },
  sessions: [{ performed_at: "2026-08-06T10:00:00.000Z" }],
  evidence: {
    workout_ids: ["w1", "w2", "w3"],
    set_ids: ["s1", "s2"],
    calculation_rules: ["epley"],
  },
};

const weekly: WeeklyTrainingReportResult = {
  range,
  status: "ready",
  totals: {
    workout_count: 3,
    set_count: 24,
    total_reps: 200,
    total_volume: 9000,
    total_weighted_volume: 9000,
  },
  frequency: { range_days: 7, workouts_per_week: 3 },
  top_exercises: [
    { exercise_name: "杠铃卧推", set_count: 9, total_volume: 3600 },
  ],
  top_muscle_groups: [{ muscle_group_name: "胸", contribution_ratio: 0.4 }],
  low_volume_muscle_groups: [
    { muscle_group_name: "核心", contribution_ratio: 0.05 },
  ],
  selected_exercise_progress: null,
  recovery_notes: [],
  limitations: [],
  evidence: { workout_ids: ["w1"], set_ids: ["s1"], calculation_rules: [] },
};

const recommendation: RecommendationContextResult = {
  range,
  summary: {
    workout_count: 3,
    set_count: 24,
    total_reps: 200,
    total_volume: 9000,
    by_exercise: [
      { exercise_name: "杠铃卧推", total_volume: 6000 },
      { exercise_name: "杠铃划船", total_volume: 2000 },
      { exercise_name: "杠铃深蹲", total_volume: 1000 },
    ],
  },
  focus_exercises: [{ exercise_name: "杠铃卧推" }],
  recent_workouts: [
    { workout_id: "w3", performed_at: "2026-08-06T10:00:00.000Z" },
  ],
  evidence: {
    workout_ids: ["w1", "w2", "w3"],
    set_ids: ["s1", "s2"],
    calculation_rules: ["volume", "ratio"],
  },
};

const balancedRecommendation: RecommendationContextResult = {
  ...recommendation,
  summary: {
    ...recommendation.summary,
    by_exercise: [
      { exercise_name: "杠铃卧推", total_volume: 3000 },
      { exercise_name: "杠铃划船", total_volume: 3000 },
      { exercise_name: "杠铃深蹲", total_volume: 3000 },
    ],
  },
  recent_workouts: [],
};

const catalog: PlanExerciseCatalogItem[] = [
  {
    exerciseId: "c1",
    exerciseName: "杠铃卧推",
    equipment: "barbell",
    movementPattern: "horizontal_push",
    primaryMuscles: ["chest"],
    defaultRestSeconds: 120,
  },
  {
    exerciseId: "c2",
    exerciseName: "哑铃划船",
    equipment: "dumbbell",
    movementPattern: "horizontal_pull",
    primaryMuscles: ["lats"],
    defaultRestSeconds: 90,
  },
  {
    exerciseId: "c3",
    exerciseName: "杠铃深蹲",
    equipment: "barbell",
    movementPattern: "squat",
    primaryMuscles: ["quads"],
    defaultRestSeconds: 150,
  },
  {
    exerciseId: "c4",
    exerciseName: "平板支撑",
    equipment: "bodyweight",
    movementPattern: "anti_extension",
    primaryMuscles: ["core"],
    defaultRestSeconds: 60,
  },
];

const allEquipment = [
  "barbell",
  "dumbbell",
  "machine",
  "cable",
  "bodyweight",
  "kettlebell",
];

function weeklyReportData(
  status: "empty" | "ready",
): WeeklyTrainingReportResponseData {
  return {
    range,
    status,
    totals: {
      workout_count: status === "empty" ? 0 : 3,
      set_count: status === "empty" ? 0 : 24,
      total_reps: status === "empty" ? 0 : 200,
      total_volume: status === "empty" ? 0 : 9000,
      total_weighted_volume: status === "empty" ? 0 : 9000,
    },
    frequency: { range_days: 7, workouts_per_week: status === "empty" ? 0 : 3 },
    top_exercises:
      status === "empty"
        ? []
        : [
            {
              exercise_id: "e1",
              exercise_name: "杠铃卧推",
              set_count: 9,
              total_reps: 45,
              total_volume: 3600,
              max_weight_kg: 80,
              estimated_1rm_kg: 95,
            },
          ],
    top_muscle_groups: [],
    low_volume_muscle_groups: [],
    selected_exercise_progress: null,
    recovery_notes: [],
    limitations: [],
    evidence: {
      workout_ids: [],
      set_ids: [],
      calculation_sources: [],
      calculation_rules: [],
    },
  };
}

function createAgentDeps(
  options: { empty?: boolean; sources?: RetrievedKnowledgeChunk[] } = {},
): NextWeekPlanAgentDeps {
  return {
    runTool: async (toolName) => {
      if (toolName === "get_weekly_training_report") {
        return options.empty
          ? {
              ...weekly,
              status: "empty",
              totals: { ...weekly.totals, workout_count: 0 },
            }
          : weekly;
      }
      if (toolName === "get_recommendation_context") return recommendation;
      return progress;
    },
    retrieve: async () => options.sources ?? corpusSources,
  };
}

async function collectCoachTexts(): Promise<LabeledText[]> {
  const texts: LabeledText[] = [];
  const add = (
    label: string,
    answer: AssistantAnswerCore | AssistantStructuredAnswer,
  ) => texts.push(...answerTexts(label, answer));

  add("overview", buildTrainingOverviewAnswer(overview));
  add(
    "overview empty",
    buildTrainingOverviewAnswer({
      ...overview,
      totals: { ...overview.totals, workout_count: 0 },
      by_exercise: [],
    }),
  );
  add("exercise progress", buildExerciseProgressAnswer(progress));
  add(
    "exercise progress empty",
    buildExerciseProgressAnswer({
      ...progress,
      exercise: { exercise_id: "e1", exercise_name: null },
      totals: { ...progress.totals, workout_count: 0 },
    }),
  );
  add("weekly report", buildWeeklyTrainingReportAnswer(weekly));
  add(
    "weekly report sparse",
    buildWeeklyTrainingReportAnswer({
      ...weekly,
      top_exercises: [],
      top_muscle_groups: [],
      low_volume_muscle_groups: [],
    }),
  );
  add(
    "weekly report empty",
    buildWeeklyTrainingReportAnswer({ ...weekly, status: "empty" }),
  );

  const modes = [
    ["next_training_focus", "下一次练什么"],
    ["muscle_balance", "胸练得够吗"],
    ["muscle_balance", "腿练得够吗"],
    ["muscle_balance", "我练得均衡吗"],
    ["training_imbalance", "我是不是偏科"],
    ["recovery_check", "胸今天还能练吗"],
    ["recovery_check", "今天还能练吗"],
    ["evidence_explain", "你根据什么判断"],
  ] as const;
  for (const [mode, message] of modes) {
    add(
      `${mode} ${message}`,
      buildRecommendationContextAnswer(mode, message, recommendation),
    );
    add(
      `${mode} ${message} balanced`,
      buildRecommendationContextAnswer(mode, message, balancedRecommendation),
    );
  }
  add(
    "recommendation no data",
    buildRecommendationContextAnswer("next_training_focus", "下一次练什么", {
      ...recommendation,
      summary: { ...recommendation.summary, workout_count: 0 },
    }),
  );

  add(
    "plateau with sources",
    buildPlateauDiagnosisAnswer({
      message: "卧推平台期怎么诊断",
      result: progress,
      sources: corpusSources,
    }),
  );
  add(
    "plateau without sources",
    buildPlateauDiagnosisAnswer({
      message: "卧推平台期怎么诊断",
      result: {
        ...progress,
        exercise: { exercise_id: "e1", exercise_name: null },
        totals: { ...progress.totals, workout_count: 1 },
      },
      sources: [],
    }),
  );
  texts.push({
    label: "provider fallback guidance",
    text: buildProviderErrorFallbackGuidance([
      "exercise_id",
      "start_date",
      "end_date",
    ]),
  });

  add(
    "exercise clarification ambiguous",
    composeExerciseClarificationAnswer({
      kind: "exercise",
      reason: "ambiguous",
      options: [
        {
          exercise_id: "11111111-1111-4111-8111-111111111111",
          exercise_name: "杠铃卧推",
        },
      ],
    }),
  );
  for (const reason of ["missing", "unresolved"] as const) {
    add(
      `exercise clarification ${reason}`,
      composeExerciseClarificationAnswer({
        kind: "exercise",
        reason,
        options: [],
      }),
    );
  }
  add(
    "date clarification",
    composeDateRangeClarificationAnswer({
      kind: "date_range",
      reason: "ambiguous",
      options: [
        { label: "本周", start_date: "2026-08-03", end_date: "2026-08-09" },
      ],
    }),
  );
  add(
    "knowledge",
    composeKnowledgeAnswer({ message: "什么是减量周", sources: corpusSources }),
  );
  add(
    "knowledge without sources",
    composeKnowledgeAnswer({ message: "睡眠怎么调", sources: [] }),
  );
  add(
    "mixed tool and knowledge",
    composeMixedToolRagAnswer({
      message: "我卧推为什么不涨",
      sources: corpusSources,
      toolEvidence: {
        ...emptyEvidence,
        source: "deterministic_tool_executor",
        tool_names: [
          "get_training_summary",
          "get_exercise_progress",
          "get_weekly_training_report",
          "get_recommendation_context",
        ],
      },
    }),
  );
  add(
    "mixed without tool evidence",
    composeMixedToolRagAnswer({
      message: "我卧推为什么不涨",
      sources: [],
      toolEvidence: emptyEvidence,
    }),
  );
  add("out of scope", composeOutOfScopeAnswer());
  add("unrecognized", composeUnrecognizedAnswer());
  add(
    "medical safety",
    composeMedicalSafetyAnswer({
      boundary: "medical_boundary",
      reason: "acute_pain",
    }),
  );

  for (const status of ["empty", "ready"] as const) {
    const digest = buildWeeklyReportDigestSnapshot(
      {
        isoYear: 2026,
        isoWeek: 31,
        startDate: range.start_date,
        endDate: range.end_date,
      },
      weeklyReportData(status),
    );
    texts.push(
      { label: `weekly digest ${status}`, text: digest.title },
      { label: `weekly digest ${status}`, text: digest.summary },
    );
  }

  const planInput = {
    message: "帮我规划下周训练",
    startDate: range.start_date,
    endDate: range.end_date,
    profile: {
      goal: "strength" as const,
      weeklyDays: 3,
      injuryConstraints: ["膝盖"],
    },
    preferences: {
      availableEquipment: allEquipment,
      readiness: "fatigued" as const,
    },
    exerciseCatalog: catalog,
  };
  texts.push(
    ...agentTexts(
      "plan with knowledge sources",
      await runNextWeekPlanAgent(
        { ...planInput, exerciseId: "e1" },
        createAgentDeps(),
      ),
    ),
    ...agentTexts(
      "plan without sources",
      await runNextWeekPlanAgent(planInput, createAgentDeps({ sources: [] })),
    ),
    ...agentTexts(
      "plan starter",
      await runNextWeekPlanAgent(planInput, createAgentDeps({ empty: true })),
    ),
    ...agentTexts(
      "plan no data",
      await runNextWeekPlanAgent(
        { ...planInput, exerciseCatalog: [] },
        createAgentDeps({ empty: true }),
      ),
    ),
  );

  const goals: PlanGoal[] = [
    "strength",
    "hypertrophy",
    "endurance",
    "general_fitness",
  ];
  const progressionModes: ProgressionMode[] = [
    "consolidate",
    "add_frequency",
    "maintain",
  ];
  for (const [index, goal] of goals.entries()) {
    const plan = generateNextWeekPlan({
      progressionMode: progressionModes[index % progressionModes.length]!,
      weakArea: "核心",
      topExercises:
        index === 0
          ? []
          : [
              {
                exerciseName: "杠铃卧推",
                setCount: 9,
                estimated1RmKg: index === 1 ? 95 : null,
                maxWeightKg: 80,
              },
            ],
      focusExercise: null,
      profile: { goal, weeklyDays: 3, injuryConstraints: ["膝盖", "腰"] },
      preferences: {
        availableEquipment: allEquipment,
        readiness: index === 0 ? "fatigued" : "ready",
      },
      exerciseCatalog: catalog,
      planAdherence: {
        startDate: range.start_date,
        endDate: range.end_date,
        exerciseAdherenceRatio: 0.5,
        setAdherenceRatio: 0.6,
        exercises: [
          {
            exerciseName: "哑铃划船",
            plannedSets: 3,
            performedSets: 1,
            status: "partial",
            setCompletionRatio: 0.33,
            targetWeightKg: 20,
          },
          {
            exerciseName: "平板支撑",
            plannedSets: 3,
            performedSets: 0,
            status: "missed",
            setCompletionRatio: 0,
            targetWeightKg: null,
          },
        ],
      },
    });
    texts.push(...planTexts(`plan draft ${goal}`, plan));
  }

  return texts;
}

describe("coach copy", () => {
  it("shows users plain Chinese in deterministic answers and plan notes", async () => {
    // The check itself must catch an English word and spare the allowlist.
    expect(findEnglishWords("参考：Deload 减量周")).toEqual(["Deload"]);
    expect(findEnglishWords("本次只使用：barbell、自重。")).toEqual([
      "barbell",
    ]);
    expect(
      findEnglishWords("FitMind 估算 1RM 100 kg，RPE 8，3RM 90 kg"),
    ).toEqual([]);

    const texts = await collectCoachTexts();
    const offenders = texts.flatMap(({ label, text }) => {
      const words = findEnglishWords(text);
      return words.length > 0 ? [{ label, words, text }] : [];
    });

    expect(texts.length).toBeGreaterThan(150);
    expect(offenders).toEqual([]);
  });
});
