import { readFileSync, writeFileSync } from "node:fs";
import * as reference from "../src/typescript/reference/queries.ts";
import * as validation from "../src/preparation/snapshot/queries.ts";
import * as index from "../src/preparation/snapshot/point-display-metadata.ts";
import * as endpoints from "../src/preparation/snapshot/section-endpoints.ts";
import * as databaseVersion from "../src/typescript/reference/database-version.ts";
import { MILESTONE_DISPLAY_CLASSES } from "../src/typescript/reference/milestone-visibility-class.ts";
import {
  createTableSql,
  KILOMETRIC_POINTS_TABLE,
  RAILWAY_SECTIONS_TABLE,
} from "../src/typescript/reference/schema.ts";
import { EXPECTED_RAILWAY_SNAPSHOT } from "../src/preparation/snapshot/configuration.ts";

const directory = new URL("../src/python/arow_contract/data/", import.meta.url);
const check = process.argv.includes("--check");
function write(output, contents) {
  if (check) {
    if (readFileSync(output, "utf8") !== contents)
      throw new Error(`Regenerate ${output.pathname}`);
  } else writeFileSync(output, contents);
}

const unicode = JSON.parse(
  readFileSync(new URL("search-unicode.json", directory), "utf8"),
);
write(
  new URL("../src/typescript/reference/search-unicode.generated.ts", import.meta.url),
  `// Generated from the packaged Unicode tables by scripts/sync-python-resources.mjs.
export const unicode: {
  readonly version: string;
  readonly decomposition: Readonly<Record<string, string>>;
  readonly combiningClass: Readonly<Record<string, number>>;
  readonly lowercase: Readonly<Record<string, string>>;
  readonly cased: readonly (readonly [number, number])[];
  readonly caseIgnorable: readonly (readonly [number, number])[];
} = ${JSON.stringify(unicode)};
`,
);
const sql = Object.fromEntries(
  [reference, validation, index, endpoints].flatMap((module) =>
    Object.entries(module).filter(([, value]) => typeof value === "string"),
  ),
);
sql.visible = {
  ordinary: reference.visibleMilestonesQuery([], false),
  wrapped: reference.visibleMilestonesQuery([], true),
};
write(
  new URL("reference.json", directory),
  JSON.stringify(
    {
      version: databaseVersion,
      snapshot: EXPECTED_RAILWAY_SNAPSHOT,
      classes: MILESTONE_DISPLAY_CLASSES,
      pointIndexColumns: index.POINT_DISPLAY_INDEX_COLUMNS,
      tableSql: Object.fromEntries(
        [RAILWAY_SECTIONS_TABLE, KILOMETRIC_POINTS_TABLE].map((table) => [
          table.name,
          createTableSql(table),
        ]),
      ),
      sql,
    },
    null,
    2,
  ) + "\n",
);

for (const name of ["railway-v1.schema.json", "exchange-v1.schema.json"]) {
  write(
    new URL(name, directory),
    readFileSync(new URL(`../schemas/${name}`, import.meta.url), "utf8"),
  );
}
write(
  new URL("unicode-license.txt", directory),
  readFileSync(new URL("../licenses/UNICODE.txt", import.meta.url), "utf8"),
);
const version = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version;
const python = readFileSync(
  new URL("../pyproject.toml", import.meta.url),
  "utf8",
);
if (python.match(/^version = "([^"]+)"$/m)?.[1] !== version) {
  throw new Error("Python and npm package versions must match");
}
