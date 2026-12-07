---
description: "项目会话后台线程集合的会话头部控件，基于活跃度 / stopReason 两条正交状态轴，逐行提供停止、归档与复制分支操作，并提供把某个线程作为完整对话打开的寻址聊天。"
kind: "package-reference"
---

# @deepseek-ai/dsh-experimental-client-ui-threads

[English](README.md) | 中文

## 概述

在一个头部控件里展示项目会话的后台线程，并把其中任意一个作为对话打开——可以打开到主工作区，也可以作为侧边栏页签。每一行并列显示活跃度与上一轮已结束回合的 `stopReason`，并自带「停止」「归档」「复制分支名」；边栏中的线程行也提供同样的「停止」与「归档」。归档在移除带未提交修改的工作区之前会先询问。在项目里，该集合是一个控件而不只是一份报表：它在第一个线程存在之前就已经在列，能打开项目的共享记忆，旁边则是项目的 token 消耗。边栏底部的「新建项目」操作会开启一个这样的会话。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在已经投影项目会话线程的 Web 组合中加入本包：

```yaml
- name: '@deepseek-ai/dsh-experimental-client-ui-threads'
```

它需要宿主侧注册 `threads` 投影，这由线程领域包完成：

```yaml
# the Threads domain seam that publishes `threads`
- name: '@deepseek-ai/dsh-experimental-threads'
```

### 何时选用

当用户需要看到某个项目会话正在跑哪些后台工作、需要停止或归档其中某个线程、并且要阅读某个线程的对话时，选用本包。当你需要线程工作区的磁盘内容，或者需要在模型自行判断之前就创建线程时，不要选用——「新建线程」一行只把指令放进输入框，真正的创建由模型调用 `subagent` 完成。

### 配置

| Key | Type | Default | Meaning |
|---|---|---|---|
| `projectAgentPresets` | `string[]` | `['project']` | 视为项目的智能体预设标识列表。第一项也是「新建项目」操作所组合的预设。 |

本包不导入项目预设包：部署通过插件配置指明预设标识，浏览器半边的一切判断都由该列表推导而来。默认值指明的是随包发布的 `project` 预设，因为客户端行的配置从不投递到浏览器，只有 schema 默认值能抵达它；指明它就使该特性开箱即用。

<a id="what-the-control-shows"></a>
### 控件展示什么

在项目之外，投影至少显示出一个线程之前触发器不出现；在项目之内，触发器始终在列，没有任何东西时显示零。存在运行中的线程时，文案是运行数量，否则是总数：

| 触发器 | 含义 |
|---|---|
| `2 个线程运行中` | 两个线程处于活跃状态，集合中可能还有更多 |
| `3 个线程` | 存在三个线程，且当前没有活跃的 |

每一行携带线程的标签、一行持久化工作事实的副标题，以及两条状态轴：

| 状态轴 | 来源 | 展示形式 |
|---|---|---|
| 活跃度 | `sessions.byId[threadId].running` | 有轮次进行时显示转圈动画，否则显示暗色圆点 |
| 终态 | `stopReason` | 每种终态各有独立图标与文案；有轮次进行时不显示 |

五种终态一一对应——`completed`（对勾）、`aborted`（暂停竖条）、`error`（感叹号）、`max-tokens`（截断横条）、`refusal`（带斜杠的圆圈）——后三者共用色调，但不共用文案，也不共用图标。会话不活跃且没有 `stopReason` 的行属于「未运行/已结束」：它不带终态标签，也绝不会被呈现为失败。

副标题把持久行里记载的内容拼接起来，并跳过为空的那些：分支名、线程已有提交时的「领先 N 个提交」，以及工作区存在未提交修改时的「M 个未提交」。线程收尾说明的开头单独占其下一行，按行宽截断，完整文本作为悬停提示。

<a id="row-actions"></a>
### 行操作

每一行仍然是一个 `role="option"`：点击、Enter 或空格会在主对话中打开该线程，而行尾的按钮只对线程执行操作、不会打开它。这些按钮是行内真正的按钮，因此自身可获焦点、自身响应 Enter，而 ArrowUp/ArrowDown 仍能从其中任意一个继续遍历集合的漫游焦点。

| 操作 | 显示条件 | 调用的接口 |
|---|---|---|
| 停止 | 线程处于活跃状态 | `ctx.remote.subagents.interruptByParent(threadId, projectSessionId, 'continuable')` |
| 归档 | 始终 | 已挂载的 `threads` 命名空间：`archive(projectSessionId, threadId, { force })` |
| 复制分支名 | 线程有分支 | 共享的剪贴板助手 |
| 在侧边栏打开 | 始终 | 同一个线程作为右侧边栏聊天页签 |

`threads` 与 `projectMemory` 命名空间由本包自己用各领域包生成的贡献挂载，因此随包发布的 Remote 汇总（`dsh-api-remotes`）永远不会依赖实验性包；两个命名空间随插件一同撤回，第二个挂载失败时会先撤回第一个。

注册在声明了 `remote.threads` 与 `remote.projectMemory` 的受限 fiber 中运行。每个已挂载的命名空间都是一个名为 `remote.<namespace>` 的 Cordis service，而 context 只能读取自己 fiber 声明过的 service；插件顶层的 `inject` 列表无法列出它们：它们要等这次挂载完成后才存在，静态依赖会让 fiber 等待一个正等待同一挂载的提供者。受限 fiber 自己声明这两个名字，因此只在两个命名空间都就绪后才激活。在它启动前，插件会先确认两个命名空间 service 都存在，于是挂载返回却没有发布其中之一时会直接让插件加载失败，而不是留下一个够不到宿主端的按钮。

停止走的是父地址通道，而不是项目自身正在进行的轮次，因此项目本身不必处于运行状态，停止也能抵达它的线程。被拒绝的停止会以警告提示条上报，该行保持不变。

归档具有破坏性——它会删除线程的 git 工作区——因此当工作区存在未提交修改时会先行询问。宿主会以 `threads/worktree-dirty` 拒绝这类归档；该行随后打开一个确认框，点名该线程并说明这些未提交修改无法恢复，「仍然归档」按钮会保持禁用，直到勾选确认复选框。只有此时才会以 `force: true` 重试同一次调用。其他失败与成功都会以提示条上报。

提示条与确认框由覆盖整个窗口框架的浮层宿主（`shell.overlay`）渲染，而不是由发起操作的行或头部渲染：归档最后一个线程会让控件消失、行本身也不复存在，因此该次归档的通知必须比发起它的菜单、头部和行都长寿。集合、线程头部与边栏行写入同一个共享反馈存储，因此无论从哪里发起，通知与确认的表现都一致。

<a id="sidebar-thread-rows"></a>
### 边栏线程行

边栏工作区树中嵌在项目行下的线程行，在悬停时提供同样的「停止」与「归档」。`ui-workspace` 只声明 `sidebar.workspaces.thread.row.action` 席位，不拥有线程生命周期的任何部分；本包用集合自己的操作填充该席位，因此未提交工作区的确认和每条通知都进入同一个共享反馈宿主。活跃度与集合一样读自会话存储，因此「停止」只在线程运行时出现。

<a id="opening-a-thread"></a>
### 打开一个线程

点击行会在主工作区对话中打开。行尾的「在侧边栏打开」按钮会把同一个线程作为右侧边栏的聊天页签打开，用户因此可以在线程运行期间继续阅读项目会话。

两条路径都落在同一条已被验证的通道上：`dsh-resource://threadchat/session/<threadId>?parent=<sessionId>` 地址、在地址生命周期内持有线程会话引用的资源提供者，以及在 `SessionProvider` 下以 `variant: 'embedded'` 渲染的共享 `conversation.content` 工厂。本包不含任何对话渲染器。

<a id="starting-a-thread"></a>
### 开启一个线程

在项目中，菜单的列表下方始终带着「新建线程」一行。它只把一段准备好的指令放进该会话的输入框，并不发送：用户编辑并发送后，由模型自行判断这个请求是否需要一个后台线程，并调用 `subagent`。这样工具选择权留在模型手里，不需要新增任何宿主接口，也意味着半句没写完的指令绝不会凭空产生工作。

这一行是按钮而不是列表项——`role="listbox"` 只接纳 `option` 与 `group`——并且加入同一套漫游焦点遍历，因此集合为空时 ArrowDown 也能抵达它，那时它就是唯一的一行。

<a id="starting-a-project"></a>
### 开启一个项目

边栏底部的「新建项目」按钮会在会话更新时间最新的那个工作区里创建一个空会话，并以项目身份打开它。

这个席位是刻意选定的。`conversation.hero.agentPreset` 是智能体预设选择器已经占用的单占用席位，`sidebar.panellist` 的条目指向一个主面板而不是执行动作，而会话「…」菜单中的一行会暗示它作用于该会话而不是新建一个。边栏底部在任何宽度的边栏里都紧邻设置，且位于会话列表之外，因此这个操作读作应用级操作，是新建一行而不是修改一行。

创建分三步、且顺序固定：`ctx.sessions.create({ workspaceId })`，然后在会话仍为空时 `ctx.remote.agentPresets.select(sessionId, preset)`，最后才是打开。创建本身不带预设——客户端无法指定——而组合方式的选择与智能体预设选择器暂存选择的方式相同，都发生在第一个轮次之前。只有选择成功之后才会打开会话，因此项目的第一个轮次绝不会跑在默认组合之下。失败会以警告提示条上报并说明原因：没有配置预设、没有可创建的工作区、创建被拒绝、部署没有该预设，或者会话已开始因而被锁定。创建成功但预设被拒的会话会刻意留给用户，而不是被静默删除。

<a id="continuing-as-a-project"></a>
### 把已有对话继续为项目

已经开始的会话无法再切换组合——首轮之后宿主会拒绝选择预设——但它的对话可以通过分叉变成一个项目。边栏会话「…」菜单里的「转为项目」会以配置的项目预设分叉该会话，并打开子会话：协调者带着用户先前的对话作为继承的事件前缀开始，而源会话保持原样，作为分叉出来的那一条分支。

这一条以 `session` 目标下的结构化菜单贡献注册，序号 `310`，而不是遗留的组件行：共享菜单负责行几何、键盘遍历与排序，因此它紧邻内置的分叉命令，且不需要自带样式。它的图标进入共享的按键图标席位。

每一道门槛都是命令无法绕过的事实，并且以隐藏该行的方式表达，而不是给出拒绝：

| 门槛 | 该行为何不出现 |
|---|---|
| 没有配置项目预设 | 没有可分叉进去的组合 |
| 访问策略拒绝 `session/fork` | 只读分享不得改变组合 |
| 尚未读到 `agentPreset` | 无法把这个会话与项目区分开，而正是这种情形会让项目对自己出现该命令 |
| 会话本身已经是项目 | 它的菜单属于项目自己 |
| 会话尚未开始 | 空会话直接选择预设，而分叉需要一个已完成的轮次作为切点 |

有轮次正在运行时，该行呈现为禁用而不是隐藏，因为分叉只承载已完成的轮次：正在进行的这一轮不属于子会话。失败写入整个框架级的通知，而不是菜单——分叉落地时菜单已经消失：预设缺失或损坏、源会话需要宿主先完成迁移，以及其他任何拒绝，各自报告自己的原因。

<a id="thread-header"></a>
### 线程头部

在主对话中打开的线程会在会话头部区域得到一个紧凑的头部，作为右侧边栏标签页打开的线程则在其对话上方得到同样的头部。它显示标签、活跃状态、上一次结果和分支，右侧是「停止」（线程运行时）和「归档」。两处都复用集合的操作代码，因此未提交修改的确认、提示条与进行中保护的行为一致；项目就是该线程会话的父会话。

<a id="project-memory"></a>
### 项目记忆

在项目里，集合底部在「新建线程」旁多了一行「记忆」。它在同一个弹层里取代线程列表，显示该项目的条目，按时间从新到旧，每条带作者（协调者、线程或你）和时间。底部的表单用于添加条目；每条都可以编辑和删除。每次改动之后都会重新读取。文本为空或过长等拒绝会连同宿主给出的消息就地显示，列表保持原样。没有条目时视图会如实说明。离开线程列表会固定弹层，悬停移出不会关闭该视图；Escape 关闭它，下次打开从线程列表开始。

<a id="library"></a>
### 资料库

集合底部「记忆」之后跟着一行「资料库」。它用三个只读区块取代线程列表，数据来自已挂载的 `threads` 命名空间的方法 `library`：项目聊天中发送的附件、项目及其线程用 `present` 声明的文件，以及其最新若干线程的改动文件，均按时间从新到旧排列。每个区块各自说明自己的空状态；当某个区块达到宿主侧的数量上限时会显示还有多少条未展示。读取失败会在重试按钮旁显示宿主的消息，与线程列表自身读取失败时的样式一致。这里没有添加、编辑或删除——每个值都是读取时从会话日志与存活工作区派生出来的。

<a id="project-token-spend"></a>
### token 消耗

项目头部在集合旁边显示该项目聚合后的 token 消耗：项目会话及其拥有的每个线程的 `tokenUsage` 投影（`llm/token-meter`）之和。该数字是四个互不相交的桶相加——未命中缓存的输入、缓存读、缓存写与输出——与单会话用量气泡所用的口径完全一致，因此两者对「token 总量是什么」不会有分歧。悬停提示会分别列出这四个桶，只要有投影值落地，读数就会更新。

归属规则就是集合的规则，而不是另立一套：项目会话加上合并后的集合已经列出的那些线程（`subagentCatalog` 中的可继续子会话覆盖 `threads` 投影行）。正是这个选择让这份账本读起来成立：

| 线程状态 | 是否计入 | 原因 |
|---|---|---|
| 运行中 | 计入目前已上报的部分 | `tokenUsage` 由日志折叠而来，因此该数字随其回合结算落地而增长 |
| 已结束或已退出 | 计入其最终持久总量 | 退出是运行时状态，用量不是 |
| 已归档 | 计入其最终持久总量 | 归档记录 `thread/removed`，去掉的是持久*行*与工作区，但项目那份只增不减的目录仍把该子会话记为可继续线程，且线程会话被保留——已经花掉的 token 不会因为工作被收起来就不再计数 |
| 嵌套在某个线程下的线程 | 不计入 | 这是项目自身加上其直接线程的花费，不是递归汇总 |

这里不做任何估算。投影块尚未下发的线程不计入，该数字会随投影块落地而上升；宿主无法折叠出来的值会被跳过，而不是被部分求和。在还没有任何记录之前，头部会说明尚未记录，而不是显示 `0`：用量只有在提供者上报之后才存在，因此显示 0 等于断言项目没有花钱，而事实只是还没有读到任何数字。

在项目之外该条目什么都不渲染，与集合的空项目情形一致：没有线程的会话没有项目账本。

-----

<a id="understand-the-implementation"></a>
## 理解实现

### 设计取向

两条状态轴是承重的决定。领域层明确指出活跃度与 `stopReason` 正交，把它们合并成单一枚举将不得不虚构运行时根本不会产生的状态。因此 `ThreadStatus` 把 `liveness` 与 `outcome` 放在各自独立的字段里，行也渲染为两个独立元素。本包中没有任何位置产出合并后的状态字符串，所以没有组件可能无意间虚构出这种状态。

活跃度也不是持久数据，因此不能来自行本身：`roster.ts` 先把目录投影与 `threads` 投影合并为持久行，再由 `withLiveness` 最后附加会话存储的 `running`。线上 `ThreadStatusRow` 根本没有 `running` 字段，这正是过期的持久值永远不会被当作当前状态渲染的原因。

### 源码索引

| Path | Role |
|---|---|
| [`src/client/ThreadStatus.tsx`](src/client/ThreadStatus.tsx) | 拆成独立取值的两条状态轴，以及每种 `stopReason` 的图标 |
| [`src/client/ThreadsHeaderAction.tsx`](src/client/ThreadsHeaderAction.tsx) | 头部控件、线程集合、行操作，以及照搬的下拉交互 |
| [`src/client/ThreadActions.tsx`](src/client/ThreadActions.tsx) | 「停止」「归档」「复制分支名」，由集合、线程头部与边栏行共用：Remote 调用的结果、进行中集合，以及通知与确认请求的发布 |
| [`src/client/feedback.ts`](src/client/feedback.ts) | 一条共享通知与一个待确认的未提交归档，放在每个线程操作都写入、浮层宿主读取的存储里 |
| [`src/client/ThreadActionOverlays.tsx`](src/client/ThreadActionOverlays.tsx) | 渲染共享提示条与未提交工作区确认的 `shell.overlay` 宿主，包括确认后的强制重试 |
| [`src/client/SidebarThreadAction.tsx`](src/client/SidebarThreadAction.tsx) | 边栏中嵌在项目下的线程行的「停止」与「归档」按钮 |
| [`src/client/ThreadChatHeader.tsx`](src/client/ThreadChatHeader.tsx) | 侧边栏对话上方和会话头部区域里的线程头部 |
| [`src/client/ProjectTokenUsage.tsx`](src/client/ProjectTokenUsage.tsx) | 会话头部区域里的项目聚合 token 消耗 |
| [`src/client/MemoryPanel.tsx`](src/client/MemoryPanel.tsx) | 记忆视图：列表、添加、编辑、删除、就地显示拒绝 |
| [`src/client/memory-types.ts`](src/client/memory-types.ts) | 从 `projectMemory` Remote 读取的记忆条目与标识类型 |
| [`src/client/LibraryPanel.tsx`](src/client/LibraryPanel.tsx) | 只读的资料库视图：附件、展示的文件，以及各线程的改动 |
| [`src/client/useThreadRoster.ts`](src/client/useThreadRoster.ts) | 一个项目合并后的线程行与加载状态，供两处界面使用 |
| [`src/client/token-usage.ts`](src/client/token-usage.ts) | 项目及其线程上的 `tokenUsage` 求和、空读数，以及紧凑数字 |
| [`src/client/useProjectTokenUsage.ts`](src/client/useProjectTokenUsage.ts) | 从会话列表的投影块实时读取上述求和 |
| [`src/client/mount.ts`](src/client/mount.ts) | 挂载 `threads` 与 `projectMemory` Remote 命名空间，然后注册全部贡献，包括「转为项目」会话命令 |
| [`src/client/roster.ts`](src/client/roster.ts) | 目录行与 `threads` 行合并后再附加活跃度 |
| [`src/client/actions.ts`](src/client/actions.ts) | Remote 调用与行之间共享的操作结果类型 |
| [`src/client/project.ts`](src/client/project.ts) | 哪个会话是项目、新建项目时组合哪个预设，以及在哪个工作区创建 |
| [`src/client/project/NewProjectFooterAction.tsx`](src/client/project/NewProjectFooterAction.tsx) | `sidebar.footer.action` 上开启项目的按钮 |
| [`src/client/project/continue-as-project.ts`](src/client/project/continue-as-project.ts) | 该会话命令是否适用，以及每种失败报告的原因 |
| [`src/client/config.ts`](src/client/config.ts) | `projectAgentPresets`，唯一由部署配置的事实 |
| [`src/client/thread-chat/index.tsx`](src/client/thread-chat/index.tsx) | 线程聊天地址、资源提供者、边栏页签与内嵌对话 |
| [`src/client/locales.ts`](src/client/locales.ts) | `threads` 字典（zh 是键集的唯一事实来源） |

### 下拉交互沿用目录的交互

悬停打开、点击固定、离开时的宽限期、外部指针关闭、Escape 归还焦点，都直接复用 `SubagentHeaderLineage` 的交互而不是另造一套：悬停 150 毫秒打开，离开 120 毫秒宽限，以及同样的 `focusAt` 环绕式键盘处理。线程集合是扁平的，因此其行使用 `role="listbox"` 内的 `role="option"`，而不是目录的树角色；键盘处理、环绕行为和漫游焦点均未改变。获得焦点的行内按钮在该遍历中归属于它所在的行，因此从「归档」按钮按 ArrowDown 会移到下一个线程，而不是该行的其他按钮。

### 线程身份即会话身份

线程的持久身份就是运行它的会话的身份——工作区提供者在为线程准备隔离检出时记录的是 `threadId: request.sessionId`。`threadSessionId()` 是断言这一事实的唯一位置，因此将来把两者分开的提供者只需改动一行，而不必改动每个调用点。也正因如此，停止与归档才能用它们各自的 Remote 调用所需的两个身份来指名一个线程。

### 可见性需要证据

在投影尚未读取、读取仍在进行且没有任何行、或会话根本没有线程时，控件都不渲染——这与子智能体目录遵循同一条规则。读取失败是唯一的例外：控件会出现，并带上报错与重试入口。项目是另一个例外，与其说是证据规则的例外，不如说它本身就是另一种证据：项目里，会话自身的组合方式就是证据，因此该集合在 `threads` 读取落地之前就已出现，并在读取最终为空时继续留在列上。

### 项目身份是一种组合方式，而不是一个标志

线上任何地方都没有给会话打上“项目”标记。这条规则是对智能体预设注册表已经发布的 `agentPreset` 会话投影执行 `isProjectSession(preset, projectAgentPresets)`——与预设标签读取的是同一个值——因此识别一个项目只需一次投影读取，不需要任何新的宿主接口。预设本身从不被导入：部署通过插件配置指明其标识，默认值指明的就是随包发布的那个。

-----

<a id="model-experience"></a>
## 模型体验

### Thread 集合与对话

#### 模型看到什么

什么都看不到。本包渲染的是浏览器一侧：它注册 slot，并挂载 `threads` 与 `projectMemory` Remote 命名空间，不贡献任何工具、提示词段落或消息。Project 模型通过 `thread_status` 与 `thread_diff` 读到同样的持久行；「新建线程」一行只是准备好一条由用户发送的指令，因此由模型判断一个请求是否需要后台 Thread。

#### Token 影响

本包为零。准备好的指令就是输入框里的普通用户文本，Thread 对话复用共享的对话渲染器，因此这里没有任何内容会进入模型请求。

#### KV 缓存影响

这里没有任何内容进入模型请求，因此 provider 的缓存复用不受影响。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **自身不创建线程。** 「新建线程」一行只准备指令，创建由模型调用 `subagent` 完成。这里没有任何直接开启线程的宿主 RPC；除非部署需要一个不经用户编辑就产生工作的按钮，否则也不需要。
- **停止要等线程自身结算。** 宿主一接受中断就会立即确认；该行会一直保留转圈动画，直到线程的会话报告它已停止。
- **归档是移除线程的唯一方式。** 没有单独的删除操作；被其他客户端归档的线程会在下一次投影读取时直接从集合中消失。
- **不能改名。** `label` 在 `thread/created` 时固定，该集合只渲染已记录的值，从不编辑。
- **一个线程对应一个会话。** `threadSessionId()` 假定线程即会话。若某个提供者在会话目录之外保存线程，则需要额外的解析步骤。
- **除创建顺序外无其他排序。** 行沿用投影的持久创建顺序，没有按最近活跃度或活动量排序。
- **一个部署只有一个项目预设。** `projectAgentPresets` 可以识别多个预设，但「新建项目」操作始终组合第一个。
- **项目永远不是改个名就能得到的。** 「转为项目」执行的是分叉：源对话保持原样，项目是它的分支。原地切换已开始会话的组合会被宿主拒绝，本包不会试图绕过它。
- **分叉只承载已完成的轮次。** 有轮次运行时该命令被禁用；按下时正在进行的那一轮不属于子会话。
- **新建项目需要已有会话来选定工作区。** 完全没有工作区时，该按钮会如实上报，而不是弹出目录选择；创建工作是工作区浏览器的职责。
- **资料库只读。** 它没有添加、编辑或删除；记忆视图是这里唯一可修改的界面，宿主会把它的条目作者标记为 `user`。
- **token 账本只统计已下发的读数。** 它是若干投影值之和，因此某个线程的投影块尚未到达客户端时，在到达之前它都不在数字里。这里不会按需读取线程日志来补齐这个缺口。

<a id="dev-note"></a>
### 开发备注

在仓库根目录运行测试套件：

```bash
pnpm vitest run packages/client/ui-threads
```

`tests/threads-header-action.client.spec.tsx` 覆盖由投影驱动的行、每种 `stopReason` 各自的图标与文案、读自会话存储的活跃度、键盘遍历与关闭规则、打开线程、行操作（停止、含脏工作区确认与其强制重试的归档、复制分支名，以及每种失败对应的提示条——都经共享浮层宿主渲染）、边栏线程行的「停止」与「归档」、元信息行上的线程模型，以及项目身份带来的全部行为——始终可见、空列表文案，以及「新建线程」一行准备出的指令；`tests/roster.client.spec.ts` 覆盖目录投影、合并与活跃度附加；`tests/project-identity.client.spec.ts` 覆盖身份规则、其配置与工作区选择；`tests/new-project-footer-action.client.spec.tsx` 覆盖该按钮的工作区解析、激活、失败文案与防重复进入；`tests/thread-chat.client.spec.tsx` 覆盖地址往返、资源提供者的生命周期与内嵌对话；`tests/browser-plugin.client.spec.ts` 覆盖插槽注册——包括边栏线程行操作与覆盖窗口框架的反馈宿主——、其绑定的导航行为、各操作所发出 Remote 调用的确切形态，以及共享反馈存储的通知、确认与强制重试。 `tests/thread-chat-header.client.spec.tsx` 覆盖线程头部及其共用的操作；`tests/memory-panel.client.spec.tsx` 覆盖记忆视图；`tests/library-panel.client.spec.tsx` 覆盖资料库视图、各区块及其空状态与截断提示；`tests/token-usage.client.spec.ts` 覆盖 `tokenUsage` 的求和、它拒绝接受的读数、空读数以及紧凑数字；`tests/project-token-usage.client.spec.tsx` 覆盖头部条目——仅在项目内可见、已归档线程的归属、占位文案、四个桶的明细、两种字典，以及已挂载组件所跟随的一次存储更新；`tests/index.client.spec.ts` 覆盖包入口。

**运行时不变式：** 不发布伴生入口。本包展示的每个值都投影自 Host 持有的状态——`threads` 行、读自 Session 存储的存活性标志，以及 `projectMemory` Remote 背后的条目——因此它在运行期持有的只是一组随插件卸载而解绑的 slot 注册与 Remote 命名空间注册。
