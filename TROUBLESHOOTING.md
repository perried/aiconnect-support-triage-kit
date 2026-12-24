# AI Connect troubleshooting guide for support

For SDK version 0.1.27. Written from the point of view of a support person answering a site owner or a visitor. Each item says what the person reports, what is usually behind it, how to check, and what to tell them.

Two habits save the most time:

1. **Ask for the browser console.** Open the page, press F12 (or Cmd+Option+I on a Mac), and look at the Console and Network tabs. AI Connect writes clear messages there for most setup mistakes.
2. **Ask for the exact words on screen, and the page address.** The words usually name the failure code (see [failure-codes.md](failure-codes.md)), and the address tells you whether the page is the home page or a nested page such as `/blog/post`.

You can paste the site's HTML into `npm run check -- page.html --page /blog/post` to run the checks below automatically.

## The chat does not appear at all

| Check | What you see | Fix |
| --- | --- | --- |
| Is the script loaded? | Network tab: `aiconnect-elements.js` is 404. | The quickstart writes `src="/aiconnect-elements.js"`, which only works if the file was uploaded to the site. Load it from jsDelivr instead: `https://cdn.jsdelivr.net/npm/@tensorpass/aiconnect-elements@0.1/dist/aiconnect-elements.js`. |
| Is the element on the page? | The tag shows as plain text, or is missing. | Some site builders strip unknown tags. Paste the snippet in an HTML or embed block. |
| Is `variant` valid? | Console: `<aiconnect-chat> takes the variant inline, panel, popup or page, not bubble.` The element draws nothing. | Use `inline`, `panel`, `popup` or `page`. Capital letters such as `Panel` are a known open issue (#1016). |

## Every question fails with "This site's tools are not responding. Try again in a moment."

This is the `site_tools_failed` message. It means the chat could not read the site's tools from the MCP server named in `mcp`. The visitor's AI account is usually fine. Look at the Network tab for the failed request to the MCP address.

1. **The site has no MCP server.** A static site that copied a snippet containing `mcp="/api/mcp"` gets this on every question. If the chat does not need the site's own data, remove the `mcp` attribute. Without it, the chat answers normally.
2. **The address is bare and relative.** `mcp="api/mcp"` is resolved against the page's own address. On the home page it reaches `/api/mcp`, but on `/blog/post` it reaches `/blog/api/mcp`, which does not exist. This is why the owner says "it works on the home page but not on blog posts". Write `mcp="/api/mcp"` with a leading slash. (Reported in #1132.)
3. **The MCP server is on another domain.** The browser blocks the request unless that server allows the site's origin (CORS). The console shows a CORS error. Add the site's origin, exactly, to the server's allowed origins.
4. **Mixed content.** A page on `https://` cannot call an `http://` MCP address. Serve the MCP server over https.
5. **Network path.** If the address is right and CORS is fine, check DNS, the TLS certificate, and whether a company firewall or proxy blocks the address (#1127 asks for a checklist like this).

## Visitors without AI Wallet only see "Sign in with OpenRouter"

The site probably has no TensorPass site key. Without a key, the chat still works for visitors who have AI Wallet or sign in with OpenRouter, but visitors signed in to nothing get no free answers, and "Sign in with TensorPass" is not offered. The console shows:

> AI Connect: this page has no TensorPass site key. ...

Fix: create a key (`npx @tensorpass/aiconnect site-key <domain>` or https://plan.tensorpass.app/sites) and add `data-site-key="tpk_..."` to the script tag.

Things that look like the key is set but are not:

- **The placeholder was left in.** `data-site-key="tpk_..."` is treated as a key, so there is **no** missing-key warning, and "Sign in with TensorPass" appears. The placeholder is sent to TensorPass as the key. Check the value itself.
- **The key is on a later chat.** The elements on a page share one connection. The first `<aiconnect-chat>` sets it up, from its own `site-key` or from the script tag. A key on a second chat is ignored.
- **The key is only on `<aiconnect-search>`.** On a page that also has a chat, a key on the search bar is not used (checked with 0.1.27). Put the key on the script tag.

The safest advice for all three: put one key on the script tag, as `data-site-key`.

## The settings in an attribute do not apply

- Console: `<aiconnect-chat> ignores its tool-labels attribute, which is not valid JSON of the right shape.` The attribute is skipped. Often a site builder or word processor changed the quotes to curly quotes or `&quot;`. Use straight double quotes inside single quotes: `tool-labels='{"search_books": "Searching"}'`.
- Console: `<aiconnect-chat> speaks en, fr, he, ar, zh, not de.` The chat falls back to English. Only those five languages are built in.

## The visitor quotes an error message

Run `npm run lookup -- "<the words the visitor quoted>"` to find the failure code. Then read the matching row in [failure-codes.md](failure-codes.md). The message already tells the visitor what to do. Common ones:

| Visitor reads | Code | What it means | Next step |
| --- | --- | --- | --- |
| "AI Wallet is locked. Unlock it, then try again." | `wallet_locked` | The wallet is locked. | Unlock AI Wallet and try again. |
| "ChatGPT signed you out. Sign in to ChatGPT again in AI Wallet, then try again." | `account_signed_out` | The provider ended the sign-in. | Sign in to that account again in the wallet. |
| "Your ChatGPT API key was refused. Replace it in AI Wallet, then try again." | `account_key_invalid` | The stored API key is wrong or revoked. | Replace the key in the wallet. |
| "This site has used the AI it may use today. ..." | `site_daily_limit` | The visitor's wallet limits how much one site may use per day. | Raise the site's daily limit in the wallet's settings, or wait until tomorrow. |
| "AI Wallet was updated. Reload this page to keep using it." | `wallet_updated` | The extension updated while the page was open. | Reload the page. |
| "You have used the free answers on this site. Sign in to keep asking." | `free_used` | The 3 free answers in 24 hours are used. | Sign in, or install AI Wallet. |
| "This site's tools are not responding. Try again in a moment." | `site_tools_failed` | The site's MCP server could not be read. | See the MCP section above. This is usually the site owner's setup, not the visitor. |

The wording changes with who answers: the AI Wallet extension says "AI Wallet", the TensorPass app says "TensorPass", and an account signed in on the page has its own lines. The table has all three.

## Questions to ask in the first reply

1. The page address where it happens, and whether it happens on other pages.
2. The exact words on screen, or a screenshot.
3. The browser and device (desktop Chrome, Firefox, Safari on iPhone, Android).
4. How the visitor connects: AI Wallet, the TensorPass app, Sign in with TensorPass, Sign in with OpenRouter, or the free answers.
5. The HTML snippet they pasted, including the script tag.
6. The Console and Network tabs, if they can open them.

## What to pass to engineers

A good bug report has: SDK version, page address, browser and device, the snippet, the console lines, the failed network requests with their status, the steps, what was expected and what happened. Say whether you reproduced it, and how.
