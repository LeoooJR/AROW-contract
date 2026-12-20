import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";

const MAX_UNICODE_CODE_POINT = 0x10ffff;

const [source, license] = process.argv.slice(2);
const bytes = readFileSync(source);
const hash = createHash("sha256").update(bytes).digest("hex");
if (
  process.versions.unicode !== "17.0" ||
  hash !== "2e1efc1dcb59c575eedf5ccae60f95229f706ee6d031835247d843c11d96470c"
) {
  throw new Error("Use Node with Unicode 17.0 and the pinned UnicodeData.txt");
}

const decomposition = {};
const combiningClass = {};
const lowercase = {};
for (const line of bytes.toString().trimEnd().split(/\r?\n/)) {
  const [hex, , , combining, , mapping, , , , , , , , lower] = line.split(";");
  const character = String.fromCodePoint(parseInt(hex, 16));
  if (mapping && !mapping.startsWith("<")) {
    decomposition[character] = String.fromCodePoint(
      ...mapping
        .split(" ")
        .map(
          /** Decode the hexadecimal parts in the upstream mapping field. */ (
            value,
          ) => parseInt(value, 16),
        ),
    );
  }
  if (combining !== "0") combiningClass[character] = Number(combining);
  if (lower) lowercase[character] = String.fromCodePoint(parseInt(lower, 16));
}
// Unicode's unconditional full lowercase mapping differs here from the simple mapping.
lowercase["İ"] = "i\u0307";

/** Store a Unicode property as contiguous ranges for compact, ordered lookup. */
function ranges(pattern) {
  const result = [];
  for (let point = 0; point <= MAX_UNICODE_CODE_POINT; point++) {
    if (pattern.test(String.fromCodePoint(point))) {
      const previous = result.at(-1);
      if (previous?.[1] === point - 1) previous[1] = point;
      else result.push([point, point]);
    }
  }
  return result;
}

const data = {
  version: "17.0.0",
  decomposition,
  combiningClass,
  lowercase,
  cased: ranges(/\p{Cased}/u),
  caseIgnorable: ranges(/\p{Case_Ignorable}/u),
};
const target = new URL("../src/python/arow_contract/data/", import.meta.url);
writeFileSync(
  new URL("search-unicode.json", target),
  `${JSON.stringify(data)}\n`,
);
copyFileSync(license, new URL("../licenses/UNICODE.txt", import.meta.url));
