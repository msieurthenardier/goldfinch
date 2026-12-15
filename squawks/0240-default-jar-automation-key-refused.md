# Squawk 0240: Legacy Default jar cannot hold an automation key

**Status**: completed
**Type**: defect
**Severity**: routine
**Reported**: 2026-12-15
**Completed**: 2026-12-15

## Report

Operator report (installed build, profile with several jars): the first jar in the list cannot get an
automation key. That jar is the legacy **Default** jar (id `default`, partition `persist:goldfinch`),
which pre-v2 profiles were seeded with and which `jars.js` deliberately keeps as a real jar. Since
v0.19.15 (`e282eaf`, Mission 23 Flight 2 — "reserved names are never jar keys") the key-name
reservation includes `default`, so minting is refused, and any key the operator held for it before
the upgrade was silently stripped at settings load. Workaround: use another jar.

Reproduce: a profile whose `containers` document holds `{ id: 'default', partition: 'persist:goldfinch' }`;
open `goldfinch://automation`, press the key button on the Default row → mint throws.

## Evidence

- `src/shared/reserved-ids.js:isReservedId` — `id === 'default'`; `isReservedKeyName` = `isReservedId(name) || '__proto__' || 'constructor'`.
- `src/main/automation/mcp-server.js:mintJarKey` — `if (isReservedKeyName(jarId)) throw … 'is a reserved name and cannot hold an automation key'`.
- `src/main/settings-store.js:stripReservedKeyEntries` drops the entry on load; `src/main/automation/automation-auth.js:validateKey` skips it; `src/main/settings-chrome-view.js` hides it from `jarIdsWithKey`.
- `src/main/jars.js:LEGACY_DEFAULTS` seeds id `default`; the validator admits it (`legacyDefault = id === 'default' && partition === 'persist:goldfinch'`).
- Nothing under `src/main/automation/` gives `default` a meaning as an automation identity (grep for `'default'` is empty there).

Fix direction: drop `default` from the KEY-name reservation only; it stays reserved as a jar id
(`isReservedId` unchanged, so no new jar can take it). `mintJarKey`'s `jars.list()` check already
refuses a key for a profile with no Default jar, and a key outliving its jar degrades to the façade's
all-ops-error like any deleted jar. **Reviewer to confirm** that `default` carries no privilege on any
path that consumes `isReservedKeyName` (store validator, `validateKey`, chrome key state, `jars.js`).
Update the pins (`test/unit/reserved-ids.test.js`, `test/unit/settings-store.test.js` `RESERVED_NAMES`),
add a mint-for-legacy-Default test, and the CLAUDE.md "reserved identity name" text. Keys stripped
before the fix are gone; the operator re-mints.

## Corrective Action

`isReservedKeyName` (`src/shared/reserved-ids.js`) now returns `false` for `default`; `isReservedId` is unchanged, so no new jar can take `default` and `jars.js` is untouched. Every other key-name reservation stays (`burner`, `burner-*`, `admin`, `internal`, `global`, `__proto__`, `constructor`). All consumers of the predicate (settings-store validator and strip, `validateKey`, `settings-chrome-view.js`, `mintJarKey`) were read: none gives `default` a meaning as a key name, and `mintJarKey`'s `jars.list()` check still refuses a key when the profile has no Default jar. Comments in `reserved-ids.js`, `automation-auth.js`, `mcp-server.js`, plus `CLAUDE.md` and `docs/mcp-automation.md`, no longer list `default` as a reserved key name. Keys already stripped before this fix are not restored; the operator re-mints.

## Verification

- `timeout 900 npm test`: 7641 tests, 0 fail.
- `npm run typecheck`, `npm run lint`, `npm run format`, `npm run format:check`: clean.
- Tests added: `reserved-ids.test.js` (`default` reserved as jar id, not as key name); `automation-mcp-server.test.js` (mint for `default` succeeds when the jar exists and validates back to `default`, refused when absent); `settings-store.test.js` (a stored `default` hash survives load with no repair write, `validateKey` resolves it, `set` accepts it). Existing reserved-name loops in settings-store, automation-auth and mcp-server tests no longer include `default`.

## Sign-Off

**Reviewer**: Reviewer crew (independent agent, scoped to the diff; consumers of both predicates read, all four gates re-run on the staged tree)
**Verdict**: confirmed
**Commit**: the `squawk/0240` commit on branch `squawk/0240-default-jar-automation-key-refused`
