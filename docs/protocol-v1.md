# Desktop and Mobile exchange v1.0

Desktop and Mobile have yet to implement live exchange. The
[exchange schema](../schemas/exchange-v1.schema.json) defines the envelope and
message payloads. Register the [railway schema](../schemas/railway-v1.schema.json)
by its `$id` before compiling the exchange schema. Both schemas use JSON Schema
Draft 7. Enable `date-time` validation. The
[conformance fixtures](../fixtures/exchange-v1.json) cover every message type,
including rejected inputs. They are independent message examples.

## Authority and message flow

Desktop owns operator intent and wanted simulation state. Mobile owns
readiness, execution, and the reported applied state. An authenticated
session binds the peers to the addressed `device_id`. IDs are opaque and
bounded, and `sent_at` is a UTC timestamp ending in `Z`. Correlated replies
carry the original request's `message_id`. Mutation results also echo its
simulation ID and sequence. A state query carries a null sequence. Its reply
reports the revision in `payload.latest_sequence`.

| Desktop sends | Mobile replies | Meaning |
| --- | --- | --- |
| `peer.hello` | `peer.hello.result` | Desktop advertises its versions. Mobile selects the highest exact common version or returns `INCOMPATIBLE_VERSION`. |
| `peer.capabilities.request` | `peer.capabilities` | Report platform capabilities and current readiness. |
| `simulation.configure`, `simulation.start`, `simulation.location.set`, `simulation.pause`, `simulation.resume`, `simulation.stop`, `simulation.delete` | `command.result` | Request a change to one simulation. |
| `simulation.state.request` | `simulation.state.snapshot` | Report one simulation, including an explicit unknown state. |
| `peer.state.request` | `peer.state.snapshot` | Report negotiated version, readiness, and the current retained simulation, if any. |
| `heartbeat` | `heartbeat.result` | Check responsiveness without mutating simulation state. |

Mobile may also send unsolicited capabilities, simulation snapshots, and
`telemetry.status` updates after a platform or lifecycle change. Mobile may
send `telemetry.location` when enabled. Its `kind` distinguishes a provider
observation, an effective app-visible reading, and an applied mock sample.
A provider observation carries no guarantee about the physical device location.
An applied mock sample identifies its simulation. A status message includes a
simulation ID when it carries that simulation's state.

The coordinates in configure and location updates are WGS84 decimal degrees.
The `lat` and `lon` keys identify axes independently of JSON property order.
A nullable `railway_position` adds context using `line_code`, `section_rank`,
and `position_m`. An optional `label` carries a matching source PK. Validate
the label's numerical value before sending it. Desktop resolves it against the
railway reference. Mobile applies the explicit coordinates and can accept a
valid target without the sender's reference snapshot.

## Lifecycle

Mobile v1 has one simulation slot and one location provider. Configure creates
or replaces an inactive simulation's target and reports `configured`.
Start applies the target and reports `running`. A location update replaces
the target of a configured, running, paused or stopped simulation. It applies
the new target immediately only in the running state. The target and applied
coordinates remain distinct, including after an execution failure.

Pause and resume are capability-gated. Pause suspends updates and retains the
target, and resume applies the latest accepted target. A snapshot indicates
whether the previous mock location remains active. A null
`mock_location_active` means its state could not be confirmed, and a null
`applied_location` means there is no verified applied point. Mobile reports
observed platform behavior even if that differs from the intended cleanup.

Stop explicitly requests whether to clear the last mock location
(`clear_mock_location`). Mobile releases simulation-owned resources and reports
cleanup failures, including a failure to clear when requested. A failed cleanup
can leave the provider state uncertain. Delete removes stopped or inactive
retained state. Deleting an absent simulation is a successful no-op. Commands
for a different retained simulation can be rejected as busy. Native readiness,
ownership, and lifecycle preconditions apply each time a command executes.

## Ordering and outcomes

1. Desktop allocates increasing safe-integer sequences for mutations within
   each simulation. Revision gaps are valid. A retry reuses the entire envelope.
2. Mobile checks message identity before execution and retains accepted
   revisions and terminal results across reconnects while it retains simulation
   state. Reusing an ID with different content yields `MESSAGE_ID_CONFLICT`.
   A lower, unrecognized revision yields `STALE_SEQUENCE`. A differing command
   at an accepted revision yields `SEQUENCE_CONFLICT`. A retry of an accepted
   revision must not repeat its side effect, even when only revision metadata
   remains. Mobile must bound retained message IDs and preserve enough revision
   information for deleted simulations during that retained session.
3. `received` is provisional. The terminal outcomes are `applied`,
   `rejected`, `failed`, and `superseded`. `duplicate` can carry the
   original terminal result. Desktop confirms success with `applied`, with
   a duplicate of that result, or with a reconciled snapshot that demonstrates
   the desired state. Structured errors have a stable code, human message, and
   retryability. Desktop treats a timeout as an unknown outcome.
4. After disconnect, Desktop preserves intent, negotiates again, and checks
   capabilities and the reconciliation snapshot before further mutations. If
   Mobile lost retained state through restart or cleanup, use a fresh simulation
   ID when re-establishing the simulation. A missed heartbeat only changes
   Desktop's assessment of connectivity. Late responses for superseded or
   deleted simulations cannot restore their state.

## Compatibility and transport

The bootstrap hello envelope uses `protocol_version: "1.0"` while this
bootstrap is supported. The version list advertises the bodies each peer can
actually process. After negotiation, both peers use the selected codec.
Additive fields may be ignored under a compatible codec. Adding message
types or capabilities requires advertising support before using them.
Changing existing semantics requires a new major version. Railway snapshot
versioning is independent.

A transport must bound message size and retries, authenticate the peer, and
authorize the addressed device and simulation before applying a command.
Validate decoded payloads and the relevant session, direction, and lifecycle
at the endpoints. Avoid logging credentials, hardware identifiers, or precise
locations. The wire schemas validate individual JSON objects. The rules above
also govern relationships between messages and execution over time.

## Changing the contract

If a message, field, lifecycle value, capability, or error code changes, assess
compatibility for both peers and update the schema and fixtures here. When
integrating the change, test both sender and receiver, including malformed
messages, duplicate or stale revisions, reconnects, timeouts, and unsupported
versions as applicable. Plan the rollout or negotiate support before sending
messages the other peer may not understand.
