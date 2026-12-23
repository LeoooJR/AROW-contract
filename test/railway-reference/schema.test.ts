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

describe("railway reference schema descriptors", /** Exercise railway reference schema descriptors across its supported and rejected inputs. */ function registerRailwayReferenceSchemaDescriptors(): void {
  test("describes railway sections in database order", /** Exercise the case where describes railway sections in database order. */ function verifyDescribesRailwaySectionsInDatabaseOrder(): void {
    assert.equal(RAILWAY_SECTIONS_TABLE.name, "railway_sections");
    assert.equal(RAILWAY_SECTIONS_TABLE.strict, true);
    assert.equal(RAILWAY_SECTIONS_TABLE.withoutRowId, true);
    assert.deepEqual(
      RAILWAY_SECTIONS_TABLE.columns.map(
        /** Convert fixture values to the comparison shape used by this test. */ (
          column,
        ) => ({
          name: column.name,
          nullable: column.nullable,
          primaryKeyPosition: column.primaryKeyPosition,
          type: column.type,
        }),
      ),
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
      primaryKeyColumns(RAILWAY_SECTIONS_TABLE).map(
        /** Convert fixture values to the comparison shape used by this test. */ ({
          name,
        }):
          | "code_ligne"
          | "rg_troncon"
          | "idgaia"
          | "lib_ligne"
          | "type_ligne"
          | "first_recorded_position_m"
          | "last_recorded_position_m"
          | "has_geometry"
          | "milestone_count" => name,
      ),
      ["code_ligne", "rg_troncon"],
    );
  });

  test("describes milestone identity and its section foreign key", /** Exercise the case where describes milestone identity and its section foreign key. */ function verifyDescribesMilestoneIdentityAndItsSectionForeign(): void {
    assert.deepEqual(
      primaryKeyColumns(KILOMETRIC_POINTS_TABLE).map(
        /** Convert fixture values to the comparison shape used by this test. */ ({
          name,
        }):
          | "visibility_class"
          | "longitude"
          | "latitude"
          | "code_ligne"
          | "rg_troncon"
          | "position_m"
          | "label"
          | "position_in_section" => name,
      ),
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

  test("builds qualified references and projections", /** Exercise the case where builds qualified references and projections. */ function verifyBuildsQualifiedReferencesAndProjections(): void {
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
      /** Invoke the operation with the invalid input under test. */ (): import("../../src/typescript/reference/schema.ts").RailwayReferenceColumnDescriptor<"code_ligne"> =>
        tableColumn(KILOMETRIC_POINTS_TABLE, "missing" as "code_ligne"),
      { message: new RegExp("Unknown column missing on kilometric_points") },
    );
  });

  test("freezes descriptors and deterministically renders the existing DDL", /** Exercise the case where freezes descriptors and deterministically renders the existing DDL. */ function verifyFreezesDescriptorsAndDeterministicallyRendersTheExisting(): void {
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
