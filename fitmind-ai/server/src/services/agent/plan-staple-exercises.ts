/**
 * Exercises the weekly planner may introduce on its own, as starter picks or
 * as alternatives.
 *
 * The dictionary also holds machine-specific and advanced movements (rack
 * pulls, archer push-ups …) that a lifter logs by choice. Those enter a plan
 * only from that lifter's own history, so growing the dictionary never changes
 * what a newcomer is prescribed. Add a code here to let the planner suggest it.
 */
export const PLAN_STAPLE_EXERCISE_CODES: ReadonlySet<string> = new Set([
  "bench_press_barbell",
  "incline_bench_press_barbell",
  "bench_press_dumbbell",
  "incline_bench_press_dumbbell",
  "machine_chest_press",
  "cable_fly",
  "chest_fly_machine",
  "push_up_bodyweight",
  "dip_bodyweight",
  "shoulder_press_barbell",
  "shoulder_press_dumbbell",
  "seated_dumbbell_shoulder_press",
  "machine_shoulder_press",
  "lateral_raise_dumbbell",
  "front_raise_dumbbell",
  "rear_delt_fly_machine",
  "pull_up_bodyweight",
  "chin_up_bodyweight",
  "lat_pulldown_cable",
  "straight_arm_pulldown_cable",
  "barbell_row",
  "dumbbell_row",
  "t_bar_row",
  "seated_cable_row",
  "face_pull_cable",
  "barbell_back_squat",
  "barbell_front_squat",
  "leg_press_machine",
  "bulgarian_split_squat",
  "romanian_deadlift_barbell",
  "deadlift_barbell",
  "leg_curl_machine",
  "leg_extension_machine",
  "hip_thrust_barbell",
  "standing_calf_raise_machine",
  "barbell_curl",
  "dumbbell_curl",
  "hammer_curl_dumbbell",
  "triceps_pushdown_cable",
  "cable_crunch",
  "plank_bodyweight",
  "hanging_leg_raise",
  "russian_twist",
]);
