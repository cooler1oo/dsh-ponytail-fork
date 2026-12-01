# 交付说明 — @kb1slnlabs/dsh-ponytail 5.3.3-dsh.13

本包是 `5.3.3-dsh.6` 的 fork，补齐上游 Ponytail 的 DSH 适配缺口，规则文本零改写。

## 安装到桌面端

`desktop` profile 由 Electron 应用独占管理，`dsh plugin --profile desktop add` 会被 CLI 拒绝。本机已按手工路径装好：

1. `~/.dsh/profiles/desktop/package.json` 的 `dependencies` 指向本目录 tgz，`dsh.profile.bundles` 追加 `@kb1slnlabs/dsh-ponytail`；
2. `node_modules/@kb1slnlabs/dsh-ponytail` 直接替换为 tgz 解包内容（旧内容留在 `.dsh-ponytail-v8-backup`）；
3. `pnpm-lock.yaml` 的 specifier / tarball / integrity 已同步为新包。

重启 DeepSeek Harness 后，`/ponytail status` 可验证设置卡与状态条。回滚用 `package.json.bak-ponytail-20261201`。

## 第五轮反馈（dsh.13）——标题真正落地

`ctx.sessions` 的内存快照只装了已激活的会话，冷会话没有 title，这就是上一版仍显示占位名的原因。真实标题存在 **persisted projection 缓存**：`<DSH_HOME>/storages/session_projcache/sessions/<sessionId>.json` → `record.record.rows.title.val`（样本：`session-33c36874…` = 「插件更新问题排查与修复」，`session-c22d53fd…` = 「[草稿][新增需求]」）。

- 新增 `session-title-cache.js`（无依赖、可单测）：`projectionTitleOf(record)` 只认字符串 `val`，缺行/畸形/空白一律返回空串。
- `/api/ponytail/titles` 改为按客户端传来的 `sessionIds` 读缓存文件（id 仅允许 `[A-Za-z0-9_-]`，最多 500 个），读不到才用内存快照兜底。
- 客户端解析 projection 响应时同时取 `values.title`；缓存里缺标题的行会额外冷读一次补齐（有缓存标题则照旧跳过）。

**包结构坑**：新模块必须进 `package.json` 的 `files`，否则 probe 安装后 `import` 直接失败（本轮冒烟从 7/7 掉到 2/7 就是这个原因，补上后恢复）。
## 第四轮反馈（dsh.13）

**看板铺满容器。** 去掉 `.ponytail-panel` 的 `max-width:980px`，表格 `table-layout:auto`、数字列 `nowrap` + 等宽数字、标题列 `min-width:180px`、项目列 `break-all`，窄窗不再把数字折成两行、标题竖排，右侧也不会空一大片。

**会话名接回真标题。** `remote.session.list` 只返回元数据（无 title），名字实际在 host 的 `ctx.sessions.list.getSnapshot().byId[*].title` 里。新增 `/api/ponytail/titles` RPC：注入 `sessions` 服务，读快照汇总 `id → title`；客户端 `Dashboard` 通过 `connection.rpc.call` 取回后 `applyTitles` 只填空位，不覆盖不删字段。标题读取失败只回落占位名，不影响用量读取。
## 第三轮反馈（dsh.13）

**会话行恢复快捷跳转。** 标题列改成可点击的文字按钮（`.ponytail-link`，悬停变蓝加下划线），点标题即打开该会话；原来那个要靠横向滚动才看得到的「打开」操作列已去掉，同时把会话表的列压缩为 标题/会话 ID/更新时间/项目/输入/输出/回合数/用量状态，`min-width` 从 760 降到 560，窄侧栏下不再需要横向拖。

**底部可滚。** 面板根节点加 `height:100%;max-height:100vh;overflow-y:auto;padding-bottom:32px`，侧栏高度受限时由面板自身滚动，最后那段说明不会再被裁掉、也不会出现“看着有内容却拖不动”。

**说明只留有用信息。** 去掉“（已排除豆包客户端与测试探针）”这类过程说明，覆盖行改为「共 N 个会话」。
## 第二轮反馈（dsh.13）

**用量面板只统计 DSH 会话。** `loadHistory` 在映射完元数据后先做隔离，再进目录与冷读：`%USERPROFILE%\Doubao\chats\…`（豆包客户端与 DSH 共用同一 session store，这是它在列表里出现的原因）与 `%USERPROFILE%\.dsh\profiles\probe…`（测试探针）两个前缀的行直接丢弃，既不进「共 N 个会话」，也不会发 `session.projections` 冷读。面板文案同步标注“已排除豆包客户端与测试探针”。

**状态条改为居中胶囊。** `.ponytail-band-wrap` 改为 `width:fit-content;margin:0 auto`，条体 `border-radius:999px` + 3px/10px 内边距，条与内容贴合，不再拉满一行留大白。

**隐藏后可一键收放。** `showBand=false` 时不再返回 null，而是渲染居中的小胶囊按钮「Ponytail」，点一下即恢复整条状态条；设置页开关仍保留。

## 界面全量汉化 + 状态条紧凑化（dsh.13）

- **状态条**：保留，改为紧凑版——12px 字号、4px/8px 内边距、小号下拉与按钮；只显示 `Ponytail`、档位下拉、`Token`、`活跃`，右侧「详情 / 隐藏」两个小按钮；展开区补 输入/输出/缓存读/缓存写/回合数/最近测试/来源/profile 默认 + 复制摘要、审查、审计。
- **文案**：`client.js` 的 `COPY` 表整体改为中文并 `locale.register('ponytail', { zh: COPY })`；设置页、看板、命令菜单、状态条、错误提示全部中文；`index.js` 的 Config 描述、`COMMAND_HELP`、命令/技能/状态/错误与参数解析报错全部中文。
- **不改的部分**：注入模型的 `PONYTAIL MODE CHANGED` 信号保持英文（功能协议，不是 UI）；`SKILL.md` 与上游逐字节一致（parity 测试守着）；命令名 `/ponytail*` 与档位标识 `lite/full/ultra/off` 保持英文标识。

## 本次改了什么

| 文件 | 作用 |
| --- | --- |
| `scope-registry.js` | `scopeOf(agent.ctx)` 绑定 scope→sessionId 与 agentType；记录 `header.parentSession`，提供 `sessionLineageOf` |
| `mode-inherit.js` | 先走 `scopeChainOf`，再走会话谱系取最近覆盖，实现子代理继承父档位；`PONYTAIL_SUBAGENT_MATCHER` 复刻上游过滤 |
| `section-text.js` | 段文本改为委托 `resolveMode`，`off` 返回空串 |
| `session-persist.js` | `$DSH_HOME/ponytail/session-modes.json` 原子写入，重启后回放 |
| `index.js` | 接入以上模块；`agent/created` 绑定注册表；`/ponytail`、口头关闭改为写持久层；新增 `PONYTAIL_TEST_LOG` 诊断钩子 |

修掉的两个既有缺陷：

1. 段文本原来用 `sessionKey(context.scope)` 取值，scope 上取不到 id 恒为 `null`，导致 `/ponytail lite` 档位从不影响提示词。
2. rc.5 上委派子代理的 scope **没有**父链（实测 `scopeChainOf` 只返回 1 个键），只走 scope 链永远取不到父 session 的档位，子代理会静默回落到 profile 默认。现改为 scope 链之后追加 `header.parentSession` 谱系（带环检测与长度上限），由真实多代理回合发现并修复。

## 验证结果

三层全绿，全部在本机真实执行：

- 单元测试：`npm test` → **41/41 通过**（含 5 个 SKILL.md 与上游字节一致、`ponytail-help` 差异受约束、谱系继承与环保护）。
- rc.5 集成冒烟：`node test/integration/rc5-smoke.mjs` → **7/7 通过**（段存在、规则 2859 字符、6 技能、6 命令、off 档为 0、临时 profile 自清理）。
- 真实宿主模拟：`node test/sim/scenarios.mjs` → **13/13 通过**。用本地 Anthropic 兼容 mock provider 顶替 DeepSeek，跑的是真实宿主循环（agent → `subagent` 工具 → 派生子代理 → follow-up），断言直接读 mock 记录到的请求体：
  - S1 默认档：父提示词带规则（5977 字符），派生子代理请求同样带规则。
  - S2 `PONYTAIL_DEFAULT_MODE=off`：父与子提示词都不含规则（3116 字符）。
  - S3 口头 `stop ponytail`：档位落盘为 `off`，派生子代理继承 `off`；触发回合自身仍带规则（assembly 先于 pre-step，属已记录行为）。
- 打包产物复跑：`SIM_PACKAGE=<tgz> node test/sim/scenarios.mjs` → **13/13 通过**，即 tgz 装进干净 profile 后行为与工作树一致（排除 `files` 白名单漏文件）。
- 打包：`npm pack` 产出 `kb1slnlabs-dsh-ponytail-5.3.3-dsh.13.tgz`（192,130 字节），4 个新模块均在包内。

## 未验证项

- 桌面端 UI（设置卡、状态条、仪表盘）未在本机实测，需你按上面命令安装后确认（工单 T8-3 仍为 `PENDING-USER`）。
- 模拟测试用的是 mock provider，验证的是“宿主组装出的提示词与档位传播”，不等于对 DeepSeek 真实模型的输出质量评估。








