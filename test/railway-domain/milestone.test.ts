import assert from "node:assert/strict";
import { test, describe } from "node:test";
import { each } from "../cases.ts";

import { Milestone } from "../../src/typescript/domain/milestone.ts";
import { MilestoneId } from "../../src/typescript/domain/milestone-id.ts";
import { RailwaySectionId } from "../../src/typescript/domain/railway-section-id.ts";

const INPUT = {
  coordinates: { latitude: 45.74491, longitude: 4.86234 },
  label: "241+000",
  id: new MilestoneId(new RailwaySectionId(1000, 1), 241_000),
} as const;

describe("Milestone", /** Exercise Milestone across its supported and rejected inputs. */ function registerMilestone(): void {
  test("serializes its identity, preserved label and longitude-first coordinates as GeoJSON", /** Verify that the implementation serializes its identity, preserved label and longitude-first coordinates as GeoJSON. */ function verifySerializesItsIdentityPreservedLabelAndLongitude(): void {
    const milestone = new Milestone({ ...INPUT, label: "000241+000" });

    assert.deepEqual(milestone.toGeoJSON(), {
      type: "Feature",
      id: "001000:1:241000",
      geometry: { type: "Point", coordinates: [4.86234, 45.74491] },
      properties: {
        label: "000241+000",
        lineCode: "001000",
        sectionRank: 1,
        positionMeters: 241_000,
      },
    });

    milestone.toGeoJSON().geometry.coordinates[0] = 0;
    assert.deepEqual(milestone.coordinates, INPUT.coordinates);
    assert.equal(milestone.toGeoJSON().geometry.coordinates[0], 4.86234);
  });

  test("encapsulates milestone identity and values", /** Exercise the case where encapsulates milestone identity and values. */ function verifyEncapsulatesMilestoneIdentityAndValues(): void {
    const milestone = new Milestone(INPUT);

    assert.equal(milestone.kind, "milestone");
    assert.equal(milestone.id, INPUT.id);
    assert.equal(milestone.id.value, "001000:1:241000");
    assert.equal(milestone.id.sectionId.value, "001000:1");
    assert.equal(milestone.lineCode, "001000");
    assert.equal(milestone.sectionRank, 1);
    assert.equal(milestone.kilometer, 241);
    assert.equal(milestone.positionMeters, 241_000);
    assert.equal(milestone.label, "241+000");
    assert.deepEqual(milestone.coordinates, INPUT.coordinates);
    assert.equal(Object.isFrozen(milestone.coordinates), true);
  });

  each([
    ["empty label", { ...INPUT, label: "" }],
    ["mismatched label", { ...INPUT, label: "240+000" }],
    ["malformed label", { ...INPUT, label: "241+00" }],
    [
      "mismatched position",
      { ...INPUT, id: new MilestoneId(INPUT.id.sectionId, 240_000) },
    ],
    [
      "invalid latitude",
      { ...INPUT, coordinates: { latitude: 91, longitude: 0 } },
    ],
    [
      "invalid longitude",
      { ...INPUT, coordinates: { latitude: 0, longitude: 181 } },
    ],
  ])(
    "rejects an invalid %s",
    /** Require rejection of an invalid. */ function verifyRejectsAnInvalid(
      _description:
        | string
        | {
            label: string;
            coordinates: {
              readonly latitude: 45.74491;
              readonly longitude: 4.86234;
            };
            id: MilestoneId;
          }
        | {
            coordinates: { latitude: number; longitude: number };
            label: "241+000";
            id: MilestoneId;
          },
      input:
        | string
        | {
            label: string;
            coordinates: {
              readonly latitude: 45.74491;
              readonly longitude: 4.86234;
            };
            id: MilestoneId;
          }
        | {
            coordinates: { latitude: number; longitude: number };
            label: "241+000";
            id: MilestoneId;
          },
    ): void {
      assert.throws(
        /** Invoke the operation with the invalid input under test. */ (): Milestone =>
          new Milestone(input),
      );
    },
  );

  test("preserves the contextual coordinate error", /** Verify that the implementation preserves the contextual coordinate error. */ function verifyPreservesTheContextualCoordinateError(): void {
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): Milestone =>
        new Milestone({
          ...INPUT,
          coordinates: { latitude: NaN, longitude: 0 },
        }),
      { message: new RegExp("Milestone coordinates are invalid") },
    );
  });

  each([
    [-90, -180],
    [90, 180],
  ])(
    "accepts boundary coordinates %s, %s",
    /** Require support for boundary coordinates. */ function verifyAcceptsBoundaryCoordinates(
      latitude: number,
      longitude: number,
    ): void {
      assert.deepEqual(
        new Milestone({ ...INPUT, coordinates: { latitude, longitude } })
          .coordinates,
        { latitude, longitude },
      );
    },
  );
});
