# WeeklyLedger

GitHub Pages publishes this directory as part of Ledger. The public code has no report payload. Readers connect directly to the private He1senbergg/WeeklyLedger-data repository using a fine-grained GitHub token restricted to that repository with Contents read access. By default the token is stored for the current tab session. Selecting “在此浏览器记住令牌” stores it in this browser and reconnects on new tabs and later visits. Progress, read status and favorites stay in the current browser. Disconnect clears report content and credentials from the page.

## Local cache

The reader restores the last verified index and up to 16 recently opened reports or tracker pages before checking GitHub in the background. The snapshot is limited to 1,000,000 characters, scoped to the repository and token, and stored alongside the current tab session unless you chose to remember the token. Cached content is readable on this device before the online permission check completes. Disconnect on shared devices to clear the token and cached reports. Reading progress and favorites are independent.

With no version change, reopening a cached report does not download the index, Markdown or chart data. A new commit replaces the snapshot after validating the index and preparing the current report for rendering. A failed candidate leaves the old report and cache intact. Same-version checks persist their successful check time. Tabs merge recent pages at the same commit, and older tabs cannot replace the latest verified cache. Reading flags are stored independently; progress is the maximum for a report revision, while resume position tracks the most recent scroll at that revision. A temporary outage leaves cached material available. If GitHub denies access or the repository fails the privacy check, the reader clears the cached content. An uncached report still requires network access.

Run `node tests/weekly-cache.cjs` and `node tests/weekly-concurrency.cjs` from the repository root with Playwright and Chrome installed. The test intercepts all requests and uses synthetic data.

## Report links

Use https://he1senbergg.github.io/Ledger/weekly/#report/ai-infra/2026/W49 or replace the final three components with the exact entry ID from the private index. Opening a link before connecting retains the requested report through the connection step. A new tab reconnects automatically when the token is remembered in this browser. Never include a token in any link.

## Publishing

In the private repository, add Markdown and its companion JSON under the report ID, update the index in the same Git commit and push. After pushing, check the report link in the deployed reader before sending it through an existing delivery channel. Keep only independently verifiable public material in imported reports. Inspect the referenced publication and omit personal or nonpublic material.


年度回顾（可选）：原始档案仓仍只需 Contents 只读。请在年度回顾页另绑定并记住仅授权 AnnualReview-Data 的细粒度令牌（Contents 读写（无需 Actions 权限）），同一浏览器的五个账本可复用；不要扩大原始仓写权限。
