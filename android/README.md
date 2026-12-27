# Ledger Android

适用于 Android 10 及以上。首页提供财务、生活、工时、学习和每周简报入口。APK 内置构建时的五套网页，之后可用页头刷新按钮更新。

从仓库的 Releases 下载 APK。正式版包名为 `cn.ledger.mobile`，本地测试版为 `cn.ledger.mobile.local`。两者独立安装，浏览器和测试版的登录、缓存和未同步数据不会自动迁入。切换前请先在原应用完成同步，保留原应用直到核对新版本的数据。

## 截图和隐私

首页、五个账本、弹窗及打卡页均允许系统截图。分享截图、录屏或投屏前，请检查画面中的账户、金额和令牌等信息。

## 首次连接

1. 在首页点「设置 GitHub 仓库所有者」，输入自己控制的 GitHub 用户名或组织名。不要在这里填写令牌。网页更新需要该所有者下有公开的 Ledger 仓库和 main 分支。更换所有者会切换独立存储空间，切换前请完成同步。
2. 打开「财务账本 → 同步与备份」，在手机上填写仅授权自己私有 FinanceLedger-Data 仓库的 GitHub 令牌，需要 Contents 读写权限。确认已拉取账本并完成美股持仓拆分。仓库须有兼容的增量合并工作流。

## 屏幕方向

首页「设置 GitHub 仓库所有者」右侧的圆锁控制首页和五个内嵌账本。默认锁定竖屏。点击闭锁允许自动旋转，再点开锁固定当前方向。重启后保留选择，不修改系统旋转设置，也不改变桌面快捷打卡窗口的方向。

## 桌面打卡

在支持应用快捷方式的桌面上长按 Ledger 图标，选择「上班打卡」或「下班打卡」。记录的是手机接到快捷指令时的北京时间，精确到分钟。打卡会打开工时账本，其他账本原有的编辑页面保留在主任务中。请等页面提示保存结果再退出。

- 上班只保留最早时间，下班只保留最晚时间。00:00 至 04:59 下班记为前一天的次日离岗，05:00 起记在当天。凌晨上班仍记当天。不会因重复打卡而清空备注、休息时间或请假设置。
- 在 App 内的工时账本连接自己的私有 TimeLedger-Data 仓库，允许 Contents 读写，按需选择「记住令牌」。快捷方式独立打开工时页，不能复用其他页面仅本次会话保存的令牌。记住令牌会将它保存在该账本的 WebView 本地存储。
- 打开时按现有规则拉取，保存后自动同步。离线时保留本机待同步记录，联网且工时页活动时或下次打开时重试。未连接、主动暂停、同日冲突或校验失败时请查看提示，在工时账本处理。快捷方式不需要无障碍权限。

## 手动刷新网页

打开账本后直接显示网页。页头的刷新箭头支持短按刷新、长按查看版本。生活账本和每周简报在窄屏上将刷新箭头放在标题右侧空白区中央，宽屏时置于侧栏标题下方。浏览这两个账本的栏目或详情时，系统返回键直接回到 Ledger 首页。其他账本保留原有返回行为。财务和学习账本的导航随页面滚动保持可见。

- 账本页头的环形箭头只检查该账本所在目录。比对公开 Ledger 仓库 main 分支的目录文件清单，复用未变化的缓存文件。下载文件与清单不一致时中止该账本的更新。即使版本相同也会重新加载当前账本。有编辑或同步活动时可稍后再加载。
- App 主页「刷新全部」分别检查五个目录，显示更新结果。失败的账本保留原版本，其他账本可独立更新。刷新期间已经打开的页面保留原内容，重新进入后使用新版本。网页刷新不代替各账本的数据同步。
- 仅在手动触发时联网，下载网页不附带私仓令牌。不同所有者、不同账本的缓存分开。首次升级会把原有整包缓存拆成五份。长按单个账本的刷新箭头可查看当前网页版本或只恢复该账本内置网页，不清除已保存的账本数据。
- 只使用自己控制和信任的网页源，网页脚本可访问对应账本的本地数据和已存令牌。缺失必要入口或财务同步接入点时拒绝更新。涉及原生功能、网页打包格式或新增资源类型的变化仍需升级 APK。

## 构建和检查

准备 Python 3.9+、JDK 17、Android SDK Platform 35、Build Tools 35.0.0。将 JDK 工具加入 PATH，设置 ANDROID_HOME 或分别设置 ANDROID_JAR 和 BUILD_TOOLS。在 Ledger 根目录运行以下命令。

```sh
node --test tests/valuation-separation.test.mjs time/core.test.mjs time/sync.test.mjs
python android/build.py standalone
node android/web/smoke.cjs
javac -encoding UTF-8 -d android/local/test-classes android/working/src/cn/ledger/check7/WebAssets.java android/working/tests/WebTest.java
java -ea -cp android/local/test-classes cn.ledger.check7.WebTest
```

网页模拟测试需要 Node.js 22+、Playwright 和 Chrome，使用虚构数据并拦截网络请求。模拟测试无法替代真机核验。APK 输出在 `android/local/Ledger-local.apk`，本地签名保存在用户应用数据目录下的 LedgerDev/signing。升级请沿用同一签名，勿公开签名文件、令牌、设备日志和账本数据。

## 正式构建

自行分发新应用时，先运行一次 `python android/build.py init-release-signing`，安全备份用户应用数据目录下 LedgerDev/signing 的 release.p12 和 release.pass。升级已有应用时沿用原签名，缺失时从备份恢复。请勿将签名材料提交到仓库或放入发布附件。自己构建的 APK 不能覆盖不同签名的官方安装包。

运行 `python android/build.py release`，生成 `android/local/Ledger-release.apk`。设置环境变量 `LEDGER_TEST_APK` 为这个文件的路径后，重新运行上述网页模拟测试和 WebTest。

本版源码及由此构建的 APK 采用 [MIT + No Capture License（MITNC-1.1）](../LICENSE)。符合许可条件的非排除主体可商用。APK 的 `assets/mobile/` 内含完整英文许可、中文参考译本及第三方说明，分发时须保留。历史发布包的许可见各版本随附文件。

## 定时更新公开版

[Android web refresh](../.github/workflows/weekly-android.yml) 每周一北京时间 05:00 调度，也可以在 Actions 中选择该工作流，在 main 分支点 Run workflow。两种触发方式都执行相同的差异检查。推送、打标签和发布 Release 都不会触发此任务。

- 对比最新正式 APK 的 `assets/mobile/blobs.txt` 和 main 上五个账本的 Git 对象。只更新 README、版本号或工作流时跳过。资源增删或重命名时停止，需审查 `android/assets.txt` 并手动发布新基线。
- 网页内容有变化时，仅补丁号和 versionCode 各加 1。版本提交已成功而发布中断时，先检查同名草稿，再重新运行整个任务，复用待发布版本。
- 只读任务按公开版配置编译、测试。独立运行器复核摘要、包名、权限和组件，仅签名步骤读取本仓库的 Actions Secrets `LEDGER_PUBLIC_KEYSTORE_B64` 与 `LEDGER_PUBLIC_STORE_PASSWORD`。正式签名必须与已发布的公开版一致。
- 发布前按构建规则逐一核对签名包中的文件、证书与版本。任务只提交版本清单，发布 APK 和 SHA-256。若 main 或最新 Release 在构建时发生变化，停止发布。手动发布原生改动时请继续维护版本清单、签名和附件名称。

## 发布前检查

- 核对 assets.txt 和 APK 实际内容。只打包所需网页和原生组件，不带用户仓库所有者、个人路径、账户数据、真实交易截图或测试签名私钥。构建检查只能识别一部分常见敏感信息。
- 开启「记住令牌」会将令牌留在该账本的 WebView 本地存储。请只使用自己信任的网页源。
- 本地版使用网络权限同步账本。外链、文件选择和浏览器下载不在本版支持范围。发布前应复查各账本的权限、授权存储、备份恢复和真机兼容性，使用单独的发布签名。
