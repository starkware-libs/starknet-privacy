# Changelog

## Unreleased

### Fixed

- An operation built with a reused registry and `autoDiscover.notes` no longer loses track of
  unspent notes. Note discovery resumed from the registry's cursor, which returns only notes past
  it, so with `IndexerDiscoveryProvider` a note from a new sender replaced the token's older notes
  in the registry, and a note arriving on a channel the cursor already covered was never found.
  Both failed with `Insufficient balance` while the funds were there. The compiler now scans notes
  from the start on every discovery, still sending the cursor's block for reorg detection, and
  clears the registry notes of a discovered token the scan finds none for. Each such operation
  costs a full note scan.

## 0.14.4-RC.2

### Breaking

- `starknet-devnet` is now an optional peer dependency (`^0.11.0`) instead of a dependency, so
  consumers no longer install it or its archive-extraction dependencies (`decompress`, with
  GHSA-mp2f-45pm-3cg9 and related advisories). Install it yourself to use `Devnet` from
  `/testing`; the rest of `/testing` loads and bundles without it, and spawning a `Devnet`
  without it throws an error naming the missing package.

### Changed

- `zod` moves to `^4.6.6` (GHSA-mrhx-c7xc-m3w5 has no fix in 3.x).
- `starknet` accepts `^10.5.0` instead of exactly `10.5.0`. Tested on 10.5.0 and 10.8.0.

## 0.14.4-RC.1

No SDK change. The version tracks the release. The transaction prover it talks to
(`transaction-prover:PRIVACY-0.14.4-RC.1`) changes what a `starknet_proveTransaction`
caller can see:

- A transaction that uses a builtin the prover does not support (`ecdsa`, `range_check96`,
  `add_mod`, `mul_mod`) is rejected before proving with JSON-RPC error `1002`. The SDK
  surfaces it as a `ProvingServiceError` and does not retry it.
- `starknet_specVersion` reports `0.10.4`, up from `0.10.3-rc.2`.
- The prover serves `GET /metrics`, and `GET /health` now returns `503` while the prover
  is saturated. `isHealthy()` calls `starknet_specVersion`, so it is unaffected.

## 0.14.4-RC.0

### Breaking

- Mock proof facts (`buildProofFacts`, `simulate()`, `CallMockProofProvider`) now use the Starknet
  0.14.4 values (`PROOF2`, program hash `0x53f6c9fc…`, Blake config hash), which mainnet accepts.
  A 0.14.2 node, including the `testing` Devnet on starknet-devnet v0.8, rejects them; SDK devnet
  tests now need starknet-devnet v0.10.1. Reproducing the old output takes all three
  `ProofFactsConfig` overrides, with the Pedersen config hash computed by the caller.

### Added

- `ProofFactsConfig` overrides the proof version, program hash and config hash. Pass it to
  `buildProofFacts`, `CallMockProofProvider` (`proofFactsConfig`) or `simulate({ proofFactsConfig })`.

## 0.14.3-RC.8

No SDK change. The version tracks the release. The discovery service it talks to now scans the
withdrawal gap between note blocks in budget-bounded windows, so a `fetchHistory` page may return
zero transactions with `historyComplete: false`, or more than `maxTransactions`. Both were always
possible on the wire and `fetchHistory` passes them through unchanged. Keep paginating until
`historyComplete` is `true`. The service rejects `maxTransactions: 0` with `400 INVALID_REQUEST`.

## 0.14.3-RC.7

### Changed

- `delegateOpenNoteDepositor` now documents the revised `Delegated` rule. The pool screens the
  addresses the depositor's invoke returns after its deposits, or the depositor itself when the
  invoke returns none, so a `Delegated` target driven through a plain invoke is no longer exempt.
- The proof interceptor can block with two more reasons, `unknown_delegated_depositor` and
  `undeposited_open_notes`. `screeningErrorFromProvingError` leaves them unmapped, like
  `multiple_screening_subjects` and `shadow_account_undetermined`. They are terminal for the
  transaction as built but say nothing about the address, so they reach the caller as the prover's
  own error.

## 0.14.3-RC.6

### Added

- `screeningErrorFromProvingError` maps `screening_policy_unavailable` to `ScreeningUnavailable`:
  the pool's policy list is as much a screening dependency as the screener, so a read the
  interceptor could not complete is transient. The interceptor's `multiple_screening_subjects`
  and `shadow_account_undetermined` are deliberately left
  unmapped — terminal for the transaction as built, but silent about the address, so reporting them
  as `ScreeningRejected` would tell a caller they are sanctioned.
- `shadowAccountPartialCommitment`, `shadowAccountCommitment`, `shadowAccountAddress` and
  `PRIMER_CLASS_HASH`, the shadow account derivation as pure functions, so a caller holding the raw
  felts can predict a shadow account's address without deploying it or reading the chain.
  `shadowAccountAddress` returns the address as a felt in hex with no leading zeros — the spelling
  addresses are compared and transmitted in; the two commitments are hash inputs and stay felts.
  `shadowAccounts(dapp).partialCommitment()` / `.commitment(nonce)` now delegate to them, and a
  committed cross-language vector pins all three against the anonymizer's Cairo.
- Regenerated `ShadowAccountAnonymizerABI` against the anonymizer's new
  `privacy_invoke_with_computation` return shape, `(Span<OpenNoteDeposit>, Span<ContractAddress>)`.
  The invoke now returns the shadow account its deposits passed through, which is the address the
  pool screens for them. Calldata is unchanged, so code that only builds invoke calldata is
  unaffected.
- `exemptOpenNoteDepositor(admin, provider, pool, depositor)` and
  `delegateOpenNoteDepositor(admin, provider, pool, depositor)` in `starknet-privacy-sdk/testing`,
  which list a depositor as screening-exempt, or as providing the addresses to screen, on a devnet
  pool. A harness deploying its own executor needs this, or its deposits revert with
  `SCREENING_REQUIRED`. `openNoteScreeningPolicyOf(provider, pool, depositor)` reads a policy back.
- Regenerated `PrivacyPoolABI` and `PoolContractInterface` for the pool's open-note screening
  policies: `get_open_note_screening_policy` / `set_open_note_screening_policy`, carrying an
  `OpenNoteScreeningPolicy` of `Required` (screen the depositor, the default), `Exempt` (screening
  waived) or `Delegated` (the depositor provides the addresses). `MockPoolContract` answers
  `Required`.
- `generate-pool-interface` now maps Cairo enums to the `CairoCustomEnum` type starknet.js
  actually returns, instead of falling back to `unknown`.

### Changed

- `ScreeningRejected` and `ScreeningUnavailable` messages drop their `Deposit` prefix. The screened
  address is no longer always a deposit's depositor: it may be the shadow account an interaction
  runs through, or an invoke target the pool requires screening for.

### Fixed

- `PoolContractInterface` was missing `get_screener_public_key` and `get_version`, which the pool
  has exposed all along; `MockPoolContract` now implements them.

### Breaking

- The pool's boolean depositor block list is retired: `is_open_note_depositor_blocked` /
  `set_open_note_depositor_blocked` are gone from the ABI, and from `MockPoolContract`. No policy
  rejects a depositor; one the screener refuses simply gets no attestation.

## 0.14.3-RC.5

### Fixed

- `SimplePrivateTransfers.withdraw(token, recipient, amount)` keeps the change with the sender.
  Withdrawing a fixed amount selects every note the sender holds for that token, and the surplus is
  now created as a private note owned by the sender instead of the withdrawal recipient — the
  recipient receives only the requested amount, publicly. `withdraw(token, recipient, All)` is
  unchanged, and still moves nothing — it requests the surplus without an action to select notes
  for the token, so no notes are selected and no withdrawal is emitted. See the `TODO` on that
  branch in `src/simple-private-transfers.ts`.

### Breaking

- Sub-accounts are called **shadow accounts** across the TypeScript surface. `SubAccount` →
  `ShadowAccount`, `SubAccountsBuilder` → `ShadowAccountsBuilder`, `SubAccountAnonymizerABI` →
  `ShadowAccountAnonymizerABI`, the `createPrivateTransfers` config key
  `subAccountAnonymizerAddress` → `shadowAccountAnonymizerAddress`, and the builder namespace
  `build().subaccounts(dappName)` → `build().shadowAccounts(dappName)` (also now camelCase).

- The Cairo contract is renamed to match: package `sub_account_anonymizer` →
  `shadow_account_anonymizer`, contract `SubAccountAnonymizer` → `ShadowAccountAnonymizer`, views
  `get_sub_accounts` / `get_sub_account` / `get_sub_account_class_hash` → `get_shadow_accounts` /
  `get_shadow_account` / `get_shadow_account_class_hash`, struct `SubAccountInfo` →
  `ShadowAccountInfo`, event `SubAccountDeployed` → `ShadowAccountDeployed`. **The renamed views
  and event change their selectors and event keys**, so this SDK requires an anonymizer upgraded to
  the new class; it cannot read a pre-upgrade instance. `privacy_compute` and
  `privacy_invoke_with_computation` are unchanged — the privacy pool dispatches those by hardcoded
  selector. Historical `SubAccountDeployed` events keep the old key, so indexers reading across the
  upgrade must match both.

- Node-provider fields are named `node`, not `provider`: `SimulateOptions.provider` →
  `SimulateOptions.node` (`builder.simulate({ node })`) and `DevnetEnvironment.provider` →
  `DevnetEnvironment.node` (`env.node`) on the `/testing` surface. `provider` is reserved for the
  proving / discovery / viewing-key providers, so a bare `provider` no longer means the node.

### Added

- `get_shadow_accounts` takes a trailing `until_undeployed: bool`: when true the view stops at the
  first undeployed nonce and returns only the contiguous deployed prefix, when false it resolves
  every nonce in the range.

### Changed

- `starknet` dependency pinned to 10.5.0 (was `^10.0.0-beta.6`), matching the version the client
  package needs for its `STRK20_*` wallet-api types. With one version across sdk/client/e2e their
  `ProviderInterface` declarations line up, so a node can be passed between the packages without a
  cast.
- Testing: `CallMockProofProvider` now compiles a signed invocation by simulating it as a real
  `__execute__` invoke and reading the server actions out of the L2-to-L1 message the pool emits,
  instead of calling the `compile_actions` view and validating the signature itself with a
  tx-hash-only `is_valid_signature` call. The pool therefore runs `assert_valid_signature`, so every
  accepted signature form (custom validation / SN tx hash / SNIP-12 `CallSet` hash) is honored exactly
  as on-chain and CallSet or custom-signature accounts (e.g. `Snip12CallSetSigner`,
  `Eip712CallSetSigner`) prove correctly against a devnet pool. This also removes the hand-rolled
  transaction-hash reconstruction, since the node now computes it. Fee simulation
  (`validateSignature: false`) and unsigned mock invocations still use the plain `compile_actions`
  view, which performs no signature check. Requires a node whose channel supports
  `simulateTransaction`.

## 0.14.3-RC.4

### Added

- Exported `SubAccountAnonymizerABI` from the package entry point, so downstream packages can
  read the anonymizer (e.g. its `get_sub_accounts` view) against a single generated ABI source.
- Sub-accounts: `transfers.build().subaccounts(dappName)` returns a `SubAccountsBuilder` (hung off the
  builder so a sub-account `invoke` shares the builder's `ExecuteOptions`/context). `invoke(nonce, { calls })`
  queues a `ComputeAndInvoke` against the sub-account anonymizer — `computeAdditionalData = [dappName, nonce]`
  and `invokeAdditionalData` compiled from the dapp `calls` via the generated anonymizer ABI — and returns the
  builder so the caller can add the open-note creation and `.execute()`. `dappName` accepts a felt or
  a short string. Requires the new `subAccountAnonymizerAddress` field on the `createPrivateTransfers`
  config; calling `subaccounts(...)` without it throws. `identify()` and `deployed()` on the builder
  are declared but not yet implemented.
- Sub-accounts: `invoke(nonce, { calls, collectPolicy })` now takes an optional `collectPolicy`
  applied to every open note the invoke settles — `{ type: "all" }`, `{ type: "diff" }`, or
  `{ type: "exact"; amount }` (the `exact` variant requires an `amount`); defaults to
  `{ type: "all" }`. Exported the `CollectPolicy` type.
- `@starkware-libs/starknet-privacy-sdk/signers` subpath export: `Snip12CallSetSigner`
  and `Eip712CallSetSigner` (starknet.js `SignerInterface` implementations for authorizing
  privacy-pool invocations with legacy SN wallets and `Eth712Account` / EVM wallets), plus the
  `computeCallSetHash` / `computeCallSet712Hash` golden-vector oracles. Both signers accept an
  optional `additionalData` bound into the signed `CallSet` message (empty by default, matching
  the pool). SDK core stays signer-agnostic.

### Fixed

- Sub-accounts: `invoke` now encodes the anonymizer `OpenNote.collect_policy` field. It was omitted
  before — which only compiled because the committed `SubAccountAnonymizerABI` was stale (missing
  `collect_policy`), and would have produced calldata the anonymizer rejects. The ABI is regenerated
  to include `collect_policy`.

## 0.14.3-RC.3

### Breaking

- Removed pool-mode selection: the screening attestation `Option` suffix is now
  always appended to `apply_actions` calldata, so the SDK only supports
  screening-capable pools (whose `apply_actions` takes the trailing
  `Option<ScreeningAttestation>` parameter). Class-hash detection, the
  `PoolCapabilityMode` export, and the `poolMode` override on
  `createPrivateTransfers()` are gone; pre-screening pools now revert on
  calldata arity.
- Testing: `createCompatibilityAliceTransfers()` is renamed to
  `createUnattestedAliceTransfers()` — with pool-mode selection removed it can
  no longer omit the attestation suffix; it now sends `Option::None`, which the
  screening pool still rejects for deposits (`SCREENING_REQUIRED`).

## 0.14.3-RC.2

### Changed

- Opening a channel to a new recipient no longer issues a second
  `discoverChannels("total-only")` request. The recipient-discovery walk already
  runs to the sentinel, so it now returns the outgoing-channel count, and the
  compiler reuses that count as the new channel's index — halving the outgoing
  discovery work on that path. Providers whose targeted discovery stops short of
  the sentinel (e.g. on-chain `ContractDiscovery`) still fall back to the
  dedicated count query.

### Fixed

- `discoverChannels("total-only")` now paginates outgoing channel discovery to
  the sentinel instead of issuing a single request. A sender with at least
  `max_channels` (default 256) outgoing channels caps the first page before the
  sentinel, so the service returned no `total_n_channels`; the count surfaced as
  `undefined` and the compiler turned it into channel index `0`, producing a
  `NON_ZERO_VALUE` write-once collision when opening a channel to the next
  (e.g. 257th) recipient. The count is now derived once discovery completes, and
  a missing total after completion throws instead of being silently coerced.

## 0.14.3-RC.1

### Added

- Prove retries: `proveTransaction` now retries transient failures (prover
  service-busy `-32005` and HTTP 503) with exponential backoff. Configurable via
  a new `retry?: { maxRetries?; baseDelayMs? }` option on `ProvingServiceConfig`,
  `ProvingServiceProofProviderOptions`, and the `createPrivateTransfers`
  `provingProvider` config (defaults: 3 retries, 1s base → 1s/2s/4s; each
  backoff is capped at `MAX_PROVE_BACKOFF_MS` = 30s so a large `maxRetries`
  can't schedule an unbounded wait). Pass `{ maxRetries: 0 }` to disable, or
  raise the values to retry more before raising to the caller. Non-transient
  errors (invalid tx, screening rejection, network failure) still surface on the
  first attempt, and `getSpecVersion`/`isHealthy` never retry so health checks
  stay fast. The busy `-32005` code is retried on both the plain-fetch and OHTTP
  transports; an HTTP 503 is retried on plain fetch only. Exported the
  `ProvingRetryOptions` type and a new `ProvingServiceHttpError` (carries
  `status`) thrown for non-2xx HTTP responses on the plain-fetch transport.
- `simulate()` method on `PrivateTransfersInterface`, `PrivateTransfersBuilder`,
  and `TokenOperationsBuilder` for gas fee estimation without real proof
  generation.
- `SimulateOptions` type with a required `provider` (node provider the mock
  prover calls to build proof facts — the minimal `{ address, signer }` account
  carries none) and an optional `validateSignature` flag.
- Testing: exported `ScreeningCallMockProofProvider` from the `/testing` entry
  point. It extends `CallMockProofProvider` to sign each deposit's screening
  attestation with the canonical test screener key, so integration suites can
  drive a screening-capable pool's deposit path end to end.
- `computeAndInvoke` builder method on `PrivateTransfersBuilder`: queues a
  `ComputeAndInvoke` client action that, after the private operations, queries the
  target contract's `privacy_compute` (with the derived identity key and `computeAdditionalData`)
  and forwards its result plus `invokeAdditionalData` to `privacy_invoke_with_computation`. The
  call builder receives the same `{ openNotes, withdrawals, poolAddress }` as `invoke`.
  Mutually exclusive with `invoke` (one invoke-phase action per transaction). Supported
  by the `MockPoolContract` simulate flow.

### Changed

- `proveTransaction` no longer fails immediately on a transient prover error: by
  default it retries service-busy / HTTP 503 up to 3 times with exponential
  backoff (see Added). This adds up to ~7s of latency before a busy prover error
  surfaces; set `retry: { maxRetries: 0 }` to restore the previous fail-fast
  behavior.

### Breaking

- Privacy pool role-management ABI changed (`PrivacyPoolABI` regenerated). The
  `starkware_utils` upgrade replaced the monolithic `RolesComponent` with
  `CommonRolesComponent`, so the per-role typed selectors
  (`is_app_governor`/`register_app_governor`/`remove_security_governor`/…) are
  removed and replaced by the generic `grant_role(role, account)`,
  `revoke_role(role, account)`, `has_role(role, account)`, and `renounce(role)`
  taking a `Role` enum. Tooling that called the old role selectors must migrate.

## 0.14.3-RC.0

### Added

- Screening v2: `ProveTransactionResult.additional_data` (typed, optional)
  parsed from the prove response, carrying an optional `signature`
  (`ScreeningSignature`). Backward-compatible: responses without it parse
  unchanged; unknown fields are still rejected by the strict schema. Exported
  `AdditionalData` / `ScreeningSignature` types.
- Screening v2: `ScreeningRejected` (terminal — sanctioned address) and
  `ScreeningUnavailable` (transient — screener unreachable) error classes, plus
  `screeningErrorFromProvingError()` mapping the interceptor's opaque
  `address_blocked` / `screening_unavailable` reasons (JSON-RPC code 10000).
  Other code-10000 errors return `undefined` so the caller rethrows the
  original rather than mislabeling a transient fault as terminal.
- Screening v2: `apply_actions` calldata carries the screening attestation as a
  trailing Serde-encoded `Option` — `[0x1]` when absent, `[0x0, issued_at,
sig_r, sig_s]` when the prove response carries a signature (Cairo's `Option`
  Serde tags: `Some` = 0, `None` = 1). `Proof` gains an
  optional `additionalData` relaying the prove response's `additional_data`.
  Emitted **only against a screening-capable pool**, identified with zero RPC
  calls: the prove response's payload is headed by the pool's class hash, which
  the SDK looks up against the pinned class hashes of the deployed
  pre-screening pools on SN_MAIN and SN_SEPOLIA. A pinned
  hash gets today's calldata (no suffix); **any other class hash is treated as
  screening-capable**, so the SDK activates automatically when an upgraded
  pool deploys, and one SDK build is compatible with both pool versions.
- Screening v2: exported `PoolCapabilityMode`, and
  `createPrivateTransfers()` gains an optional `poolMode` override for
  deployments whose pool class hash isn't pinned (e.g. local devnet/test pools
  built from source).
- Screening v2 (testing): `ScreeningCallMockProofProvider` signs each deposit's
  screening attestation with the canonical fixture screener key, and
  `createCompatibilityAliceTransfers()` builds a compatibility-mode transfers
  object. The devnet suite deploys the screening-capable pool, exercises an
  attested deposit (screening mode), and asserts the pool rejects an un-attested
  deposit (compatibility mode).

## 0.14.2-RC.6

### Changed

- `createPrivateTransfers()` `account` parameter type relaxed from `Account` to `{ address, signer }`. A full starknet.js `Account` is structurally assignable, so existing callers compile unchanged. Smart wallets that need account-formatted signatures (e.g. owner + guardian merge) can now pass `{ address: account.address, signer: customProofSigner }` to override the signer used for proof invocations. Closes #718.

### Added

- `PrivateTransfersUser` interface (`{ address, signer }`) exported from `interfaces.ts` for callers who want to type their own minimal account shape.

## 0.14.2-RC.5

### Breaking

- Renamed `MockSwapHelper` to `MockSwapAnonymizer` in `@starkware-libs/starknet-privacy-sdk/testing` (and its `browser` re-export). Update imports accordingly.

### Fixed

- Fixed `INDEX_NOT_SEQUENTIAL` error when the paymaster fee token equals the swap output token (`toToken`) in a private swap. The compiler was emitting `CreateEncNote` at index N+1 before `CreateOpenNote` at index N for the same token. Note-creation actions are now accumulated in a single list in processing order instead of separate enc/open arrays.
- `OhttpClient` now builds the inner OHTTP request URL with a synthetic origin (`https://ohttp-target.invalid`) instead of `${gatewayUrl}${path}`. Previously, when `gatewayUrl` included a reverse-proxy path prefix (e.g. `https://api.example.com/discovery`), that prefix leaked into the encrypted inner request path and produced a 404 inside the OHTTP envelope (`OHTTP inner response /v1/sync/outgoing_state failed (404)`). The OHTTP gateway routes by path only, so the synthetic origin is inert; only the per-call `path` argument is used for routing.

## 0.14.2-RC.3

### Breaking

- Switch `starknet` dependency from custom fork (`starkware-libs/starknet.js#PRIVACY-0.14.2-RC.2`) to official `starknet@10.0.0-beta.6`
- `ProofInvocation` type now imports `INVOKE_TXN_V3` from `@starknet-io/starknet-types-0101` (was `@starknet-io/starknet-types-010`)
- Removed `@starknet-io/starknet-types-09` direct dependency (now resolved transitively via starknet)
- **Node.js >= 24** now required (due to `ohttp-ts` dependency using WebCrypto APIs)
- `fetchHistory` option renamed from `blockRef` to `blockIdentifier` (type: `BlockIdentifier`)
- `HistoryPage.blockRef` changed from `string` to `BlockIdentifier`
- `HistoryCursor.beginBlockNumber` is now optional (`undefined` on first page; server resolves from `block_ref`)

### Added

- OHTTP (Oblivious HTTP, RFC 9458) support for `IndexerDiscoveryProvider` — encrypts all discovery requests and responses at the application layer using HPKE, independent of TLS (#TBD)
  - Enable with `new IndexerDiscoveryProvider(url, contract, { ohttp: true })`
  - Optional key pinning via `{ ohttp: { publicKeyConfig: bytes } }` to skip `/ohttp-keys` fetch
  - Optional OHTTP relay support via `{ ohttp: { relayUrl: "..." } }` for client IP hiding; relay URL is used as-is (target API path is encrypted inside the OHTTP envelope)
  - Warns at construction time when `gatewayUrl` is plain HTTP and no key config is pinned (TOFU key discovery is vulnerable to MITM over unencrypted transport)
- Export `OhttpClient` class for advanced OHTTP usage outside `IndexerDiscoveryProvider`
- OHTTP envelope encryption support for `ProvingServiceProofProvider` — encrypts proving requests and decrypts compressed responses (decrypt-then-decompress)
  - Enable with `new ProvingServiceProofProvider(url, chainId, { ohttp: true })`
  - Same relay/key-pinning options as `IndexerDiscoveryProvider`
  - Also available via `ProofProviderConfig.ohttp` in `createPrivateTransfers()` factory
- Export `OhttpOption` type for reuse in consumer code
- `fee` action type in `classifyTransaction` for withdrawals to fee recipients (e.g. paymaster forwarder), distinct from regular withdrawals
- `ClassifyOptions.feeRecipients` parameter on `classifyTransaction` to identify fee recipient addresses
- `Note.created` is now populated by `IndexerDiscoveryProvider` from the discovery service's per-note `block_number` (slot's `last_update_block`), enabling clients to enforce the 10-block maturity rule before spending

### Changed

- `block_ref` in API models now accepts block hash (hex string), block number (integer), or tag (`"latest"`, `"pre_confirmed"`, `"l1_accepted"`). Wire format is backwards compatible — block hashes remain plain hex strings.
- `discoverNotes` and `discoverChannels` accept optional `blockIdentifier` param to pin discovery reads to a specific block
- Compiler passes `ExecuteOptions.provingBlockId` to discovery as `blockIdentifier`, ensuring discovery and proving use the same block state
- Switch devnet testing from `ProvingServiceProofProvider` to `CallMockProofProvider` with `--proof-mode none` (proofFacts validated, proof ignored)
- Run channel and note discovery concurrently during transaction compilation to reduce latency
- `ProofInvocationFactory` builds `INVOKE_TXN_V3` manually instead of using `RpcChannel.prototype.buildTransaction()` (removed in v10)
- `ProvingService.proveTransaction()` parameter type changed from `INVOKE_TXN_V3` to `ProofInvocation` (same underlying type)
- Remove devnet `getStarknetVersion` monkey-patch and `declareWithoutVersionCheck` workaround (starknet.js#1561 resolved in v10)
- Fee withdrawals no longer prevent `transferSelf` (reorganization) detection
- Fee withdrawals are excluded from incoming transfer actions (receiver doesn't see sender's fee)

### Dependencies

- Added `ohttp-ts` (RFC 9458 implementation by Cloudflare)

## 0.14.2-RC.2

### Added

- History endpoint support via `IndexerDiscoveryProvider.fetchHistory()` for paginated transaction history (#641)
- Classify history events into user-facing actions: deposits, withdrawals, transfers (#637)
- `invalidateProofNonceCache()` on `PrivateTransfersInterface` to clear the cached pool nonce and force a fresh fetch on the next call (#663)
- `nodeUrl` option on `ProofProviderConfig` to enable pool nonce fetching and caching in `ProvingServiceProofProvider` (#663)
- Execution continuation on previously created invocation (#643)

### Changed

- Remove `depositor` from Note storage layout (#661)
- Upgrade Scarb to 2.17.0-rc.4 (Sierra 1.8.0)

## 0.14.2-RC.1

### Breaking

- Rename npm package from `starknet-sdk` to `@starkware-libs/starknet-privacy-sdk`, published to GitHub Packages
- `PrivateTransfersBuilder.invoke()` now accepts only a `callBuilder(args) => CallDetails` callback (raw/manual invoke input removed).
- `SimplePrivateTransfersInterface.swap()` now takes executor address directly instead of an object (`swap(fromToken, fromAmount, toToken, executorAddress)`).

### Changed

- Switch `starknet` dependency from `m-kus/starknet.js` fork to `starkware-industries/starknet.js`
- `invoke` call builder now receives structured context: `{ openNotes, withdrawals, poolAddress }`.

### Fixed

- Align `computeMessageHash` with Cairo after class hash was added to message payload (#573, #571)
- Fix outgoing channel sync skipping first channel in indexer discovery (#555)

### Added

- Invoke action support (#499)

## 0.1.0-dev.1

Initial dev release.
