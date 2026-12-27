// What may be shown of the publishing tool's output. Workflow logs of a public repository are
// public, and the tool names the account in some messages.

const VERSION_ID_PATTERN = /Version ID:\s*([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/i;
// Account and zone ids are 32 hexadecimal characters; a version id has dashes and stays.
const ACCOUNT_ID_PATTERN = /[0-9a-f]{32}/gi;

/**
 * The id of the version the tool has just published, or null when its output names none.
 * @param {string} output
 * @returns {string | null}
 */
export function versionIdOf(output) {
  return VERSION_ID_PATTERN.exec(output)?.[1] ?? null;
}

/**
 * The output without the given secrets, account ids and every word with an "@" (e-mail addresses).
 * @param {string} output
 * @param {string[]} secrets not empty
 * @returns {string}
 */
export function redactOutput(output, secrets) {
  let text = output;
  for (const secret of secrets) text = text.replaceAll(secret, '[redacted]');
  return text
    .replaceAll(ACCOUNT_ID_PATTERN, '[redacted id]')
    .replaceAll(/\S+/g, (word) => (word.includes('@') ? '[redacted]' : word));
}
