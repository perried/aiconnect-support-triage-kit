# Doc gaps and bugs found while building this kit

Checked against `tensorpass/aiconnect` main at e699fdb (SDK 0.1.27) on 24 December 2026, and against the open and closed issues. **Nothing here has been filed.** These are candidates for Perrie to review first.

## 1. A site key on `<aiconnect-search>` is not used when the page also has `<aiconnect-chat>` (possible bug)

- Where: `packages/elements/src/pageClient.ts`, lines 1-27. The comment says "The first element on the page creates it, with the site's TensorPass site key ...: the element's `site-key` ... or the data attributes ... on the script tag".
- Docs: the Web Components docs say `<aiconnect-search>` accepts `site-key` (https://tensorpass.app/docs/modules/web-components, "`<aiconnect-search>`").
- What happens in headless Chrome with 0.1.27:
  - `<aiconnect-search site-key="tpk_A">` followed by `<aiconnect-chat>` with no key: the console shows the missing-key warning, the chat offers only "Sign in with OpenRouter", and no `load` beacon is sent.
  - The same with the chat first and the search bar second: same result.
  - `<aiconnect-search site-key="tpk_A">` alone: no warning, and the beacon carries `tpk_A`.
  - `data-site-key` on the script tag: works for every element.
- Why it matters for support: the owner did put a key on the page, so "no site key" is hard to believe, and the warning does not say which element it read.
- Reproduce: `npm run scenarios -- search-key`, sample `samples/09-key-on-search-only.html`.
- Suggested report: either use a `site-key` from any element of the page, or say in the docs that on a page with a chat the key must be on the script tag or on the chat.
- Searched issues for "aiconnect-search" with "site key": no existing report found.

## 2. The placeholder `tpk_...` counts as a site key, with no warning (small bug or docs note)

- Where: `packages/core/src/missingSiteKey.ts`, `warnMissingSiteKey` (line 16) warns only when the key is missing or blank.
- What happens: with `data-site-key="tpk_..."`, copied straight from the README and docs snippets, there is no console warning, and the connect window offers "Sign in with TensorPass". The placeholder is sent to TensorPass as the key in the beacon.
- Why it matters: the usual missing-key clue is absent, so a copied placeholder is harder to spot than a missing key.
- Reproduce: `npm run scenarios -- placeholder-key`, sample `samples/08-placeholder-site-key.html`.
- Suggested report: warn when the key is the literal placeholder `tpk_...`, or does not look like a key.

## 3. The StackBlitz example `examples/web-components` has no site key (docs/example gap)

- Where: `examples/web-components/index.html`, line 12 (script tag, no `data-site-key`) and lines 65-68 (`<aiconnect-chat>` with no `site-key`). `examples/web-components/README.md` does not mention the site key or the console warning.
- What happens: running the example locally (`npm start`, http://localhost:7107) logs "AI Connect: this page has no TensorPass site key. ...", and the chat offers only "Sign in with OpenRouter".
- Related, but different: #1281 is about the developer landing page's React example; #1049 is about the React examples in the README.
- Suggested change: add `data-site-key` with a comment explaining how to get a key, or a line in the example README saying the warning is expected without a key.

## Already reported by others (do not duplicate)

- #1282 asks for the exact visitor wording per failure code. This kit generates that table from the SDK ([failure-codes.md](failure-codes.md)), which could help whoever writes it.
- #1132 (relative `mcp` paths on nested routes, claimed), #1130 and #863 (`mcp` on static sites), #1127 (network troubleshooting checklist), #1077 and #528 (README troubleshooting).
