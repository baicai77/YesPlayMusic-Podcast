# D 批：音色面板与可选在线语音

构建标识 `D-voices+asar.3b2c48c0e6f3`，ASAR SHA-256 `3B2C48C0E6F3EC29A5C268137898DFDD28602154B87E7AF1D0BD3823A6803CAA`。C 批由所有者确认可正常播放。D 批是待验收的 Windows 构建，不标完整 v1：真实 Azure 两音色试听和剩余人工矩阵未完成。

## 使用

退出托盘中的旧版，再启动 `dist_electron/audiobook-d/YesPlayMusic 0.4.11.exe`。阅读页点「选择音色」，或朗读时点底栏「音色」。面板有本机、在线、收藏三组，针对同一句原创样文试听。阅读页把编码、重建、重新定位和移出书架放入「文本与文件」。

本机默认可离线。在线组选用 Azure Speech：填资源地区和订阅密钥、确认授权后才请求官方地区服务。仅选用在线音色时发送当前朗读片段；试听只发内置样文。不预合成下一片，不自动联网或切换声音。密钥输入提交后清空，仅主进程会话内持有；不要把密钥贴到聊天里。收藏保留音色标识，不保留密钥。

## Windows 产物

`dist_electron/audiobook-d/` 包含 x64 免安装版、NSIS、`win-unpacked`、`SHA256SUMS.txt`、源码清单、构建与测试日志。沿用 C 批的 Node 16.20.2、Electron 13.6.9、electron-builder 23.6.0 隔离构建配置；没有改锁文件、安装旧版覆盖包、提交、推送或发布。使用 `win-unpacked` 时保留整个目录。

## 逐项验证

| ID | 状态和证据 |
| -- | -- |
| T01 | **自动通过，部分实机。** `d-audiobook.log` 和 `d-audiobook-session.log` 通过编码、字节位置、边界与分片测试。Windows 包使用预置的临时原创书验证阅读页；未操作系统选择或拖入。 |
| T02 | **部分通过。** `d-smoke.json` 记录实际打包会话朗读启动、暂停、原文件字节断点落盘；换书、重建、重开由自动测试覆盖。未测正式退出重开。 |
| T03 | **部分通过。** Windows 包实测三种本机中文语音可枚举，原创样文启动朗读并暂停。未做整机断网实听、跨两章长时播放或无中文语音真机。 |
| T04 | **部分通过。** 听书会话与播客测试通过，覆盖迟到回调、旧音乐取源不能抢回播放权、试听不改进度。未进行整套实体声音互斥和外发观测。 |
| T05 | **部分通过。** 打包版点击暂停通过；媒体键、托盘、空格等未重新执行完整 Windows 矩阵。 |
| T06 | **模拟通过；真实服务未验。** `d-audiobook-online.log` 与 `d-electron-online.log` 覆盖授权前零请求、固定域名、中文列表、两个不同 voiceId、SSML 转义、401/403/429、拒绝跳转、超时和取消。Windows 包实际验证未勾选授权时连接按钮不可用。不曾提供真实 Azure 密钥，不曾向 Azure 发送样文或小说。 |
| T07 | **部分通过。** Windows 包验证能从阅读页打开音色列表。独立组件测试验证焦点在关闭键、收藏分组、授权门槛与 320 px 宽布局；未完成亮暗主题、150% 缩放与最小尺寸的整套 Windows 测量。 |
| T08 | **部分通过。** Web 生产构建、Windows portable/NSIS、ESLint、两套播客回归、`git diff --check` 和 4 项 SHA-256 通过。ASAR 检查 2,785 条，未发现小说、原创夹具或模拟密钥；Windows 冒烟中原应用仍有连接/缓存警告，未实测点歌、RSS 或安装。 |
| T09 | **未执行。** 尚无 60 分钟工作集和五次首声数据。 |

复跑：`node tests/audiobook-online.cjs`、`node tests/audiobook-session.cjs`、`node tests/audiobook.cjs`、`node tests/podcast.cjs`、`node tests/xyz-request-profile.cjs`。真实 T06 复验须获服务使用授权，在 D 包内输入密钥，仅点两种不同中文音色的「试听」核对差异；不使用用户原书。
