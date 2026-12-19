# Squawk 0268: Replace the `vault-stepup` mode ternaries with one mode table

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
The step-up sheet's five modes are spread over four ternary/if sites plus a hand-listed JSDoc union in `menu-overlay.js`. Mission 25 added `remove-admin` by touching every site. Replace them with one frozen mode table: mode → title, copy, submit label, channel. Unknown modes must stay `'refused'`. This is a pure refactor with no behaviour change. Source: maintenance report 2026-12-19, finding #41; Mission 25 debrief action item.

## Evidence
- `src/renderer/menu-overlay.js:1448` (JSDoc union), `:1449-1462`, `:1487-1499`, `:1554-1561`, `:1571-1590`.
- `test/unit/vault-stepup-modes.test.js` guards the behaviour.

## Corrective Action
*(written at completion)*

## Verification
`vault-stepup-modes.test.js` and the menu-overlay tests pass unchanged. A grep shows one table and no per-mode ternaries. `npm test`, `typecheck` and `lint` are green.

## Sign-Off
*(written at completion)*
