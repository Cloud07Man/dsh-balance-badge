# 实时余额标识

一个 DeepSeek Harness 插件，把当前所选模型提供商的余额直接放在左侧边栏底部——无需打开面板，常驻可见，并自动保持更新。

## 显示内容

- 宽侧边栏：`● 账户余额 ¥7.90`——左侧是钱包图标与标签，右侧是余额与小绿点。选择其他提供商后，标签会显示该提供商在 设置 → 模型 中的名称（如 `DeepSeek API`、`gpt-6.3-Astra`）。
- 56 px 窄栏：仅显示金额（`¥7.9`）。
- 状态：未登录时显示`未登录`，账户服务缺失时显示`不可用`，API 提供商未配置密钥时显示`未配置密钥`，未找到余额接口时显示`暂不支持`；最近一次刷新失败时状态点变红（保留上一次已知金额）。退出登录后若当前查看的是 DeepSeek 账号，会清空余额并显示`未登录`，不会回退显示其他提供商的余额；重新登录后自动恢复。
- 悬停可查看完整信息：当前查看的提供商、余额、赠送余额、账号名、最近更新时间及刷新错误。
- **左键单击**：强制刷新当前提供商的实时余额。
- **右键单击**：弹出提供商菜单（角标聚焦时也可用 `ContextMenu` / `Shift+F10`）。选项与 设置 → 模型 中已配置的提供商一致（如 `DeepSeek 账号`、`DeepSeek API`、`gpt-6.3-Astra`），当前项前带 `✓`。选择会保存在浏览器中，重启后保持。
- **上下拖动**：侧边栏底部有多个插件入口时会纵向排列，按住任意入口上下拖动即可调整顺序；顺序会保存在本地，重启后保持。
- 点击会有反馈：加载中状态点变为旋转图标，标签显示`刷新中`；完成后标签闪现`已更新`，带有绿色对勾、边框和淡淡的背景底色。读取失败时标识会抖动，并以红色显示`刷新失败`，持续数秒。点击操作在 4 秒轮询机制下串行执行，因此加载动画始终对应真实读取请求，而非读取缓存。

## 余额来源

- **DeepSeek 账号**（`deepseek-account`）：已登录的 DeepSeek 账号服务。
- **DeepSeek API**（`deepseek-official`）：使用提供商密钥（默认 `DEEPSEEK_API_KEY`）请求 `GET https://api.deepseek.com/user/balance`。
- **自定义提供商**（如 `gpt-6.3-Astra` 的 pi-ai 路由）：使用提供商密钥请求其 `baseURL` 下的 `GET /v1/usage`（兼容 Moonveil 的 `remaining` / `balance` / `unit`）；若不可用则回退尝试 DeepSeek 兼容的 `GET /user/balance`。

## 余额不足提醒

共三层提醒，全部由同一个阈值控制：

1. **侧边栏标识**变为琥珀色，显示`余额不足`以及余额数值。
2. **输入框上方横幅**弹出，展示当前余额、阈值、`去充值`链接和关闭按钮。钱包余额恢复后，如果再次跌破阈值，横幅会再次出现。
3. **设置 → 通用 → 余额不足提醒**用于设置阈值（默认`¥5.00`，保存在当前浏览器；设为`0`则关闭提醒）。

对比判断使用主钱包币种（此处为人民币）。未登录状态、账户服务不可用时，不会触发提醒。

## 数据如何保持更新

- 主机端按提供商分别缓存快照。
- 浏览器每4秒轮询主机本地快照接口（当前所选提供商）；在10秒有效期窗口内，直接读取缓存。
- 读取到过期缓存会立即返回结果，并在后台自动刷新，轮询不会阻塞等待网络请求。
- 会话结束（`turn/end`）会触发一次防抖刷新，回复生成后的数秒内余额数值即可跟随模型消耗更新——前提是该标识近期被查看过；刷新针对当前所选提供商。
- 点击刷新或切换提供商路径（`refresh=1`）会等待真实读取结果。

## 接口

```
GET /api/balance-badge/providers?locale=zh-CN
GET /api/balance-badge/snapshot?locale=zh-CN&provider=<id>[&refresh=1]
```

`providers` 返回 `{ ok, providers: [{ id, name, kind }] }`，即按 设置 → 模型 页顺序排列的已配置提供商。`snapshot` 返回 `{ ok, available, signedIn, status, providerId, providerName, providerKind, profile, wallets, bonusWallets, totals, bonusTotals, links, updatedAt, stale }`。仅需要 `webServer`；账户服务、LLM 目录、设置与凭据服务均为可选，缺失时会优雅降级。

## 安装

通过 GitHub 安装：

```
dsh plugin add github:Cloud07Man/dsh-balance-badge
```

仅针对桌面配置文件安装：

```
dsh plugin --profile desktop add github:Cloud07Man/dsh-balance-badge
```

或者使用本地源码安装：

```
plugin_manager install_bundle <该目录的绝对路径>
```

## 许可证

MIT

## 备注

- 该标识放置在自带侧边栏的底部操作位，无需跳转，在所有侧边栏视图中都可见。
- 桌面端侧边栏收起时，外壳会隐藏整个侧边栏底部；展开侧边栏才能看到余额。
- 余额数据按主机进程缓存；浏览器本地存储仅保存当前所选提供商 ID 与提醒阈值。