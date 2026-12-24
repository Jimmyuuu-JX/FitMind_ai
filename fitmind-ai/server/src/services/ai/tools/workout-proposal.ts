import { z } from "zod";

import { isExerciseAllowed } from "../../agent/next-week-plan-generator.js";
import { getAthleteProfile } from "../../athlete-profile-service.js";
import { searchDictionaryExercises } from "../../training/dictionary-service.js";
import { matchExercise } from "../../training/exercise-matching-service.js";
import type { AiToolDefinition } from "./tool-types.js";

export const PROPOSE_WORKOUT_TOOL_NAME = "propose_workout";

const argsSchema = z
  .object({
    title: z.string().trim().min(1).max(20),
    light: z.boolean().optional(),
    exercises: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(40),
            sets: z.number().int().min(1).max(8),
            reps: z.number().int().min(1).max(30),
          })
          .strict(),
      )
      .min(1)
      .max(10),
  })
  .strict();

/** A workout laid out for the user to open, change and start. Never saved. */
export interface WorkoutProposal {
  title: string;
  /** The user should lift less than usual; the app lowers its loads. */
  light: boolean;
  exercises: Array<{
    exercise_id: string;
    exercise_name: string;
    sets: number;
    reps: number;
  }>;
  /**
   * Names left out: unknown, or ruled out by the user's equipment or injuries.
   * The reason is not given, because the result goes to the model provider and
   * injury data must stay on this server.
   */
  left_out: string[];
}

/** What the server knows about the user that shapes a workout. */
export interface WorkoutProposalContext {
  /** Sets per exercise id lately, to prefer what the user already does. */
  recentSets: ReadonlyMap<string, number>;
  /** Equipment codes; empty means no restriction. */
  availableEquipment: string[];
  injuries: string[];
}

/**
 * Resolves the proposed exercise names against the dictionary.
 *
 * It writes nothing. Loads are left out on purpose: the app sets them from the
 * user's records with fixed rules, so the model cannot invent a weight here.
 *
 * @param args - Title, exercises with sets and reps, and whether to go light.
 * @param context - Recent training and limits of the user.
 * @returns The proposal with exercise ids.
 * @throws Error when nothing is left.
 */
export async function proposeWorkout(
  args: z.infer<typeof argsSchema>,
  context: WorkoutProposalContext,
): Promise<WorkoutProposal> {
  const dictionary = await searchDictionaryExercises({});
  const allowed = new Set(
    dictionary.items
      .filter((exercise) =>
        isExerciseAllowed(
          {
            equipment: exercise.equipment,
            movementPattern: exercise.movement_pattern,
            primaryMuscles: exercise.muscles
              .filter((muscle) => muscle.is_primary)
              .map((muscle) => muscle.code),
          },
          context.availableEquipment,
          context.injuries,
        ),
      )
      .map((exercise) => exercise.id),
  );
  const setsLately = (id: string): number => context.recentSets.get(id) ?? 0;
  const chosen = new Map<string, WorkoutProposal["exercises"][number]>();
  const leftOut: string[] = [];

  for (const { name, sets, reps } of args.exercises) {
    const best = matchExercise(name, dictionary.items)
      .candidate_exercises.filter((item) => allowed.has(item.exercise_id))
      .sort((a, b) => setsLately(b.exercise_id) - setsLately(a.exercise_id))[0];

    if (best === undefined) {
      leftOut.push(name);
    } else if (!chosen.has(best.exercise_id)) {
      chosen.set(best.exercise_id, {
        exercise_id: best.exercise_id,
        exercise_name: best.exercise_name,
        sets,
        reps,
      });
    }
  }

  if (chosen.size === 0) {
    throw new Error(`这些动作安排不了，换几个：${leftOut.join("、")}`);
  }

  return {
    title: args.title,
    light: args.light ?? false,
    exercises: [...chosen.values()],
    left_out: leftOut,
  };
}

/** Builds the tool; the caller supplies how to read recent training. */
export function createProposeWorkoutTool(
  recentSetsFor: (userId: string) => Promise<ReadonlyMap<string, number>>,
) {
  return {
    name: PROPOSE_WORKOUT_TOOL_NAME,
    description:
      "Lay out one workout for the user to open in the app. Resolves exercise names; saves nothing.",
    inputSchema: argsSchema,
    execute: async (context, args) => {
      const [recentSets, profile] = await Promise.all([
        recentSetsFor(context.userId),
        getAthleteProfile(context.userId),
      ]);

      return proposeWorkout(args, {
        recentSets,
        availableEquipment: profile?.availableEquipment ?? [],
        injuries: profile?.injuryConstraints ?? [],
      });
    },
  } satisfies AiToolDefinition<z.infer<typeof argsSchema>, WorkoutProposal>;
}
