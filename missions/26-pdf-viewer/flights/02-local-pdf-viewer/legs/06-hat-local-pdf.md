# Leg: hat-local-pdf

**Status**: completed
**Flight**: [Goldfinch as the System PDF Viewer](../flight.md)

## Objective

The operator confirms, by hand and on packaged builds, the parts of this flight no automation could observe. That covers:
- opening a PDF from the operating system;
- the "Open with" offer and the default-viewer row;
- real drag-and-drop;
- the viewer's own Save;
- the Windows registry promise: offer, never take over;
- Flight 1's `[by-eye]` carry-overs.

Interactive leg: the Flight Director presents one step at a time. A failure is fixed inline through a Developer, under the fix-vs-feature gate, and re-verified before moving on.

## Context

- **Builds.**
  - **Linux:** the packaged `.deb` (`npm run dist`, linux target), installed by the operator.
  - **Windows:** the NSIS installer from a manual `workflow_dispatch` run of `build.yml`, which publishes nothing and keeps one-day artifacts.
  - **macOS:** not hand-verified (DD13).
- **Behavior test.** The `local-pdf` run `2026-12-18-17-00-44` passed every automatable step. It left these `[by-eye]` items:
  - step 7: the viewer's Save, and no Duplicate in the tab menu;
  - step 12: the real drags;
  - the right-click Move to new window;
  - whether the padlock-like glyph beside the address field reads as neutral on a local-PDF tab.
- **Flight review, carried here:** measure the `Referer` a `goldfinch-file` page sends.
- **Flight 1 carry-overs:**
  - the viewer's Save click on a web PDF;
  - a download-link PDF in a burner tab;
  - a clicked cross-site frame download.

## Verification Steps

Linux and Windows are each walked unless a step names one platform.

1. **Install.**
   - Linux: install the deb.
   - Windows: before installing, record the `.pdf` default (`assoc .pdf`, plus the Default apps entry for `.pdf`). Then install.
   - Goldfinch launches and nothing else changed.
2. **Windows registry and Default apps.**
   - `HKCU\Software\Classes\GoldfinchPDF` exists.
   - `Software\Classes\.pdf\OpenWithProgids` lists `GoldfinchPDF`.
   - Goldfinch's `Capabilities\FileAssociations` names `.pdf`.
   - The `.pdf` default is UNCHANGED from step 1.
   - Settings → Default apps → Goldfinch lists `.pdf`.
3. **Open with, app not running.**
   - Right-click a PDF → Open with → Goldfinch. It opens in a burner tab: path in the bar, the viewer rendered, "Local file" in the privacy panel.
   - Windows first use: record whether the dialog offers "Always".
4. **Open with, app running.** The same, delivered to the running window as a new tab. Then open two at once.
5. **Non-PDF.** A `.pdf`-named text file opens nothing, and so does a folder.
6. **Settings row.**
   - Linux: the row's status and **Make default** (after it, `xdg-mime query default application/pdf` reads `goldfinch.desktop`, and the file manager's double-click opens Goldfinch).
   - Windows: **Make default** opens Default apps.
   - Cancel or decline wherever the OS asks, unless the operator wants Goldfinch as the default.
7. **On a local-PDF tab** (`local-pdf` step 7):
   - the tab right-click menu has no Duplicate;
   - the viewer's Save writes the file to Downloads under the file's name;
   - Move to new window keeps the path and "Local file";
   - the address-field glyph reads as neutral.
8. **Referer.** From a local PDF with a link (fixture `link.pdf`), click a link to a local HTTP logger and record the `Referer` header. Expect none, or never the token.
9. **Drag-and-drop (Windows; `local-pdf` step 12).** Drag each of the following onto the tab strip or toolbar:
   - a PDF;
   - a text file;
   - a folder;
   - three PDFs at once;
   - a PDF onto the welcome panel;
   - a PDF over a web page (the page keeps it, including an upload zone);
   - a PDF over an open menu sheet.

   Also record:
   - whether a drag started inside a web page reaches the chrome;
   - what a page-started drag of its own `<input type=file>` file does.
10. **Flight 1 carry-overs:**
    - the viewer's Save on a web PDF;
    - a download-link PDF in a burner tab (it opens in the tab);
    - a clicked download inside a cross-site frame (it saves).
11. **Uninstall (Windows).**
    - The `.pdf` default is UNCHANGED from step 1.
    - `GoldfinchPDF` and the `OpenWithProgids` entry are gone.
    - Linux: remove the deb, and leave the operator's `mimeapps.list` as the operator chose.

## Acceptance Criteria

- [x] Every step passes on the platforms it names, or a failure is fixed and re-verified, or the operator accepts it as a known issue recorded in the flight log. *(Windows: steps 1-10 pass; step 7 nit fixed (HAT fix 1) and step 8 Back fixed (leg 7), both re-verified; parts of step 9a and all of step 11 skipped by the operator. Linux: skipped by the operator. Recorded in the flight log.)*
- [ ] The Windows `.pdf` default is identical before install, after install, and after uninstall. *(Before and after install: verified identical. After uninstall: not verified, step 11 skipped by the operator.)*
- [x] The Referer measurement and the drag observations are recorded in the flight log.
