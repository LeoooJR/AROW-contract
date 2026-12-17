import assert from "node:assert/strict";
import { test } from "node:test";
import { each } from "../cases.ts";

import {
  formatCoordinate,
  formatGeographicCoordinates,
  formatLocationDescriptor,
} from "../../src/typescript/geography/location-format.ts";

each([
  [{ latitude: 45.74491, longitude: 4.86234 }, "45.74491 N · 4.86234 E"],
  [{ latitude: -12.5, longitude: -3.25 }, "12.50000 S · 3.25000 W"],
  [{ latitude: 0, longitude: 0 }, "0.00000 N · 0.00000 E"],
] as const)("formats technical map coordinates", (coordinates, expected) => {
  assert.equal(formatGeographicCoordinates(coordinates, "W"), expected);
});

test("formats hemispheres, zero, and five decimal places", () => {
  assert.equal(formatCoordinate(-45.123456, "N", "S"), "45.12346 S");
  assert.equal(formatCoordinate(0, "E", "O"), "0.00000 E");
  assert.equal(formatCoordinate(-0, "E", "O"), "0.00000 E");
});

test("preserves each caller's west label", () => {
  const coordinates = { latitude: 1, longitude: -2 };
  assert.equal(
    formatGeographicCoordinates(coordinates, "W"),
    "1.00000 N · 2.00000 W",
  );
  assert.equal(
    formatGeographicCoordinates(coordinates, "O"),
    "1.00000 N · 2.00000 O",
  );
});

each([
  [null, "précision indisponible"],
  [3.6, "précision 4 m"],
  [-3, "précision 0 m"],
] as const)("formats accuracy %s", (accuracy, label) => {
  assert.equal(
    formatLocationDescriptor({
      latitude: 1,
      longitude: -2,
      accuracy,
    }),
    `1.00000 N · 2.00000 O · ${label}`,
  );
});
