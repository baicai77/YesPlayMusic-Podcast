# B 批：Windows TXT 书架与阅读

候选标识 `B-reading+asar.04c939acf81b`，基线 HEAD `537d001dc6f0ae886924fca9941dce953e279f78` 加已有工作区改动、A 批探针和 B 批变更。A 批发声效果由所有者确认可接受，并授权推进；整机断网和内存基线仍未补测。

## 打开方法

先通过托盘菜单退出旧版 YesPlayMusic（只关窗口可能仍驻留），然后启动 `dist_electron/audiobook-b/YesPlayMusic 0.4.11.exe`。Windows 桌面顶栏「播客」旁边是「听书」→「导入 TXT」；也可以把一个 TXT 拖进书架，确认文件选择后打开。版本号没有改，用目录和 SHA-256 区分新旧构建。无需安装版；若用 `win-unpacked`，保留整个目录。

这是 **阅读候选**：支持书架去重、章节目录、分页、切编码重建、移动后的重新定位、移出书架。打开页面不接管播放器。没有朗读按钮、音色面板或发声断点；相关任务属于 C/D。

## 证据

| 项目 | 结果 |
| --- | --- |
| T01 解析与窗口 | `node tests/audiobook.cjs` 在 Node 16.20.2 和 Electron 13.6.9 内置 Node 下通过。覆盖 UTF-8/BOM、GBK/GB18030 四字节、emoji、跨块换行、重复章名、无换行长文本、空/空白书、无效章节和伪造分页令牌。Windows 系统对话框与拖入未实测。 |
| T02 书架与原件 | 自动覆盖去重、重开、移动、拒绝错书、变化后重建及移出；源文件哈希符合预期。发声断点和强退续听未执行。 |
| T03–T06 播放与在线 | B 批不包含，未执行；无 C/D 候选产物。 |
| T07 可读性 | 已实现语义控件、可收起目录、焦点样式及 18px 限宽正文；Windows 实际显示、亮/暗主题、键盘、缩放矩阵未执行。固定端口被原版占用，未结束用户实例。 |
| T08 构建与回归 | 两套播客自动回归、ESLint、`git diff --check` 通过；Web 生产构建通过，在浏览器中无桌面导航，`/audiobook` 未注册。静态服务未提供原有音乐 API，真实音乐播放未测。Windows x64 portable/NSIS 包构建退出码 0，ASAR 的 2,785 个条目未发现小说或合成夹具；确认包含新路由、导入界面和 IPC。打包应用的系统对话框及音乐/播客交互未实测。 |
| T09 资源预算 | 31,477,998 字节原创夹具，五次纯 Node 数据层首窗 240/245/184/173/254 ms，中位 240 ms；每次得到 617 章，首窗 32,767 字节、先于目录完成。不是打包版端到端首屏或资源验收；空闲内存与 60 分钟朗读尚未执行。 |

构建使用隔离副本：Node 16、当前安装依赖、将 Electron 打包工具归入副本的 `devDependencies`，关闭 Vue CLI 并行 loader（初次并行 Web 构建在 `thread-loader` 失败），先生成生产 bundle，再调用 electron-builder，禁自动签名检测、`npmRebuild=false` 和发布。不改仓库锁文件。`dist_electron/audiobook-b/` 中保存源码清单、构建日志、五次夹具计时和 `SHA256SUMS.txt`。

合成夹具复跑（不提交大文件）：

```powershell
node tests/audiobook.cjs
node tests/audiobook.cjs --fixture (Join-Path $env:TEMP ('yesplay-synthetic-' + [guid]::NewGuid() + '.txt'))
```
