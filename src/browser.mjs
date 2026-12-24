// Finds a Chrome or Chromium to drive with playwright-core. The browser scenarios need one;
// the embed checks and the failure-code lookup do not.

import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

const CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);

export function findBrowser() {
  return CANDIDATES.find((path) => existsSync(path)) ?? null;
}

export async function launchBrowser() {
  const executablePath = findBrowser();
  if (!executablePath) {
    throw new Error('No Chrome or Chromium found. Install Google Chrome, or set CHROME_PATH to the browser executable.');
  }
  return chromium.launch({ executablePath, headless: true });
}

/** Visible text of an AI Connect element, read through its shadow root, where the module draws itself. */
export async function moduleText(page, selector = 'aiconnect-chat, aiconnect-search') {
  return page.evaluate((sel) => {
    const elements = [...document.querySelectorAll(sel)];
    return elements.map((el) => {
      const out = [];
      const walk = (node) => {
        if (node.nodeType === 3) {
          const text = node.textContent.replace(/\s+/g, ' ').trim();
          if (text) out.push(text);
        }
        if (node.tagName === 'STYLE') return;
        for (const child of node.childNodes) walk(child);
        if (node.shadowRoot) walk(node.shadowRoot);
      };
      if (el.shadowRoot) walk(el.shadowRoot);
      return out;
    });
  }, selector);
}
