// Browser scenarios. Each one serves a sample page from a local site, opens it in headless Chrome with the
// real @tensorpass/aiconnect-elements bundle, and records what the visitor sees and what the console says.
//
// To let the chat answer without AI Wallet, an account or a key, a scenario can play a visitor who signed in
// with TensorPass on an earlier visit (a fake token in localStorage, as the SDK's own end-to-end tests do) and
// answer TensorPass's gateway with a played model. No request leaves this computer.

import { readFile } from 'node:fs/promises';
import { startSite, startOtherOriginMcp } from './mock-site.mjs';
import { moduleText } from './browser.mjs';

const GATEWAY = 'https://plan.tensorpass.app';
const SAMPLES = new URL('../samples/', import.meta.url);

const sample = (name) => readFile(new URL(name, SAMPLES), 'utf8');

const sse = (delta, finish) => 'data: ' + JSON.stringify({ choices: [{ delta, finish_reason: finish }] }) + '\n\ndata: [DONE]\n\n';

async function playGateway(context, origin, { failWith = null, calls }) {
  const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST' };
  await context.route(GATEWAY + '/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    calls.push(request.method() + ' ' + path);
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (path === '/v1/chat/completions') {
      if (failWith) {
        return route.fulfill({ status: failWith.status, headers: cors,
          json: { error: { type: 'plan_error', ...(failWith.code ? { code: failWith.code } : {}), message: 'played failure' } } });
      }
      const body = request.postDataJSON();
      const tools = (body.tools ?? []).map((t) => t.function?.name);
      const answered = body.messages.some((m) => m.role === 'tool');
      calls.push('model offered tools: ' + JSON.stringify(tools));
      if (tools.includes('search_books') && !answered) {
        return route.fulfill({ headers: { ...cors, 'content-type': 'text/event-stream' },
          body: sse({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'search_books', arguments: '{"query":"calm"}' } }] }, 'tool_calls') });
      }
      const toolResult = body.messages.find((m) => m.role === 'tool');
      const text = toolResult ? 'From the catalog: try Piranesi by Susanna Clarke.' : 'Hello! How can I help?';
      return route.fulfill({ headers: { ...cors, 'content-type': 'text/event-stream' }, body: sse({ content: text }, 'stop') });
    }
    return route.fulfill({ headers: cors, json: { status: 'active', plans: [] } });
  });
}

async function ask(page, question) {
  const box = page.locator('aiconnect-chat textarea, aiconnect-chat input[type="text"]').first();
  await box.fill(question, { timeout: 5000 });
  await box.press('Enter');
}

/**
 * Runs one scenario. Returns the console lines, failed requests, gateway calls, site requests and the
 * text the chat shows.
 */
export async function runScenario(browser, scenario) {
  const pages = {};
  let otherOrigin = null;
  if (scenario.otherOriginMcp) {
    otherOrigin = await startOtherOriginMcp({ allowOrigin: null });
  }
  const html = (await sample(scenario.sample)).replaceAll('{{OTHER_ORIGIN_MCP}}', otherOrigin?.url ?? '');
  for (const path of scenario.paths) pages[path] = html;
  const site = await startSite({ mcpMode: scenario.mcpMode ?? 'ok', serveScript: scenario.serveScript ?? true, pages });
  const context = await browser.newContext();
  const gatewayCalls = [];
  try {
    if (scenario.signedIn) {
      await context.addInitScript(() => {
        localStorage.setItem('aiconnect:web-account', JSON.stringify({
          account: 'tensorpass', accessToken: 'played-token', refreshToken: 'played-refresh', expiresAt: Date.now() + 600_000,
        }));
      });
      await playGateway(context, site.origin, { failWith: scenario.failWith ?? null, calls: gatewayCalls });
    } else {
      // A visitor signed in to nothing: keep the run offline by refusing the gateway's beacons.
      await context.route(GATEWAY + '/**', (route) => { gatewayCalls.push('blocked ' + new URL(route.request().url()).pathname); return route.abort(); });
    }
    const page = await context.newPage();
    const consoleLines = [];
    const failedRequests = [];
    page.on('console', (m) => {
      if (!['warning', 'error'].includes(m.type())) return;
      const from = m.location()?.url ?? '';
      // Chrome logs "Failed to load resource" for any 4xx. Keep it only when it names one of the site's own files,
      // and drop the gateway beacons this offline run blocks on purpose.
      if (m.text().startsWith('Failed to load resource')) {
        if (from.startsWith(GATEWAY)) return;
        if (from.startsWith(site.origin) && new URL(from).pathname === '/api/mcp' && (scenario.mcpMode ?? 'ok') === 'ok') return;
      }
      consoleLines.push('[' + m.type() + '] ' + m.text() + (from.startsWith(site.origin) ? '  (' + new URL(from).pathname + ')' : ''));
    });
    page.on('response', (r) => {
      if (r.status() >= 400 && r.url().startsWith(site.origin)) {
        const path = new URL(r.url()).pathname;
        // A working MCP server may answer the SDK's optional GET stream with 405; that is not a failure.
        if (path === '/api/mcp' && r.request().method() === 'GET' && (scenario.mcpMode ?? 'ok') === 'ok') return;
        failedRequests.push(r.request().method() + ' ' + path + ' -> ' + r.status());
      }
    });
    page.on('requestfailed', (r) => {
      const url = new URL(r.url());
      if (url.origin !== GATEWAY) failedRequests.push(r.method() + ' ' + url.pathname + ' -> ' + (r.failure()?.errorText ?? 'failed'));
    });
    await page.goto(site.origin + (scenario.openPath ?? scenario.paths[0]), { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    let askError = null;
    if (scenario.question) {
      try {
        await ask(page, scenario.question);
        await page.waitForTimeout(scenario.waitAfterAsk ?? 4000);
      } catch (error) {
        askError = error.message.split('\n')[0];
      }
    }
    const texts = await moduleText(page);
    return {
      consoleLines: [...new Set(consoleLines)],
      failedRequests: [...new Set(failedRequests)],
      gatewayCalls,
      siteRequests: [...site.requests],
      texts,
      askError,
      otherOriginRequests: otherOrigin?.requests ?? [],
    };
  } finally {
    await context.close();
    await site.close();
    await otherOrigin?.close();
  }
}

export const scenarios = [
  {
    id: 'working',
    title: 'Working bookshop: site key, root-relative mcp, working MCP server',
    sample: '01-working-bookshop.html', paths: ['/'], signedIn: true, question: 'A calm book?',
    symptom: 'The visitor asks a question and gets an answer.',
    expect: (r) => r.texts.flat().some((t) => t.includes('Piranesi')),
  },
  {
    id: 'no-site-key',
    title: 'No site key',
    sample: '02-no-site-key.html', paths: ['/'], signedIn: false,
    symptom: 'The owner says visitors without AI Wallet only see "Sign in with OpenRouter".',
    expect: (r) => r.consoleLines.some((l) => l.includes('no TensorPass site key')) && !r.texts.flat().includes('Sign in with TensorPass'),
  },
  {
    id: 'placeholder-key',
    title: 'Placeholder key tpk_... left in place',
    sample: '08-placeholder-site-key.html', paths: ['/'], signedIn: false,
    symptom: 'The owner copied the snippet and did not replace tpk_...',
    expect: (r) => !r.consoleLines.some((l) => l.includes('no TensorPass site key')),
  },
  {
    id: 'static-mcp',
    title: 'Static site whose chat points mcp at /api/mcp, where /api/mcp does not exist',
    sample: '03-static-site-with-mcp.html', paths: ['/'], signedIn: true, mcpMode: 'missing', question: 'Hello?',
    symptom: 'Every question fails.',
    expect: (r) => r.texts.flat().some((t) => t.includes("tools are not responding")),
  },
  {
    id: 'nested-mcp',
    title: 'Bare relative mcp="api/mcp" on a nested route, /blog/post',
    sample: '04-nested-route-relative-mcp.html', paths: ['/', '/blog/post'], signedIn: true, question: 'Hello?',
    symptom: 'The chat works on the home page but fails on blog posts.',
    expect: (r) => r.failedRequests.some((f) => f.includes('/blog/api/mcp')),
    // open the nested route instead of the first path
    openPath: '/blog/post',
  },
  {
    id: 'unknown-variant',
    title: 'Unknown variant="bubble"',
    sample: '05-unknown-variant.html', paths: ['/'], signedIn: false,
    symptom: 'The chat never appears.',
    expect: (r) => r.consoleLines.some((l) => l.includes('takes the variant')),
  },
  {
    id: 'bad-attributes',
    title: 'Unsupported locale and invalid JSON in tool-labels',
    sample: '06-bad-attributes.html', paths: ['/'], signedIn: false,
    symptom: 'Tool labels and language do not apply.',
    expect: (r) => r.consoleLines.some((l) => l.includes('not valid JSON')),
  },
  {
    id: 'missing-script',
    title: 'Script path /aiconnect-elements.js returns 404',
    sample: '07-missing-script.html', paths: ['/'], signedIn: false, serveScript: false,
    symptom: 'The chat never appears.',
    expect: (r) => r.failedRequests.some((f) => f.includes('/aiconnect-elements.js -> 404')),
  },
  {
    id: 'later-key',
    title: 'Site key only on the second <aiconnect-chat>',
    sample: '10-key-on-later-chat.html', paths: ['/'], signedIn: false,
    symptom: 'The owner says the key is on the page, but the console shows the missing-key warning.',
    expect: (r) => r.consoleLines.some((l) => l.includes('no TensorPass site key')),
  },
  {
    id: 'search-key',
    title: 'Site key only on <aiconnect-search>, beside a chat',
    sample: '09-key-on-search-only.html', paths: ['/'], signedIn: false,
    symptom: 'The owner put the key on the search bar, but the chat offers only OpenRouter.',
    expect: (r) => r.consoleLines.some((l) => l.includes('no TensorPass site key')),
  },
  {
    id: 'signed-out',
    title: 'The TensorPass gateway refuses the chat with account_signed_out',
    sample: '01-working-bookshop.html', paths: ['/'], signedIn: true, question: 'Hello?',
    failWith: { status: 401, code: 'account_signed_out' },
    symptom: 'The visitor quotes a message about being signed out.',
    expect: (r) => r.texts.flat().some((t) => t.includes('signed you out')),
  },
  {
    id: 'limit',
    title: 'The TensorPass gateway refuses the chat with account_limit',
    sample: '01-working-bookshop.html', paths: ['/'], signedIn: true, question: 'Hello?',
    failWith: { status: 429, code: 'account_limit' },
    symptom: 'The visitor quotes a usage-limit message.',
    expect: (r) => r.texts.flat().some((t) => t.includes('usage limit')),
  },
];
