# Squawk 0251: Annotated PDF Save writes an empty file

**Status**: open
**Type**: defect
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report

When the operator draws on a PDF in the viewer and then presses Save, the viewer saves through the system save picker, not the download path. On the WSLg dev host, the file it wrote was **0 bytes**. This happened on http PDFs and local (`goldfinch-file:`) PDFs alike.

A plain Save without annotations works. The cause predates Mission 26: Electron 45's defaults turn on `PdfUseShowSaveFilePicker`. The case was never checked on Windows or macOS, although the Flight 2 HAT was meant to check it on Windows.

The operator ruled at the Mission 26 debrief (2026-12-19) to track it here.

## Evidence

- Mission 26 Flight 2 Leg 1, flight log row 17: the annotated Save fired no `will-download`, nothing landed in the isolated downloads folder, and the leg removed two 0-byte files from the operator's home.
- `missions/26-pdf-viewer/mission.md` Known Issues, "Annotated Save writes an empty file".
- `docs/releases/v0.21.0.md` line 25 states the limit: "On Linux under WSL … wrote an empty file. Not checked on Windows or macOS".
- The download policy cannot see this path, because the picker write is not a download.

## Corrective Action

*(written at completion)*

Steps:
1. Check annotated Save on a Windows install of v0.21.0 or later.
2. If it writes the right bytes there, the empty file is a WSLg portal problem: record it in `docs/dev-testing.md` and close.
3. If it is empty on Windows too, consider disabling `PdfUseShowSaveFilePicker`. Two constraints apply:
   - It would go through the single composed feature-switch site (`third-party-cookie-startup-order.test.js` pins the one `appendSwitch('enable-features'`; a `disable-features` entry needs the same care and a `launch-switches` check).
   - It would need a re-measure that annotated Save then reaches `will-download`, and what the download policy decides for it (rule 9 `already-showing` for http, rule 7 `not-http` for a local PDF).

If disabling the feature turns out to need a design call, escalate.

## Verification

*(written at completion)*

## Sign-Off

*(written at completion)*
**Reviewer**:
**Verdict**:
**Commit**:
