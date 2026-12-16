# Leg: hat-and-alignment

**Status**: completed
**Flight**: [Site-scoped Cookies card in the privacy panel](../flight.md)

## Objective
The operator confirms, on real sites and their own browsing data, that the Cookies card counts and clears only the tab's own site, and that its wording and controls read right. Issues found are fixed inline under the fix-vs-feature gate.

## Context
- Leg 1 landed and was committed in `ed38cca` (draft PR #332).
- Charter criteria 1–4 are each walked here by a person. That includes clearing a real site while another site in the same jar stays signed in, which the leg smoke could only show through fixture logs.
- The panel's wording (main line, note, button labels) is an acceptable variation in the flight spec, so it is settled here.
- The HAT also walks a shared-state case: a second window on another site at the same time.

## Inputs
- Branch `sortie/12-site-scoped-cookie-card` @ `ed38cca`, launched with `npm start`.
- A persistent jar that holds cookies from sites the operator uses, including one they are signed into and one throwaway site they don't mind being signed out of.

## Acceptance Criteria (walked one at a time)
- [x] H1: On https://center-label.com/ in that jar, the card reads `This site (center-label.com): 0 cookies`. No other site's cookies are listed, **Clear this site's cookies** is disabled, and the note and **All cookies in this jar** are shown.
- [x] H2: On a site the operator is signed into, the count and list are only that site's cookies (its subdomains included).
- [x] H3: On the throwaway site, **Clear this site's cookies** brings the count to 0. The site the operator is signed into in the same jar is still signed in afterwards.
- [x] H4: **All cookies in this jar** opens `goldfinch://jars` on this jar's Cookies tab.
- [x] H5: A burner tab shows the card without the jar link. An internal page (e.g. Settings) shows `No site` and no clear button.
- [x] H6: A second window on a different site: each window's panel shows its own site's count, and a clear in one window leaves the other site's count unchanged.
- [x] H7: The operator accepts the wording and look of the card: main line, note, button labels and spacing.

## Verification Steps
The operator performs each step and reports. The Flight Director presents one step at a time.

## Edge Cases
- If the operator is not signed into any site in the chosen jar, H3 can use two throwaway sites instead.
- Changes that add behaviour go through the fix-vs-feature gate before implementation.

## Files Affected
- Only what a HAT fix touches (recorded in the flight log).
