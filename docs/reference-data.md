# Railway reference

Use the railway reference to identify a recorded milestone, get its
coordinates, or draw a section. AROW-contract defines the identities, queries,
and generated assets used in both apps.

## What goes into the reference

The build accepts the pinned SNCF line GeoJSON and Latin-1 semicolon-separated
PK CSV and verifies the same hashes for offline inputs and downloads. The
hashes are in the [source configuration](../src/preparation/import/resources.ts).
The importer validates matching line and rank fields for supported PK rows,
taking the rank from `LIGNE` when the dedicated field is blank. Every marker
type is eligible.
A supported PK (point kilométrique) has kilometre digits, a plus sign, and
three metre digits. Its value must be a non-negative safe integer.

Within one section, `001+100` and `1+100` identify the same position. The
first CSV row supplies the retained label and coordinates. Reordering source
rows can therefore change which coordinates the import retains. The importer
validates retained coordinates and records both rows of each collision and
every unsupported PK in the import report.

## Identities and geometry

| Concept                 | Canonical value                                                | SQLite fields                        |
| ----------------------- | -------------------------------------------------------------- | ------------------------------------ |
| Railway                 | Six-digit line code, including leading zeroes                  | `code_ligne`                         |
| Section                 | Line code and positive rank, such as `001000:1`                 | `code_ligne`, `rg_troncon`           |
| Recorded milestone      | Section and non-negative metre position, such as `001000:1:52` | Section key, `position_m`           |
| PK label                | Original source spelling, such as `000+052`                    | `label`                              |
| Position                | WGS84 decimal degrees                                          | `latitude`, `longitude`              |
| Infrastructure metadata | Optional GAIA ID and railway type for a section with geometry  | `idgaia`, `type_ligne`, `has_geometry` |

Use a structured section or milestone ID for lookups and its serialized value
as a feature ID or string key. Display the source PK label and use the numeric
metre position for comparison.

A six-digit line code groups one or more ranked sections. `railway_sections`
includes geometry-only sections and sections discovered through recorded
milestones. `kilometric_points` contains every retained point. GeoJSON has one
feature for each geometric section. Its feature ID is the section key.
Its geometry is a LineString or MultiLineString, with `[longitude, latitude]`
positions and optional altitude. Its five properties are `code_ligne`,
`rg_troncon`, `lib_ligne`, `idgaia`, and `type_ligne`.

## Recorded points and section limits

Recorded endpoints are the lowest and highest retained positions. They are
null on an empty section and coincide on a single-point section. The recorded
range describes those two positions. A bounds lookup returns the endpoint
milestones, including their coordinates. A PK inside the range can still be
absent. Neighbour lookups return the nearest recorded PK on each side within
the same section. Section counts and one-based ordinals describe recorded
points even when a map hides some of them.

The generated database precomputes counts, ordinals, and endpoint references
so catalogue and point lookups can read the stored values without scanning a
section's points. The source geometry's PKD and PKF labels can differ from the
recorded limits, so the endpoint references come from the retained points.
The endpoint foreign keys are deferred so generation can insert sections
before points in one transaction. At commit the referenced points must exist.
The [asset validator](../src/preparation/snapshot/database-validation.ts)
also recomputes the derived values, including extrema, so a reference to the
wrong point fails validation.

## Map visibility

The visibility class records the first interval that divides a point's
position in metres. Classes 0, 1, and 2 correspond to 1,000 m, 500 m, and
100 m. Class 3 contains the remaining points. Viewport queries take a set of
eligible classes. Choose zoom thresholds in the app.

The database indexes class and coordinates for viewport queries. A covering
index would also store labels and ordinals. The narrower index saves bundle
space at the cost of fetching those values from the point table.

## Generate and validate a bundle

The bundle `manifest.json` records SHA-256 for the SQLite, GeoJSON, and audit
report, plus schema version and dataset revision. SQLite also records its
schema version in `PRAGMA user_version`. See [Build and verify](../README.md#build-and-verify)
for the commands and expected counts.

The offline asset validator uses the SQLite and GeoJSON files to compare each
GeoJSON section's identity, name, railway type, and GAIA ID with its SQLite row.

The flat-file installer holds a `.railway-database-install.lock` directory
while publishing the validated files. Read the installed files after the
installer succeeds. If rollback fails, the error
identifies the staging directory containing the retained backups. Recover the
previous set before removing the lock and retrying. Each backup filename
includes its original output filename.

## Adopt a reference release

### Build the release

1. Version the npm archive and Python wheel together. For new source bytes,
   update the source pins and expected summary and increment the data revision.
   For a breaking SQLite layout change, increment the schema version. Keep
   both reference versions and Mobile's device database filename for a
   package-only release with identical generated assets. The wire protocol
   has its own version.
2. From the same committed release revision, run `npm pack` and build the
   Python wheel and reference bundle. Run the contract and parity checks. See
   [Build and verify](../README.md#build-and-verify) and
   [Python wheel and parity](../README.md#python-wheel-and-parity).
3. Use that contract commit and reference revision for both consumers. Read
   each checkout's `AGENTS.md` before editing it. Adapt callers that use a changed
   public API and record the results for each app.

### Adopt in Mobile

1. In `../AROW-mobile`, replace the archive in `vendor/` and update its
   `file:` pin in `package.json` and the matching entry in `package-lock.json`.
   Update `vendor/README.md` with the archive name, contract revision, and
   SHA-256 digests of the source tree and archive.
2. Run `npm ci` in a clean checkout, then run `npm run database:setup` and
   `npm run database:check` with the newly installed package.
3. Run the affected tests and `npm run test:eas-archive` to verify the EAS
   post-install hook. Apply Mobile's `docs/agents/validation.md` to any
   affected runtime behavior.

For the source tree digest, hash the sorted Git-tracked paths in the release
revision. For each file feed its path, a null byte, its lowercase SHA-256
digest in hexadecimal, and a newline into the aggregate SHA-256.

### Adopt in Desktop

1. In `../AROW`, replace the wheel in `vendor/` and update its path in
   `pyproject.toml` and the matching entry in `uv.lock`. Install the generated
   bundle under `src/core/geo/statics/reference-v<schema>-r<data>/`. Update
   `src/core/geo/statics/README.md` with the contract revision, versions, wheel
   SHA-256, and bundle manifest SHA-256.
2. Run `uv sync --locked --dev` in a clean Desktop checkout. Verify the
   bundle and run the affected reference, CLI, and map tests. Use `MockAdb`
   for GUI checks.

## Use the functional API

Use `@arow/contract/reference/repository` for catalogue reads, exact point
lookup, bounds, neighbours, and visible points. Supply an async SQLite
adapter with `getFirstAsync(sql, ...parameters)` returning a raw row or
`null`, and `getAllAsync(sql, ...parameters)` returning raw rows. The
library binds the query parameters and validates the results. Choose
visibility classes from `@arow/contract/reference/milestone-visibility-class`
for your map's density policy.

Catalogue assembly preserves first-seen line order. Use
`sortRailwaysByName` or `sortRailwaysByCode` from
`@arow/contract/reference/railway-search` when you need an explicit order.
The same module provides search. A numeric query matches line-code prefixes.
A name query needs at least two characters after normalization and ranks
prefix matches ahead of other substring matches.

Use `@arow/contract/domain/milestone-input` to parse a pasted PK, sanitize
fields, classify a candidate against a section's range, or compute a
kilometre step. A ready candidate is suitable for exact lookup. The library
returns the bounds for an out-of-range value so callers can render their
own feedback.

The `@arow/contract/geography/*` exports cover angle and longitude
normalization, viewport bounds, GeoJSON positions, and display formatting.
The coordinate formatter uses five decimal places and accepts `O` or `W`
for west. The location descriptor uses `O` and adds French accuracy text.
Use `@arow/contract/reference/feature-decoding` to read milestone and section
identities from rendered GeoJSON features. For Python, see the
[wheel and repository example](../README.md#python-wheel-and-parity).

### TypeScript helper calls in 0.5.0

Pass `"ordinary"` or `"wrapped"` as the second argument to
`visibleMilestonesQuery` from `@arow/contract/reference/queries`. Use
`"wrapped"` when the viewport crosses the antimeridian. The repository
chooses the query mode from the bounds supplied to `findVisibleMilestones`.

Pass `{ colors: false }` to `duplicateFilterWarning` to suppress color,
or `{ colors: true }` to request it. Leaving the option unset uses the
terminal's color setting. `NO_COLOR` continues to suppress color.
