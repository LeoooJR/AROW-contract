# AROW-contract

## Update downstream consumers

For every contract change, check the impact on the sibling consumers
`../AROW-mobile` and `../AROW` (Desktop). Read each checkout's `AGENTS.md`
before editing it. If a change affects a package, runtime behavior, or the
reference assets, follow [Adopt a reference release](docs/reference-data.md#adopt-a-reference-release)
to build the artifacts and update the affected consumers.

Report the result for each consumer. If a change has no downstream effect,
say why. If a checkout or check is unavailable, name the pending work.

## Keep both implementations aligned

Change shared application behavior in TypeScript and Python together. Add or
update the expected fixtures and the operation inventory when the behavior or
API changes. Both implementations must pass the same fixtures and differential
checks before release. Run `npm run check:resources` to verify the packaged SQL,
schemas, snapshot metadata, and Unicode tables. Use the existing TypeScript
importer for reference generation.

See [Python wheel and parity](README.md#python-wheel-and-parity) for the
wheel and parity commands.
