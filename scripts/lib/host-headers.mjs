// Generates the Cloudflare Workers static assets `_headers` file from security_headers.json.
// The host parses one rule block per path and refuses any line over 2,000 characters.

export const HOST_HEADERS_FILE = '_headers';

const MAX_LINE_LENGTH = 2000;
// Deliberately no Cache-Control rule: the host default `public, max-age=0, must-revalidate`
// is what the app needs, and a long cache for `/assets/*` could keep a 404 for the first
// seconds after a deploy. There is no robots.txt either, because a crawler that may not
// fetch the page never sees X-Robots-Tag: noindex.
const RULE_PATH = '/*';
const NO_INDEX_HEADER = ['X-Robots-Tag', 'noindex'];

/**
 * The headers the host applies to every path: security_headers.json plus X-Robots-Tag: noindex.
 * The generator below and the deployment check both read this list.
 * @param {Record<string, string>} securityHeaders parsed security_headers.json
 * @returns {[string, string][]}
 */
export function hostHeaderEntries(securityHeaders) {
  return [...Object.entries(securityHeaders), NO_INDEX_HEADER];
}

/**
 * @param {Record<string, string>} securityHeaders parsed security_headers.json
 * @returns {string} contents of dist/_headers
 */
export function generateHostHeaders(securityHeaders) {
  const lines = hostHeaderEntries(securityHeaders).map(([name, value]) => {
    if (/[\r\n]/.test(name) || /[\r\n]/.test(value)) {
      throw new Error(`_headers header ${JSON.stringify(name)} contains a line break`);
    }
    const line = `  ${name}: ${value}`;
    if (line.length > MAX_LINE_LENGTH) {
      throw new Error(
        `_headers line for header ${name} has ${line.length} characters, over the host limit of ${MAX_LINE_LENGTH}`
      );
    }
    return line;
  });
  return `${[RULE_PATH, ...lines].join('\n')}\n`;
}
