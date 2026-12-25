/**
 * A set logged with its two sides apart: `weight_kg` is then the right side and
 * this is the left. Null means the sides were not logged apart.
 *
 * @param {import("node-pg-migrate").MigrationBuilder} pgm
 */
export function up(pgm) {
  pgm.addColumn("sets", {
    left_weight_kg: { type: "numeric(6,2)", check: "left_weight_kg >= 0" },
  });
}

/** @param {import("node-pg-migrate").MigrationBuilder} pgm */
export function down(pgm) {
  pgm.dropColumn("sets", "left_weight_kg");
}
