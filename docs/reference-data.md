# Railway reference and adoption

The build accepts the pinned SNCF line GeoJSON and Latin-1 semicolon-separated
PK CSV. `src/preparation/import/resources.ts` pins both source hashes. The
same hashes apply to offline inputs and downloads. The importer validates
coordinates and matching line/rank fields, taking the rank from `LIGNE` when
the dedicated field is blank. Every marker type is eligible. A supported PK has
kilometre digits, a plus sign, and three metre digits, with a value between zero
and JavaScript's maximum safe integer. For a repeated numerical identity, the
first occurrence in source order supplies the retained label and coordinates.
The report records both rows of each collision and every unsupported PK.

| Concept                 | Canonical value                                                | SQLite fields                          |
| ----------------------- | -------------------------------------------------------------- | -------------------------------------- |
| Railway                 | Six-digit line code, including leading zeroes                  | `code_ligne`                           |
| Section                 | Line code and positive rank, such as `001000:1`                | `code_ligne`, `rg_troncon`             |
| Recorded milestone      | Section and non-negative metre position, such as `001000:1:52` | Section key, `position_m`              |
| PK label                | Original source spelling, such as `000+052`                    | `label`                                |
| Position                | WGS84 decimal degrees                                          | `latitude`, `longitude`                |
| Infrastructure metadata | Optional GAIA ID and railway type for a section with geometry  | `idgaia`, `type_ligne`, `has_geometry` |

A six-digit line code groups one or more ranked sections. `railway_sections`
includes geometry-only sections and sections discovered through recorded
milestones. `kilometric_points` contains every retained point. GeoJSON has one
feature for each geometric section. Its feature ID is the section key.
Its geometry is a LineString or MultiLineString, with `[longitude, latitude]`
positions and optional altitude. Its five properties are `code_ligne`,
`rg_troncon`, `lib_ligne`, `idgaia`, and `type_ligne`. The two apps can
share these shapes through the generated GeoJSON.

Recorded endpoints are the lowest and highest retained positions. They are
null on an empty section and coincide on a single-point section. A position
inside the range may have no recorded point. Neighbours are exact lower and
higher recorded PKs within the same section. Milestone counts and one-based
ordinals use retained rows. The visibility class orders points by alignment
to 1,000 m, 500 m, 100 m, then all other positions. Mobile's zoom thresholds
remain a presentation choice.

The bundle `manifest.json` records SHA-256 for the SQLite, GeoJSON, and audit
report, plus schema version and dataset revision. SQLite also records its
schema version in `PRAGMA user_version`. At adoption, both applications should
pin the same contract commit and bundle revision. For new source bytes, update
the pins and expected summary and increment the data revision. For a breaking
SQLite layout change, increment its schema version and update both consumers.
Keep wire major/minor negotiation independent of data releases.

The Mobile asset check compares each GeoJSON section's identity, name, railway
type, and GAIA ID with its SQLite row. It can verify these fields offline using
only the two bundled runtime files.

The flat-file installer publishes validated files under the
`.railway-database-install.lock` directory in the output folder. Read the
installed files after the installer succeeds. If rollback fails, the error
identifies the staging directory containing the retained backups. Recover the
previous set before removing the lock and retrying. Each backup filename
includes its original output filename.

## Adopt on Mobile

Use the built `@arow/contract` TypeScript package for IDs, records, domain
models, and SQLite queries. The queries keep existing bindings and field
names. Package the bundle's `railway_reference.sqlite` and
`lignes-par-type.geojson` in the paths required by Mobile. Keep Expo's database
copy and versioned device filename, native simulation, and map interactions in
Mobile. The contract handles domains and assets without Expo dependencies.

## Adopt on Desktop

Use Python's standard SQLite driver to read the same schema with parameterized
queries. Resolve the exact line/rank/position tuple. Convert the normalized
GeoJSON geometry to Desktop's preferred map representation. Look up GAIA
where a legacy selection provides it. Desktop's Pandera schema for raw
SNCF geometry expects extra source columns, so its adapter must adopt the
five-property canonical schema. Stations and the existing geometric proximity
check are Desktop concerns.

Desktop's legacy `pk.sqlite` uses integer kilometre as part of a primary key.
For an old selection, resolve the legacy row with its saved line and
kilometre, then parse the row's actual PK label. For example, line `984000`
section 1 has legacy `km = 1` with label `1+100`, which maps to `1100` metres.
Avoid multiplying the legacy key by 1,000. For native integer-kilometre
searches after adoption, define the desired filtering in Desktop and keep
precise PK identity in saved selections.

The compatibility audit against Desktop revision `ce00c4c` found 36,812
legacy rows. Every row matched a canonical point by PK, with identical labels.
One row had a fractional-kilometre label. For 229 matches, at least one
coordinate differed by more than `1e-10` degrees. A Desktop migration must
make an explicit choice when a saved target differs from the canonical
coordinate. Keep saved coordinates available during that decision and run
Desktop's proximity checks against the canonical geometry before switching its
lookup. The audit compares identities and coordinates and leaves the legacy
database read-only.

## Use the functional API

Use `@arow/contract/reference/repository` for catalogue reads, exact point
lookup, bounds, neighbours, and visible points. Supply an async SQLite
adapter with `getFirstAsync(sql, ...parameters)` returning a raw row or
`null`, and `getAllAsync(sql, ...parameters)` returning raw rows. The
library binds the query parameters and validates the results. Choose
visibility classes from `@arow/contract/reference/milestone-visibility-class`
for your map's density policy.

Catalogue assembly preserves first-seen line order. To use Mobile's French
catalogue order, pass the results through `sortRailwaysByName` from
`@arow/contract/reference/railway-search`. The same module exports an opt-in
code sort and name or code-prefix search.

Use `@arow/contract/domain/milestone-input` to parse a pasted PK, sanitize
fields, classify a candidate against a section's range, or compute a
kilometre step. A ready candidate is suitable for exact lookup. The library
returns the bounds for an out-of-range value so callers can render their
own feedback.

The `@arow/contract/geography/*` exports cover angle and longitude
normalization, viewport bounds, GeoJSON positions, and display formatting.
The formatters preserve Mobile's five decimals, west-label choice, and
French accuracy text. Use `@arow/contract/reference/feature-decoding` for
milestone and section identities from rendered GeoJSON features.
