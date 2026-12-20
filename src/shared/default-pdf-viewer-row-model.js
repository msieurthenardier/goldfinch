// @ts-check
// Pure, DOM-free model for the goldfinch://settings "Default PDF viewer" row (Mission 26 F2
// leg 5, DD6). Projects { status, lastResult, inFlight } to render copy; never throws, never
// caches. The Linux copy states the EFFECT of `xdg-mime query default` (what xdg-open does),
// never a claim that the operator chose it.

export const COPY = Object.freeze({
  dev: 'Available in installed builds only.',
  appimage: 'The AppImage installs no desktop entry, so it cannot be set as the PDF viewer. Use the .deb package.',
  platform: 'Not supported on this platform.',
  isDefault: 'PDFs open in Goldfinch.',
  notDefault: 'PDFs open in another app.',
  unknown: "Couldn't read the PDF viewer setting.",
  win32: 'Choose Goldfinch for .pdf under Windows Default apps.',
  darwin: 'In Finder, choose a PDF, then File › Get Info › Open with › Goldfinch › Change All.',
  failure: "Couldn't make Goldfinch the PDF viewer."
});

/**
 * @param {{ status?: any, lastResult?: any, inFlight?: boolean }} [input]
 * @returns {{ text: string, failureText: string, buttonHidden: boolean, buttonDisabled: boolean, buttonLabel: string }}
 */
export function defaultPdfViewerRowModel(input) {
  try {
    const { status, lastResult, inFlight } = input || {};
    const busy = inFlight === true;
    const base = { failureText: '', buttonHidden: false, buttonDisabled: busy, buttonLabel: 'Make default' };
    if (!status || typeof status !== 'object') {
      return { ...base, text: COPY.unknown, buttonDisabled: true };
    }
    if (status.supported !== true) {
      const text = status.reason === 'dev' ? COPY.dev : status.reason === 'appimage' ? COPY.appimage : COPY.platform;
      return { ...base, text, buttonDisabled: true };
    }
    const failed = !!lastResult && lastResult.ok === false;
    const failureText = failed ? COPY.failure : '';
    if (status.platform === 'win32') {
      return { ...base, text: COPY.win32, failureText, buttonLabel: 'Open Default apps' };
    }
    if (status.platform === 'darwin') {
      return { ...base, text: COPY.darwin, buttonHidden: true };
    }
    if (status.isDefault === true) {
      return { ...base, text: COPY.isDefault, failureText, buttonHidden: true };
    }
    if (status.isDefault === false) {
      return { ...base, text: COPY.notDefault, failureText };
    }
    return { ...base, text: COPY.unknown, failureText };
  } catch {
    return {
      text: COPY.unknown,
      failureText: '',
      buttonHidden: false,
      buttonDisabled: true,
      buttonLabel: 'Make default'
    };
  }
}
