# FitMind AI 前端现状

> 本文档记录**代码看不出来的东西**：结构性事实、重构不可破坏的约束、以及每批改动背后的决策。
>
> 它**不再逐组件镜像代码** —— 上一版正是因为这样写才在三个月里烂成负资产：542 行里 505 行描述的是重构前形态，而 `UI_SPEC` 又把其中一节当作权威约束清单引用，导致照它执行会去"修"现行的正确实现。要看某个组件当前长什么样、有哪些 props，**读 `client/src/` 的代码**；要看它该长什么样，读 `UI_SPEC.md`。

本次重写：2026-07-27（roadmap §8.2 E1）。

## 1. 现状速览

只列变化慢的结构性事实。

- **形态**：React + Vite 单页，无路由库。`client/src/App.tsx` 是唯一页面级编排，按 `activeTab` 切换页面区块，全部渲染在 `AppShell` 内（居中、`max-width: 430`，深浅色默认跟随系统）。
- **鉴权**：**HttpOnly cookie 会话**（`ai-decisions.md` D19），刷新保持登录。`use-auth.ts` 的 `bootstrap()` 通过 `/api/auth/me` 恢复会话，并在内存里存一个哨兵 token（`COOKIE_SESSION_TOKEN`），只为让"token 为真才发请求"的数据 hook 继续工作；真正的凭据在 cookie 里。服务端 `auth-middleware` **cookie 优先于 bearer**。
- **设计来源**：`UI_SPEC.md` 是唯一 UI 权威，源自 `design_handoff_fitmind_ui` 的第 2 轮原型。三个主 Tab 与登录页均已按设计稿还原（main `2ac9411`）。
- **主题**：`theme/tokens.ts` 是唯一色值来源（变量表见 `UI_SPEC.md` 1.1）。默认跟随系统（`prefers-color-scheme`），「我的」→「外观」可固定浅色或深色，存在本机 `localStorage` 的 `fitmind:appearance`（规则见 `UI_SPEC.md` 4.7）；`ThemeProvider` 把全局 CSS 需要的少数值写到 `:root` 的 `--fm-*` 变量。`client/src` 的 `.tsx` 里写十六进制色值会被 ESLint `no-restricted-syntax` 拦截。
- **本地运行**：`pnpm dev:server` + `pnpm dev:client`；本机连不上 Neon 时用 `FITMIND_DEV_API_TARGET=<线上域名> pnpm --filter @fitmind/client dev` 代理线上 API。demo 账号见 `local-run-guide.md`。

## 2. 重构不可破坏的约束

`UI_SPEC` 第 7 节引用本节。可以重做视觉与组件拆分，但以下语义必须保留或做等价迁移。

**契约层**

- 不改后端 API 路径。
- 不改 SSE event contract（`assistant-types.ts` 的 `AssistantStreamEvent` 联合）。
- 不改 `http-client` 的错误处理约定：响应信封解包、`HttpClientError` 携带 `code`/`status`/`message`。
- 不改 workout create / list / detail / delete 的数据流与 `set_index` 前端提交约定。
- 不改 quick prompt 的 `mode` / payload 语义。

**助手状态机**

- 不改 `use-assistant-chat` 的状态语义：`idle` / `thinking` / `tool_calling` / `answering` / `done` / `error`。
- 不改 `sessionId` 的跨轮复用。
- `activeToolCall` 与 `providerSelected` 必须继续来自 SSE 生命周期事件，不得由前端推断。

**联动**

- 创建 / 删除训练后必须刷新：训练列表、训练汇总、进展页（`analysisRefreshSignal`，三张卡各自重新取）；创建训练后还要刷新本周计划（`currentPlan.refresh()`），它只显示在今天页「本周」卡底部。教练页没有其他随训练变动的数据，回答的依据在展开时按需读取。
- 进展页选中的动作（动作胶囊或「更多」→「看进展」）必须继续驱动教练页的动作相关建议问题（`selectedProgressExerciseId`）。

**诚实性**（与 `ai-decisions.md` 的 D 系列同源，违反即为缺陷）

- 任何文案不得命名数据未覆盖的时间窗口；范围标签必须回显服务端实际使用的范围。
- 失败的操作不得报告成功；错误不得被替换成不透明的固定文案。
- 设计稿里存在但后端不支持的功能不做假实现（当前记账：递减组、洞察卡的「☆ 保存」）。

> ⚠️ 已废止的旧约束：上一版本节要求"token 只存内存、不得写 cookie"，与 D19 的 cookie 会话直接冲突；另有三条在保护已删除的东西（`TrainingSummaryPanel`、分析页的 `RecommendationContextPanel`、点选动作驱动 quick prompt 的旧跨页联动）。均已随本次重写移除。

## 3. 增量记录

### 状态收口（2026-11-30）

各区域的加载、失败、空和进行中的写法见 `UI_SPEC.md` 第 5 节和 5.1。实现上不明显的几处：

- `use-auth.ts` 的 `AuthStatus` 多一个 `restore-failed`，只由 `bootstrap()` 设：`/me` 断网、5xx 或没拿到完整回复时用它，`App.tsx` 显示全屏重试；其余 4xx（含 401）仍是 `anonymous`。发给服务端的内容和 cookie 处理不变。
- 界面不再显示 `HttpClientError.message`。hook 里的英文错误字符串（`use-workouts.ts` 的 `listError` / `detailError`、`use-exercise-search.ts`、`use-exercise-progress.ts`）现在只当「失败了」的标记用。
- `use-current-plan.ts` 把读取和变更分开：单独的读取失败只把 `status` 设成 `error`；`actionError` 只装变更失败（含变更后确认用的刷新），`pendingMutation` 说明是哪一种变更。
- `use-workouts.ts`：`isLoadingList` 由「这个 token 的列表请求还没回来」推出，首帧就算加载中；详情读取带序号，只有最新一次能改详情状态。`WorkoutsPanel` 为当前月份算出一个 `WorkoutMonthLoad`（`loading` / `failed` / `complete` / `paging` / `paging-failed`），月历和列表都读它。
- `AthleteProfileSheet` 用 `loadState` 控制表单：每次打开都从 `loading` 开始，读取成功才出表单，`handleSave` 也先检查。读取失败时保存会把默认值写进服务端，这是改动的原因。
- `MenstrualTrackerView` 按月存日期（`{ month, dates }`），晚到的旧月份响应被丢掉。
- 按计划开始训练：带 `exercise_id` 的计划动作不需要动作库就能排出来，只有光有名字的才查库。
- `components/layer-stack.ts`：`useEscapeToClose` 让 `ActionSheet` 和 `SlideUpPage` 按打开顺序入栈，Esc 只交给最上面一层；`closeOnBackdrop` 为 false 时这一层仍挡在最前面，Esc 不穿透。`OfflineBar` 用同一个层栈工具，只显示最前面那条；文案是必填的 `message`，主页面的那条由 `App.tsx` 经 `AppShell` 的 `offlineMessage` 传入。
- `WorkoutIntakePanel` 的 `onSwitchToText`：语音失败时「改用打字」把听到的原话放进文本框，由 `TrainingView` 把同一个面板切到文本模式（组件不重挂，状态保留）。训练中的「语音追加动作」同样接了，`TrainingSessionComposer` 的 `appendEntryMode` 决定抽屉标题，每次打开回到语音。同一次听写里「继续说」之前听到的内容存在面板的 `heardEarlier`，「完成」时写进文本框。

### 「我的」与子页面（2026-11-30）

- `ProfileView` 分「身体 / 工具 / 其他」三组（每组是以组名命名的 `section`），规则见 `UI_SPEC.md` 4.7。身体三行右侧的摘要由 `use-profile-summaries.ts` 读，只在「我的」菜单显示时（`App.tsx` 传 `isActive`）、从子页面返回和训练档案保存后读；格式由 `profile-summary.ts` 的纯函数算。经期记录按月读，本月没有、或本月这段从 1 号开始时再读上个月。
- 子页面共用 `PersonalToolShell`（返回、标题、说明，整页从右推入），表单标签、单位切换和多行输入的样式在 `personal-tool-styles.ts`。「关于 FitMind」是 `AboutView`，备案号和协议链接仍由 `site-footer-content.ts` 提供。
- `ListRow` 支持 `href`：画成在新标签页打开的链接（隐私政策、用户协议）。
- 训练档案的目标和每周天数是单选胶囊（`role="radio"`），器械是多选（`aria-pressed`）；保存和删除伤病信息的结果用提示条说。

### 教练页首屏只留提问（2026-11-29）

- 还没开聊时 `AssistantWorkspace` 用 `firstScreenStyle` 占满导航以上的一屏：头部、问候（有周报时换成周报卡）、贴着输入条的建议问题。周报由 `use-weekly-report-digest.ts` 读，`AssistantWeeklyReportDigest` 只负责画。规则见 `UI_SPEC.md` 4.6.1。
- 教练页不再有本周计划卡，计划只在今天页 `TrainingPlanCard`（上一节）。收藏入口是头部的「收藏」：还没开聊时经 `PageHeader` 的 `action` 放在头像左边，对话中放在「新对话」左边。
- 对话中的头部靠 `position: sticky` 吸顶。`index.css` 给 `html, body, #root` 的横向裁切用 `overflow-x: clip`（不支持时退回 `hidden`）：`hidden` 会让它们变成不滚动的滚动容器，sticky 就跟着页面滚走。

### 进展页：三张先写结论的卡（2026-11-29）

- 进展页只有动作进展、均衡、每周训练三张卡，没有页面级范围切换；规则与文案以 `UI_SPEC.md` 4.5 为准。`AnalysisView` 第一次显示时才开始取数，每张卡用 `use-progress-resource.ts` 各管自己的加载、失败和重试；换范围或换动作时旧数据留在原处，新数据到了再淡入。
- 每周训练用一次 `GET /api/training/weekly-volume` 拿 12 周，不再按周逐个请求 summary / muscle-load。进入页面固定 4 个请求（weekly-volume、muscle-load、12 周 summary、exercise-progress），由 `client/e2e/progress-page.spec.ts` 守住。
- 结论都由纯函数算：`exercise-progress-model.ts`（断档 / 平台期 / 上升 / 其他）、`balance-model.ts`（推拉腿归类与均衡结论）、`weekly-trend-model.ts`（周均与环比只算从第一次训练那周起、已结束的整周）。
- 「问教练」经 `App.tsx` 的 `coachAskRequest`（带递增 `id`）交给 `AssistantWorkspace`，同一个 `id` 只消费一次；教练忙时只填输入框。请求体用 `subjectExerciseId`，在 `auto` 模式下也带上这个动作的 `exercise_id`。

### 认证表单状态隔离（2026-08-07，fitmind-drl）

- 登录与注册分别持有邮箱、密码 state；「记住邮箱」只初始化登录邮箱，注册表单不继承登录凭据。
- `AuthScreen` 用 `submittedMode` 记录服务端错误由哪次实际提交产生。切换标签撤销错误归属，禁止
  把一次登录 500 仅因当前标签变化显示为「注册失败」。本地表单校验错误仍只在当前标签显示。
- Playwright 的失败登录回归同时检查 DOM 空值与请求计数：登录 500 后切到注册，三个注册凭据
  为空且 `POST /api/auth/register` 调用数为零。

### 核心 UI 状态走查（2026-08-14，fitmind-drl）

- 训练历史、分析、助手本周计划和个人工具的成功空态、加载态与读取错态由 HTTP 边界 Playwright 回归固定；错误态不得同时渲染同一卡片的成功空态。
- 身体数据、经期记录、训练备忘录与本周计划的读取失败均提供就地重试，重试会发起新的真实客户端请求并在成功后清除错误。
- 记录页没有「列表视图 / 日历视图」切换和「刷新」按钮：月历下方只列当前显示月份的训练，月份数据由月历按游标自动补拉；训练列表首次加载超过 300ms 才显示骨架，读取失败用 `ErrorState` 的「再试一次」恢复，整个账号没有训练时显示 `EmptyState`。经期记录里打开「在历史日历中显示经期」时，月历给经期日铺浅底。
- 慢注册政策、补同意 mutation 和本周计划请求保留明确 pending UI；补同意按钮 pending 期间禁用且保持单请求。
- 320×800 与 390×844 的认证、历史、助手和个人路径使用 `scrollWidth <= clientWidth` 作页面级横向溢出门禁；键盘回归通过 Tab 记录实际焦点，并以 Enter / Space 激活关键控件。

### 计划草案卡片（AssistantPlanCard，2026-06-14，roadmap §8 FE-1）

助手消息带结构化 `plan`（`next_week_plan` 草案）时，在消息气泡内渲染 `AssistantPlanCard`：策略 chip + 动作行（名称 / 目标重量 / "N 组 × a~b 次" / basis）+ notes。`plan` 由 `mergeStructuredOutputIntoMessage` 的 `normalizePlan` 从 `structured_output.plan` 归一化。目标重量为 null 时显示"沿用上次重量"（不编造）。详见 `UI_SPEC` 4.6.3。

### 本周计划：接受 / 归档 / 放弃（2026-06-14；2026-07-27 PL-3）

心智模型=本周「目标动作集」：接受一次设为本周目标，常驻卡片哪天打开都在，真实训练按周自动匹配依从度（不强排到具体某天）。

- `planned-workout-api.ts`：`getCurrentPlannedWorkout` / `acceptPlannedWorkout`（周期=接受当天起 7 天）/ `abandonPlannedWorkout` / `archivePlannedWorkout`。**归档写 `completed`，放弃写 `abandoned`，两者语义不合并** —— `getLatestAcceptedPlannedWorkoutForUser` 只认 `active`/`completed`，把归档并进放弃会把训练历史从 D42 学习闭环的输入里删掉。
- `assistant-plan-lifecycle.ts`：纯 date-only 分类器，注入 `today` 后字典序比较；`endDate < today` 为 expired，结束当天仍 active。today 复用 `assistant-date-range.ts` 的设备本地日期，不做 `Date` 毫秒运算，因此无时区 / DST 漂移。
- `use-current-plan.ts`：暴露 `accept` / `abandon` / `archive` / `refresh`，四者均返回 `Promise<boolean>`。**mutation 的成功信号包含后续 refresh**，刷新失败不会发成功 toast；缺 token/plan 的早退也会写 `actionError`。所有路径保留 `HttpClientError` 的 HTTP 状态与服务端 message，非 HTTP 错误才用中文 fallback。
- `TrainingPlanCard.tsx`：今天页「本周」卡底部的本周计划区，计划唯一的显示处（`UI_SPEC.md` 4.6.4）。加载、读取失败（就地重试）、空态各自显示；active 展开逐动作明细与完成状态；expired 显示「计划回顾」+「已过期」，主操作为「归档」且仍可放弃。「放弃计划」先在 `ActionSheet` 里确认。结算后才弹 toast，失败不报成功；mutation 期间所有操作与展开/收起同时禁用。
- 接受入口在 `AssistantPlanCard` 底部「设为本周计划」，handler 在 `AssistantWorkspace`（workspace → list → bubble → plan card）。本周计划的 `sourceMessageId` 等于某条草案的消息 id 时，那张草案（包括恢复的会话里）显示「已设为本周计划」，下面「在今天页查看」经 `onOpenToday` 切到今天页。

### 训练档案编辑（2026-06-14，roadmap §8 FE-3）

- `athlete-profile-api.ts`：`getAthleteProfile`(GET) / `saveAthleteProfile`(PUT) + 纯 `parseInjuryTags`（逗号/空格分隔、trim、小写、去重、≤10 个 / ≤40 字）。
- `AthleteProfileSheet.tsx`：ActionSheet 表单（目标 / 每周天数 / 器械 chip 多选 / 伤病输入），开表单 GET 预填、保存 PUT。
- 入口随设计稿改版**从页头移进了个人 Tab**（`ProfileView.tsx`）。
- `http-client.ts` 的 `method` 联合含 `PUT`（本接口使用）。

### faithfulness 徽章 + 限流提示（2026-06-14，roadmap §8 FE-4）

- `structured_output.faithfulness` 经 `normalizeFaithfulness` 归一化到 `message.faithfulness`（只认 `verified` / `flagged`）。
- `AssistantMessageBubble` 在气泡下方渲染徽章（verified=✓ 数据已核对 / flagged=⚠ N 处待核），流式期间不显示。该徽章是护栏叙事在 UI 上的**唯一可见出口**，重构时不得顺手删掉。
- `use-assistant-chat` 的 `getReadableErrorMessage` 把 `RATE_LIMITED` / `AI_QUOTA_EXCEEDED` 映射成中文提示（含 `retry_after_seconds`）。
