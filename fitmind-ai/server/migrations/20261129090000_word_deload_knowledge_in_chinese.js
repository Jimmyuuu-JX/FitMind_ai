/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * The seeded 减量周 knowledge entry, before and after. Its title is shown to
 * users as 「参考：〈title〉」 and its text is quoted into answers, so both read
 * as plain Chinese. The tags keep "deload", so English queries still find it.
 */
export const DELOAD_SLUG = "deload";

export const DELOAD_SEED_WORDING = {
  title: "Deload 减量周",
  chunk:
    "Deload 是在一段高负荷训练后主动降低训练量或强度，让身体恢复。它通常用于疲劳累积、表现下降或训练压力较高时。",
};

export const DELOAD_CHINESE_WORDING = {
  title: "减量周",
  chunk:
    "减量周是在一段高负荷训练后主动降低训练量或强度，让身体恢复。它通常用于疲劳累积、表现下降或训练压力较高时。",
};

/**
 * @param {string} value
 * @returns {string} A SQL string literal
 */
function literal(value) {
  return `'${value.replaceAll("'", "''")}'`;
}

/**
 * Rewords the entry from one wording to the other.
 *
 * Only a row that still holds exactly the `from` wording changes, so an entry
 * re-imported or edited since is left alone, and running it twice is a no-op.
 * The search text is rebuilt the way both the seed migration and
 * `buildKnowledgeSearchText` build it: title, category, text and tags joined
 * by spaces. (Replacing substrings would not do: 「减量周」 also occurs in the
 * tags and the text.) The chunk's embedding is cleared because it no longer
 * matches the text; keyword search still finds the entry, and
 * `embed:knowledge` redoes the vector where embeddings are in use.
 *
 * @param {import('node-pg-migrate').MigrationBuilder} pgm
 * @param {{ title: string, chunk: string }} from
 * @param {{ title: string, chunk: string }} to
 * @returns {void}
 */
function reword(pgm, from, to) {
  pgm.sql(`
    UPDATE knowledge_chunks AS kc
    SET
      chunk_text = ${literal(to.chunk)},
      search_text = concat_ws(
        ' ',
        ${literal(to.title)},
        kd.category,
        ${literal(to.chunk)},
        (
          SELECT string_agg(btrim(tag.value), ' ' ORDER BY tag.position)
          FROM jsonb_array_elements_text(kc.tags)
            WITH ORDINALITY AS tag(value, position)
          WHERE btrim(tag.value) <> ''
        )
      ),
      embedding = NULL,
      embedding_model = NULL,
      embedded_at = NULL
    FROM knowledge_documents AS kd
    WHERE kd.id = kc.document_id
      AND kd.slug = ${literal(DELOAD_SLUG)}
      AND kd.title = ${literal(from.title)}
      AND kc.chunk_index = 0
      AND kc.chunk_text = ${literal(from.chunk)};

    UPDATE knowledge_documents
    SET title = ${literal(to.title)}
    WHERE slug = ${literal(DELOAD_SLUG)}
      AND title = ${literal(from.title)};
  `);
}

/**
 * Word the seeded 减量周 knowledge entry in plain Chinese.
 *
 * @param {import('node-pg-migrate').MigrationBuilder} pgm
 * @returns {void}
 */
export const up = (pgm) => {
  reword(pgm, DELOAD_SEED_WORDING, DELOAD_CHINESE_WORDING);
};

/**
 * Put the seed wording back (same guards, in reverse).
 *
 * @param {import('node-pg-migrate').MigrationBuilder} pgm
 * @returns {void}
 */
export const down = (pgm) => {
  reword(pgm, DELOAD_CHINESE_WORDING, DELOAD_SEED_WORDING);
};
