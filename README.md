**English** · [简体中文](README.zh-CN.md)

# 💰 Live Balance Badge (balance-badge)

A DeepSeek Harness plugin that shows the balance of the currently selected model provider right in the sidebar footer, so it stays visible without opening a panel and updates automatically.

Switch between DeepSeek Account, DeepSeek API, and configured custom providers directly from the sidebar, with low-balance alerts included.

## ✨ Highlights

|                            |                                                                                                  |
| :------------------------- | :----------------------------------------------------------------------------------------------- |
| 💰 **Live balance**        | Keeps the balance of the selected model provider visible in the sidebar footer, with no panel to open. |
| 🔄 **Multi-provider switch** | Right-click the badge to switch between DeepSeek Account, DeepSeek API, and custom providers, or open the corresponding API page. |
| 🔔 **Low-balance alert**   | Three-layer warning: sidebar color change, a banner above the composer, and a configurable threshold. |
| ↕️ **Free plugin ordering** | Stacks vertically with other footer entries such as the plugin marketplace; drag up or down to reorder and the order is remembered. |
| 🖥️ **Wide and narrow sidebar** | Shows full details when expanded; shows only the amount in the 56 px collapsed rail. |
| ⚡ **Instant refresh feedback** | Left-click to force refresh, with loading, success, and failure animations and status colors. |

## 🖼️ Preview

|           Sidebar badge stacked with other plugins           |             Right-click provider menu             |
| :----------------------------------------------------------: | :-----------------------------------------------: |
| ![Sidebar badge and plugin entries stacked vertically](assets/preview-sidebar.png) | ![Right-click provider menu](assets/preview-provider-menu.png) |

## 🧩 Features

### 💰 Sidebar balance badge

- **Wide sidebar**: shows a wallet icon, `Balance` (or the current provider name), the balance amount, and a status dot.
  - Shows `DeepSeek API` when DeepSeek API is selected.
  - Shows the custom provider's name from **Settings → Models**, for example `gpt-6.3-Astra`.
- **Narrow sidebar (56 px)**: shows only the amount to stay compact.
- **Hover tooltip**: shows the current provider, balance, bonus balance, account name, last update time, refresh error, and action hints.

### 🔄 Multi-provider switching

- **Right-click** the balance badge to open the provider menu. Options match the providers configured in **Settings → Models**.
- The selected provider is marked with `✓`.
- The bottom of the menu provides separate API page entries below a divider: DeepSeek Account and DeepSeek API open the DeepSeek Platform; custom providers open the origin of their `baseURL` by default, or you can specify a page with `website`, `webUrl`, `dashboardUrl`, or `consoleUrl` in the provider configuration.
- Keyboard support: focus the badge and press `ContextMenu` or `Shift+F10` to open the menu.
- The selection is stored locally in the browser and persists across restarts.

### 🔔 Low-balance alert

A single threshold controls three layers of alerts:

1. The **sidebar badge** turns amber and shows `Low balance`.
2. A **banner above the composer** shows the current balance, threshold, a `Top up` link, and a dismiss button. The banner matches the composer width and adapts to window and sidebar resizing.
3. Adjust the threshold in **Settings → General → Low balance alert**. The default is `¥5.00`; set it to `0` to turn alerts off.

Once the balance recovers above the threshold, the alert clears automatically. If it drops below the threshold again, the banner returns.

### ⚡ Status and feedback

- **Signed out**: when viewing DeepSeek Account without a signed-in account, shows `Signed out` and clears the balance instead of falling back to another provider. Recovers automatically after signing in again.
- **Account service unavailable**: shows `Unavailable`.
- **API key missing**: shows `No API key`.
- **No balance endpoint found**: shows `Not supported`.
- **Refresh failed**: the status dot turns red and the last known amount is kept.
- **Left-click refresh feedback**:
  - Loading: the status dot becomes a spinner and the label shows `Refreshing`.
  - Success: the label briefly shows `Refreshed`, with a green check, border, and tinted background.
  - Failure: the badge shakes and shows a red `Refresh failed` for a few seconds.
  - The loading animation always reflects a real read request, not a cache hit.

### ↕️ Multiple sidebar plugins

- When multiple plugin entries exist in the sidebar footer (for example, the plugin marketplace and the balance badge), they automatically **stack vertically** instead of being squeezed into one row.
- Press and **drag any footer entry up or down** to reorder them, with a live preview while dragging.
- The order is saved locally after dropping and persists across restarts or reloads.
- Works in both expanded and collapsed sidebar states.

## 📦 Installation

Install from GitHub:

```bash
dsh plugin add github:Cloud07Man/dsh-balance-badge
```

Install only into the desktop profile:

```bash
dsh plugin --profile desktop add github:Cloud07Man/dsh-balance-badge
```

Install from local source:

```text
plugin_manager install_bundle <absolute path to the plugin directory>
```

## 🖱️ Usage

| Action                                              | Effect                                              |
| --------------------------------------------------- | --------------------------------------------------- |
| Left-click the balance badge                        | Force refresh the current provider's live balance   |
| Right-click the balance badge                       | Open the provider switching menu                    |
| Focus the badge and press `ContextMenu` / `Shift+F10` | Open the provider switching menu with the keyboard |
| Press and drag a footer entry up or down            | Reorder sidebar footer plugin entries               |
| Settings → General → Low balance alert              | Change the alert threshold or turn alerts off       |
| Hover the balance badge                             | View detailed balance information and action hints  |

## 🔌 Balance sources

- **DeepSeek Account** (`deepseek-account`): reads the balance from the signed-in DeepSeek Account service.
- **DeepSeek API** (`deepseek-official`): uses the provider key (default `DEEPSEEK_API_KEY`) to request:
  - `GET https://api.deepseek.com/user/balance`
- **Custom providers** (for example, `gpt-6.3-Astra` in a pi-ai route): use the provider key to request:
  - `GET <baseURL>/v1/usage` (compatible with Moonveil fields `remaining`, `balance`, and `unit`)
  - If unavailable, falls back to the DeepSeek-compatible `GET <baseURL>/user/balance`

Custom provider names, ordering, and key sources follow the DeepSeek Harness model configuration.

## 🔄 Data refresh and caching

- The host caches balance snapshots separately for each provider.
- The browser polls the local host snapshot endpoint every 4 seconds for the selected provider.
- Snapshots are served from cache while fresher than 10 seconds. Once expired, stale data is returned first and refreshed asynchronously in the background without blocking polling.
- At the end of a conversation turn (`turn/end`), a debounced refresh is triggered so the balance follows model usage promptly.
- A left-click refresh or provider switch (`refresh=1`) waits for the real read result.

## 💾 Persistence

Browser local storage stores only these preferences; balance data is cached per provider by the host process:

- `dsh.balance-badge.provider`: currently selected provider ID.
- `dsh.balance-badge.provider.explicit`: whether the user has explicitly selected a provider.
- `dsh.balance-badge.threshold`: low-balance alert threshold.
- `dsh.balance-badge.footer.order`: custom order of sidebar footer plugin entries.

## 🧩 API

```http
GET /api/balance-badge/providers?locale=zh-CN
GET /api/balance-badge/snapshot?locale=zh-CN&provider=<id>[&refresh=1]
```

### `providers`

Returns `{ ok, accountAvailable, providers: [{ id, name, kind, webUrl }] }`. `webUrl` is the address used by the “Open API page” entries in the right-click menu.

`providers` follows the order of configured providers on the **Settings → Models** page. When no DeepSeek Account is signed in and the model catalogue is empty, the account provider is hidden from the list while account availability information is still returned.

### `snapshot`

Returns:

```json
{
  "ok": true,
  "available": true,
  "signedIn": true,
  "status": "ok",
  "providerId": "deepseek-account",
  "providerName": "DeepSeek Account",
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

The plugin only requires the `webServer` capability. Account, LLM catalogue, settings, and credentials services are optional and degrade gracefully when absent.

## 📋 Compatibility

- Supports both the expanded sidebar and the collapsed narrow rail.
- Compatible with DeepSeek Harness's built-in sidebar footer action and coexists vertically with other plugins using the same slot.
- No destructive configuration; upgrades preserve existing provider selection and alert threshold settings.

## 📄 License

MIT