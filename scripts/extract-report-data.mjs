#!/usr/bin/env node
// Writes the data of a Playwright HTML report to a zip file, so that a secret scan can read it:
// the report keeps it (test titles, errors, console output) as base64 inside index.html.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const USAGE = 'Usage: node scripts/extract-report-data.mjs <report/index.html> <output.zip>';
const DATA =
  /<template id="playwrightReportBase64">data:application\/zip;base64,([A-Za-z0-9+/=]+)<\/template>/;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { help: { type: 'boolean' } }
});

if (values.help) {
  console.log(USAGE);
} else if (positionals.length === 2) {
  const [page, output] = positionals;
  const data = DATA.exec(readFileSync(page, 'utf8'))?.[1];
  if (data) {
    writeFileSync(output, Buffer.from(data, 'base64'));
  } else {
    console.error(`No report data found in ${page}`);
    process.exitCode = 1;
  }
} else {
  console.error(USAGE);
  process.exitCode = 2;
}
