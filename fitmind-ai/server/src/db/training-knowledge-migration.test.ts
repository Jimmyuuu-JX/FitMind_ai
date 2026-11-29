import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import { trainingKnowledgeChunks } from "../services/rag/training-knowledge-corpus.js";

interface Wording {
  chunk: string;
  title: string;
}

interface DeloadMigration {
  DELOAD_CHINESE_WORDING: Wording;
  DELOAD_SEED_WORDING: Wording;
  down: (pgm: never) => void;
  up: (pgm: never) => void;
}

// Migrations are plain JS for node-pg-migrate; loaded by URL so the type
// checker does not need declarations for them.
const {
  DELOAD_CHINESE_WORDING,
  DELOAD_SEED_WORDING,
  down: rewordDeloadDown,
  up: rewordDeloadUp,
} = (await import(
  pathToFileURL(
    resolve(
      process.cwd(),
      "server/migrations/20261129090000_word_deload_knowledge_in_chinese.js",
    ),
  ).href
)) as DeloadMigration;

/** Runs a data migration step and returns the SQL it issued. */
function recordSql(step: (pgm: never) => void): string {
  const statements: string[] = [];
  step({ sql: (statement: string) => statements.push(statement) } as never);
  return statements.join("\n");
}

describe("training knowledge migration", () => {
  it("uses a raw jsonb expression for empty chunk tags", async () => {
    const source = await readFile(
      resolve(
        process.cwd(),
        "server/migrations/20260606090000_create_training_knowledge_tables.js",
      ),
      "utf8",
    );

    expect(source).toContain(`default: pgm.func("'[]'::jsonb")`);
    expect(source).not.toContain(`default: "'[]'::jsonb"`);
  });

  it("adds pgvector-backed nullable embedding columns in the vector migration", async () => {
    const source = await readFile(
      resolve(
        process.cwd(),
        "server/migrations/20260607090000_add_knowledge_chunk_embeddings.js",
      ),
      "utf8",
    );

    expect(source).toContain("CREATE EXTENSION IF NOT EXISTS vector");
    expect(source).toContain('type: "vector(1024)"');
    expect(source).toContain("embedding_model");
    expect(source).toContain("embedded_at");
    expect(source).not.toContain("USING hnsw");
    expect(source).not.toContain("USING ivfflat");
  });

  it("adds a stable upsert key for imported knowledge chunks", async () => {
    const source = await readFile(
      resolve(
        process.cwd(),
        "server/migrations/20260607100000_add_knowledge_chunk_upsert_index.js",
      ),
      "utf8",
    );

    expect(source).toContain("knowledge_chunks");
    expect(source).toContain("document_id");
    expect(source).toContain("chunk_index");
    expect(source).toContain("unique: true");
    expect(source).not.toContain("USING hnsw");
    expect(source).not.toContain("USING ivfflat");
  });

  it("rewords the seeded 减量周 entry only where it still holds the seed wording", () => {
    const upSql = recordSql(rewordDeloadUp);

    // Guarded on the exact seed wording, so edited or re-imported rows stay.
    expect(upSql).toContain(`kd.title = '${DELOAD_SEED_WORDING.title}'`);
    expect(upSql).toContain(`kc.chunk_text = '${DELOAD_SEED_WORDING.chunk}'`);
    expect(upSql).toContain(`AND title = '${DELOAD_SEED_WORDING.title}'`);
    expect(upSql).toContain(`chunk_text = '${DELOAD_CHINESE_WORDING.chunk}'`);
    expect(upSql).toContain(`SET title = '${DELOAD_CHINESE_WORDING.title}'`);
    // A stale vector would no longer match the text.
    expect(upSql).toContain("embedding = NULL");
    // Rebuilt from its parts: 「减量周」 is also in the tags and the text, so
    // replacing it as a substring would garble the search text.
    expect(upSql).toContain("concat_ws(");
    expect(upSql).not.toContain("replace(");
    // The chunk is updated while the document still has its old title.
    expect(upSql.indexOf("UPDATE knowledge_chunks")).toBeLessThan(
      upSql.indexOf("UPDATE knowledge_documents"),
    );

    const downSql = recordSql(rewordDeloadDown);
    expect(downSql).toContain(`kd.title = '${DELOAD_CHINESE_WORDING.title}'`);
    expect(downSql).toContain(`SET title = '${DELOAD_SEED_WORDING.title}'`);
  });

  it("starts from what the seed migration wrote and ends at the corpus wording", async () => {
    const seed = await readFile(
      resolve(
        process.cwd(),
        "server/migrations/20260606090000_create_training_knowledge_tables.js",
      ),
      "utf8",
    );
    expect(seed).toContain(`title: "${DELOAD_SEED_WORDING.title}"`);
    expect(seed).toContain(`"${DELOAD_SEED_WORDING.chunk}"`);

    const corpusEntry = trainingKnowledgeChunks.find(
      (chunk) => chunk.id === "deload",
    );
    expect(corpusEntry).toMatchObject({
      chunk_text: DELOAD_CHINESE_WORDING.chunk,
      title: DELOAD_CHINESE_WORDING.title,
    });
    // English queries still find it through the tags.
    expect(corpusEntry?.tags).toContain("deload");
    expect(DELOAD_CHINESE_WORDING.title).not.toMatch(/[A-Za-z]/u);
    expect(DELOAD_CHINESE_WORDING.chunk).not.toMatch(/[A-Za-z]/u);
  });
});
