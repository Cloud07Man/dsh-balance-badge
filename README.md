# 实时余额标识（balance-badge）

一个 DeepSeek Harness 插件：把当前所选模型提供商的余额直接显示在左侧边栏底部，无需打开面板即可常驻查看，并自动保持更新。

支持在侧边栏直接切换 DeepSeek 账号、DeepSeek API 以及已配置的自定义提供商，同时提供余额不足提醒。

## 功能特性

### 侧边栏余额角标

- **宽侧边栏**：显示钱包图标、`账户余额`（或当前提供商名称）、余额数字和状态点。
  - 选择 DeepSeek API 时显示 `DeepSeek API`。
  - 选择自定义模型提供商时显示其在 **设置 → 模型** 中的名称，例如 `gpt-6.3-Astra`。
- **窄侧边栏（56 px）**：仅显示金额，保持紧凑。
- **悬停提示**：可查看当前提供商、余额、赠送余额、账号名、最近更新时间、刷新错误及操作提示。

### 多提供商切换

- **右键单击**余额角标弹出提供商菜单，选项与 **设置 → 模型** 中已配置的提供商一致。
- 当前选中的提供商前会显示 `✓`。
- 支持键盘操作：角标聚焦后可使用 `ContextMenu` 或 `Shift+F10` 打开菜单。
- 切换结果保存在浏览器本地，重启后保持。

### 余额不足提醒

由同一个阈值控制三层提醒：

1. **侧边栏角标**变为琥珀色，并显示`余额不足`。
2. **输入框上方横幅**显示当前余额、阈值、`去充值`链接和关闭按钮；横幅与下方输入框同宽，并随窗口和侧边栏宽度自适应。
3. **设置 → 通用 → 余额不足提醒**中可调整阈值，默认 `¥5.00`；设为 `0` 可关闭提醒。

余额恢复到阈值以上后，提醒自动解除；若再次跌破阈值，横幅会重新出现。

### 状态与反馈

- **未登录**：当前查看 DeepSeek 账号时显示`未登录`并清空余额，不会错误回退到其他提供商；重新登录后自动恢复。
- **账户服务不可用**：显示`不可用`。
- **API 未配置密钥**：显示`未配置密钥`。
- **未找到余额接口**：显示`暂不支持`。
- **刷新失败**：状态点变红并保留上一次已知金额。
- **左键单击刷新的视觉反馈**：
  - 加载中：状态点变为旋转图标，标签显示`刷新中`。
  - 成功：标签短暂显示`已更新`，并带绿色对勾、边框和淡色背景。
  - 失败：角标抖动并显示红色`刷新失败`，持续数秒。
  - 加载动画始终对应真实读取请求，而非缓存读取。

### 侧边栏多插件支持

- 当侧边栏底部同时存在多个插件入口（例如插件市场和余额角标）时，各入口自动**纵向排列**，不再挤在同一行。
- 按住任意底部入口**上下拖动**即可调整顺序，拖动过程实时预览。
- 松手后自动保存顺序到本地，重启或重新加载后保持。
- 兼容侧边栏展开与折叠状态。

## 安装

通过 GitHub 安装：

```bash
dsh plugin add github:Cloud07Man/dsh-balance-badge
```

仅安装到桌面 profile：

```bash
dsh plugin --profile desktop add github:Cloud07Man/dsh-balance-badge
```

本地源码安装：

```text
plugin_manager install_bundle <插件目录的绝对路径>
```

## 使用说明

| 操作 | 效果 |
| --- | --- |
| 左键单击余额角标 | 强制刷新当前提供商的实时余额 |
| 右键单击余额角标 | 打开提供商切换菜单 |
| 聚焦后按 `ContextMenu` / `Shift+F10` | 用键盘打开提供商切换菜单 |
| 按住底部入口上下拖动 | 调整侧边栏底部插件入口顺序 |
| 设置 → 通用 → 余额不足提醒 | 修改提醒阈值或关闭提醒 |
| 悬停余额角标 | 查看详细余额信息和操作提示 |

## 余额来源

- **DeepSeek 账号**（`deepseek-account`）：读取已登录的 DeepSeek 账号服务余额。
- **DeepSeek API**（`deepseek-official`）：使用提供商密钥（默认 `DEEPSEEK_API_KEY`）请求：
  - `GET https://api.deepseek.com/user/balance`
- **自定义提供商**（例如 pi-ai 路由中的 `gpt-6.3-Astra`）：使用对应提供商密钥请求：
  - `GET <baseURL>/v1/usage`（兼容 Moonveil 返回的 `remaining`、`balance`、`unit` 字段）
  - 若不可用，则回退尝试 DeepSeek 兼容的 `GET <baseURL>/user/balance`

自定义提供商的名称、顺序以及密钥来源均跟随 DeepSeek Harness 的模型配置。

## 数据刷新与缓存

- 主机端按提供商分别缓存余额快照。
- 浏览器每 4 秒轮询主机本地快照接口（当前所选提供商）。
- 快照在 10 秒有效期内直接使用缓存；缓存过期时先返回旧数据，再在后台异步刷新，不阻塞轮询。
- 会话结束（`turn/end`）会触发一次防抖刷新，使余额尽快跟随模型消耗更新。
- 左键刷新或切换提供商路径（`refresh=1`）会等待真实读取结果。

## 持久化存储

浏览器本地存储仅保存以下偏好；余额数据由主机进程按提供商缓存：

- `dsh.balance-badge.provider`：当前选中的提供商 ID。
- `dsh.balance-badge.provider.explicit`：是否由用户显式选择过提供商。
- `dsh.balance-badge.threshold`：余额不足提醒阈值。
- `dsh.balance-badge.footer.order`：侧边栏底部插件入口的自定义顺序。

## 接口

```http
GET /api/balance-badge/providers?locale=zh-CN
GET /api/balance-badge/snapshot?locale=zh-CN&provider=<id>[&refresh=1]
```

### `providers`

返回 `{ ok, accountAvailable, providers: [{ id, name, kind }] }`。

`providers` 按 **设置 → 模型** 页面中的顺序排列已配置的提供商；DeepSeek 账号未登录且模型目录为空时，账号提供商会从列表中隐藏，但仍保留账号可用性信息。

### `snapshot`

返回：

```json
{
  "ok": true,
  "available": true,
  "signedIn": true,
  "status": "ok",
  "providerId": "deepseek-account",
  "providerName": "DeepSeek 账号",
  "providerKind": "account",
  "profile": {},
  "wallets": [],
  "bonusWallets": [],
  "totals": {},
  "bonusTotals": {},
  "links": [],
  "updatedAt": 0,
  "stale": false
}
```

插件只需要 `webServer` 能力；账户服务、LLM 目录、设置与凭据服务均为可选，缺失时会自动降级。

## 兼容性

- 支持侧边栏展开视图和折叠窄栏视图。
- 与 DeepSeek Harness 自带的侧边栏底部操作位兼容，也会与其他使用同一位置的插件纵向共存。
- 无破坏性配置；升级不会修改既有提供商选择和提醒阈值。

## 许可证

MIT
