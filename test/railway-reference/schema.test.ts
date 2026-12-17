import assert from "node:assert/strict";
import { test, describe } from "node:test";

import {
  columnReference,
  createTableSql,
  KILOMETRIC_POINTS_TABLE,
  primaryKeyColumns,
  projection,
  RAILWAY_SECTIONS_TABLE,
  tableColumn,
} from "../../src/typescript/reference/schema.ts";

describe("railway reference schema descriptors", () => {
  test("describes railway sections in database order", () => {
    assert.equal(RAILWAY_SECTIONS_TABLE.name, "railway_sections");
    assert.equal(RAILWAY_SECTIONS_TABLE.strict, true);
    assert.equal(RAILWAY_SECTIONS_TABLE.withoutRowId, true);
    assert.deepEqual(
      RAILWAY_SECTIONS_TABLE.columns.map((column) => ({
        name: column.name,
        nullable: column.nullable,
        primaryKeyPosition: column.primaryKeyPosition,
        type: column.type,
      })),
      [
        {
          name: "code_ligne",
          nullable: false,
          primaryKeyPosition: 1,
          type: "TEXT",
        },
        {
          name: "rg_troncon",
          nullable: false,
          primaryKeyPosition: 2,
          type: "INTEGER",
        },
        {
          name: "idgaia",
          nullable: true,
          primaryKeyPosition: undefined,
          type: "TEXT",
        },
        {
          name: "lib_ligne",
          nullable: false,
          primaryKeyPosition: undefined,
          type: "TEXT",
        },
        {
          name: "type_ligne",
          nullable: true,
          primaryKeyPosition: undefined,
          type: "TEXT",
        },
        {
          name: "first_recorded_position_m",
          nullable: true,
          primaryKeyPosition: undefined,
          type: "INTEGER",
        },
        {
          name: "last_recorded_position_m",
          nullable: true,
          primaryKeyPosition: undefined,
          type: "INTEGER",
        },
        {
          name: "has_geometry",
          nullable: false,
          primaryKeyPosition: undefined,
          type: "INTEGER",
        },
        {
          name: "milestone_count",
          nullable: false,
          primaryKeyPosition: undefined,
          type: "INTEGER",
        },
      ],
    );
    assert.deepEqual(
      primaryKeyColumns(RAILWAY_SECTIONS_TABLE).map(({ name }) => name),
      ["code_ligne", "rg_troncon"],
    );
  });

  test("describes milestone identity and its section foreign key", () => {
    assert.deepEqual(
      primaryKeyColumns(KILOMETRIC_POINTS_TABLE).map(({ name }) => name),
      ["code_ligne", "rg_troncon", "position_m"],
    );
    assert.deepEqual(KILOMETRIC_POINTS_TABLE.foreignKeys, [
      {
        columns: ["code_ligne", "rg_troncon"],
        referencedColumns: ["code_ligne", "rg_troncon"],
        referencedTableName: "railway_sections",
      },
    ]);
  });

  test("builds qualified references and projections", () => {
    assert.notEqual(
      tableColumn(KILOMETRIC_POINTS_TABLE, "code_ligne").description.length,
      0,
    );
    assert.equal(
      columnReference(KILOMETRIC_POINTS_TABLE, "code_ligne", "point"),
      "point.code_ligne",
    );
    assert.equal(
      projection(KILOMETRIC_POINTS_TABLE, ["code_ligne", "label"], "point"),
      "point.code_ligne, point.label",
    );
    assert.throws(
      () => tableColumn(KILOMETRIC_POINTS_TABLE, "missing" as "code_ligne"),
      { message: new RegExp("Unknown column missing on kilometric_points") },
    );
  });

  test("freezes descriptors and deterministically renders the existing DDL", () => {
    assert.equal(Object.isFrozen(KILOMETRIC_POINTS_TABLE), true);
    assert.equal(Object.isFrozen(KILOMETRIC_POINTS_TABLE.columns), true);
    assert.equal(Object.isFrozen(KILOMETRIC_POINTS_TABLE.foreignKeys[0]), true);
    assert.equal(
      createTableSql(RAILWAY_SECTIONS_TABLE).includes(
        "CREATE TABLE railway_sections",
      ),
      true,
    );
    assert.equal(
      createTableSql(KILOMETRIC_POINTS_TABLE).includes(
        "FOREIGN KEY (code_ligne, rg_troncon)",
      ),
      true,
    );
    assert.equal(
      createTableSql(KILOMETRIC_POINTS_TABLE),
      createTableSql(KILOMETRIC_POINTS_TABLE),
    );
  });
});
