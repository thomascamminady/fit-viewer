export interface HtmlOptions {
  /** `webview.cspSource`. */
  cspSource: string;
  /** Random nonce; the only inline-script credential the page accepts. */
  nonce: string;
  scriptUri: string;
  styleUri: string;
  title: string;
}

/** A random base64url nonce for the Content-Security-Policy. */
export function createNonce(): string {
  const bytes = new Uint8Array(18);
  globalThis.crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * The webview document. Scripts and styles come only from the extension's own `dist/` folder;
 * the only remote content allowed is images over https (map tiles).
 * Vega runs with its CSP-safe expression interpreter, so no `unsafe-eval` is needed.
 */
export function renderHtml(options: HtmlOptions): string {
  const csp = [
    "default-src 'none'",
    `img-src ${options.cspSource} https: data: blob:`,
    `style-src ${options.cspSource} 'unsafe-inline'`,
    `font-src ${options.cspSource}`,
    `script-src 'nonce-${options.nonce}'`,
  ].join('; ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(options.title)}</title>
  <link rel="stylesheet" href="${escapeHtml(options.styleUri)}">
</head>
<body>
  <div id="app" class="loading" aria-busy="true">Decoding FIT file…</div>
  <script nonce="${escapeHtml(options.nonce)}" src="${escapeHtml(options.scriptUri)}"></script>
</body>
</html>`;
}
