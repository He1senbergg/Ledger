# Ledger

我的账本。[打开首页](https://he1senbergg.github.io/Ledger/)

[下载 Android APK](https://github.com/He1senbergg/Ledger/releases/latest) · [安装、隐私与构建说明](android/README.md)

Android 10 及以上可在一个 App 里打开五个账本。点首页的小地球可打开足迹，首次使用时下载地图，之后可离线查看。首页可刷新全部已安装的网页，账本内的刷新箭头只更新当前网页。

- [LifeLedger](https://he1senbergg.github.io/Ledger/life/)：日常复盘、想法和决定。
- [TimeLedger](https://he1senbergg.github.io/Ledger/time/)：记上下班时间，算工时。
- [FinanceLedger](https://he1senbergg.github.io/Ledger/finance/)：记收支、看余额和投资收益。
- [LearnLedger](https://he1senbergg.github.io/Ledger/learn/)：排学习计划，记学过什么。[只读模式](https://he1senbergg.github.io/Ledger/learn/?readonly=1) 只从云端读取任务，不合并或上传本机改动。该入口单独保存授权，只需授予 LearnLedger-Data 的 Contents 读取权限。
- [WeeklyLedger](https://he1senbergg.github.io/Ledger/weekly/)：AI Infra 和 Agent Harness 周报。
- [AtlasLedger](https://he1senbergg.github.io/AtlasLedger/atlas/)：在地球上回看足迹，在「记录 → 编辑行程」里调整路线或新建行程。
- [年度回顾](https://he1senbergg.github.io/Ledger/annual/)：播放年度故事，查看年度档案。

年度回顾使用网页入口。五本账的数据放在各自的私有仓。Life 和 Weekly 只读；Time、Finance、Learn 可以在网页里连 GitHub 同步。

## 许可

本仓库当前版本的自有代码和由此构建的 Android APK 采用 [MIT + No Capture License（MITNC-1.1）](LICENSE)，标识为 `LicenseRef-MITNC-1.1`。这是源码可见（Source Available）许可，区别于标准 MIT，未获 OSI 开源认证。

符合条款且未被排除的使用者可以免费使用、修改、分发、再许可和销售作品。复制或分发时须保留版权声明、完整许可、SPDX 标识和适用的权利管理信息。受涵盖的衍生成果在再分发或再许可时仍受本许可约束。

第 2 条按行为界定排除主体，涉及利用公开第三方作品训练通用或基础 AI 模型，同时对公众研究施加不对等限制或仅向特定群体开放前沿能力的情形。具体范围、安全港、独立用户使用第三方 AI 服务的条件及权利恢复规则见[英文正文](LICENSE)。

第三方材料遵循各自的许可。

[中文参考译本](LICENSE.zh-CN.md) · [第三方说明](THIRD_PARTY_NOTICES.md) · [The Shop 上游版本](https://github.com/the-shop/mitnc/tree/v1.1)
