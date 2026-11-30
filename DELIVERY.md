# 交付说明 — @kb1slnlabs/dsh-ponytail 5.3.3-dsh.7

本包是 `5.3.3-dsh.6` 的 fork，补齐上游 Ponytail 的三处 DSH 适配缺口，规则文本零改写。

## 安装到桌面端

```powershell
dsh plugin --profile desktop add "C:\Users\39681\Doubao\chats\2026-11-30\new-chat-3\ponytail-dsh\kb1slnlabs-dsh-ponytail-5.3.3-dsh.7.tgz"
```

安装后重启 DeepSeek Harness，`/ponytail status` 可验证设置卡与状态条。

## 本次改了什么

| 文件 | 作用 |
| --- | --- |
| `scope-registry.js` | `scopeOf(agent.ctx)` 绑定 scope→sessionId 与 agentType |
| `mode-inherit.js` | 沿 `scopeChainOf` 取最近覆盖，实现子代理继承父档位；`PONYTAIL_SUBAGENT_MATCHER` 复刻上游过滤 |
| `section-text.js` | 段文本改为委托 `resolveMode`，`off` 返回空串 |
| `session-persist.js` | `$DSH_HOME/ponytail/session-modes.json` 原子写入，重启后回放 |
| `index.js` | 接入以上模块；`agent/created` 绑定注册表；`/ponytail`、口头关闭改为写持久层；新增 `PONYTAIL_TEST_LOG` 诊断钩子 |

修掉的既有缺陷：段文本原来用 `sessionKey(context.scope)` 取值，scope 上取不到 id 恒为 `null`，导致 `/ponytail lite` 档位从不影响提示词；现改为 registry 解析后正常生效。

## 验证结果

- 单元测试：`npm test` → **31/31 通过**（含 5 个 SKILL.md 与上游字节一致、`ponytail-help` 差异受约束）。
- rc.5 集成冒烟：`node test/integration/rc5-smoke.mjs` → **7/7 通过**（DSH 0.2.2-rc.5 headless：段存在、规则 2859 字符、6 技能、6 命令、off 档为 0、临时 profile 自清理）。
- 打包：`npm pack` 26 个文件，4 个新模块均在包内。

## 未验证项

- 桌面端 UI（设置卡、状态条、仪表盘）未在本机实测，需你按上面命令安装后确认。
- 子代理继承用单元测试与宿主 `scopeChainOf` 契约验证，未跑真实多代理回合。
