#!/usr/bin/env node
// AI Connect support triage kit: command line entry point.

import { readdir, readFile } from 'node:fs/promises';
import { checkEmbed, formatFindings, readHtml } from './check-embed.mjs';
import { failureTable, failureTableMarkdown, lookupVisitorText, LANGUAGES } from './failures.mjs';
import { findBrowser, launchBrowser } from './browser.mjs';
import { scenarios, runScenario } from './scenarios.mjs';

const SAMPLES = new URL('../samples/', import.meta.url);

const HELP = `
AI Connect support triage kit (offline, no API keys)

  node src/cli.mjs demo                         Run everything: embed checks, failure codes, browser scenarios
  node src/cli.mjs check <file.html|-> [--page /blog/post]
                                                Check an embed snippet or saved page (--page: the path it is served at)
  node src/cli.mjs check-samples                Check every page in samples/
  node src/cli.mjs failures [--lang en] [--markdown]
                                                List every failure code with the exact words the visitor reads
  node src/cli.mjs lookup "<message the visitor quoted>"
                                                Find the failure code behind a visitor's message
  node src/cli.mjs scenarios [id ...]           Reproduce setup problems in headless Chrome
  node src/cli.mjs scenarios --list             List the scenarios
`;

function option(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

async function readStdin() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

async function checkFile(source, pagePath) {
  const html = source === '-' ? await readStdin() : await readHtml(source);
  const findings = checkEmbed(html, { pagePath });
  console.log('Check of ' + (source === '-' ? 'standard input' : source) + ' (served at ' + pagePath + ')');
  process.stdout.write(formatFindings(findings));
  return findings.some((f) => f.level === 'problem') ? 1 : 0;
}

async function checkSamples() {
  const files = (await readdir(SAMPLES)).filter((f) => f.endsWith('.html')).sort();
  for (const file of files) {
    const pagePath = file.startsWith('04-') ? '/blog/post' : '/';
    const findings = checkEmbed(await readFile(new URL(file, SAMPLES), 'utf8'), { pagePath });
    const counts = { problem: 0, warning: 0, note: 0 };
    for (const f of findings) counts[f.level] += 1;
    console.log('\n' + file + ' (served at ' + pagePath + '): ' + counts.problem + ' problem(s), ' + counts.warning + ' warning(s), ' + counts.note + ' note(s)');
    process.stdout.write(formatFindings(findings));
  }
}

function printFailures(args) {
  const language = option(args, '--lang') ?? 'en';
  if (!LANGUAGES.includes(language)) {
    console.error('Unknown language ' + language + '. Available: ' + LANGUAGES.join(', '));
    return 2;
  }
  if (args.includes('--markdown')) {
    console.log(failureTableMarkdown({ language }));
    return 0;
  }
  console.log('Failure codes and the words the visitor reads (' + language + '), from the installed SDK:\n');
  for (const row of failureTable({ language })) {
    console.log(row.code);
    console.log('  AI Wallet:        ' + row.wallet);
    if (row.app !== row.wallet) console.log('  TensorPass app:   ' + row.app);
    if (row.web !== row.wallet) console.log('  Signed in on page: ' + row.web);
  }
  return 0;
}

function lookup(text) {
  if (!text) {
    console.error('Give the message the visitor quoted, in quotes.');
    return 2;
  }
  const matches = lookupVisitorText(text);
  console.log('Visitor wrote: ' + text);
  if (matches.length === 0) {
    console.log('  No built-in failure message matches. It may be a guard message, a custom failureMessages text, or a browser error.');
    return 1;
  }
  for (const m of matches) {
    console.log('  code: ' + m.code + '   language: ' + m.language + '   shown by: ' + m.source);
  }
  return 0;
}

function describe(r) {
  const lines = [];
  for (const l of r.consoleLines) lines.push('    console: ' + (l.length > 230 ? l.slice(0, 227) + '...' : l));
  for (const l of r.failedRequests) lines.push('    failed request: ' + l);
  if (r.askError) lines.push('    could not ask: ' + r.askError);
  const text = r.texts.map((t) => t.join(' | ')).join('  ||  ');
  lines.push('    chat shows: ' + (text ? (text.length > 300 ? text.slice(0, 297) + '...' : text) : '(nothing: the element drew no chat)'));
  return lines.join('\n');
}

async function runScenarios(ids) {
  if (ids.includes('--list')) {
    for (const s of scenarios) console.log(s.id.padEnd(16) + s.title);
    return 0;
  }
  if (!findBrowser()) {
    console.error('No Chrome or Chromium found. Install Google Chrome, or set CHROME_PATH. The check, failures and lookup commands work without it.');
    return 2;
  }
  const chosen = ids.length ? scenarios.filter((s) => ids.includes(s.id)) : scenarios;
  const unknown = ids.filter((id) => !scenarios.some((s) => s.id === id));
  if (unknown.length) {
    console.error('Unknown scenario: ' + unknown.join(', ') + '. Use --list.');
    return 2;
  }
  const browser = await launchBrowser();
  let failed = 0;
  try {
    for (const s of chosen) {
      const started = Date.now();
      const r = await runScenario(browser, s);
      const ok = s.expect(r);
      if (!ok) failed += 1;
      console.log('\n[' + (ok ? 'reproduced' : 'NOT AS EXPECTED') + '] ' + s.id + ': ' + s.title + ' (' + ((Date.now() - started) / 1000).toFixed(1) + ' s)');
      console.log('    reported as: ' + s.symptom);
      console.log(describe(r));
    }
  } finally {
    await browser.close();
  }
  console.log('\n' + (chosen.length - failed) + ' of ' + chosen.length + ' scenarios behaved as expected.');
  return failed ? 1 : 0;
}

async function main() {
  const [command = 'demo', ...args] = process.argv.slice(2);
  switch (command) {
    case 'check': {
      const source = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--page');
      if (!source) { console.error('Give an HTML file, or - for standard input.'); return 2; }
      return checkFile(source, option(args, '--page') ?? '/');
    }
    case 'check-samples':
      await checkSamples();
      return 0;
    case 'failures':
      return printFailures(args);
    case 'lookup':
      return lookup(args.join(' '));
    case 'scenarios':
      return runScenarios(args);
    case 'demo': {
      console.log('=== 1. Embed checks on the sample pages ===');
      await checkSamples();
      console.log('\n=== 2. Failure codes and visitor wording (English) ===\n');
      printFailures([]);
      console.log('\n=== 3. Look up what a visitor quoted ===');
      lookup("This site's tools are not responding. Try again in a moment.");
      lookup('TensorPass signed you out. Connect your AI again to sign in.');
      console.log('\n=== 4. Browser scenarios ===');
      return runScenarios([]);
    }
    case 'help':
    case '--help':
    case '-h':
      console.log(HELP);
      return 0;
    default:
      console.error('Unknown command: ' + command);
      console.log(HELP);
      return 2;
  }
}

process.exitCode = await main();
