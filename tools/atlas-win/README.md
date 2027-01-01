# AtlasLedger Windows 本地渲染器

1. 将整个压缩包解压到本地独立目录。需要 Windows 10 或 11 x64、支持所选格式的 NVIDIA NVENC 显卡和兼容 Video Codec SDK 12.2 的驱动。4K120 还取决于显卡的编码规格和可用显存。运行无需另外安装 Node、CUDA Toolkit 或 FFmpeg。
2. 在 Windows 浏览器打开 [AtlasLedger](https://he1senbergg.github.io/Ledger/atlas/)，选择路线、点亮设置、画面比例、分辨率和帧率，在「Windows 后台编码」选择编码格式，再点「下载 Windows 后台渲染任务」。上面的硬编、HEVC 和文件直写复选框只影响网页导出。0.3.0 可读取旧任务。使用支持 AV1 的显卡和播放器时，可选择 AV1 Main 加快 4K120 导出。
3. 将下载的 `.atlas-job` 拖到 `Atlas.exe`，或双击程序选择任务。MP4 写到任务旁边，不覆盖已有文件。需要重跑时可先给任务换名。若双显卡电脑选择了集显，请在 Windows 图形设置中为随包的 `runtime/node.exe` 选择 NVIDIA 显卡。
4. 可以关闭网页、切换应用和最小化渲染窗口。请保持电脑唤醒。按 Ctrl+C 正常取消，直接关掉程序、注销、休眠或断电可能中断任务并留下同目录下的 `.atlas-*` 临时文件，当前版本不能断点续传。

任务含地名、经纬度、年份、交通方式和可能用于点亮或分组的历史地点。路线编号已重排，不含连接配置、令牌、账本原文或完整日期。请使用本地非同步目录，妥善保管任务和视频。渲染器读取随包地图，全程离线，不监听端口。

### 输出和限制

- 复用网页的地球着色器、地图数据、镜头、路线和播放时间轴。Windows 用 Skia 绘制标注，采用微软雅黑 UI，字体度量和抗锯齿可能与浏览器有差异。支持 30、60、120 fps，最长边 3840，最多 4096 个地点记录，任务最大 4 MiB。
- 按时间轴逐帧输出无声 MP4，8 位 4:2:0，可变码率。120 fps 表示成片帧率，实际耗时受路线复杂度和机器负载影响。目标码率见下表，建议预留估算大小两倍的磁盘空间。文件大小随画面变化。
- 120 fps 且画面达到 600 万像素时，AV1、HEVC 和 H.264 快速模式会尝试并行绘制。需要至少 4 个可用逻辑处理器，编码初始化后显存余量至少 2 GiB。两个线程分别绘制奇偶帧，每个线程独立维护地图纹理，按时间轴顺序提交给同一个编码器。并行绘制占用更多内存和显存。资源检查未通过时用单线程绘制，保留原分辨率、帧率和编码质量。默认 H.264 始终使用单线程绘制。
- GPU 负责地形、Skia 图层绘制和 OpenGL 离屏合成，CUDA 在显存中复制一次。十个缓冲槽通过事件与编码线程交接，封装线程通过匿名管道接收压缩数据并同步写盘。没有整帧 CPU 回读，也不需要另存整段裸码流。CPU 负责脚本、矢量路径、瓦片解码、提交和 MP4 封装。
- 请先确认显卡和播放器都支持所选格式及规格。遇到硬件不支持会明确失败，不自动降低规格。此时可改选 H.264 或使用网页端导出。

| Windows 后台编码 | NVENC | 3840×2160、120 fps 目标码率 | 选择建议 |
| --- | --- | --- | --- |
| H.264 High | P5 HQ | 159 Mbps | 默认，沿用旧版设置 |
| H.264 High 快速 | P4 HQ | 239 Mbps | 导出更快，文件较大 |
| HEVC Main | P5 HQ | 159 Mbps | 播放器需支持 HEVC |
| AV1 Main | P4 HQ | 239 Mbps | 文件较大，显卡需支持 AV1 编码，播放器需支持 AV1 解码 |

- 分发包未做 Windows 代码签名。请从项目 Release 下载并核对 SHA-256。项目许可见 LICENSE，地形和边界来源见 annual/TERRAIN-SOURCES.md 和 atlas/BOUNDARIES.md。Node.js、SkiaSharp 的许可在 runtime，Koffi 的许可在 node_modules/koffi，NVENC 头文件许可在 tools/atlas-win。

### 从源码构建及验证

在仓库根目录使用 Windows x64、Python 3.10+、CUDA Toolkit 12.8 和系统 .NET Framework 4.x 编译器。运行以下命令，打包步骤会校验依赖散列值，输出文件须不存在。

```powershell
python -m pip install ziglang==0.14.1
python tools/atlas-win/build-encoder.py build
python tools/atlas-win/package.py build/encoder.dll Atlas-win-x64.zip
Expand-Archive Atlas-win-x64.zip -DestinationPath build
$env:NODE_PATH = (Resolve-Path build/Atlas/node_modules).Path
build/Atlas/runtime/node.exe tools/atlas-win/test-canvas.cjs build/Atlas/runtime/libSkiaSharp.dll
build/Atlas/runtime/node.exe tools/atlas-win/test-encoder.cjs build/Atlas/runtime/encoder.dll ffmpeg.exe
build/Atlas/runtime/node.exe tools/atlas-win/test-parallel.mjs build/Atlas/runtime
```

编码集成测试覆盖四种模式，需要支持上述编码格式的显卡和可解码三种格式的 FFmpeg。可从命令行运行 `Atlas.exe 路径.atlas-job`，成功返回 0，进度和耗时写到控制台。
