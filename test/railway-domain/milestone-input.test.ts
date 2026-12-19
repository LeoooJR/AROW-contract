import assert from "node:assert/strict";
import { test, describe } from "node:test";

import { Railway } from "../../src/typescript/domain/railway.ts";

import {
  parsePastedMilestone,
  sanitizeMilestonePart,
  stepMilestoneKilometer,
  validateMilestoneInput,
} from "../../src/typescript/domain/milestone-input.ts";

function createSection() {
  return new Railway({
    code: "893000",
    name: "Ligne test",
    sections: [
      {
        geometry: { status: "absent" },
        milestoneRange: {
          maximumLabel: "509+000",
          maximumPositionMeters: 509_000,
          minimumLabel: "508+000",
          minimumPositionMeters: 508_000,
        },
        sectionRank: 1,
      },
    ],
  }).sections[0];
}

describe("milestone input", () => {
  test("parses pasted production PK values", () => {
    assert.deepEqual(parsePastedMilestone("PK 509+000"), {
      kilometer: "509",
      metric: "000",
    });
    assert.equal(parsePastedMilestone("509+00"), undefined);
  });

  test("validates complete inputs against section bounds", () => {
    const section = createSection();
    assert.notEqual(section, undefined);
    assert.deepEqual(
      validateMilestoneInput(section?.milestoneRange, "509", "000"),
      {
        positionMeters: 509_000,
        status: "ready",
      },
    );
    assert.partialDeepStrictEqual(
      validateMilestoneInput(section?.milestoneRange, "507", "000"),
      {
        status: "out-of-range",
      },
    );
    assert.deepEqual(
      validateMilestoneInput(section?.milestoneRange, "508", "500"),
      {
        positionMeters: 508_500,
        status: "ready",
      },
    );
    assert.deepEqual(
      validateMilestoneInput(section?.milestoneRange, "509", "00"),
      {
        status: "incomplete",
      },
    );
  });

  test("preserves pasted PK text and the range error for oversized inputs", () => {
    const kilometer = "9007199254740";
    assert.deepEqual(parsePastedMilestone(`${kilometer}+992`), {
      kilometer,
      metric: "992",
    });
    assert.partialDeepStrictEqual(
      validateMilestoneInput(createSection()?.milestoneRange, kilometer, "992"),
      {
        status: "out-of-range",
      },
    );
  });

  test("does not resolve sections without milestone availability", () => {
    const section = new Railway({
      code: "008000",
      name: "Ligne 008000",
      sections: [{ geometry: { status: "absent" }, sectionRank: 1 }],
    }).sections[0];

    assert.deepEqual(
      validateMilestoneInput(section?.milestoneRange, "1", "000"),
      {
        status: "incomplete",
      },
    );
  });
});

test("starts at the minimum, preserves supplied metres, and steps the numeric kilometre", () => {
  const range = {
    minimumLabel: "499+752",
    minimumPositionMeters: 499_752,
    maximumLabel: "511+600",
    maximumPositionMeters: 511_600,
  };
  assert.deepEqual(
    stepMilestoneKilometer(range, { kilometer: "", metric: "" }, 1),
    { kilometer: "499", metric: "752" },
  );
  assert.equal(
    stepMilestoneKilometer(range, { kilometer: "", metric: "751" }, 1),
    undefined,
  );
  assert.deepEqual(
    stepMilestoneKilometer(range, { kilometer: "", metric: "900" }, 1),
    { kilometer: "499", metric: "900" },
  );
  assert.deepEqual(
    stepMilestoneKilometer(range, { kilometer: "00499", metric: "752" }, 1),
    { kilometer: "500", metric: "752" },
  );
  assert.equal(
    stepMilestoneKilometer(range, { kilometer: "499", metric: "752" }, -1),
    undefined,
  );
  assert.equal(
    stepMilestoneKilometer(range, { kilometer: "510", metric: "601" }, 1),
    undefined,
  );
  assert.deepEqual(
    stepMilestoneKilometer(range, { kilometer: "510", metric: "600" }, 1),
    { kilometer: "511", metric: "600" },
  );
  assert.deepEqual(validateMilestoneInput(range, "512", "000"), {
    status: "out-of-range",
    range,
  });
  assert.deepEqual(parsePastedMilestone(" PK 00499+752 "), {
    kilometer: "00499",
    metric: "752",
  });
  assert.equal(sanitizeMilestonePart("0 1+2 3", 3), "012");
  assert.equal(sanitizeMilestonePart("0 1+2 3"), "0123");
});
