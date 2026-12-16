# CHANGELOG

## 0.3.6 — 2026-12-16

改了什么：
- 新手任务会员场景 7 项改用服务端动作上报接口：`POST /platform-gateway/v1/novice_task/done` body `{action: taskKey, scene:"novice_task_membership"}`（带 brmToken Cookie、`X-Bohrium-Platform: web`、`X-Bohrium-Params`），返回 `taskCompleted:true` 时任务置 `2`，三档阶段奖励自动发放（200 光子、7 天 Plus、7 天 Plus）；已完成账号再次执行只读一次列表、不发动作；动作未确认时回退真实业务接口（收藏论文等）。
- 默认场景 5 项旧任务集不再处理：兴趣标签、专业版提问、订阅、完善资料、导入文献的业务接口均成功但 `taskStatus` 恒为 0，Web 端无入口；`NOVICE_SCENES` 收窄为 `novice_task_membership`。
- `noviceSummary` 改为只读汇总；`completeNoviceTasks` 汇总阶段奖励；`checkin` 按 `changed/rewards` 统计并计入光子奖励；删除无用的 `reportNoviceTaskDone` / `notifyNoviceTaskDone`；站点请求补 `brmToken` Cookie、`X-Bohrium-Platform: web`、`X-Bohrium-Params`、`Content-Language`、`Origin`/`Referer`。
- 实测：`bohr`（uid 4804265）与 `bohr#zfx8l8`（uid 4805386）会员场景均 7/7、三档 `stageStatus` 全部 `completed:true, received:true`；插件调用返回 `新手任务 7/7 已完成`。测试 195 项通过、check 10 项通过。

## 0.3.5 — 2026-12-15

改了什么：
- 新增 `src/academic-writing.mjs`：`GET/POST https://www.bohrium.com/api/academic-writing/upgrade-reward`（Bearer brmToken，带 origin/referer）检测并领取学术写作升级赠送 20000 光子。`GET` 返回 `received:true` 时只读不写；`received:false` 时同路径 `POST`（无 body），按 `received`/`newlyGranted` 字段判定：`newlyGranted:true` 为本次领取，`newlyGranted:false` 为已领取；`code 100001` 与错误文案按幂等处理，另区分 `writing_reward_unavailable` 暂不可用、登录失效、网络错误与格式异常。不查 `integral_page` 流水。接口依据见 `docs/reverse/bohr/academic-writing-reward.md`。
- `loginWithToken` 拿到 brmToken 后立即在后台尝试领取学术写作升级赠送（与桌面首登 30 秒检查分开，不阻塞登录，失败记日志并吞掉）；浏览器登录、本机导入与账号导入都走到，仅 API Key 不走。同一进程内同 token 的并发领取用 in-flight Promise 合并，避免登录/签到/动作同时 POST。
- 卡片动作精简：移除用量卡片上的「邀请有礼」「任务中心」「领取桌面端与学术写作光子」，只保留 `导出账号`；旧动作 id 返回未知动作。
- `checkin` 自动签到并行执行全部自动化并逐项汇报：`completeDailyTasks`（含事件并发上报）、`completeNoviceTasks` + `noviceSummary`、桌面端首登 10000 光子补领、学术写作升级赠送 20000 光子、邀请活跃档自动补报；返回 `outcome` / `credit` / `message`，领取后使 usage 快照缓存失效。
- 新增 `src/invite-activity.mjs`：读取 `activity/invite/detail` 的 `invitee.completedCount/needCount`，未达成时按差额用 `POST https://sb-cloud.dp.tech/api/v1/query-events`（`task_key=bohrium_science_space_web`）逐次补报并复核里程碑，已达成幂等不写；`inviteSummary` 增加被邀请人进度与已得奖励；接口与实测见 `docs/reverse/bohr/invite-activity.md`。
- 性能优化：`auth.usage` 成功快照缓存 5 秒/64 条；模型目录与倍率各缓存 10 分钟/64 条、同账号并发合并、失败不缓存；`ensureGatewayKey` 现有 Key 跳过 `/portal-config` 并并行校验 Key 与账号；每日任务待完成事件并发上报；清理 `withExportAction` / `ensureLibraryFolder` 死代码；基线/优化数据见 `docs/reverse/bohr/performance.md`。
- 修复 `任务中心` 新手任务接线：恢复 `noviceSummary` 导入，`completeNoviceTasks` 传 `{ token, signal }`，并返回 `message` 汇总；`index.mjs` 的 `checkin` 透传宿主 `signal`。
- README 按当前实现改正新手任务、邀请活跃档、自动签到与卡片动作说明。
- 新增 `magpie.maxConcurrency = 24`（`auth.maxConcurrency` 同值）：个人账号无并发接口字段，用网关 Key 实测 `deepseek-v4.1-flash`（`max_tokens=4`，非流式）阶梯 1/2/4/8/16/24 全部 200，26 档全部 200，28 档起 HTTP 429 `concurrency_limit_exceeded`（28 档 26/28、30 档 25/30、32 档 23/32），按规则取标准阶梯 429 前一档 24；依据见 `docs/reverse/bohr/concurrency.md`。

怎么验证：
- `node --test "tests/*.test.mjs"`：194 项通过（学术写作奖励 19 项、邀请活跃档 21 项、性能 8 项，均含 mock fetch 契约/属性测试；真实只读验证见对应文档）。
- `node scripts/check.mjs .`：10 项通过、0 项失败（既有 warning 未新增）。
- 并发阶梯：2026-12-15 网关 Key 实测 178 次 chat 请求（1.5 光子），结果见 `docs/reverse/bohr/concurrency.md`。
- 性能基准：本地 mock 100ms 延迟，usage 第二轮 40→0 请求、models 4 并发 8→2 请求、现有 Key 登录 5→3 RTT、每日事件 8 峰值 1→4，详见 `docs/reverse/bohr/performance.md`。
- 邀请活跃档真实账号：`bohr#zfx8l8` 6/6 幂等（1 次 GET、0 次 query-events），`bohr` 非被邀请人只读 1 次；0→6 增量未实测。

## 0.3.4 — 2026-12-15

改了什么：
- 新手任务「收藏一篇论文」可按 HAR 抓包复刻：`favorite/paper/folders` 取默认收藏夹 → `favorite/paper/set` → 轮询任务状态。实测 `collect_paper` 从 `0` 变 `2`（Done）。
- 任务中心接入 `completeNoviceTasks`：会自动挑一篇未收藏论文完成收藏任务，其它任务执行对应业务接口并按平台真实状态汇报；删除浏览器版新手分支 `browser-tasks.mjs`。

怎么验证：
- 真实账号运行 `completeNoviceTasks`：12 项里 `collect_paper` 已完成（2），其余 11 项仍 0，逐项给出原因。
- `node --test "tests/*.test.mjs"`：145 项通过；`check` 10 项通过。

## 0.3.3 — 2026-12-15

登录链路对照实验与故障注入。实验明细见 `docs/reverse/bohr/login-experiments.md`。

改了什么：

| 改动 | 原因 | 影响 |
|---|---|---|
| `receive_photon` 返回 `code:0` 时用 `quota/info.total` 前后增量判定 | 真实账号重复领取返回 `{code:0}` 但光子 48927 → 48927 不变；旧代码误记 `claimed/10000` 并写日志「已领取 10000 光子」 | 增量 >0 才记 `claimed` 与真实 amount；增量为 0 记 `done`；读不到记 `failed`。后台/签到领取各多 1–2 次 `quota/info`，登录 RPC 仍立即返回 |
| `usage` 的额度错误改用 `http.failureOf` 分类 | 401 时旧代码抛 `BohrError` 不带 `signIn`，宿主只显示文本、不提示重新登录 | 401 → `signIn:"expired"`；402 → `kept`；429/5xx 保持原分类；200 但 `code!==0` 也按上游错误处理 |
| 额度接口返回非 JSON 直接报错 | 200 `text/html` 时旧代码静默返回空窗口 | 文案 `额度接口返回非 JSON`，不再给空卡片 |
| `receive_photon` 非 JSON 响应使用固定文案 | 旧代码把 HTML 片段写进日志与状态消息 | 文案 `上游返回非 JSON（HTTP <status>）` |
| 邀请链状态文件改为临时文件 + rename | 直接覆盖写，进程中断或并发可能留下半截 JSON | 原子写，失败清理临时文件并回退直接写；多进程仍为最后写入者覆盖 |
| 邀请链扫描改为并发上限 4 | 20 个账号串行 41 次请求，按真实 RTT 会多等 4–17 秒 | 20 账号 + 每请求 100ms 注入延迟：4340ms → 1237ms（3.51x）；候选与日志顺序不变 |

对照实验结论（真实 HTTP，只做幂等操作）：

| 实验 | 实际 | 结论 |
|---|---|---|
| 同一账号重复 `invite/bind` | 两次都 `{code:0,data:{bound:true,reason:"already_bound"}}` | 登录不失败，日志不记失败 |
| 已领取账号再 `receive_photon` | 返回 `{code:0}`，`quota/info.total` 48927 → 48927 | 平台不保证返回 100001；按增量判定后记 `done` |
| 老账号 `selectInviteRef` | 选中 `bohr#zfx8l8` 的 `GKy1WbqtPXuBxwt0e9ibkK`（0/200） | 跳过自己，按账号库顺序 |
| 第二账号 `selectInviteRef` | 选中 `bohr` 的 `邀请码（已省略）`（10/200） | 跳过自己，按账号库顺序 |
| 桌面登录 URL | `business=Bohrium`、`channel=scix-desktop`、`parent_origin=http://tauri.localhost`、`redirect=https://www.bohrium.com/`、`client_capabilities=edu_org_login,carsi_login` | 5 个桌面参数齐全；旧邀请落地页只有 `activityId=2&ref=…`，仍用于读 cookie |
| 无头打开桌面登录页 | 标题 `Bohrium`；控件 `Log in with Google`、`Email`、`Phone Num.`、`EDU`、`Enterprise`、`Account ID`、`Apple`；无验证码 | 页面可加载，未登录 |

未修复（文件不在本轮可改范围）：

- `src/models.mjs` 的 401 不带 `signIn`，模型目录失败只显示上游文本。
- `src/rewards.mjs`：未知任务 status 的文案不准确；`status:null` 被 `Number(null)===0` 当成待完成；`bindDefaultInvite` 对 200 非 JSON 返回 true。
- `index.mjs` 的 `auth.action`/`checkin` 不接收 `signal`，宿主超时后动作继续执行。
- 同昵称不同 uid 的两个账号 `accountId` 相同，卡片标题会重名（宿主按 uid 区分，不覆盖）。

怎么验证：

- `node --test "tests/*.test.mjs"`：149 项通过。
- `node scripts/check.mjs .`：10 项通过、0 项失败。
- 新增测试：code 0 有无光子增量两种判定、HTML 响应、activity 404/超时、邀请 ref 500/空/网络错误、进度 500、20 账号并发上限、状态文件损坏/不可写、账号库损坏、signal 返回后 abort、同账号与跨账号并发登录、同昵称不同 uid、Key 输入变体、brmToken 401、额度 401/HTML/code 非 0/部分失败、转发 HTML/429/SSE 断流/大响应/取消、导出无账号/写失败/成功、未知 task status、query-events 500/网络错误、同日重复任务中心、跨零点 eventKey、多账号并发任务中心。

## 0.3.2 — 2026-12-15

改了什么（删除清单，每条写丢什么）：

| 删除项 | 原因 | 丢掉的能力 |
|---|---|---|
| `ERROR_TEXT.signInMissing` | 与 `signInExpired` 同文 | 无：错误文案不变 |
| `claimDaily` | 只被 `completeDailyTasks` / `checkin` 调用，返回值总被忽略 | 无：领取后的列表重读本来就没用 |
| `openapi-tasks.failureDetail` | 与 `http.failureText` 重复 | 无：统一映射后错误文本一致 |
| `LOGIN_URL` | 与 `DESKTOP_LOGIN_URL` 并存，登录页有两个来源 | 无：邀请页仍在 `LOGIN_COOKIE_URLS` 里读 cookie，邀请绑定不变 |
| `clientRegisterReceived` / `isClientRegisterItem` / `integralPage` 常量 | 用户要求不查流水，只认 `client-activity` 标记与 `receive_photon` 返回码 | 丢：用流水判断「已领取」；改由 `100001` 判定 |
| `claimClientRegister`（登录内同步领取） | 改为登录后 30 秒后台检查；登录立即返回 | 丢：登录 RPC 内完成领取；后台失败只写状态，次日签到补领 |
| 重复的「浏览器登录走 oauth」测试 | 同一测试写了两份 | 无：保留的一份改查 `DESKTOP_LOGIN_URL` 与 cookie 列表 |
| 重复 URL 常量：OpenAPI 基址、AK list、chat 路径白名单、club origin/referer、client-activity、首页 URL | 与 config/manifest 各写一份 | 无：值不变，改域名只改一处 |

登录后领取新时序：
- `loginWithToken` 完成取 Key 与邀请绑定后立即返回凭据；后台 Promise 固定等 30 秒（注入 `wait` 供测试），只查一次 `client-activity`。
- 标记 `true` 且非旧活动才 POST `receive_photon`：`code 0` → `claimed`，`code 100001` → `done`（不再重试），其它 → `failed`；状态写 `clientRegister[uid] = {outcome, amount, at}`。
- `checkin` 补领：读 `client-activity` 命中条件时再领一次；状态已是 `claimed`/`done` 时跳过。登录当天没赶上标记的账号次日签到补。
- 实测（uid 4805386）：21:52:51 登录标记 `false`，21:53:2x 变 `true`，21:53:32 `receive_photon` 返回 `0`，+10000 光子；30 秒足够。

保留不删：
- `browser-tasks.completeNoviceTasks`：`任务中心` 仍用它尝试 7 项新手任务（实测 0/7，README 已写）。
- `openapi-tasks.mjs` 四个封装：有实测 200 证据，任务归属未验证；未接入动作，README 已写。
- `browser-runtime.mjs` 的零引用导出：该文件跨插件字节一致，删导出会破坏共享约定。
- `export-accounts.withExportAction`：零引用，但文件不在本轮可改范围。

性能（本地假 fetch，`process.cpuUsage`，3 次取样；只测本地 CPU，不含上游 RTT）：

| 指标 | 0.3.1 | 0.3.2 |
|---|---|---|
| `listModels` 上游请求 | 2 次/次 | 首调 2 次，10 分钟内 1 次/次 |
| `listModels` 本地 CPU | 0.078–0.094 ms/次 | 0.015–0.030 ms/次（缓存命中） |
| `completeDailyTasks`（全部已完成） | 4 次请求 + 5 秒等待 | 1 次请求，无等待 |
| `completeDailyTasks`（有未完成） | 6 次请求 | 5 次请求 |
| `checkin` 每日任务（有可领取） | 3 次请求 | 2 次请求（不再重读列表） |
| `checkin` 客户端注册补领 | 0 | 1 次 `client-activity`；状态已 `claimed`/`done` 时 0 |
| 登录领取 | 同步 2 次请求（activity + 可能 receive_photon），阻塞登录 | 后台 30 秒后 1 次 activity + 0/1 次 receive_photon，不阻塞登录 |
| chat 转发本地 CPU | 0.013–0.017 ms/次 | 0.013–0.018 ms/次（未改） |
| `usage` 本地 CPU（3 请求并行 + 邀请缓存） | 0.031–0.042 ms/次 | 0.031–0.042 ms/次（未改） |

不可压缩：上游 RTT、模型推理、有未完成任务时的 5 秒平台核验等待。倍率目录只缓存成功响应，非 200 与网络错误不写缓存。

怎么验证：
- `node --test "tests/*.test.mjs"`：83 项通过。
- `node scripts/check.mjs .`：10 项通过、0 项失败；`scripts/check.mjs` 现在扫描 `tests/`，测试引用的导出不再误报 DEAD EXPORT。
- 新增测试：倍率缓存命中与清理、失败不缓存、任务中心全部完成只读一次列表、签到只读一次列表、桌面登录页 URL 与 cookie 列表、30 秒后台领取 4 种状态、`receive_photon` 100001 记 done、签到补领与已领取跳过。

## 0.3.1 — 2026-12-15

改了什么：
- 每日任务改为纯 HTTP：`POST https://sb-cloud.dp.tech/api/v1/query-events`，头 `Authorization: Bearer brmToken`、`content-type: application/json`、`origin: https://www.bohrium.com`；body `{userId, orgId, queryId, queryTime, eventKey, task_key}`，`queryId` 用 UUID，`queryTime` 取 Unix 秒，`eventKey=<uid>:<orgId>:<queryId>`。
- uid / orgId 从 `GET https://token.bohrium.com/portal-api/overview` 的 `user_id`、`org_id` 读取。
- `completeDailyTasks` 对每个 `status===0` 的任务发事件，等 5 秒重读任务列表，按真实状态汇报；事件非 200 或 `ok!==true` 记失败原因。
- `bohrium_science_space_client` 事件接口返回 `400 invalid_query_event`，回退 SciX 客户端通道（`X-SciX-Runtime: client` + `queryTaskKey`）；其余四项直接由事件点亮。
- 删除每日任务的浏览器实现与测试（`completeWebChat`、`completeAcademicWriting`）；`src/browser-tasks.mjs` 只保留新手任务分支。
- 新手任务：实测 query-events 不认 novice 任务键（`task_key`、`eventKey`、`novice_` 前缀、双字段四种组合均 400 或状态不变），保留最小浏览器分支：首页提问、选 Pro 模型再问（同时算追问）、分享对话；记笔记与文献来源探测不到时记原因。
- 新增 `src/novice.mjs`（list/done）；`noviceSummary` 领取已完成奖励，`completeNoviceTasks` 逐项触发核验并按 `taskStatus` 汇报。
- 仅 API Key 登录：任务、邀请、桌面端光子、签到统一返回「仅 API Key 登录，无法领取任务；请改用浏览器登录或从本机导入」，不启动浏览器、不发请求。

怎么验证：
- `node --test "tests/*.test.mjs"`：60 项通过。
- `node scripts/check.mjs .`：10 项通过、0 项失败。
- query-events 实测（账号 `bohrb5d442`）：`bohrium_science_space_app` 0→1、`bohrium_literature_reading` 0→1，均 6 秒内；`bohrium_science_space_client` 事件返回 400，SciX 客户端通道发出后延迟变 1。
- 插件链路：`completeDailyTasks` 对该账号返回「今日任务此前已领取；Web 端对话 已完成；客户端 已完成；文献阅读 已完成；学术写作 已完成；App 端 已完成；平台确认完成 5/5」。
- 新手任务探测：`POST novice_task/done` 后 7 项仍为 0；query-events 四种 novice 写法全部 400。
- 新手任务真实运行（账号 `bohr`，2026-12-15）：91 秒，7 项前后全部为 0。`save_to_note` 记「页面没有记笔记入口」、`collect_paper` 记「文献详情没有收藏按钮」；普通提问、Pro 模型提问、分享、查看来源均执行但未被平台核验。结论：新手任务需要 AI 小导师 agent 与具体 UI 流程，当前最小浏览器分支未点亮任务。

## 0.3.0 — 2026-12-15

改了什么：
- 新增 `src/browser-tasks.mjs`：受控无头浏览器完成两条网页型每日任务。`--headless=new`、一次性 profile、导航前注入 `webdriver`/`window.chrome`、UA 去掉 `HeadlessChrome`、窗口在 `try/finally` 回收、总超时 90 秒、跟随宿主 `signal`。
  - `completeWebChat`：写 `brmToken` cookie（域 `.bohrium.com`）→ `https://www.bohrium.com/` → `execCommand('insertText')` 填入问题 → 点 `#chat-textarea-bottom .pointer` → URL 出现 `agent-widget` 判成功。
  - `completeAcademicWriting`：`https://www.bohrium.com/academic-writing` → textarea 原生 setter + `input` 事件 → 点 `button.brm-chat-composer__submit` → URL 出现 `/academic-writing/{uuid}` 判成功。
- `completeDailyTasks` 按 taskKey 分派：`bohrium_science_space_web` → `completeWebChat`，`bohrium_academic_writing` → `completeAcademicWriting`；客户端、文献阅读、App 端跳过并在消息里注明「需要客户端/IDE 人工完成」。
- 删除带 `queryTaskKey` 的桌面模型通道尝试（`scix/llm/chat/completions`）：实测不点亮任务。`SIGMA_PATHS.desktopChat` 一并删除。
- 执行后重新读任务列表，按真实状态汇报：`已完成` / `待平台确认（已提交）` / `未完成（原因）` / `未领取`。
- 页面找不到输入框或按钮时返回 `{ok:false, reason}`，不抛裸错；任务中心确认文案同步说明会用后台浏览器。

怎么验证：
- `node --test "tests/*.test.mjs"`：46 项通过（新增 10 项浏览器任务单测与 2 项分派/消息断言）。
- `node scripts/check.mjs .`：10 项通过、0 项失败。
- 配方来自用户账号 2026-12-15 实测：无头 CDP 真实点击后 `bohrium_science_space_web` 由 `0` 变 `1`（+500 光子），`bohrium_academic_writing` 由 `0` 变 `1`（+1000 光子）。本轮未再跑真实账号任务；单测用假浏览器注入，不启动浏览器。

## 0.2.9 — 2026-12-15

改了什么：
- 额度卡片里的邀请进度按账号缓存 60 秒，避免每次刷新卡片都多打一次 `invite/detail`。
- 视频端点补测：提交（无 `size`）→ `status:queued`，轮询到 `completed`（1080P/4s），`GET /videos/{id}/content` 返回 `video/mp4` 11,095,326 字节。

怎么验证：
- `node --test "tests/*.test.mjs"`：36 项通过。
- 视频任务 `video_e660822fcdc39a0da1d508eb849b43c9` 实测完成并能下载内容。

## 0.2.8 — 2026-12-15

改了什么：
- 插件选项只保留「邀请活动」；每日任务与新手任务奖励改为默认开启、挂在 `checkin` 钩子上自动执行，不再占开关。
- 媒体端点实测：`/images/generations`（Qwen-Image-3.0-Pro）返回 200 与图片 URL；`/audio/speech`（Qwen-Audio-3.1-TTS-Next）返回 200 `audio/mpeg`；`/videos` 提交成功（`status:"queued"`），`size` 必须省略或传像素值，传 `480P` 会 400 `video_size_unsupported`。

怎么验证：
- `node --test "tests/*.test.mjs"`：36 项通过。
- 媒体实测请求与响应记录在对话与本条 CHANGELOG。

## 0.2.7 — 2026-12-15

改了什么：
- 浏览器登录改为打开邀请落地页 `https://www.bohrium.com/bohrscience/invite?activityId=2&ref=<inviteCode>`：页面自带登录弹窗，注册/登录时由站点绑定邀请码。
- 浏览器登录从 `api/keyless`（阻塞整个登录 RPC）改成 `oauth` 形态：`authorize` 立即返回 `{url, opened:true, method:"auto", callback}`，由 `callback` 等待 cookie；宿主不再因为长时间持有 RPC 而报 `context deadline exceeded`。
- 浏览器窗口在回调结束、取消、宿主中断三条路径都会关闭；`close()` 触发 `AbortController`。

怎么验证：
- `node --test "tests/*.test.mjs"`：34 项通过。
- `LOGIN_URL` 实测输出带 `activityId=2&ref=邀请码（已省略）`；登录方法类型断言为 `oauth`。

## 0.2.6 — 2026-12-15

改了什么：
- 插件选项：`magpie.providers.bohr.options` 三开关——`invite`（登录自动绑定内置邀请码）、`daily_tasks`（每日自动领取）、`novice_rewards`（自动领取新手奖励），默认全开；键名必须匹配宿主的 `[a-z0-9_-]{1,40}`，大写键会被宿主丢掉。
- 邀请码字段改为 `inviteCode`；登录绑定受 `invite` 开关控制。
- `checkin` 受 `daily_tasks` 控制；新手奖励领取受 `novice_rewards` 控制。

怎么验证：
- `node --test "tests/*.test.mjs"`：34 项通过（新增选项开关测试）。
- `check`：10 项通过。
- 宿主 `bohr` 卡片仍显示 4 个动作，供应商编辑器显示 3 个开关。

## 0.2.5 — 2026-12-15

改了什么：
- 修复浏览器登录打开页面后立刻报「登录窗口已关闭」：`Network.getCookies` 是 page 目标命令，在浏览器目标上不存在；改为连页面会话读取 cookie。
- 读 cookie 失败不再计入关窗判定，只有调试端口连续 3 次不可达、或页面数连续 3 次为 0 才判关窗。

怎么验证：
- `node --test "tests/*.test.mjs"`：33 项通过（新增「读 cookie 抛错不算关窗」）。
- 真机实测：打开登录页后持续等待到超时（408），不再误报；CDP 写入 `brmToken=probe.token.value` 后轮询读出同值。

## 0.2.4 — 2026-12-15

改了什么：
- 内置默认邀请码 `defaultInviteRef`：用 brmToken 登录（浏览器登录 / 从本机导入 / 导入文件）后自动调 `activity/invite/bind`，失败不影响登录；只用 `cpa_` Key 登录的账号没有 brmToken，跳过绑定。
- 新手任务：读取 `novice_task/list?scene=novice_task_membership` 的 6~7 项任务与 3 档会员奖励，自动领取 `taskStatus=2`（已完成未领奖）的奖励。
- 卡片动作合并为 4 个：导出账号、邀请有礼、任务中心（每日任务 + 新手任务）、领取桌面端光子。

怎么验证：
- `node --test "tests/*.test.mjs"`：32 项通过。
- 实测：`新手任务 0/7 已完成；会员进度 0/3；奖励 200 光子 / 7天 Plus 体验会员 / 7天 Plus 体验会员`；自绑定返回 `code:0`。

## 0.2.3 — 2026-12-15

改了什么：
- 额度窗口按官方「订阅和用量」排版：`本月套餐额度`（`quotaTotal` / `quotaAvailable` 出进度条与 `marker`）+ `额外光子`（`extraTotal` 余额）。
- 没有套餐额度（`quotaTotal` 为 0）时回退为 `光子` 余额窗口。
- 移除 `每日任务` 窗口，只保留 `邀请 0 / 200`。

怎么验证：
- `node --test "tests/*.test.mjs"`：30 项通过。
- 实测本账号：`本月套餐额度 amount 175 / limit 4000 / used 4.38`、`额外光子 10000`、`邀请 0 / 200`。

## 0.2.2 — 2026-12-15

改了什么：
- 额度卡片新增两个附加窗口：`邀请 0 / 200`、`每日任务 0 / 5 已完成`（`aside: true`，不参与停用判断）。
- 「每日任务」动作改为：领取 + 逐项执行任务动作（`scix/llm/chat/completions` 带 `queryTaskKey`）+ 按平台实际状态汇报。
- 找到桌面端自己的模型通道 `POST /bohrapi/v1/sigma-search/api/v1/scix/llm/chat/completions`（brmToken + 计划额度，模型 id 用桌面短 id 如 `dsflash-high`）。

怎么验证：
- `node --test "tests/*.test.mjs"`：29 项通过。
- 真实执行：5 个任务动作全部执行成功，平台返回 `0/5 已完成`；`agent-usage` 里 `biomaster`、`6zXW4duSB0Lh` 已变 `used:true`。

## 0.2.1 — 2026-12-15

改了什么：
- 模型倍率：并发读桌面端目录 `sigma-search/api/v1/scix/llm/models?tag=shrimp-brain-v2` 的 `presentation.usageMultiplier`，按 id/名称精确匹配写 `rate`；`DeepSeek V4 Pro → deepseek-v4-pro-0813` 走显式别名。
- 隐藏模型（`presentation.visible:false`）与前缀相似模型不给倍率。

怎么验证：
- `node --test "tests/*.test.mjs"`：27 项通过。
- 真实目录：45 个模型里 7 个带倍率（0.11 / 0.5 / 0.27 / 1.26 / 2 / 2.48）；`glm-5.3` 不再误继承 `glm-5.3-flash` 的 0.27。

## 0.2.0 — 2026-12-15

改了什么：
- 每日任务：`club.bohrium.com/api/plaza/tasks` 列表与 `POST /api/plaza/tasks/claim` 一键领取；新增 `checkin` 钩子。
- 邀请有礼：读邀请码、已邀请人数、里程碑与累计奖励，给出带 `ref` 的活动链接。
- 卡片动作改为：导出账号、邀请有礼、每日任务、领取桌面端光子。

怎么验证：
- `node --test "tests/*.test.mjs"`：26 项通过。
- 真实链路：邀请返回 `邀请码（已省略），已邀请 0/200 人，里程碑 1 人 5000、6 人 5000`；`checkin` 返回 `done`（今日任务已由本次实测领取）。
- 宿主卡片显示 4 个动作。

## 0.1.0 — 2026-12-15

首版。

改了什么：
- 渠道 `bohr`（玻尔·科学空间），网关 `https://open.bohrium.com/openapi/model-gateway/v1`。
- 三种登录：浏览器登录、从本机导入（桌面端 `.cookies`）、`cpa_` Key。
- 自动复用或创建按量 Key（`/portal-api/api-keys`）。
- 聊天与媒体端点转发、光子余额窗口、套餐等级。
- 卡片动作：导出账号、打开模型网关、邀请有礼、领取桌面端光子。

怎么验证：
- `node --test "tests/*.test.mjs"`：23 项通过（含 4 条属性测试，各 500 例）。
- `node scripts/check.mjs .`：10 项通过、0 项失败。
- 宿主实测（magpie 0.1.6537）：`provider test bohr deepseek-v4.1-flash` ✓ 651 ms；`quota` 显示 `Plus · until Jan 15 · 光子 13894` 与 4 个动作；`plugin list` 显示 45 models。
- 插件链路实测：流式 12 帧、`finish_reason` 与 usage 末帧；工具调用返回 `finish_reason:"tool_calls"`。
- 原始请求与响应见 `docs/reverse/bohr/captures/`。
