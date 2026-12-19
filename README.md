# AROW-contract

AROW-contract defines the railway identities and reference data used by AROW
Desktop and Mobile. The apps consume the same reference through Python and
TypeScript packages. This repository also defines the planned device exchange.

- [Look up railway identities, import rules, and package APIs](docs/reference-data.md).
- [Update the reference in Mobile or Desktop](docs/reference-data.md#adopt-a-reference-release).
- [Implement or change the Desktop–Mobile exchange](docs/protocol-v1.md).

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
python3 scripts/check-reference.py artifacts/offline
```

The checker finds `001000:1:52` with label `000+052` and can audit the
coordinates and identities of old Desktop records. Each build takes a new
destination. An input hash or validation failure leaves the destination
unpublished.

## Repository layout

| Path                                        | Owns                                                                |
| ------------------------------------------- | ------------------------------------------------------------------- |
| [src/typescript](src/typescript)            | TypeScript domain, geography, validation, and reference APIs         |
| [src/python](src/python)                    | Python package for the same contract, including bundle validation    |
| [src/preparation](src/preparation)          | Pinned SNCF import, duplicate audit, and verified bundle generation  |
| [schemas](schemas) and [fixtures](fixtures) | Portable railway and exchange contracts and conformance examples    |

`npm pack` builds an installable TypeScript archive with the domain,
reference, schemas, and fixtures available through package exports. Asset
preparation and validation use the Node-only exports under `@arow/contract/node/`.

## Python wheel and parity

Build the Python 3.12+ wheel with `python -m pip wheel --no-deps --wheel-dir
artifacts/wheel .` from the repository root. Install the wheel with pip or uv.
Open the generated SQLite file with the Python API.

```python
from arow_contract.domain import MilestoneId, RailwaySectionId
from arow_contract.reference import RailwayReferenceRepository

section = RailwaySectionId("893000", 1)
with RailwayReferenceRepository("artifacts/pinned/railway_reference.sqlite") as db:
    milestone = db.find_milestone(MilestoneId(section, 509_000))
```

Use `arow_contract.snapshot.validate_reference_bundle(path)` to check the SQLite
and GeoJSON pair in a bundle directory. The wheel contains the schema and query
resources. The TypeScript importer supplies the separately distributed reference
bundle.

With the wheel installed, run `npm run test:parity -- artifacts/pinned`.
Set `AROW_PYTHON` to the interpreter that has the wheel if it differs from
`python3` on macOS and Linux or `python` on Windows. The check compares both
implementations against expected fixtures and generated inputs. With the bundle
path it also compares the reference catalogue and railway lookups.

Run `node scripts/sync-python-resources.mjs` after changing shared definitions.
The Unicode 17.0 tables come from the [Unicode Character Database](https://www.unicode.org/Public/17.0.0/ucd/UnicodeData.txt).
The table generator records the input checksum, and both packages include the
Unicode data license.
