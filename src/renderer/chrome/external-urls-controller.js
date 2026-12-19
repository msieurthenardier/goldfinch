// Sortie 01 (default browser) DD3/DD4: the chrome half of OS URL intake. Main pushes
// `open-external-urls { urls }` (owner-routed, boot-gated); this controller holds every
// arrival behind a boot barrier — released by renderer.js in `.finally` on the WHOLE boot
// chain — so the URL tabs land AFTER session restore instead of racing it (queued sends
// flush BEFORE the boot-config reply). External URLs are ALWAYS untrusted default-jar
// tabs: never `trusted`, never a container (createTab(url, null) resolves the default
// jar, or a burner when the jars boot failed).
// Mission 26 Flight 2 (leg `local-pdf-chrome`): the same barrier also holds `open-local-pdfs { files }`. Each
// well-formed file becomes a tab through `createTab(null, null, { localPdf })` (the `tab-create` `localPdf`
// contract: a fresh burner per file, never a URL); a malformed entry is dropped.
'use strict';

/** @param {any} f */
const isLocalPdfEntry = (f) =>
  !!f &&
  typeof f === 'object' &&
  !Array.isArray(f) &&
  typeof f.handle === 'string' &&
  typeof f.displayPath === 'string' &&
  typeof f.fileName === 'string';

/**
 * @param {{
 *   bridge: { onOpenExternalUrls: (cb: (urls: any) => void) => void, onOpenLocalPdfs?: (cb: (files: any) => void) => void },
 *   createTab: (url: string | null, container: any, opts?: any) => any,
 *   logger?: { warn?: (...a: any[]) => void }
 * }} deps
 * @returns {{ releaseBoot: () => void }}
 */
export function createExternalUrlsController({ bridge, createTab, logger = console }) {
  /** @type {() => void} */
  let release = () => {};
  const barrier = new Promise((resolve) => {
    release = () => resolve(undefined);
  });

  bridge.onOpenExternalUrls((urls) => {
    if (!Array.isArray(urls) || urls.length === 0) return;
    const list = urls.filter((u) => typeof u === 'string');
    void barrier.then(() => {
      list.forEach((url, i) => {
        try {
          // All but the last open in the background; the last one activates.
          if (i < list.length - 1) createTab(url, null, { background: true });
          else createTab(url, null);
        } catch (error) {
          logger.warn?.('[external-urls] createTab failed:', error && error.message);
        }
      });
    });
  });

  bridge.onOpenLocalPdfs?.((files) => {
    if (!Array.isArray(files) || files.length === 0) return;
    const list = files.filter(isLocalPdfEntry);
    if (list.length === 0) return;
    void barrier.then(() => {
      let refused = 0;
      list.forEach(({ handle, displayPath, fileName }, i) => {
        try {
          // All but the last of THIS push open in the background; the last one activates.
          const made = createTab(null, null, {
            localPdf: { handle, displayPath, fileName },
            background: i < list.length - 1
          });
          if (made === null) refused += 1;
        } catch (error) {
          refused += 1;
          logger.warn?.('[external-urls] local PDF createTab failed:', error && error.message);
        }
      });
      // A count only: never a path.
      if (refused > 0) logger.warn?.(`[external-urls] ${refused} local PDF(s) refused`);
    });
  });

  return { releaseBoot: () => release() };
}
