# Squawk 0276: drive the partition predicate's popup case through the real popup registry

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-20
**Completed**: —

## Report
Mission 27 Flight 1 leg 02 amendment B8 asked for the popup case to be tested through a real popup registry. The landed test builds `popupEntries` from a fixture fake, so a change to the real registry's entry shape (`popupWcId`, partition) would not turn the test red. Add one test that builds the predicate from the real registry module (`src/main/popup-registry.js`) with one registered popup.

## Evidence
- `test/unit/partition-in-use.test.js`
- Flight 1 flight log, the leg 02 deviation entry
- `missions/27-maintenance/flights/01-navigation-and-local-pdf-hardening/flight-debrief.md`, Deviations

## Corrective Action
*(written at completion)*

## Verification
The new test is red when the real registry's entry field is renamed (neuter check), and green otherwise.

## Sign-Off
*(written at completion)*
