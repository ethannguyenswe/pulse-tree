# Pulse Tree for Orca

> Fork of [woodfishhhh/better-project-tree](https://github.com/woodfishhhh/better-project-tree) (MIT). Delivered: every Orca host (this machine, SSH targets, paired servers) in one tree, per-worktree agent status (needs you / working / done / idle) with one-click status chips and a "needs you" bar, a right-click worktree menu (New Child Worktree…, Delete…) and a left-panel alternative (a button hides Orca's own sidebar).

把 Orca 的项目和工作区画成 VS Code 资源管理器那样的树：每一层缩进，竖线辅助线串起同一层级，上下级一眼分清。

Your Orca projects and workspaces as a VS Code-style explorer tree, with indent guides that make every level easy to follow.

<img src="docs/screenshot.png" width="350" alt="Pulse Tree panel: ~/Desktop/esheep, then audio with seven repositories, each level joined by a vertical indent guide">

## 功能

- **按文件夹分组**：项目按所在目录归类，只有一个子目录的链条会合并成一行（`~/Desktop/esheep`），和 VS Code 的 compact folders 一样。
- **缩进辅助线**：每一层一条竖线；选中行所在的那一层辅助线会加深。
- **工作区层级**：一个项目只有一个工作区时，项目就是一行，点一下直接打开，分支名写在旁边；有多个工作区时展开成子行，主工作区排第一，子工作区挂在父工作区下面。
- **当前工作区高亮**：在 Orca 里切换工作区后，树会自动展开并高亮它。
- **主机**：本机、SSH 主机和已配对的 Orca 服务器（paired server）各占一行，显示在线/离线和各状态的数量汇总；本机排第一，其余按名称排序。离线的主机仍可浏览，工作区显示它离线前的最后已知状态（变灰，不计入「需要你处理」）。
- **智能体状态**：每个工作区有一列状态符号，形状各不相同，不只靠颜色区分：实心点 = 需要你处理，转动的圆环 = 运行中，对勾 = 已完成，空心圆 = 空闲。一个工作区的状态取自它最紧急的智能体。「已完成」和 Orca 的 Agent Dashboard 一致：智能体跑完后一直保持已完成，直到你在 Orca 里看过它的会话窗格（Orca 的「已读」记录），不是看过这个工作区就算。
- **需要你处理**：只有这个状态用琥珀色，整行高亮；顶部的提醒栏统计有多少个工作区需要你处理，点「跳转」直接定位到下一个。离线主机不计入。
- **状态筛选**：工具栏下面一排四个状态标签（需要你处理 / 运行中 / 已完成 / 空闲），样式和主机行的汇总标签一样，只有符号和数量；数量只统计在线主机上的工作区，与当前筛选无关，为 0 时变灰。点一下显示或隐藏该状态，按住 Option/Alt 点（键盘上 Alt+Enter）只显示该状态；有状态被隐藏时，末尾出现「全部」恢复。被隐藏的标签变淡、带虚线框。读不到智能体状态时这一排不显示。除此之外，状态不会让树自动展开或折叠。
- **实时更新**：本机和 SSH 主机靠事件（`agent.status.changed`、工作区的创建/删除/变化）即时刷新，你在 Orca 里看过某个会话后，「已完成」会很快（约 1–3 秒）变回空闲；已配对的服务器没有事件，面板可见时每 5 秒查询一次，隐藏时停止。更新只替换变化的部分，滚动位置、选中项和折叠状态都不动。
- **展开/折叠**：工具栏一个按钮切换「全部展开」和「全部折叠」。
- **未读标记**：只在拿不到智能体状态时才用——有未读的工作区（或折叠起来的父节点）右侧显示一个小圆点；读不到 Orca 的已读记录时，「已完成」退回为「智能体已完成且工作区未读」。
- **键盘操作**：↑↓ 移动，← 折叠或跳到上级，→ 展开或进入第一个子项，Enter / 空格 打开，Home / End 跳到首尾。
- **筛选**：在顶部输入框里输入文字，匹配项连同它们的上级目录都会显示出来。
- **收起原侧边栏**：工具栏最右边的按钮可以显示或隐藏 Orca 自带的左侧边栏，用这棵树替代它。
- **工作区菜单**：在工作区那一行上右键（或选中后按 Shift+F10 / 菜单键）打开，样式照 Orca 自己的右键菜单，↑↓ 选择、Enter 确认、Esc 关闭并把焦点还给这一行。其他行（主机、文件夹、有多个工作区的项目）没有菜单。
  - **New Child Worktree…**：填名称（必填，规则和 Orca 一样）、选智能体（默认 `claude`，列表就是 Orca 在那台主机上装好的，也可以不启动）、可选的提示词；用 `orca worktree create --parent-worktree …` 建好后，立刻在本窗口打开。文件夹工作区不显示这一项。
  - **Delete…**：有子工作区时写成「Delete with Descendants…」；主工作区（或文件夹项目的根）灰掉，提示「Primary worktree — can't be deleted. Remove the project instead.」；删除进行中显示「Deleting…」。确认框照搬 Orca 的删除对话框：本机的工作区会先用 `git status` 数出未提交的改动并提醒；Git 拒绝时（有改动、还有运行中的智能体会话等）出现「Force delete」；有子工作区时可以选「全部删除」，或勾选「Detach and keep child workspaces」只删它自己、让子工作区变成顶层。分支只在已合并时才一并删除，和 Orca 一样。
  - 已配对的服务器上同样可用（命令带 `--environment`）；服务器上的改动 Pulse Tree 看不到，所以只在 Git 拒绝后才出现「Force delete」。失败时用通知显示命令行返回的原话。
- 折叠状态会保存下来；新建或删除工作区后，树会自动刷新。

## 安装

需要 Orca 1.4.248 或更高版本。

```sh
orca plugin install ethannguyenswe/pulse-tree
```

Orca 会列出插件要申请的权限，确认后加上 `--approve <指纹>` 再执行一次。装好后，在右侧边栏的活动栏里点文件夹图标「Pulse Tree」。

## 权限说明

| 权限 | 用途 |
| --- | --- |
| `trusted-worker` | worker 以只读方式读取 Orca 本机的界面状态：用系统的 `sqlite3 -readonly` 读 Orca 用户数据目录里当前配置档的 `profile-state.db`（只取 `ui.acknowledgedAgentsByPaneKey`，即你看过哪些智能体会话），并每秒查看该文件和 `-wal` 的修改时间来感知变化；绝不写入，也不加锁，读不到就退回「已完成 + 未读」。worker 还调用本机的 `orca` 命令行：`orca host list`（主机）、`orca repo list`、`orca worktree list`（项目和工作区）、`orca worktree ps`（智能体状态），对已配对的服务器加 `--environment <名称>`；打开服务器上的工作区时先用 `orca worktree ps` / `orca terminal list`（加 `--environment <名称>`）找到要显示的会话，再用 Orca 自带的运行时客户端（以 `ELECTRON_RUN_AS_NODE` 方式启动 Orca 可执行文件）调用本机的 `terminal.reveal`，失败时退回 `orca worktree activate --environment <名称>`；`orca status --environment` 判断服务器是否在线 |
| `workspace:read` | 列出工作区，并接收工作区创建、删除、切换的事件 |
| `agent:read` | 读取智能体状态，并接收 `agent.status.changed` 事件（「已读」记录不在插件 API 里，见上一行） |
| `workspace:write` | 点击时打开工作区；显示或隐藏左侧边栏。菜单里新建、删除工作区由 worker 调用本机的 `orca worktree create` / `orca worktree rm` / `orca worktree set --no-parent`（已配对的服务器加 `--environment <名称>`），并用 `orca agent installed` 列出可选的智能体；确认删除前，对本机的工作区运行 `git -C <路径> status --porcelain`（只读）数出未提交的改动 |
| `storage:own` | 保存哪些节点是折叠的、状态筛选 |
| `notifications:show` | 打开、新建、删除工作区失败时弹出提示（附命令行返回的原话） |

如果找不到 `orca` 命令行，插件会退回到插件 API 的 `workspace.list`。这时树照样能显示，但看不到子工作区、未读标记、智能体状态和其他主机，面板底部会写明这一点。

在已配对的服务器上点开一个工作区，会像点 Orca 自己的左侧边栏那样，在当前窗口里显示它，并接入服务器上正在运行的 agent 会话（优先选运行中或等待你的那个，否则选最近的一个；没有 agent 就选最近有输出的终端）。做法是 worker 调用本机 Orca 的 `terminal.reveal`（Orca 自带命令行在服务器没有确认时也这样调用），需要 macOS 应用包；这不是公开的 API，失败时会退回到让服务器在它自己的窗口里打开，并弹出提示。Orca 没有重新连接主机的命令，所以面板上没有「重新连接」按钮。

## 为什么放在右侧

Orca 的插件 API 不能改左侧边栏，插件面板只能放在右侧边栏里。所以这个插件在右边画一棵新树，再给一个按钮把原来的左侧边栏收起来。

## 改 Orca 自带的左侧边栏（macOS，可选）

`native-sidebar/` 里有一个补丁，直接改 Orca 自带的左侧边栏，按 VS Code 资源管理器的方式排层级：

- 每个子项都比父级往右缩进一格（18px，一个图标宽），工作区卡片也一样，同一个父级下的东西左边对齐。
- 每个展开的组和项目，都从自己的图标下方拉一条竖线，连到它的最后一行。
- 当前所在工作区的上级竖线会加深，一眼看出它属于哪个项目、哪个组。

| 原版 | 打补丁后 |
| --- | --- |
| <img src="docs/native-sidebar-before.png" width="285" alt="Orca sidebar before: esheep's projects sit almost flush with it"> | <img src="docs/native-sidebar-after.png" width="285" alt="Orca sidebar after: every child one step right of its parent, guides under groups and projects, the active path darker"> |

```sh
./native-sidebar/patch-orca.sh apply     # 打补丁，然后 Cmd+Q 退出 Orca 再打开
./native-sidebar/patch-orca.sh status    # 看当前是否已打补丁
./native-sidebar/patch-orca.sh restore   # 还原成原版
```

它的做法：

1. 下载已安装版本对应的 Orca 源码（`v<版本号>` 标签），打上 `sidebar-indent-guides.patch`，只构建界面部分（renderer）。
2. 第一次打补丁时，把原来的 `app.asar` 和 renderer 目录备份到 `~/Library/Application Support/orca-sidebar-patch/backup/`。
3. 换掉 `Orca.app` 里的 renderer 目录，再用 `asar-renderer.cjs` 改写 `app.asar` 里这一个目录的文件索引。其他文件一个字节都不动。

Orca 每次更新都会把补丁冲掉，重新运行一次 `apply` 就行。如果某个新版本改了侧边栏代码导致补丁打不上，脚本会直接报错退出，不会改动任何文件。

需要 git、Node 24 和 corepack（pnpm）。第一次运行要装依赖，大约 3–5 分钟。

这个补丁也提交到了 Orca 官方仓库（stablyai/orca），合并以后就不用再打了。

## 开发

```sh
orca plugin dev watch .     # 把这个目录加载进 Orca，保存后自动重载
orca plugin test .          # 树的构建、筛选、键盘导航、菜单规则和命令参数的单元测试
npx -p typescript@5 tsc -p . --noEmit
orca plugin validate .
```

代码结构：

| 文件 | 内容 |
| --- | --- |
| `src/worker.ts` | worker 入口：`tree.load`、`tree.open`、`worktree.createChild`、`worktree.delete`、`sidebar.toggle` 等 |
| `src/actions.ts` | 菜单要执行的命令：新建、删除、分离子工作区、数未提交的改动、列出智能体 |
| `src/worktrees.ts` | 纯函数：菜单项规则、各命令的参数、名称校验、Git 拒绝删除时哪些能「Force delete」、解析命令行的结果和错误 |
| `src/acks.ts` | 只读 Orca 的已读记录（`profile-state.db`）并监视它的变化 |
| `src/source.ts` | 读取数据：优先用 `orca` 命令行（主机、工作区、智能体状态、已配对服务器的轮询和打开），失败时退回到 `workspace.list` |
| `src/hosts.ts` | 纯函数：把工作区按主机分开，离线主机用最后已知数据 |
| `src/parse.ts` | 校验命令行和宿主返回的 JSON（含智能体状态的归类） |
| `src/types.ts`, `src/protocol.ts` | 共用类型，以及 worker 和面板之间的消息 |
| `src/tree.ts` | 纯函数：把项目和工作区列表组装成目录树 |
| `src/panel/rows.ts` | 纯函数：可见行、筛选、辅助线高亮、键盘导航 |
| `src/panel/main.ts` | 面板入口：状态、事件、输入 |
| `src/panel/view.ts`, `style.ts`, `icons.ts` | DOM 渲染、样式、图标（含状态符号） |
| `src/panel/contextMenu.ts`, `dialogs.ts` | 工作区右键菜单，以及新建、删除两个对话框（焦点陷阱、键盘操作） |
| `src/panel/i18n.ts` | 面板文字（英文和中文） |

## License

MIT
