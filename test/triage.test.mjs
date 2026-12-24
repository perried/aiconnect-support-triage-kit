import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkEmbed } from '../src/check-embed.mjs';
import { failureTable, lookupVisitorText, visitorText } from '../src/failures.mjs';
import { findBrowser, launchBrowser } from '../src/browser.mjs';
import { runScenario, scenarios } from '../src/scenarios.mjs';

const sample = (name) => readFile(new URL('../samples/' + name, import.meta.url), 'utf8');
const titles = (findings) => findings.map((f) => f.level + ': ' + f.title).join('\n');

test('a working embed has no problems or warnings', async () => {
  const findings = checkEmbed(await sample('01-working-bookshop.html'));
  assert.equal(findings.filter((f) => f.level !== 'note').length, 0, titles(findings));
});

test('a missing site key is a warning', async () => {
  const findings = checkEmbed(await sample('02-no-site-key.html'));
  assert.ok(findings.some((f) => f.level === 'warning' && f.title === 'No TensorPass site key'), titles(findings));
});

test('a bare relative mcp address on a nested route is a problem', async () => {
  const html = await sample('04-nested-route-relative-mcp.html');
  assert.ok(checkEmbed(html, { pagePath: '/blog/post' }).some((f) => f.level === 'problem' && f.title.includes('bare relative')));
  // On the home page the same address happens to resolve correctly, so it is only a note.
  assert.ok(!checkEmbed(html, { pagePath: '/' }).some((f) => f.level === 'problem'));
});

test('an unknown variant is a problem', async () => {
  const findings = checkEmbed(await sample('05-unknown-variant.html'));
  assert.ok(findings.some((f) => f.level === 'problem' && f.title.includes('unknown variant')), titles(findings));
});

test('bad locale and invalid JSON are warnings', async () => {
  const findings = checkEmbed(await sample('06-bad-attributes.html'));
  assert.equal(findings.filter((f) => f.level === 'warning').length, 2, titles(findings));
});

test('the placeholder key is a problem', async () => {
  const findings = checkEmbed(await sample('08-placeholder-site-key.html'));
  assert.ok(findings.some((f) => f.level === 'problem' && f.title.includes('placeholder')), titles(findings));
});

test('a key only on a later chat is a problem', async () => {
  const findings = checkEmbed(await sample('10-key-on-later-chat.html'));
  assert.ok(findings.some((f) => f.level === 'problem' && f.title.includes('later element')), titles(findings));
});

test('a key only on the search bar, beside a chat, is a problem', async () => {
  const findings = checkEmbed(await sample('09-key-on-search-only.html'));
  assert.ok(findings.some((f) => f.level === 'problem' && f.title.includes('aiconnect-search')), titles(findings));
});

test('a missing script tag is a problem', () => {
  const findings = checkEmbed('<html><body><aiconnect-chat site-key="tpk_x"></aiconnect-chat></body></html>');
  assert.ok(findings.some((f) => f.title === 'The AI Connect script is not loaded'), titles(findings));
});

test('every failure code has visitor wording in every language', () => {
  const rows = failureTable();
  assert.ok(rows.length >= 30);
  for (const row of rows) assert.ok(row.wallet && row.app && row.web, row.code);
  for (const language of ['en', 'fr', 'he', 'ar', 'zh']) {
    for (const row of failureTable({ language })) assert.ok(row.wallet, language + ' ' + row.code);
  }
});

test('a quoted visitor message maps back to its code', () => {
  assert.equal(lookupVisitorText("This site's tools are not responding. Try again in a moment.")[0].code, 'site_tools_failed');
  assert.equal(lookupVisitorText('Claude signed you out. Sign in to Claude again in AI Wallet, then try again.')[0].code, 'account_signed_out');
  assert.equal(lookupVisitorText('TensorPass signed you out. Connect your AI again to sign in.')[0].code, 'account_signed_out');
  assert.equal(lookupVisitorText(visitorText('wallet_locked', { source: 'app' }))[0].code, 'wallet_locked');
  assert.equal(lookupVisitorText('Something went wrong. Try again in a moment.')[0].code, '(no code)');
  assert.equal(lookupVisitorText('My chat is broken').length, 0);
});

test('browser scenarios reproduce the expected symptoms', { skip: findBrowser() ? false : 'no Chrome found' }, async () => {
  const browser = await launchBrowser();
  try {
    for (const scenario of scenarios) {
      const result = await runScenario(browser, scenario);
      assert.ok(scenario.expect(result), scenario.id + ' did not behave as expected: ' + JSON.stringify(result.texts));
    }
  } finally {
    await browser.close();
  }
});
