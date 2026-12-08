# Code Guidelines

Apply these guidelines when writing or reviewing code in this codebase.

---

## Naming

### Every name must answer "what is this?"
- A variable name should be a noun or noun phrase that identifies what it holds — readable without surrounding context
- The core test: if you see the name on its own line, can you tell what it represents?

### No standalone adjectives
- Adjectives describe a quality but not the thing itself; always pair with the noun
- *Bad:* `pending`, `remaining`, `discovered`, `complete`, `invalid`
- *Good:* `pending_futures`, `remaining_channels`, `discovered_channels`, `complete_entries`, `invalid_keys`

### No single-letter variables
- Single letters carry no meaning outside of trivial closures passed to stdlib combinators
- *Bad:* `i`, `s`, `n`, `f` as local variables
- *Good:* `channel_offset`, `channel_slots`, `num_items`, `felt_value`
- *Exception:* Single-letter closure params where the type and context make the meaning obvious (e.g., `.map(|x| x + 1)`, `.filter(|c| c.is_complete())`)

### No contractions or abbreviations
- Spell out the full word; the saved keystrokes aren't worth the mental tax on readers
- *Bad:* `ch`, `sc`, `futs`, `addr` (when the domain doesn't use it), `ctx`, `val`
- *Good:* `channel`, `subchannel`, `pending_futures`, `address`, `context`, `value`
- *Exception:* Abbreviations established by the domain (e.g., `addr` in Cairo/StarkNet, `pk` for public key) — follow the domain's convention

### Disambiguate counts from collections
- When a name represents a count, make that explicit with a prefix (`n_`, `num_`) or suffix (`_count`)
- *Bad:* `channels` (is it a Vec or a count?), `total` (total of what?)
- *Good:* `num_channels`, `total_channels`, `channel_count`

### Consistent terminology
- Use the same term for the same concept across parameters, fields, and documentation
- If a term is renamed, rename it everywhere — partial migrations create confusion
- *Example:* If a struct field is `decryption_key`, use `decryption_key` everywhere, not `viewing_key` in some function parameters

---

## Documentation

### Match documentation to code identifiers
- Doc comments should use the exact parameter and field names from the code
- *Example:* If parameter is `addr`, doc should say `addr`, not `recipient_addr`

### Document semantic meaning, not just types
- Clarify behavioral details that the type signature doesn't convey
- *Example:* For indices: inclusive vs exclusive; for optionals: what `None` means; for ranges: whether bounds are included

### Classify changelog entries by what callers lose, not by intent
- A change made to fix one target is Breaking when output that another supported target accepted is now rejected there, or restoring the old behavior takes caller work
- *Example:* moving mock proof facts to 0.14.4 values was filed under Fixed, but 0.14.2 nodes (devnet v0.8) now reject them and the old output needs three overrides, one a hash the caller computes

---

## Edge Cases

### Treat all user-provided values as adversarial
- Any value deserialized from an HTTP request, cursor, query parameter, or other external input must be assumed hostile
- Trace user-controlled values through the full call graph and analyze whether they can cause DoS, OOM, panics, or other resource exhaustion
- Cap allocations derived from user input with hard limits (e.g., `const MAX_CAPACITY: usize = 1024`)
- *Example:* A cursor field `total_n_channels: u64` can be set to `u64::MAX` by an attacker; using it directly in `Vec::with_capacity` causes OOM before any budget check runs

### Never panic on data reachable from requests
- Code reachable from HTTP handlers, RPC calls, or any external input must never use `.unwrap()`, `.expect()`, or unchecked indexing on values derived from that input
- Reserve panics for compile-time invariants (hardcoded constants, static strings) where failure is a programmer bug, not a runtime possibility
- For fallible operations: return `Result` with a descriptive error variant, or use saturating/capping alternatives when the exact value doesn't matter
- *Example:* `check_slots_len(&values, 3)?` before indexing a returned Vec

### Required settings default to empty, never to a placeholder
- A required-value check only tests presence, so a default like `"<rpc-url>"` passes it and ships the placeholder as config. Default required settings to empty and show the expected shape in a comment or README
- *Example:* the Helm chart's `rpcUrl: "<rpc-url>"` made `required "discoveryService.config.rpcUrl is required"` unreachable; an install that forgot the value rendered fine and pointed the service at a literal `<rpc-url>`

### Declare build dependencies once, explicitly, in a named entry point
- When one target consumes another's output, encode the order in a single script that callers invoke, rather than copying the sequence into every workflow and doc. Inside that script, sequence producer and consumer with `&&` instead of relying on a multi-target command's implicit ordering: the ordering is undocumented, and the tool may keep going after the producer fails, burying the real error under secondary ones
- *Example:* `npm run build -w sdk -w client` builds in `-w` flag order (not the root `workspaces` order) and still builds the client after the SDK build fails. The root `build` script sequences the SDK before its consumers with `&&`, and CI and docs call `npm run build`

### Prefer intuitive semantics over internal convenience
- Design APIs so callers don't need to know implementation details
- *Example:* A `start_index` should work as-is; avoid requiring `start_index + 1` adjustments

### Expose new options on every API surface that triggers the behavior
- When adding a configurable option to a low-level constructor, thread it through the higher-level factory/builder that wraps it — especially if the option changes default behavior. An escape hatch that only exists on a surface most callers don't use is not a real escape hatch
- *Example:* A `retry` option added to a service constructor must also be reachable from the `createX` factory config; otherwise factory users get the new default-on behavior with no way to tune or disable it

### An optional dependency must survive the consumer's bundler, not just Node
- A lazy `await import("pkg")` keeps a missing package from failing at load time in Node, but bundlers resolve literal import specifiers at build time and fail the consumer's build even when the code path is never used. Guard the import in `try/catch` (esbuild then leaves it unresolved) and rethrow an error naming the package to install
- Test it by bundling the entry point with the package aliased to a path that does not exist; a plugin that returns a resolve error does not reproduce it, because esbuild only tolerates its own resolution failures inside `try`
- *Example:* making `starknet-devnet` an optional peer of the SDK left `import { Mocknet } from ".../testing"` unbundleable for Node consumers without it, though direct Node imports worked

### Simplify when defaults add no value
- If `None` just means a default value, consider using a plain type instead
- *Example:* `start_index: u64` with default 0 is simpler than `Option<u64>` where `None` means 0

### Prefer defensive arithmetic
- Use operations that handle edge cases gracefully, even if guards exist
- *Example:* `saturating_sub` instead of subtraction that could underflow if guards are later refactored

### Class replacement does not run constructors
- `replace_class_syscall` swaps code, not state: any invariant a contract establishes in its `#[constructor]` is simply absent when that class is reached by replacement instead of deployment. Before routing a contract through a deploy-then-replace flow, check what its constructor writes and provide an explicit initializer for it
- The failure is silent at deploy time and only surfaces later, when an access check reads the never-written slot
- *Example:* deploying a shadow account via a Primer leaves `owner` zero, so every `execute` reverts with `NOT OWNER` and the account can never move the funds it holds

### Verify a reduction step by inspecting what it left behind
- A prune, omit or strip step that exits 0 has not proven it removed anything; tool semantics often change across layouts and versions. Inspect the result (list the image's `node_modules`, the tarball's files) before a comment claims what is gone
- *Example:* in the npm workspace, `npm prune --omit=dev -w sdk -w proof-interceptor` left eslint, vitest and typescript-eslint hoisted at the root, and npm 10's fresh `npm ci --omit=dev -w ...` still nested them; the image only lost them once a separate stage ran that install under npm 11

### A resumed scan reports additions only; do not use it to replace state
- A cursor records how far a scan got, so resuming returns what appeared past it and says nothing about what was there before. Replacing stored state with a resumed result drops everything older, and merging it in keeps entries that have since become invalid. Rescan from the start when the stored state must be exact
- Check what else the cursor carries: a value cached for one pagination session (a total, a boundary) turns stale when the cursor is reused in a later session
- *Example:* note discovery resumed from the registry's cursor and the compiler replaced a token's notes with the result, so a note from a new sender wiped the user's older notes; the cursor also cached each subchannel's note count, so the service never looked for notes added to a known subchannel

### Check a cross-layer mirror case by case against the rule it mirrors
- When one layer re-implements a rule another layer enforces (an off-chain resolver mirroring an on-chain match), enumerate the source rule's cases and state the mirror's answer for each. Do not reason from the mirror's own model of the world, which is where the blind spots live
- A case the mirror folds into another (three different inputs all answering "nobody") is exactly where the two layers drift once the source rule changes
- *Example:* the pool's `Delegated` arm gained a fallback to the depositor when no address span follows the deposits. The interceptor's compute path looked unchanged under its model "a Delegated target is the anonymizer, which always returns an address", but its decode helper answered "nobody" for calldata it could not decode, so a depositor the pool now screens on itself was left unattested

### A state only a doomed input can reach is a refusal, not a benign outcome
- When an earlier guard establishes an invariant, a branch that contradicts it is reachable only by input the downstream system rejects. Answering the benign outcome there ("nothing to screen") hides the invariant and reads as a legitimate case; refuse with a reason naming what was violated, so the branch says what it guards
- *Example:* the resolver's delegated path runs only for a transaction carrying a `CreateOpenNote`, which the pool reverts with `UNDEPOSITED_OPEN_NOTES` unless the funding invoke deposits into it. An anonymizer invoke naming no open note answered "nobody to screen" as if the transaction were valid, instead of refusing it

---

## Brevity

### Inline expressions that save >2 lines
- Inline expressions where doing so saves more than 2 lines without making the resulting line excessively long
- Prefer `map_or(default, |x| x + 1)` over `map(|x| x + 1).unwrap_or(default)` - it's shorter and more idiomatic
- Use `.or()` to update optional values instead of `if let Some(x) = ... { field = Some(x) }`
- *Example:* `cursor.last_index = result.last_index.or(cursor.last_index);` instead of a 3-line `if let`

### Inline trivial expressions
- Avoid separate `let` bindings for trivial expressions like `.clone()` when used immediately
- Inline directly in function arguments if it doesn't hurt readability
- *Example:* `spawn(foo.clone(), bar.clone())` instead of `let foo = foo.clone(); let bar = bar.clone(); spawn(foo, bar)`

### Pass functions point-free when the lambda only forwards arguments
- A callback that does nothing but forward its single argument is redundant wrapping; pass the function directly
- *Example:* `values.map(toBigInt)` instead of `values.map((value) => toBigInt(value))`
- *Caveat:* Only safe when the function ignores the extra arguments `Array.map`/`forEach`/etc. pass (`element, index, array`). A function that reads a second parameter breaks — e.g. `["1","2"].map(parseInt)` feeds the index in as the radix and returns `[1, NaN]`. When in doubt, keep the explicit arrow

### Check for existing utilities before adding new ones
- Before writing a local helper function, search the codebase for existing shared utilities
- If similar code exists in multiple places, extract to a shared module (e.g., `test_fixtures.rs` for test helpers)
- *Example:* Test helpers like `get_channel_key()` belong in `test_fixtures.rs`, not duplicated in each test module

---

## Comments

### Explain WHY, not WHAT
- Add comments where the reasoning isn't obvious from context
- Focus on decisions, constraints, and non-obvious requirements

### Describe the present, not the history
- A comment explains how the code behaves now, not what it used to do or which bug it fixed
- Don't narrate past errors, prior implementations, or the diff — that belongs in commit messages / PR descriptions
- *Bad:* `// previously returned undefined, which the caller turned into index 0 and a collision`
- *Good:* `// the service sets the total only once discovery reaches the sentinel, so paginate to completion`

### No visual separator comments
- Don't use decorative comment lines to delineate sections (e.g., `// -----------`, `// =========`, `// ***`)
- If a file needs visual structure, that's a signal to split into separate modules or use doc comments on items
- Rely on blank lines and module organization for readability, not ASCII art

### Document implicit structures
- When code relies on conventions or layouts, make them explicit
- *Example:* Storage layouts, protocol-specific ordering, cryptographic choices

---

## Testing

### Never mask test failures
- Failing tests indicate real problems; hiding them hides bugs
- Fix the root cause instead of using `#[ignore]`, `.skip()`, or similar
- *Example:* If a test fails due to stale fixture data, regenerate the fixture - don't ignore the test

### Keep integration test setup minimal
- Inline setup in each test rather than building complex helper structs
- Query dynamic values (addresses, ports) at runtime instead of hardcoding
- *Example:* Instead of `DevnetWithIndexer` helper struct, inline devnet spawn and address queries directly in each test

### Cover edge cases systematically
- Test boundary conditions, empty inputs, and failure modes
- *Example:* For pagination, test with no items, exactly one page, and partial pages

### Use accurate test names
- Test names should precisely describe the scenario being verified
- *Example:* `test_empty_collection` vs `test_no_new_items` convey different conditions

### Give a table-driven test a label column instead of interpolating a case value
- A title placeholder prints the value, so a case keyed on an encoded constant names itself in that
  encoding and the report stops being readable. Add a column holding the case's name and substitute
  that, leaving the value to the assertion
- *Example:* `it.each` over `StarknetChainId` titled `the config hash %s expects` rendered
  `the config hash 0x534e5f4d41494e expects`; a leading `"SN_MAIN"` column renders the chain's name

### A test must perform the transition its name claims
- If the name says a property survives some change, the test has to *make* that change and assert the property on both sides of it. A test that only asserts the property in the steady state proves nothing about the change and silently duplicates whatever already covers the steady state
- Assert that the change actually took effect, otherwise the surviving property is vacuous
- Missing setter? Write the storage slot directly from the test (e.g. snforge `store` with `selector!("var_name")`) rather than adding a production setter that exists only for tests
- *Example:* `test_predicted_address_survives_a_shadow_account_class_change` never changed `shadow_account_class_hash`; it predicted an address, deployed, and compared — a copy of the plain prediction test. The real version deploys one account either side of a class-hash change and asserts both landed on their predicted addresses *and* that the two accounts run different classes

### Self-consistency is not verification — pin derived values with an independent oracle
- When a contract both predicts a value and produces it, tests comparing the two only prove the code agrees with itself. Every input to the derivation can change together and the tests still pass
- Add one test that recomputes the value from its named inputs and asserts equality. This matters most when off-chain callers must reproduce the derivation, since it is then a published contract rather than an internal detail
- *Example:* every shadow-account address test compared the anonymizer's predicted address against its own deployed address. Changing the deploy salt in both places kept all of them green; only a test recomputing from (salt, primer class, empty calldata, deployer) caught it

### When a derivation changes, test values produced by the old one
- Records written under a previous derivation must stay reachable, and the new derivation will not reproduce them. Seed one such record and assert it resolves to its stored value
- Every post-migration test uses freshly produced records, where stored and recomputed values coincide — so none of them can tell "returns what is stored" from "recomputes it", which is exactly the behaviour legacy records depend on
- To seed state a contract has no code path to produce, mirror the storage variable in a test-only contract with the same name and types and write it inside `interact_with_state`; storage addresses derive from names, so the write lands in the target's storage without slot arithmetic
- *Example:* shadow accounts deployed before the Primer pattern have addresses derived from the account class. Making the view recompute instead of reading storage would strand them and their funds, and the whole suite stayed green until a seeded pre-primer entry was tested

### Prove a new test can fail before trusting it
- After writing a regression test, mutate the code under test so the invariant genuinely breaks, confirm the test fails, then revert. A test that has never been observed failing is an assumption, not coverage
- Check the failure is the *intended* one: a mutation that trips an unrelated assertion first (an entrypoint that no longer resolves, a panic during setup) proves nothing about the assertions you care about. Pick a mutation that reaches them

### Match assertions to fixture guarantees
- Only assert on data presence when the fixture explicitly guarantees that data exists
- For structural/protocol tests, verify correctness of whatever data is returned without assuming specific content
- *Example:* Assert `channels_done == true` (protocol correctness) separately from asserting `!channels.is_empty()` (data presence)

### Verify base state before debugging failures
- When a test fails unexpectedly, first verify the code at HEAD actually compiles and tests pass
- Broken imports or syntax errors can mask that tests were never working
- *Example:* `git stash && cargo build` to check if the original code even compiles before investigating test logic

### Scripts outside CI read environment parameters from the harness, never restate them
- A fixture generator or one-off script that nothing runs in CI breaks silently when the harness it drives changes. Take chain ids, addresses and similar parameters from the harness's own output instead of hardcoding a copy
- A fixture consumer must run its environment the same way the producer did, or replay fails in confusing places (signature checks rather than "wrong chain")
- *Example:* devnet moved to chain id `SN_DEVNET` and exposed `env.chainId`, but `generate-dump.ts` kept `SN_SEPOLIA`, so every proof invocation it signed failed `INVALID_SIGNATURE`; the Rust harness replaying the dump also had to start devnet on `SN_DEVNET`

### Record the environment a fixture was produced on, and check it when replaying
- A generated fixture carries an implicit dependency on the environment that produced it. Write that
  environment into the fixture's metadata and have the consumer compare it before replaying, so drift
  is reported as itself instead of as whatever the mismatch happens to break first
- The cost is a field and one comparison; the payoff is that the failure names its cause. Prefer this
  over a comment telling the next reader which setting to keep in sync
- *Example:* the devnet dump's signatures only validate on the chain that signed them, and a mismatch
  surfaced as `Account: invalid signature` on every replayed transaction. Recording `chain_id` in
  `devnet-dump.metadata.json` and comparing it with `starknet_chainId` turns that into "dump generated
  on X, devnet runs on Y"

### A test suite's CI path filter must cover every layer the suite exercises
- Filtering a CI job to the test directory alone lets changes to the code under test land without ever running the suite; include every layer it builds or links against (contracts, SDK, service crates)
- *Example:* an e2e job filtered to `e2e/**` never ran when a Cairo struct gained a required field, so the test's hand-built calldata broke silently and only failed weeks later on a workflow-only PR

---

## Module Organization

### Public entry points first
- Place public functions at the top of the module, before their private helpers
- Readers should encounter the high-level orchestration first and drill into details top-down
- *Example:* `pub async fn sync_incoming_state(...)` at the top, followed by `process_channel(...)`, then `process_subchannel(...)`

### Imports at scope top, not inline
- Place `use` statements at the top of the scope they serve — module-level for module-wide usage, `#[cfg(test)] mod tests` top for test-only usage
- Never put `use` inside function bodies; hoist to the enclosing module
- Use short imported names in signatures and bodies, not inline qualified paths like `super::types::Foo` or `crate::module::Bar`
- *Bad:* `fn f(key: &super::types::SecretFelt)` with no import; `use crate::Foo;` inside a function body
- *Good:* `use super::types::SecretFelt;` at module top, then `fn f(key: &SecretFelt)`
