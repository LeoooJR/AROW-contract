# AROW-contract

## Update downstream consumers

For every contract change, check the impact on the sibling consumers
`../AROW-mobile` and `../AROW` (Desktop). Read each checkout's `AGENTS.md`
before editing it. Build affected release artifacts from the same committed
revision.

### Mobile

1. If the change affects the package, its runtime behavior, or the reference
   assets, run the contract tests and version the package. Run `npm pack` from
   the committed release revision. Follow the packaging procedure in Mobile's
   `vendor/README.md`.
2. Update Mobile's vendored archive, package pin, lockfile, and provenance
   together. Adapt affected callers and verify the reference assets. Keep the
   existing dataset revision and device database filename when the generated
   assets match.
3. Verify a clean Mobile install, the affected tests, and the EAS archive
   post-install hook. Apply Mobile's validation guide to any runtime behavior
   affected by the change.

### Desktop

1. If the change affects the Python package or reference bundle, build the
   wheel and update Desktop's vendored wheel, `pyproject.toml`, `uv.lock`,
   bundle, and provenance together. Keep the existing schema and dataset
   revision when the generated assets match.
2. Run `uv sync --locked --dev` in a clean Desktop checkout. Verify the
   bundle and affected CLI and map tests. Use MockAdb for GUI checks.

Report the result for each consumer. If a change has no downstream effect,
say why. If a checkout or check is unavailable, name the pending work.

## Keep both implementations aligned

Change shared application behavior in TypeScript and Python together. Add or
update the expected fixtures and the operation inventory when the behavior or
API changes. Both implementations must pass the same fixtures and differential
checks before release. Run `npm run check:resources` to verify the packaged SQL,
schemas, snapshot metadata, and Unicode tables. Use the existing TypeScript
importer for reference generation.

Version the wheel and npm archive together. See [Build and verify](README.md#build-and-verify)
for the wheel and parity commands.
