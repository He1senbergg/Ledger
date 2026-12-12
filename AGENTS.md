# Ledger 网页协作约定

- 用户说「改某个 Ledger 网页」时，默认在本 Ledger 仓库修改，从根目录 `index.html` 核对该网页的入口和源码目录。当前入口包括 `finance/`、`life/`、`time/`、`learn/` 和 `weekly/`。
- 旧的独立 `*Ledger-Web` 仓库仅在用户明确指定时修改。网页改动发布后，在本仓库对应的 GitHub Pages 入口 `https://he1senbergg.github.io/Ledger/<目录>/` 核验，例如 FinanceLedger 对应 `/Ledger/finance/`。
- 本仓库由 Codex 参与的每次提交都保留原作者，在提交说明末尾空一行后加上 `Co-authored-by: Codex <codex@openai.com>`。推送到 GitHub 前逐条检查本次新增的提交，合并提交时也保留该署名。
