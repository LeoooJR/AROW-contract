import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";

import Ajv from "ajv";
import addFormats from "ajv-formats";
import { Milestone } from "@arow/contract/domain/milestone";
import { MilestoneId } from "@arow/contract/domain/milestone-id";
import { RailwaySectionId } from "@arow/contract/domain/railway-section-id";
import { parseMilestoneLabel } from "@arow/contract/domain/kilometric-position";

/** Supply the json needed by the fixture. */
function json(path) {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
}

const railway = json("../schemas/railway-v1.schema.json");
const exchange = json("../schemas/exchange-v1.schema.json");
const fixtures = json("../fixtures/exchange-v1.json");
const ajv = new Ajv({ strict: true, allErrors: true });
addFormats(ajv);
const validate = ajv.addSchema(railway).compile(exchange);

test("every supported wire message type has a passing fixture", /** Exercise this regression case for every supported wire message type has a passing fixture. */ () => {
  for (const { name, message } of fixtures.valid) {
    assert.equal(
      validate(message),
      true,
      `${name}: ${ajv.errorsText(validate.errors)}`,
    );
  }
  assert.deepEqual(
    new Set(
      fixtures.valid.map(
        /** Project the records to the fields compared by the fixture. */ ({
          message,
        }) => message.type,
      ),
    ),
    new Set(exchange.properties.type.enum),
  );
});

test("incompatible shapes fail while additive fields remain readable", /** Exercise this regression case for incompatible shapes fail while additive fields remain readable. */ () => {
  for (const { name, message } of fixtures.invalid) {
    assert.equal(validate(message), false, name);
  }
  const sample = fixtures.valid.find(
    /** Keep this assertion or setup step scoped to its surrounding case. */ ({
      name,
    }) => name === "simulation.location.set",
  ).message;
  assert.equal(
    validate({
      ...sample,
      extension: true,
      payload: { ...sample.payload, extension: "added" },
    }),
    true,
  );
});

test("neutral railway fixture has the same identity and coordinates in the domain", /** Exercise this regression case for neutral railway fixture has the same identity and coordinates in the domain. */ () => {
  const { section_id, milestone_id, milestone } = json(
    "../fixtures/railway-v1.json",
  );
  assert.equal(ajv.getSchema(railway.$id)(milestone), true);
  const section = new RailwaySectionId(
    milestone.line_code,
    milestone.section_rank,
  );
  const id = new MilestoneId(section, milestone.position_m);
  assert.equal(section.value, section_id);
  assert.equal(id.value, milestone_id);
  const { lat, lon } = milestone.coordinates;
  const point = new Milestone({
    id,
    label: milestone.label,
    coordinates: { latitude: lat, longitude: lon },
  });
  assert.deepEqual(point.toGeoJSON().geometry.coordinates, [lon, lat]);
  assert.equal(
    parseMilestoneLabel("001+100").positionMeters,
    parseMilestoneLabel("1+100").positionMeters,
  );
  assert.equal(parseMilestoneLabel("9007199254740+992"), undefined);
  assert.throws(
    /** Run the rejected case at the package boundary. */ () =>
      new MilestoneId(section, Number.MAX_SAFE_INTEGER + 1),
  );
  assert.throws(
    /** Run the rejected case at the package boundary. */ () =>
      new RailwaySectionId("001000", Number.MAX_SAFE_INTEGER + 1),
  );
  assert.throws(
    /** Run the rejected case at the package boundary. */ () =>
      new Milestone({ id, label: "000+053", coordinates: point.coordinates }),
    /must agree/,
  );
});
