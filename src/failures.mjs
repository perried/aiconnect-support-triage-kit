// The failure codes of AI Connect and the exact words the visitor reads for each one.
// The words come from the installed SDK itself (failureText and builtInFailureMessages of
// @tensorpass/aiconnect-react), not from a copy, so they match the installed version.

import { WALLET_FAILURE_CODES, WalletRequestError, failureCodeOf } from '@tensorpass/aiconnect';
import { builtInFailureMessages, failureText } from '@tensorpass/aiconnect-react';

export const LANGUAGES = Object.keys(builtInFailureMessages);

// Who answered decides the wording: the AI Wallet extension, the TensorPass app on a phone, or an account
// signed in on the page (OpenRouter or TensorPass) with no wallet.
export const SOURCES = {
  wallet: { host: 'extension', label: 'AI Wallet extension' },
  app: { host: 'local', label: 'TensorPass app on a phone' },
  web: { host: null, label: 'Signed in on the page, no wallet' },
};

export function visitorText(code, { language = 'en', source = 'wallet', account = 'ChatGPT' } = {}) {
  const error = code ? new WalletRequestError('developer message', 400, undefined, code) : new Error('no code');
  return failureText(error, { account, host: SOURCES[source].host, messages: builtInFailureMessages[language] });
}

export function failureTable({ language = 'en', account = 'ChatGPT' } = {}) {
  return WALLET_FAILURE_CODES.map((code) => ({
    code,
    wallet: visitorText(code, { language, source: 'wallet', account }),
    app: visitorText(code, { language, source: 'app', account }),
    web: visitorText(code, { language, source: 'web', account: account === 'ChatGPT' ? 'OpenRouter' : account }),
  }));
}

export function failureTableMarkdown(options = {}) {
  const rows = failureTable(options);
  const cell = (text) => text.replaceAll('|', '\\|');
  return [
    '| Code | AI Wallet extension | TensorPass app on a phone | Signed in on the page |',
    '| --- | --- | --- | --- |',
    ...rows.map((r) => '| `' + r.code + '` | ' + cell(r.wallet) + ' | ' + cell(r.app) + ' | ' + cell(r.web) + ' |'),
    '| _(no code)_ | ' + builtInFailureMessages[options.language ?? 'en'].generic + ' | | |',
  ].join('\n');
}

// Turns a visitor line into a pattern: the placeholders {account} and {wallet} become wildcards.
function patternOf(line) {
  const escaped = line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('^' + escaped.replaceAll('\\{account\\}', '(.+?)').replaceAll('\\{wallet\\}', '(.+?)') + '$', 'iu');
}

function normalize(text) {
  return text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
}

/**
 * Finds which failure code a visitor's message describes, from the words they quoted.
 * Searches every built-in language and all three sources.
 */
export function lookupVisitorText(text) {
  const wanted = normalize(text);
  const matches = [];
  for (const language of LANGUAGES) {
    const messages = builtInFailureMessages[language];
    for (const code of [...WALLET_FAILURE_CODES, null]) {
      for (const [source, { host }] of Object.entries(SOURCES)) {
        const line = code
          ? (host === null ? messages.web[code] : host === 'local' ? messages.local[code] : undefined) ?? messages.codes[code]
          : messages.generic;
        if (patternOf(normalize(line)).test(wanted)) {
          matches.push({ code: code ?? '(no code)', language, source, template: line });
        }
      }
    }
  }
  const seen = new Set();
  return matches.filter((m) => {
    const key = m.code + '|' + m.language;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export { failureCodeOf };
