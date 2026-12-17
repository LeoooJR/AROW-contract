import assert from "node:assert/strict";
import { test } from "node:test";
import { each } from "../cases.ts";

import { MilestoneId } from "../../src/typescript/domain/milestone-id.ts";
import { RailwaySectionId } from "../../src/typescript/domain/railway-section-id.ts";

test("reuses its section ID and exposes canonical milestone identity", () => {
  const sectionId = new RailwaySectionId(1000, 2);
  const id = new MilestoneId(sectionId, 241_000);
  assert.equal(id.sectionId, sectionId);
  assert.equal(id.lineCode, "001000");
  assert.equal(id.sectionRank, 2);
  assert.equal(id.positionMeters, 241_000);
  assert.equal(id.value, "001000:2:241000");
  const equivalent = new MilestoneId(
    new RailwaySectionId("001000", 2),
    241_000,
  );
  assert.notEqual(equivalent, id);
  assert.equal(equivalent.value, id.value);
});

test("accepts position zero", () => {
  assert.equal(
    new MilestoneId(new RailwaySectionId(0, 1), 0).value,
    "000000:1:0",
  );
});

each([-1, 1.5, NaN, Infinity, -Infinity])(
  "rejects invalid position %p",
  (position) => {
    assert.throws(
      () => new MilestoneId(new RailwaySectionId(1000, 2), position),
      {
        message: new RegExp(
          "Milestone position must be a non-negative metre value",
        ),
      },
    );
  },
);

test("ID accessors cannot be reassigned", () => {
  const sectionId = new RailwaySectionId(1000, 2);
  const id = new MilestoneId(sectionId, 241_000);
  assert.equal(Reflect.set(sectionId, "lineCode", "893000"), false);
  assert.equal(Reflect.set(sectionId, "sectionRank", 3), false);
  assert.equal(Reflect.set(sectionId, "value", "893000:3"), false);
  assert.equal(
    Reflect.set(id, "sectionId", new RailwaySectionId(893000, 3)),
    false,
  );
  assert.equal(Reflect.set(id, "positionMeters", 0), false);
  assert.equal(Reflect.set(id, "value", "893000:3:0"), false);
  assert.equal(id.value, "001000:2:241000");
});
