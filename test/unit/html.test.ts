import { describe, expect, it } from 'vitest';
import { createNonce, escapeHtml, renderHtml } from '../../src/extension/html';

const options = {
  cspSource: 'https://webview.test',
  nonce: 'abc123',
  scriptUri: 'https://webview.test/dist/webview.js',
  styleUri: 'https://webview.test/dist/webview.css',
  title: 'My <run>.fit',
};

describe('renderHtml', () => {
  const html = renderHtml(options);
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)![1]!;

  it('only allows scripts carrying the nonce', () => {
    expect(csp).toContain("script-src 'nonce-abc123'");
    expect(csp).not.toMatch(/unsafe-eval/);
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain("default-src 'none'");
    expect(html).toContain('<script nonce="abc123" src="https://webview.test/dist/webview.js"></script>');
  });

  it('loads nothing from CDNs', () => {
    const sources = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1]);
    expect(sources).toEqual([options.styleUri, options.scriptUri]);
  });

  it('allows https images for map tiles', () => {
    expect(csp).toMatch(/img-src [^;]*https:/);
  });

  it('escapes the title', () => {
    expect(html).toContain('<title>My &lt;run&gt;.fit</title>');
  });
});

describe('createNonce', () => {
  it('is url-safe and unique', () => {
    const nonces = new Set(Array.from({ length: 50 }, createNonce));
    expect(nonces.size).toBe(50);
    for (const nonce of nonces) {
      expect(nonce).toMatch(/^[A-Za-z0-9_-]{24}$/);
    }
  });
});

describe('escapeHtml', () => {
  it('escapes markup and quotes', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });
});
