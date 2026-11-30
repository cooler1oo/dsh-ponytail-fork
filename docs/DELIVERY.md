# 交付说明 — @kb1slnlabs/dsh-ponytail 5.3.3-dsh.8

本包是 `5.3.3-dsh.6` 的 fork，补齐上游 Ponytail 的 DSH 适配缺口，规则文本零改写。

## 安装到桌面端

```powershell
dsh plugin --profile desktop add "C:\Users\39681\Doubao\chats\2026-11-30\new-chat-3\ponytail-dsh\kb1slnlabs-dsh-ponytail-5.3.3-dsh.8.tgz"
```

安装后重启 DeepSeek Harness，`/ponytail status` 可验证设置卡与状态条。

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

- 单元测试：`npm test` → **36/36 通过**（含 5 个 SKILL.md 与上游字节一致、`ponytail-help` 差异受约束、谱系继承与环保护）。
- rc.5 集成冒烟：`node test/integration/rc5-smoke.mjs` → **7/7 通过**（段存在、规则 2859 字符、6 技能、6 命令、off 档为 0、临时 profile 自清理）。
- 真实宿主模拟：`node test/sim/scenarios.mjs` → **13/13 通过**。用本地 Anthropic 兼容 mock provider 顶替 DeepSeek，跑的是真实宿主循环（agent → `subagent` 工具 → 派生子代理 → follow-up），断言直接读 mock 记录到的请求体：
  - S1 默认档：父提示词带规则（5977 字符），派生子代理请求同样带规则。
  - S2 `PONYTAIL_DEFAULT_MODE=off`：父与子提示词都不含规则（3116 字符）。
  - S3 口头 `stop ponytail`：档位落盘为 `off`，派生子代理继承 `off`；触发回合自身仍带规则（assembly 先于 pre-step，属已记录行为）。
- 打包产物复跑：`SIM_PACKAGE=<tgz> node test/sim/scenarios.mjs` → **13/13 通过**，即 tgz 装进干净 profile 后行为与工作树一致（排除 `files` 白名单漏文件）。
- 打包：`npm pack` 产出 `kb1slnlabs-dsh-ponytail-5.3.3-dsh.8.tgz`（185,564 字节），4 个新模块均在包内。

## 未验证项

- 桌面端 UI（设置卡、状态条、仪表盘）未在本机实测，需你按上面命令安装后确认（工单 T8-3 仍为 `PENDING-USER`）。
- 模拟测试用的是 mock provider，验证的是“宿主组装出的提示词与档位传播”，不等于对 DeepSeek 真实模型的输出质量评估。
