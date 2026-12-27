/**
 * What the user calls one workout, apart from the note about it.
 *
 * Null means the row is from before this column, when the note doubled as the
 * name; clients keep showing it that way. An empty string means the user left
 * the workout unnamed, so its note is only a note.
 *
 * @param {import("node-pg-migrate").MigrationBuilder} pgm
 */
export function up(pgm) {
  pgm.addColumn("workouts", {
    name: { type: "text", check: "char_length(name) <= 60" },
  });
}

/** @param {import("node-pg-migrate").MigrationBuilder} pgm */
export function down(pgm) {
  pgm.dropColumn("workouts", "name");
}
