/**
 * The colour a user picked for one workout in the calendar and the lists.
 * Null means none was picked, and the app colours it by what was trained.
 *
 * @param {import("node-pg-migrate").MigrationBuilder} pgm
 */
export function up(pgm) {
  pgm.addColumn("workouts", {
    color: {
      type: "text",
      check:
        "color IN ('pink', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple')",
    },
  });
}

/** @param {import("node-pg-migrate").MigrationBuilder} pgm */
export function down(pgm) {
  pgm.dropColumn("workouts", "color");
}
