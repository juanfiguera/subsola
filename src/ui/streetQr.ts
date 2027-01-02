import { renderSVG } from 'uqr';
import { escapeHtml } from './dom';

/**
 * The street's address link, without the camera, the open card or the year filter: short enough
 * for a small code that scans from paper, and the same on every render.
 */
export const streetLink = (link: string): string | null => {
  const url = new URL(link);
  const address = url.searchParams.get('q');
  if (!address) return null;
  return `${url.origin}${url.pathname}?q=${encodeURIComponent(address)}`;
};

/** A QR code that opens this street on the live map, for a reader holding the printed report. */
export const streetQr = (link: string): string => {
  const target = streetLink(link);
  if (!target) return '';
  // The report is light in both themes, so the code is plain black on white, as scanners expect.
  const code = renderSVG(target, { border: 2, whiteColor: '#fff', blackColor: '#000' }).replace(
    '<svg ',
    '<svg role="img" aria-label="QR code" ',
  );
  return `<a class="report-qr" href="${escapeHtml(target)}">${code}<span><strong>Scan to open this street in Subsola.</strong> The live 3D map shows each of these lines where it runs along the block.</span></a>`;
};
