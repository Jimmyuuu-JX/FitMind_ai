import type { RetrievedKnowledgeChunk } from "../rag/knowledge-retriever.js";
import type { AssistantStructuredAnswer } from "../assistant/assistant-answer-composer.js";

/** Each step is either a deterministic tool call, a RAG retrieval, or the final synthesis. */
export type AgentStepKind = "tool" | "retrieval" | "synthesis";

/** Outcome of a single ReAct step. `skipped` means the policy chose not to run it. */
export type AgentStepStatus = "success" | "error" | "skipped";

/** Why the ReAct loop stopped. */
export type AgentStopReason = "completed" | "no_data" | "max_steps" | "error";

/**
 * One persisted ReAct step: the thought (why), the action (tool/retrieval), and
 * the observation (summarized result). Rendered as a trace timeline in the UI.
 */
export interface AgentTraceStep {
  index: number;
  kind: AgentStepKind;
  title: string;
  thought: string;
  tool_name: string | null;
  observation: string;
  status: AgentStepStatus;
  duration_ms: number;
}

export interface AgentTrace {
  goal: string;
  steps: AgentTraceStep[];
  max_steps: number;
  stop_reason: AgentStopReason;
}

export interface AgentToolCallSummary {
  tool_name: string;
  status: "success" | "error";
  duration_ms: number;
}

/** How next week leans relative to the recent baseline (drives sets + guidance). */
export type ProgressionMode = "consolidate" | "add_frequency" | "maintain";

/** Training goal that selects the rep / intensity scheme in the plan generator. */
export type PlanGoal =
  | "strength"
  | "hypertrophy"
  | "endurance"
  | "general_fitness";

/** Thin athlete-profile slice injected into the planner for personalization + safety. */
export interface PlanProfileContext {
  goal: PlanGoal;
  weeklyDays: number;
  availableEquipment?: string[] | undefined;
  injuryConstraints: string[];
}

export type PlanReadiness = "ready" | "fatigued";

/** Temporary generation-only overrides. They never mutate the athlete profile. */
export interface PlanPreferences {
  weeklyDays?: number | undefined;
  sessionDurationMinutes?: number | undefined;
  availableEquipment?: string[] | undefined;
  readiness?: PlanReadiness | undefined;
  focusAreas?: string[] | undefined;
}

/** Exercise dictionary metadata used by the deterministic planner. */
export interface PlanExerciseCatalogItem {
  exerciseId: string;
  exerciseName: string;
  equipment: string | null;
  movementPattern: string | null;
  primaryMuscles: string[];
  defaultRestSeconds: number;
  /** False keeps the planner from introducing it; own history still can. */
  isPlanStaple?: boolean | undefined;
}

export type PlanAdherenceExerciseStatus = "done" | "partial" | "missed";

export interface PlanAdherenceExerciseContext {
  exerciseName: string;
  plannedSets: number;
  performedSets: number;
  status: PlanAdherenceExerciseStatus;
  setCompletionRatio: number;
  targetWeightKg: number | null;
}

/** Thin previous-plan adherence slice injected into the planner for deterministic load adjustment. */
export interface PlanAdherenceContext {
  startDate: string;
  endDate: string;
  exerciseAdherenceRatio: number;
  setAdherenceRatio: number;
  exercises: PlanAdherenceExerciseContext[];
}

/** One prescribed exercise in the executable draft. `target_weight_kg` is null when no weight baseline exists (never fabricated). */
export interface PlannedExercise {
  exercise_id?: string | undefined;
  exercise_name: string;
  sets: number;
  rep_min: number;
  rep_max: number;
  target_weight_kg: number | null;
  rest_seconds?: number | undefined;
  equipment?: string | null | undefined;
  movement_pattern?: string | null | undefined;
  primary_muscles?: string[] | undefined;
  alternatives?: PlannedExerciseAlternative[] | undefined;
  basis: string;
}

export interface PlannedExerciseAlternative {
  exercise_id: string;
  exercise_name: string;
  equipment: string | null;
  movement_pattern: string | null;
  primary_muscles: string[];
  rest_seconds: number;
}

export interface PlannedTrainingSession {
  session_index: number;
  title: string;
  focus_areas: string[];
  estimated_duration_minutes: number;
  exercises: PlannedExercise[];
}

/**
 * Deterministic executable next-week draft (动作 × 组 × 次 × 目标重量).
 *
 * Structured-only: it rides on `structured_output`, never inlined into the
 * answer text, so the Slice 1 faithfulness check does not see its derived
 * numbers. 先不落库（this slice does not persist it as a planned-workout model）.
 */
export interface NextWeekPlanDraft {
  strategy: ProgressionMode;
  exercises: PlannedExercise[];
  sessions?: PlannedTrainingSession[] | undefined;
  notes: string[];
}

export interface NextWeekPlanAgentOutput {
  trace: AgentTrace;
  tool_calls: AgentToolCallSummary[];
  answer: AssistantStructuredAnswer;
  plan?: NextWeekPlanDraft | undefined;
}

/** Live event emitted while the loop runs, mirroring the persisted trace steps. */
export type AgentStepEvent =
  | {
      phase: "started";
      index: number;
      kind: AgentStepKind;
      title: string;
      thought: string;
      tool_name: string | null;
    }
  | {
      phase: "finished";
      index: number;
      status: AgentStepStatus;
      duration_ms: number;
      observation: string;
    };

export interface NextWeekPlanAgentInput {
  message: string;
  startDate: string;
  endDate: string;
  exerciseId?: string | null | undefined;
  profile?: PlanProfileContext | null | undefined;
  preferences?: PlanPreferences | null | undefined;
  exerciseCatalog?: PlanExerciseCatalogItem[] | undefined;
  planAdherence?: PlanAdherenceContext | null | undefined;
}

export interface NextWeekPlanAgentDeps {
  /** Executes a deterministic training tool by name; returns the raw tool result. */
  runTool: (toolName: string, args: unknown) => Promise<unknown>;
  /** Retrieves knowledge chunks for the synthesis step. */
  retrieve: (query: string) => Promise<RetrievedKnowledgeChunk[]>;
  /** Optional live step callback for SSE streaming. */
  onStep?: ((event: AgentStepEvent) => void | Promise<void>) | undefined;
  /** Injectable clock for deterministic step durations in tests. */
  now?: (() => number) | undefined;
}
