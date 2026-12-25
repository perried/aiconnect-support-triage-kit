# AI Connect support triage kit

A small, offline support toolkit for websites built with [TensorPass AI Connect](https://github.com/tensorpass/aiconnect), the open-source SDK that runs a site's AI chat on each visitor's own AI account.

It is written from a support specialist's side of the desk: a site owner or visitor writes in, and the job is to work out what they are seeing, reproduce it, and give a clear fix.

## What it does

1. **Checks an embed snippet** (`check`). Reads the HTML a site owner pasted and flags common setup mistakes: no script tag, a script loaded from the site itself, a missing site key, the placeholder `tpk_...` left in, a key on a later chat or only on the search bar, an unknown `variant`, an unsupported `locale`, broken JSON in attributes, and `mcp` addresses that break on nested pages or point nowhere.
2. **Lists every failure code with the exact words the visitor reads** (`failures`), in English, French, Hebrew, Arabic or Chinese, and for each of the three ways a visitor can be connected. The words are read from the installed SDK, not copied by hand. [failure-codes.md](failure-codes.md) is the generated English table.
3. **Looks up a message a visitor quoted** (`lookup`) and names the failure code behind it.
4. **Reproduces 12 support scenarios in headless Chrome** (`scenarios`) with the real `@tensorpass/aiconnect-elements` bundle, and records the console lines, failed requests and the text the chat shows.

[TROUBLESHOOTING.md](TROUBLESHOOTING.md) is the plain-English guide that ties these together.

## Run it

Needs Node.js 22.22.2+ on the 22.x line, 24.15+ on the 24.x line, or 26 or later (jsdom 31 requires this; Node 20 will not work). The browser scenarios also need Google Chrome or Chromium (or set `CHROME_PATH`).

```bash
npm install
npm run demo            # everything
npm test                # unit tests, plus the browser scenarios when Chrome is present
```

Individual commands:

```bash
npm run check -- samples/04-nested-route-relative-mcp.html --page /blog/post
npm run check -- - < pasted-snippet.html
npm run check-samples
npm run failures
npm run failures -- --lang fr
npm run failures -- --markdown
npm run lookup -- "This site's tools are not responding. Try again in a moment."
npm run scenarios -- --list
npm run scenarios -- nested-mcp static-mcp
```

`check` exits with 1 when it finds a problem, so it can be used in a script.

## Offline and mock mode

No API keys, TensorPass account or AI Wallet are needed, and nothing is sent to TensorPass.

- The sample pages are served by a small local web server, together with the elements bundle from `node_modules` and a tiny local MCP server at `/api/mcp`.
- To make the chat answer without a wallet or an account, the scenarios play a visitor who signed in with TensorPass on an earlier visit: a fake token in `localStorage`, the same approach the SDK's own end-to-end tests use. Requests to TensorPass's gateway (`https://plan.tensorpass.app`) are intercepted inside the browser and answered by a played model, which calls the `search_books` tool when the chat offers it. For visitors signed in to nothing, the gateway's requests are blocked.
- The failure scenarios make the played gateway refuse the chat with a real error code, such as `account_signed_out`.

So the SDK, the elements and the chat's behaviour are real; only the AI answers and the gateway are played.

## Scenarios

| Id | What it reproduces |
| --- | --- |
| `working` | A correct bookshop embed: the model calls `search_books` on the local MCP server and answers from the catalog. |
| `no-site-key` | No site key: console warning, and only "Sign in with OpenRouter" is offered. |
| `placeholder-key` | `tpk_...` left in place: no warning, and "Sign in with TensorPass" is offered. |
| `static-mcp` | `mcp="/api/mcp"` on a site with no MCP server: "This site's tools are not responding." |
| `nested-mcp` | `mcp="api/mcp"` on `/blog/post` goes to `/blog/api/mcp` (404): the same message. |
| `unknown-variant` | `variant="bubble"`: the chat draws nothing. |
| `bad-attributes` | `locale="de"` and invalid JSON in `tool-labels`: console errors, settings ignored. |
| `missing-script` | `/aiconnect-elements.js` returns 404: the chat never appears. |
| `later-key` | The key is only on the second chat: missing-key warning. |
| `search-key` | The key is only on `<aiconnect-search>` beside a chat: missing-key warning. |
| `signed-out` | The gateway refuses with `account_signed_out`: "TensorPass signed you out. ..." |
| `limit` | The gateway refuses with `account_limit`: "TensorPass has reached its usage limit for now. ..." |

## Sample pages

`samples/` holds the embed snippets used above, including the broken ones, so you can try the checker on them.

## Limits

- The checks read the HTML only. They cannot know whether a site really has an MCP server, so `mcp="/api/mcp"` is reported as a note.
- The scenarios cover the Web Components embed. React apps use the same core SDK, but are not driven here.
- Real wallet behaviour (locking, approvals, provider sign-ins) is not reproduced; those failures are covered through the failure-code table.
- Findings about SDK behaviour were checked against 0.1.27 on 24 December 2026.

## Layout

```
src/cli.mjs           command line
src/check-embed.mjs   static embed checks
src/failures.mjs      failure codes, visitor wording, lookup
src/scenarios.mjs     browser scenarios
src/mock-site.mjs     local site, MCP server, elements bundle
src/browser.mjs       finds Chrome, reads the chat's text
samples/              embed snippets
test/                 node:test tests
```

Built with the published packages `@tensorpass/aiconnect`, `@tensorpass/aiconnect-react` and `@tensorpass/aiconnect-elements` 0.1.27 (Apache 2.0). Not affiliated with TensorPass.
