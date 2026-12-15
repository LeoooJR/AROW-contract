# AROW-contract

The shared railway reference and device exchange contract for
[AROW Desktop](https://github.com/LeoooJR/AROW) and
[AROW Mobile](https://github.com/LeoooJR/AROW-mobile).

- [Railway reference and app adoption](docs/reference-data.md)
- [Desktop and Mobile exchange v1.0](docs/protocol-v1.md)

## Build and verify

Run these commands from the contract checkout with Node.js 24 and npm.

```sh
npm ci
npm test
npm run reference:build -- artifacts/pinned
python3 scripts/check-reference.py artifacts/pinned
```

The build downloads the pinned source files, verifies their hashes, and
publishes a SQLite database, normalized line GeoJSON, import report, and
checksum manifest into a new output directory. Generated assets are ignored
by Git. The Python check requires Python 3.12 or newer and verifies the bundle
through the standard SQLite driver. Expect **1,056 sections**, **1,043 line
geometries**, and **371,734 milestones**. The report accounts for **181**
unsupported PK rows and **908** discarded duplicate rows.

If the Desktop checkout is a sibling directory, its read-only source files
can generate the same bundle offline.

```sh
npm run reference:build -- artifacts/offline ../AROW/src/core/geo/statics
python3 scripts/check-reference.py artifacts/offline --legacy-desktop ../AROW/src/core/geo/statics/pk.sqlite
```

The checker finds `001000:1:52` with label `000+052` and can audit the
coordinates and identities of old Desktop records. Each build takes a new
destination. An input hash or validation failure leaves the destination
unpublished.

## Repository layout

| Path | Owns |
| --- | --- |
| [src/domain](src/domain) | Railway, section and milestone identities and invariant checks |
| [src/reference](src/reference) | SQLite schema, queries, record validation and GeoJSON |
| [src/preparation](src/preparation) | Pinned SNCF import, duplicate audit, and verified bundle generation |
| [schemas](schemas) and [fixtures](fixtures) | Portable railway and exchange contracts and conformance examples |

`npm pack` builds an installable TypeScript archive with the domain,
reference, schemas, and fixtures available through package exports. Mobile
installs this archive through its npm lockfile. Its asset commands use the
Node-only exports under `@arow/contract/node/`. Desktop integration and
live exchange remain future work.

Python consumers can use the generated SQLite and GeoJSON bundle plus the
JSON schemas without a JavaScript runtime.
