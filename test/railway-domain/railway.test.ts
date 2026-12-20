import assert from "node:assert/strict";
import { test, describe } from "node:test";
import { each } from "../cases.ts";

import { Railway } from "../../src/typescript/domain/railway.ts";

const GEOMETRY = {
  gaiaId: "4718490e-6665-11e3-afff-01f464e0362d",
  railwayType: "Raccordement",
  status: "present",
} as const;

/** Prepare the create railway used by the surrounding test cases. */
function createRailway(): Railway {
  return new Railway({
    code: "340311",
    name: "Raccordement de Rouen-Martainville",
    sections: [
      { geometry: { status: "absent" }, sectionRank: 2 },
      {
        geometry: GEOMETRY,
        milestoneRange: {
          maximumLabel: "137+000",
          maximumPositionMeters: 137_000,
          minimumLabel: "136+000",
          minimumPositionMeters: 136_000,
        },
        sectionRank: 1,
      },
    ],
  });
}

describe("Railway", /** Exercise Railway across its supported and rejected inputs. */ function registerRailway(): void {
  test("owns sorted sections with immutable parent relationships", /** Exercise the case where owns sorted sections with immutable parent relationships. */ function verifyOwnsSortedSectionsWithImmutableParentRelationships(): void {
    const railway = createRailway();
    const [first, second] = railway.sections;

    assert.equal(railway.code, "340311");
    assert.equal(railway.name, "Raccordement de Rouen-Martainville");
    assert.deepEqual(
      railway.sections.map(
        /** Convert fixture values to the comparison shape used by this test. */ (
          section: import("../../src/typescript/domain/railway-section.ts").RailwaySection,
        ): number => section.sectionRank,
      ),
      [1, 2],
    );
    assert.equal(first?.railway, railway);
    assert.equal(second?.railway, railway);
    assert.equal(first?.kind, "railway-section");
    assert.equal(first?.id.value, "340311:1");
    assert.equal(first?.id.lineCode, railway.code);
    assert.equal(first?.id.sectionRank, 1);
    assert.deepEqual(first?.geometry, GEOMETRY);
    assert.deepEqual(second?.geometry, { status: "absent" });
  });

  test("canonicalizes numeric line identity", /** Exercise the case where canonicalizes numeric line identity. */ function verifyCanonicalizesNumericLineIdentity(): void {
    const railway = new Railway({
      code: 8_000,
      name: "Ligne 008000",
      sections: [{ geometry: { status: "absent" }, sectionRank: 1 }],
    });

    assert.equal(railway.code, "008000");
    assert.equal(railway.sections[0]?.lineCode, "008000");
  });

  test("rejects invalid aggregates and duplicate ranks", /** Require rejection of invalid aggregates and duplicate ranks. */ function verifyRejectsInvalidAggregatesAndDuplicateRanks(): void {
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): Railway =>
        new Railway({ code: "340311", name: "", sections: [] }),
      { message: new RegExp("Railway name must not be empty") },
    );
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): Railway =>
        new Railway({ code: "340311", name: "Ligne", sections: [] }),
      { message: new RegExp("Railway must contain at least one section") },
    );
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): Railway =>
        new Railway({
          code: "340311",
          name: "Ligne",
          sections: [
            { geometry: { status: "absent" }, sectionRank: 1 },
            { geometry: { status: "absent" }, sectionRank: 1 },
          ],
        }),
      {
        message: new RegExp("Railway 340311 contains duplicate section ranks"),
      },
    );
  });

  test("validates geometry metadata and milestone ranges", /** Verify that the implementation validates geometry metadata and milestone ranges. */ function verifyValidatesGeometryMetadataAndMilestoneRanges(): void {
    const absentGeometryWithMetadata = Object.assign(
      { status: "absent" as const },
      { gaiaId: "unexpected" },
    );
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): Railway =>
        new Railway({
          code: "340311",
          name: "Ligne",
          sections: [{ geometry: absentGeometryWithMetadata, sectionRank: 1 }],
        }),
      {
        message: new RegExp(
          "Railway section without geometry must not contain geometry metadata",
        ),
      },
    );
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): Railway =>
        new Railway({
          code: "340311",
          name: "Ligne",
          sections: [
            {
              geometry: { ...GEOMETRY, gaiaId: "" },
              sectionRank: 1,
            },
          ],
        }),
      {
        message: new RegExp(
          "Railway section geometry metadata must be complete",
        ),
      },
    );
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): Railway =>
        new Railway({
          code: "340311",
          name: "Ligne",
          sections: [
            {
              geometry: { status: "absent" },
              milestoneRange: {
                maximumLabel: "1+000",
                maximumPositionMeters: 1_000,
                minimumLabel: "2+000",
                minimumPositionMeters: 2_000,
              },
              sectionRank: 1,
            },
          ],
        }),
      { message: new RegExp("Railway section milestone range is invalid") },
    );
  });

  each([
    ["minimum", { minimumLabel: "135+000" }],
    ["maximum", { maximumLabel: "138+000" }],
  ])(
    "rejects a mismatched %s milestone-range label",
    /** Require rejection of a mismatched. */ function verifyRejectsAMismatched(
      _bound: string | { minimumLabel: string } | { maximumLabel: string },
      change: string | { minimumLabel: string } | { maximumLabel: string },
    ): void {
      assert.throws(
        /** Invoke the operation with the invalid input under test. */ (): Railway =>
          new Railway({
            code: "340311",
            name: "Ligne",
            sections: [
              {
                geometry: { status: "absent" },
                milestoneRange: {
                  maximumLabel: "137+000",
                  maximumPositionMeters: 137_000,
                  minimumLabel: "136+000",
                  minimumPositionMeters: 136_000,
                  ...change,
                },
                sectionRank: 1,
              },
            ],
          }),
        { message: new RegExp("Railway section milestone range is invalid") },
      );
    },
  );
});
