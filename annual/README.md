# Annual Review

A separate web experience with manually authored annual narratives in private AnnualReview-Data; no automatic generation workflow or browser Actions dispatch. Android is not adapted. Original five data repositories retain their own permissions and jobs.

- Author the personal report after reviewing original records. Store the validated narrative at `narratives/YYYY.json`, with `status: "ready"` only after review; optional statistics at `reports/YYYY.json`. Both files remain private. Any travel routes are illustrative: transit and canceled plans do not count as visits.
- Bind and remember a dedicated fine-grained token for AnnualReview-Data with **Contents read/write only**. Never expand original source repository permissions. Read-only LearnLedger mode performs no annual writes or checks.
- Beginning January 1 (Asia/Shanghai), asynchronously check the previous year's narrative. Cross-device, create-only daily receipts in `state/YYYY.reminded-YYYY-MM-DD.json` prevent repeated prompting. If missing, ask dot to prepare it; if ready, open the annual page. No workflow calls.
- A ready narrative successfully rendered on the annual page marks it read in `state/YYYY.manual-viewed.json`. The cloud receipt suppresses all future prompts for that report across devices; local storage only caches confirmed receipts. The old automated-report receipts are not reused.
- Missing permissions or network failure never blocks the five ledgers' core features. No report or receipt is published to the public repository.
