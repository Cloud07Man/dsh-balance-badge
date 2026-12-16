# Live Balance Badge

A DeepSeek Harness plugin that puts the account wallet balance straight into the
left sidebar — no panel, no click. It sits in the sidebar foot, above Settings,
keeps itself updated, and warns when the wallet runs low.

## What it shows

- In the wide sidebar: `账户余额` on the left, the live amount next to the
  freshness dot on the right. The label switches to `余额不足` when the wallet
  is below the alert threshold.
- In the 56 px rail: the amount alone (`¥7.9`).
- States: `未登录` when no account is signed in, `不可用` when the account
  service is absent, and a warning dot when the last refresh failed (the last
  known amount stays on screen).
- Hover shows the full picture: balance, bonus wallet, account name, last update
  time, and any refresh error. Click forces a Platform refresh.
- A click answers visually: the status dot becomes a spinner and the label reads
  `刷新中` while the Platform read is in flight, then the label flashes `已更新`
  with a green check, border and a brief background tint. A failed read shakes
  the badge and shows `刷新失败` in red for a couple of seconds. Clicks are
  serialized behind the 4 s poll, so the spinner always covers a real read
  rather than a cache hit.

## Low balance alert

Three layers, all driven by one threshold:

1. **Sidebar badge** turns amber and reads `余额不足` with the amount.
2. **Composer banner** appears above the input with the current balance, the
   threshold, a `去充值` link, and a dismiss button. It returns on the next dip
   after the wallet recovers.
3. **Settings → General → 余额不足提醒** sets the threshold (default `¥5.00`,
   stored in this browser; `0` disables the alert).

The comparison uses the primary wallet currency (CNY here). Alerts never fire
while signed out or when the account service is missing.


## How it stays current

- The Host half calls the Platform once and caches the result.
- The browser polls the Host's local snapshot route every 4 seconds; inside the
  10-second freshness window that is a pure cache read.
- A stale read returns immediately and refreshes in the background, so polling
  never waits on the network.
- A finished turn (`turn/end`) schedules one debounced refresh, so the number
  follows model spending within seconds of a reply — but only while the badge
  has been looked at recently.
- The click path (`refresh=1`) awaits a real Platform read.

## Routes

```
GET /api/balance-badge/snapshot?locale=zh-CN[&refresh=1]
```

Returns `{ ok, available, signedIn, profile, wallets, bonusWallets, totals,
bonusTotals, links, updatedAt, stale }`. Only `webServer` is required; the
account provider is optional, and its absence is reported as
`available: false`.

## Install

From GitHub:

```
dsh plugin add github:Cloud07Man/dsh-balance-badge
```

For the Desktop profile specifically:

```
dsh plugin --profile desktop add github:Cloud07Man/dsh-balance-badge
```

Or from a local checkout:

```
plugin_manager install_bundle <absolute path to this directory>
```

## License

MIT

## Notes

- The badge lives in the shipped sidebar's footer-action seat, so it is visible
  in every sidebar view without navigation.
- On a collapsed Desktop sidebar the whole sidebar footer is hidden by the
  shell; expand the sidebar to see the balance.
- Balance data comes from the DeepSeek account API and is cached per Host
  process; nothing is stored on disk by this plugin.
