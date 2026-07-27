import { describe, expect, test } from "vitest";
import schema from "./schema";

/**
 * S4 — API contract tests.
 *
 * Expected values below are hand-written literals taken from the previous
 * backend (reference/backend/convex) and the rewrite spec §2 — they are an
 * independent source of truth, never derived from the code under test.
 *
 * Function-surface expectations (args/returns of every public function) are
 * added phase by phase as the functions land; the schema contract lands first
 * because every later phase builds on it.
 */

type ExportedIndex = { indexDescriptor: string; fields: string[] };

function exportedTable(name: string): {
  indexes: ExportedIndex[];
  searchIndexes: { indexDescriptor: string }[];
} {
  // `export()` is how the CLI serializes a schema; it exists at runtime but
  // is not part of SchemaDefinition's public type surface.
  const { tables } = JSON.parse(
    (schema as unknown as { export(): string }).export(),
  );
  const table = tables.find(
    (t: { tableName: string }) => t.tableName === name,
  );
  if (!table) {
    throw new Error(`table ${name} missing from schema`);
  }
  return table;
}

describe("schema contract (spec §2)", () => {
  test("spaceItems has by_item_space, by_space, by_item and no by_user (Z1/Z9)", () => {
    const table = exportedTable("spaceItems");
    const byName = new Map(
      table.indexes.map((i) => [i.indexDescriptor, i.fields]),
    );
    expect(byName.get("by_item_space")).toEqual(["itemId", "spaceId"]);
    expect(byName.get("by_space")).toEqual(["spaceId"]);
    expect(byName.get("by_item")).toEqual(["itemId"]);
    expect(byName.has("by_user")).toBe(false);
  });

  test("items keeps by_user and the search_text search index", () => {
    const table = exportedTable("items");
    const byName = new Map(
      table.indexes.map((i) => [i.indexDescriptor, i.fields]),
    );
    expect(byName.get("by_user")).toEqual(["userId"]);
    expect(
      table.searchIndexes.map((i) => i.indexDescriptor),
    ).toEqual(["search_text"]);
  });

  test("spaces has by_user", () => {
    const table = exportedTable("spaces");
    expect(
      table.indexes.map((i) => i.indexDescriptor),
    ).toEqual(["by_user"]);
  });
});
