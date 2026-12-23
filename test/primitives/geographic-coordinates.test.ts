import assert from "node:assert/strict";
import { test } from "node:test";
import { each } from "../cases.ts";

import { createGeographicCoordinates } from "../../src/typescript/geographic-coordinates.ts";

each([
  [-90, -180],
  [90, 180],
  [0, 0],
])(
  "accepts inclusive coordinate bounds %p, %p",
  /** Require support for inclusive coordinate bounds. */ function verifyAcceptsInclusiveCoordinateBounds(
    latitude: number,
    longitude: number,
  ): void {
    assert.deepEqual(createGeographicCoordinates({ latitude, longitude }), {
      latitude,
      longitude,
    });
  },
);

each([
  [91, 0],
  [-91, 0],
  [0, 181],
  [0, -181],
  [NaN, 0],
  [0, NaN],
  [Infinity, 0],
  [-Infinity, 0],
  [0, Infinity],
  [0, -Infinity],
])(
  "rejects invalid coordinates %p, %p",
  /** Require rejection of invalid coordinates. */ function verifyRejectsInvalidCoordinates(
    latitude: number,
    longitude: number,
  ): void {
    assert.throws(
      /** Invoke the operation with the invalid input under test. */ (): import("../../src/typescript/geographic-coordinates.ts").GeographicCoordinates =>
        createGeographicCoordinates({ latitude, longitude }),
      {
        message: new RegExp("Geographic coordinates are invalid"),
      },
    );
  },
);

test("creates a frozen coordinate-only copy without altering the input", /** Verify that the implementation creates a frozen coordinate-only copy without altering the input. */ function verifyCreatesAFrozenCoordinateOnlyCopyWithout(): void {
  const input = { latitude: 45, longitude: 4, heading: 30 };
  const coordinates = createGeographicCoordinates(input);
  assert.notEqual(coordinates, input);
  assert.deepEqual(coordinates, { latitude: 45, longitude: 4 });
  assert.equal(Object.isFrozen(coordinates), true);
  assert.equal(Object.isFrozen(input), false);
  input.latitude = 46;
  assert.equal(coordinates.latitude, 45);
  assert.deepEqual(input, { latitude: 46, longitude: 4, heading: 30 });
});

test("includes the supplied error context", /** Verify that the implementation includes the supplied error context. */ function verifyIncludesTheSuppliedErrorContext(): void {
  assert.throws(
    /** Invoke the operation with the invalid input under test. */ (): import("../../src/typescript/geographic-coordinates.ts").GeographicCoordinates =>
      createGeographicCoordinates(
        { latitude: NaN, longitude: 0 },
        "Test coordinates",
      ),
    { message: new RegExp("Test coordinates are invalid") },
  );
});
