// Static checks on an AI Connect embed: the HTML a site owner pasted into a ticket, or a saved page.
// These checks read the markup only. They catch the setup mistakes that later show up as a missing chat,
// a console warning, or "This site's tools are not responding."

import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const VARIANTS = ['inline', 'panel', 'popup', 'page'];
const LOCALES = ['en', 'fr', 'he', 'ar', 'zh'];
const JSON_ATTRIBUTES = ['suggestions', 'tool-labels', 'guards', 'credit'];
const PLACEHOLDER_KEY = /^(tpk_\.\.\.|tpk_|your[_-]?site[_-]?key|site[_-]?key|\.\.\.|<.*>)$/i;

/** Reads a file path, or treats the argument as HTML when it starts with "<". */
export async function readHtml(source) {
  if (source.trimStart().startsWith('<')) return source;
  return readFile(source, 'utf8');
}

/**
 * Checks one page. pagePath is the path the page is served at, such as /blog/post, which decides where a
 * bare relative mcp address points. Returns findings, each with a level: problem, warning or note.
 */
export function checkEmbed(html, { pagePath = '/' } = {}) {
  const dom = new JSDOM(html);
  const { document } = dom.window;
  const findings = [];
  const add = (level, title, detail, fix) => findings.push({ level, title, detail, fix });

  const modules = [...document.querySelectorAll('aiconnect-chat, aiconnect-search')];
  const scripts = [...document.querySelectorAll('script[src]')];
  const elementScripts = scripts.filter((s) => /aiconnect-(elements|loader)(\.js)?/.test(s.getAttribute('src') ?? ''));

  if (modules.length === 0) {
    add('problem', 'No AI Connect element on the page',
      'The page has no <aiconnect-chat> or <aiconnect-search>.',
      'Check that the snippet was pasted whole, and that the site builder did not strip custom tags.');
  }
  if (modules.length > 0 && elementScripts.length === 0) {
    add('problem', 'The AI Connect script is not loaded',
      'The page has an AI Connect element but no script tag for aiconnect-elements.js or aiconnect-loader.js, so the element stays empty.',
      'Add the script tag from the quickstart, for example from https://cdn.jsdelivr.net/npm/@tensorpass/aiconnect-elements@0.1/dist/aiconnect-elements.js.');
  }
  for (const s of elementScripts) {
    const src = s.getAttribute('src') ?? '';
    if (!/^https?:\/\//.test(src) && !src.startsWith('//')) {
      add('note', 'The script is loaded from the site itself: ' + src,
        'A path on your own site only works if the file was uploaded there. The README quickstart writes src="/aiconnect-elements.js", which returns 404 on a site that never hosted the file.',
        'Load it from jsDelivr, or confirm that ' + src + ' is on the server (open it in a browser tab).');
    }
    if (!s.hasAttribute('defer') && !s.hasAttribute('async') && s.parentElement?.localName === 'head') {
      add('note', 'The script tag has no defer', 'Not an error, but the quickstart uses defer.', 'Add defer.');
    }
  }

  if (modules.length > 0) {
    // The elements of a page share one client. On a page with <aiconnect-chat>, the first chat creates it, from its
    // own site-key or else the script tag's data-site-key; a key only on <aiconnect-search> is not used. A page with
    // only search bars uses the search bar's key. Checked in headless Chrome with 0.1.27; see TROUBLESHOOTING.md.
    const chats = modules.filter((m) => m.localName === 'aiconnect-chat');
    const creator = chats[0] ?? modules[0];
    const scriptKey = document.querySelector('script[data-site-key]')?.getAttribute('data-site-key') || null;
    const own = creator.getAttribute('site-key') || null;
    const key = own ?? scriptKey;
    const where = own ? 'site-key on the first <' + creator.localName + '>' : 'data-site-key on the script tag';
    const allKeys = new Set([scriptKey, ...modules.map((m) => m.getAttribute('site-key'))].filter(Boolean));
    if (allKeys.size > 1) {
      add('warning', 'More than one site key on the page',
        'Found: ' + [...allKeys].join(', ') + '. The elements share one client, so only one key is used: the first <aiconnect-chat>\'s site-key if it has one, otherwise the script tag\'s. Here that is ' + (key ?? 'none') + '.',
        'Keep one key per page, on the script tag.');
    }
    const laterKey = modules.filter((m) => m !== creator).map((m) => m.getAttribute('site-key')).find(Boolean);
    const searchKey = chats.length > 0 && !key
      ? modules.filter((m) => m.localName === 'aiconnect-search').map((m) => m.getAttribute('site-key')).find(Boolean)
      : undefined;
    if (searchKey) {
      add('problem', 'The site key is only on <aiconnect-search>, so the chat has no key',
        'Only <aiconnect-search> carries site-key="' + searchKey + '". With 0.1.27, a page that also has <aiconnect-chat> takes the key from the first chat or from the script tag, and the key on the search bar is not used: the console shows the missing-key warning and the chat offers only "Sign in with OpenRouter".',
        'Move the key to data-site-key on the script tag, which every element reads.');
    } else if (!key && laterKey && creator.localName === 'aiconnect-chat') {
      add('problem', 'The site key is on a later element, so the page has no key',
        'The first <aiconnect-chat> has no site-key and the script tag has no data-site-key. It creates the shared client without a key, and a key on a later element is ignored. The console shows the missing-key warning.',
        'Move the key to data-site-key on the script tag, or to the first <aiconnect-chat>.');
    } else if (!key) {
      add('warning', 'No TensorPass site key',
        'Without a key the chat still answers visitors who have AI Wallet or sign in with OpenRouter, but visitors signed in to nothing get no free answers, the connect window offers no "Sign in with TensorPass", and the SDK writes "AI Connect: this page has no TensorPass site key." to the console.',
        'Create a key with npx @tensorpass/aiconnect site-key <domain> and put it as data-site-key on the script tag or site-key on the element.');
    } else if (PLACEHOLDER_KEY.test(key.trim()) || key.includes('...')) {
      add('problem', 'The site key is still the placeholder: ' + key,
        'The key comes from ' + where + '. The SDK treats any non-empty text as a key, so the missing-key warning does not appear, "Sign in with TensorPass" is offered, and the placeholder is sent to TensorPass as the key.',
        'Replace it with the real key, which starts with tpk_.');
    } else if (!key.startsWith('tpk_')) {
      add('warning', 'The site key does not start with tpk_: ' + key,
        'The key comes from ' + where + '. TensorPass site keys start with tpk_.',
        'Copy the key again from https://plan.tensorpass.app/sites.');
    }
  }

  for (const m of modules) {
    const name = '<' + m.localName + '>';
    const variant = m.getAttribute('variant');
    if (m.localName === 'aiconnect-chat' && variant !== null && !VARIANTS.includes(variant)) {
      add('problem', name + ' has an unknown variant: ' + variant,
        'The element draws nothing for a variant other than inline, panel, popup or page, and the console says: <aiconnect-chat> takes the variant inline, panel, popup or page, not ' + variant + '.',
        'Use one of: ' + VARIANTS.join(', ') + '.');
    }
    const locale = m.getAttribute('locale');
    if (locale && !LOCALES.includes(locale)) {
      add('warning', name + ' asks for a language the modules do not have: ' + locale,
        'The chat falls back to English, and the console says which languages it speaks.',
        'Use one of: ' + LOCALES.join(', ') + ', or leave locale out.');
    }
    for (const attr of JSON_ATTRIBUTES) {
      const raw = m.getAttribute(attr);
      if (raw === null || attr === 'credit' && !raw.trim().startsWith('{')) continue;
      try {
        JSON.parse(raw);
      } catch {
        add('warning', name + ' has invalid JSON in ' + attr,
          'The element ignores the attribute, and the console says it "is not valid JSON of the right shape". A common cause is HTML-escaped quotes (&quot;) or curly quotes from a site builder.',
          'Use straight double quotes inside single-quoted attributes, for example ' + attr + '=\'["Question"]\'.');
      }
    }
    const mcp = m.getAttribute('mcp');
    if (mcp !== null) {
      const value = mcp.trim();
      if (value === '') {
        add('warning', name + ' has an empty mcp attribute', 'An mcp address with no server behind it fails every question.',
          'Remove the attribute if the site has no MCP server.');
      } else if (/^https?:\/\//.test(value)) {
        let target;
        try { target = new URL(value); } catch { target = null; }
        add('note', name + ' reads its tools from another address: ' + value,
          'A server on another origin must allow this site in its CORS settings, and the page\'s Content-Security-Policy must list it in connect-src.',
          'If questions fail with "This site\'s tools are not responding.", check the browser console for a CORS error.');
        if (target && target.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(target.hostname)) {
          add('warning', 'The MCP address uses plain http: ' + value,
            'A page served over https cannot call an http address; the browser blocks it as mixed content.',
            'Serve the MCP server over https.');
        }
      } else if (!value.startsWith('/')) {
        const resolved = new URL(value, 'https://site.example' + pagePath).pathname;
        add(resolved === '/' + value ? 'note' : 'problem', name + ' uses a bare relative mcp address: ' + value,
          'The browser resolves it against the page\'s own address. On a page at ' + pagePath + ' it points to ' + resolved + '.'
            + (resolved === '/' + value ? '' : ' The server there is probably missing, so every question fails with "This site\'s tools are not responding."'),
          'Write a root-relative path, mcp="/' + value.replace(/^\.\//, '') + '", or an absolute URL.');
      } else {
        add('note', name + ' reads its tools from mcp="' + value + '"',
          'This works only if an MCP server answers at ' + value + '. On a static site with no server, every question fails with "This site\'s tools are not responding."',
          'If the site has no MCP server, remove the mcp attribute.');
      }
    }
  }
  return findings;
}

export function formatFindings(findings) {
  if (findings.length === 0) return '  No problems found.\n';
  const order = { problem: 0, warning: 1, note: 2 };
  const label = { problem: 'PROBLEM', warning: 'WARNING', note: 'NOTE   ' };
  return [...findings].sort((a, b) => order[a.level] - order[b.level]).map((f) =>
    '  ' + label[f.level] + '  ' + f.title + '\n           ' + f.detail + '\n           Fix: ' + f.fix + '\n').join('');
}
