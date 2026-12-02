# C 批 Windows 离线朗读候选

候选 `C-offline+asar.b09079c2a09a`（未完成独立验收，非完整 v1）。基线 HEAD `537d001dc6f0ae886924fca9941dce953e279f78` 加工作区原有改动与 A/B 批。B 批经所有者确认通过。本次未发布、未提交、不打包用户小说。D 批未启动。

## 如何使用

先通过系统托盘退出正在运行的旧版 YesPlayMusic（关闭窗口可能只会最小化）。运行 `dist_electron/audiobook-c/YesPlayMusic 0.4.11.exe`，在 Windows 顶栏点击「听书」→「导入 TXT」→「开始朗读」或「朗读本章」。切换页面可继续使用底栏的上段、下段、暂停、音量、倍速、本机音色和试听。关到托盘与真正退出是两条不同路径。不要把 `audiobook-b` 目录下同名 EXE 当作 C 批。

## 产物与复跑

`dist_electron/audiobook-c/`：免安装 EXE、NSIS 安装包、`win-unpacked` 完整目录、`SHA256SUMS.txt`、源码清单与原始构建/测试日志。ASAR SHA-256 `B09079C2A09A060E84B858C18201D8AAE82ED06894F2BD571C6EBC678F173325`。沿用 B 批隔离构建配置（Node 16.20.2、Electron 13.6.9、electron-builder 23.6.0、关闭并行 loader、`npmRebuild=false`、不发布），未修改仓库锁文件。

```powershell
node tests/audiobook.cjs
node tests/audiobook-session.cjs
node tests/podcast.cjs
node tests/xyz-request-profile.cjs
Get-FileHash '.\dist_electron\audiobook-c\win-unpacked\resources\app.asar' -Algorithm SHA256
```

真实语音探针可按 A 批报告执行，把 EXE 路径换成 `dist_electron/audiobook-c/win-unpacked/YesPlayMusic.exe`。正式候选复验请使用原创样文，不要将个人小说作为证据上传。

## 验收矩阵

| ID | 状态及证据 |
| --- | --- |
| T01 | **自动通过。** `c-audiobook.log`：编码、BOM、长行和有界窗口等；`c-audiobook-session.log`：200 Unicode 码点上限、emoji、章节切分和原文件字节逐段比对。未在此 C EXE 重跑系统选择/拖入。 |
| T02 | **部分通过。** 测试覆盖换书互隔、无真实开始不写断点、重开同字节、到书末不自动重播、重建后旧凭证拒绝及原件未变。未测真实进程强退和重开。 |
| T03 | **部分通过。** 同一打包 EXE 的 A 型真实本机语音探针退出 0：完成 20 段，取消后无待播和播放，结果 `voice-probe.json`。仅渲染会话离线，不是整机断网。C 实际阅读会话跨两章、调音量和重启未测；无本机音色仅模拟。 |
| T04 | **部分通过。** 语音桩注入迟到的回调，播放器测试让旧音乐取源在听书移交后返回；断言无夺权、队列不变、试听不写进度。未做真实播客→听书→歌曲→播客串行实听及完整上报观测。 |
| T05 | **部分通过。** 单一 MediaSession 分发、幂等书籍播放/暂停、已激活会话的上/下段自动测试。实体媒体键、托盘、输入框与底栏的整机矩阵未测。 |
| T06 | **未执行。** 在线多音色、收藏及真实 Azure 验收归 D 批。 |
| T07 | **未完整执行。** 有语义按钮、焦点样式、阅读正文颜色与左侧高亮标记；未验证两种主题、最小窗口、150% 缩放。GB18030 窗内非页首片段暂需点「回到正在朗读」才会高亮，不标通过。 |
| T08 | **部分通过。** 新增会话与两套播客自动回归、完整 ESLint、`git diff --check`、Web 生产构建和 Windows portable/NSIS 均通过。ASAR 2,785 项，确认包含离线朗读 UI 和断点 IPC、无用户小说/大夹具。安装流程、点歌/倍速/RSS 与正式退出后重开未人工复验。 |
| T09 | **未执行。** B 批 30 MiB 数据层计时不能替代 C 批首屏、首声、PID 树工作集或 60 分钟播放。现有已安装版 PID 2508 占用 `10754`、`27232`，没有擅自退出或读取其配置。 |

C 批之后先完成打包版的独立验收。D 批可选在线语音需另外提供真实服务使用授权与凭据；不得把离线包标作完整 v1。
