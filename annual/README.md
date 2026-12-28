# Annual Review

The annual page is a sixth, separate web report. It reads generated summaries from the private `He1senbergg/AnnualReview-Data` repository and never writes to the original five data repositories. Android is not adapted.

## Annual generation
- Independent GitHub Action in AnnualReview-Data runs every December 31 at 23:30 Beijing time (UTC `30 15 31 12 *`). Manual fixture runs use invented data only. Production generation uses a repository secret with Contents Read-only access to the five actual repositories, plus short-lived GitHub workflow token scoped to its own private repo.
- Generated snapshots include source commit versions, actual generation time, and deterministic travel evidence; first Jan 1 access verifies a preclose snapshot and requests a version-based refresh if needed. Late valuations and corrections are visible by the refresh button. No annual data, personal tokens or real summaries enter the public Ledger repo.
- Any failed source read leaves the last validated report intact. A missing report never displays mock data. See the separate demo for fictional examples.
- Footprints come only from explicit recorded arrivals or verified private evidence; a canceled plan is not a visit. No automatic AI API is called.

## Browser authorization and New Year
- Bind a fine-grained token in Annual's data connection, selecting AnnualReview-Data only with Contents **Read and write** and Actions **Read and write**. Remember only on your own browser. The original source repositories keep their existing permissions. If an already-configured ledger token also includes the annual repository with these permissions, it can be reused.
- GitHub fine-grained permissions apply to all selected repositories; use a separate Annual token rather than making LifeLedger, WeeklyLedger or a read-only LearnLedger token writable. Company read-only mode never dispatches, writes or records viewed state.
- The five web ledgers asynchronously check the private year report and shared viewed receipt only on January 1 (Shanghai time). If missing, an expiring SHA compare-and-swap lease and a workflow-run check limit duplicate dispatch requests. Server concurrency never cancels active generation; the job rechecks source versions and skips unchanged reports.
- The shared viewed marker lives in the private repository, not a browser. After verified year report rendering and marker write, any connected browser or device suppresses the prompt. Local state only limits redundant displays before viewing and caches already-confirmed receipts; it cannot substitute for the cloud marker.
- All source records and raw journal text stay private. The optional local archives and handwritten letters are explicitly saved by the user; no token in exported reports.

## 人工年度纪实
可在 AnnualReview-Data **私仓**的 `narratives/YYYY.json` 存放经核实的人工年度纪实；年度页面异步读取并展示，年度故事优先使用其中的章节。缺少文件则保留自动数据报告。该年度纪实独立于生成任务，不会被重新生成报表覆盖，且只在 Annual Review 页读取。正文永不写入公开代码仓。Markdown 文件可另行归档。
