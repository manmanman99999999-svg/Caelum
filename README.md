# Caelum IDE 0.1

Caelum 是一款面向 Windows x64 的 AI 编辑器。你可以用中文描述想做的应用，也可以打开已有项目，选中一段代码，让助手解释或修改。每次任务的方案和文件差异都能在编辑器里查看。

![Caelum 0.1 起始页，展示架构分析和测试分析两条任务分支](docs/caelum.png)

## 从第一个任务开始

在右侧点击「连接模型」，选好模型后打开一个项目文件夹。试着输入「帮我做一个离线待办清单，刷新页面后保留已有任务」。

| 模式 | 适合的任务 |
| --- | --- |
| Ask | 了解项目结构、解释代码或追问细节。 |
| Plan | 先检查实现步骤，确认方案后再生成文件改动。 |
| Agent | 并行分析架构和测试需求，汇总为方案。你可以逐处检查差异，只应用选中的改动。 |

用 `Ctrl+Alt+H` 打开任务中心，点选轨迹上的节点查看分析记录。编辑代码时，`Ctrl+I` 可以在原位生成修改，`Ctrl+L` 会把选区加入对话。在输入框中键入 `/` 可选择 40 个技能模板。

授权项目后，助手可能将对话、文件清单和相关源码发送给所选模型。使用前请检查项目内容。模型连接、独立登录及撤销操作见 [快速开始](快速开始.txt)。

## 重现 Windows 构建

1. 准备 Node.js 24 或更高版本。在本目录运行 `npm ci` 和 `npm test`。
2. 将 [VSCodium 1.143.17232 Windows x64](https://github.com/VSCodium/vscodium/releases/download/1.143.17232/VSCodium-win32-x64-1.143.17232.zip) 解压到一个新的专用目录。原始 ZIP 的 SHA-256 为 `a1090868af8ac0ac04c22d79fdd02246fa115a78daf38a741d8db06df1753c1d`。
3. 运行 `npm run build -- C:\build\Caelum`，将末尾路径换成上一步解压后包含 VSCodium.exe 的目录。脚本会直接改写该目录。请保留原始 ZIP。
4. 启动目标目录中的 `Caelum.exe`。模型配置需在本机提供。

仓库包含工作台改动、内置扩展、构建脚本和测试。构建使用 VSCodium 提供的 VS Code 开源运行时，保留上游许可证及第三方声明。内置图标字体的来源与授权见 [Codicons 声明](extension/ThirdPartyNotices.txt)。

## 代码结构

- `workbench/caelum.contribution.ts` 负责编辑器内的选区操作、行内生成和逐处审查。变更通过 Monaco 视图区和编辑栈展示、接受和撤销。
- `extension/main.js` 负责项目授权、任务队列、两路分析、工作区编辑和历史记录。助手会在写入任务改动前请求确认。
- `extension/ui.*` 和 `style.css` 控制起始页、任务中心和右侧助手。`track.js` 计算不同模式的轨迹和选中改动，`taskTree.js` 提供活动栏任务树。行内输出校验和文件审查逻辑分别在 `replacement.js`、`review.js`。
- `scripts/windows-icon.js` 将 `mark.svg` 渲染成 Windows 多分辨率图标，更新未签名运行时的应用图标、显示名称和开始菜单资源。
- `extension/engine.js` 的 `cliOptions` 指定独立 Codex 进程的 `CODEX_HOME`。在「使用已有登录」模式下沿用系统的 CLI 环境。新登录和独立账号请求使用用户目录下的 `.caelum-ide/codex`。
- `scripts/build.js` 通过 SHA-256 检查工作台资源，编译 Caelum 模块并更新产品校验值。服务标识和布局默认值与这个运行时版本绑定。升级上游版本时需要重新核对。脚本还提供了向上游源码复制模块的开发路径，本次只验证了解压版的构建路径。

## 手动验收

在独立项目中选择一行代码，用 Ctrl+I 生成并接受，再用 Ctrl+Z 撤销。用 Ctrl+L 将选区加入现有对话。通过 Agent 提交同一文件的两处独立修改，在定位审查中排除一处，重启后检查勾选状态。确认完整对比、实际写入和撤销结果一致。
