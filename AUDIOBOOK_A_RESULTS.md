# A 批：Windows 打包语音探针

**结论：打包版语音事件通过；A 批完整门槛未通过。** 整机断网实听和原版空闲内存基线尚缺，不把 C/D 标成候选。

## 基线与标识

- 分支 `feat/xyz-pc-request-profile`，HEAD `537d001dc6f0ae886924fca9941dce953e279f78`；包含原有 13 个 tracked 文件的修改（+256/-46）。基线清单 SHA-256：`9B31F98C038364384F100AA20DE5E4F472B9B31BD377318E547EFA854B7152DF`。除了有意修改的 `src/background.js`，复核时所有基线跟踪文件与冻结输入逐字节一致。
- Windows 11 专业版 10.0.26200；构建使用隔离 Node 16.20.2，配套 npm 8.19.4；实际 Electron 13.6.9、electron-builder 23.6.0，使用当前已安装依赖，不更换锁文件。
- `A-probe-fixed+asar.79208aeaa4a5`：源文件 `src/audiobook/packagedVoiceProbe.js` SHA-256 `7F9B970C473FED106069F633562E1BB36AB14A592037BA97A8CE75069D239DCD`。仅打包版 Windows、显式测试参数启用；其他启动仍走原应用。
- 产物与证据：`dist_electron/audiobook-a/`。`baseline/win-unpacked` 和 `probe-fixed/win-unpacked` 是可运行的完整目录，不要只复制其中的 EXE；两个 EXE 哈希相同，应用内容由各自的 `resources/app.asar` 区分。修正版 ASAR 20,266,116 字节，较原版 20,262,895 字节增加 3,221 字节。校验见 `SHA256SUMS.txt`。
- 原版和首次探针的 portable/NSIS 均已产出，但对应打包命令随后在 GitHub 更新元数据阶段报错（`provider` 为 `null`），未执行安装验证。`probe-initial` 仅保留失败尝试，勿用于复验。原版和修正版的目录包均本地构建成功（退出码 0）：在隔离副本将 Electron 打包工具移至 `devDependencies`，使用生产 bundle、electron-builder `dir`/x64、`npmRebuild=false`，不生成更新元数据，不发布。原仓库 `package.json` 和锁文件未改。

## 逐项证据

| 项目 | 结果 |
| --- | --- |
| 打包 EXE 中文音色 | **通过**。初始 0；收到两次 `voiceschanged`（0、6）；最终有 Huihui、Kangkang、Yaoyao 三个 `zh-CN` 且 `localService: true` 的音色。 |
| 20 段与取消（引擎事件） | **通过**。Huihui 完成 20 对按序 `start/end`，无错误；第 21 段在开始后 914 ms 调用取消，同一毫秒记录 `end`；1.5 s 后 `speaking=false`、`pending=false`；第 22 段重新开始并完成。原始数据 `evidence/probe-fixed-result.json`。取消时间是调用时点，不是测得的扬声器停声延迟。 |
| 网络隔离与实听 | **部分完成**。修正版在探针渲染会话离线且拒绝 HTTP(S)/WS(S) 的模式下运行，记录无匹配网络请求；不是物理断网。首次回环采样混有其他系统声音，不能归因；未人工实听，不将语音事件代替实听。整机断网未执行，避免中断当前会话与其他应用。 |
| 原版内存基线 | **阻塞**。原有 YesPlayMusic 实例（PID 15840）占用 `127.0.0.1:10754` 和 `127.0.0.1:27232`，未结束用户进程；没有用其他实例或空白探针窗口的内存冒充基线。 |
| 资源清单 | **通过**。原版、修正版 ASAR 各 2,785 条，未发现小说路径；隔离构建输入仅复制跟踪文件及探针，不包含未跟踪的小说或凭据。 |
| 回归 | **通过**：Node 16 下 `node tests/podcast.cjs`、`node tests/xyz-request-profile.cjs`，探针和启动入口 ESLint、`git diff --check`。未执行完整 T01–T09，也未把 Electron 渲染 bundle 当作独立 Web 构建验收。 |

## 复跑 A

先让当前设备停播其他音频。要验证整机离线，请在不会中断工作会话的机器上手动断网。保留原目录结构并在仓库根目录运行：

```powershell
$root = Resolve-Path .\dist_electron\audiobook-a
$exe = Join-Path $root 'probe-fixed\win-unpacked\YesPlayMusic.exe'
$run = Join-Path $env:TEMP ('yesplay-voice-' + [guid]::NewGuid())
$report = Join-Path $run 'voice.json'
$p = Start-Process -FilePath $exe -ArgumentList "`"--audiobook-voice-probe=$report`"" -Wait -PassThru
$p.ExitCode
Get-Content -LiteralPath $report
Get-FileHash (Join-Path (Split-Path $exe) 'resources\app.asar') -Algorithm SHA256
```

实听原创样文的 20 段、第 21 段停声和第 22 段恢复；不要用事件间隔替代实听。原版需在两个固定端口空闲后，用独立 `--user-data-dir` 启动 `baseline/win-unpacked/YesPlayMusic.exe`，关闭 DevTools，静置 2 分钟再按 PID 树采专用工作集。A 门槛完整通过后进入 B/C；D 还需所有者授权的 Azure 凭据，才可对原创样文核验真实服务两种音色。
