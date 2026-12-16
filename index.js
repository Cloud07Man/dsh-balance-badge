/**
 * Balance Badge — Host half.
 *
 * The Client half shows the wallet balance right in the sidebar foot, so the
 * data has to be fresh without the user clicking anything. This half owns one
 * cached Platform read and serves it to the browser as a cheap local endpoint:
 *
 *   GET /api/balance-badge/snapshot?locale=zh-CN[&refresh=1]
 *
 * Freshness strategy:
 *  - A read served within FRESH_MS of the last successful Platform call returns
 *    the cache untouched (the browser polls this route, it must stay cheap).
 *  - A read of an older cache returns the cache immediately and starts ONE
 *    background Platform call, so a poll never waits on the network.
 *  - `refresh=1` (the badge's click) awaits a real Platform call.
 *  - `turn/end` triggers one debounced refresh, so the number follows model
 *    spending within seconds of a reply finishing.
 *
 * Only `webServer` is required; the account provider is optional and its
 * absence is reported as `available: false` instead of failing the plugin.
 *
 * @module index.js
 */

/** Base path of the snapshot endpoint; the Client half uses the same value. */
const API_PREFIX = '/api/balance-badge'

/** Sent as the Client metadata version to the Platform. */
const VERSION = '1.0.0'

/** Serve the cache without a Platform call for this long. */
const FRESH_MS = 10_000
/** Minimum gap between two Platform calls started by polling/events. */
const MIN_FETCH_GAP_MS = 3_000
/** Profile name and avatar change rarely; keep them for ten minutes. */
const PROFILE_TTL_MS = 10 * 60_000
/** One Platform call may not hold the browser request longer than this. */
const REQUEST_TIMEOUT_MS = 10_000
/** A finished turn schedules a refresh; bursts coalesce into one call. */
const TURN_REFRESH_DELAY_MS = 2_000

export const inject = ['webServer']

export function apply(ctx) {
  const state = {
    snapshot: null,
    fetchedAt: 0,
    lastAttemptAt: 0,
    lastReadAt: 0,
    locale: 'zh-CN',
    inFlight: null,
    profile: null,
    profileAt: 0,
  }

  let turnTimer = null

  const optional = (name) => {
    try {
      return ctx.get(name)
    } catch {
      return undefined
    }
  }

  const accountProvider = () => {
    const account = optional('deepseekAccount')
    return account && typeof account.getBalance === 'function' ? account : null
  }

  function send(res, status, body) {
    try {
      res.statusCode = status
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.end(JSON.stringify(body))
    } catch {
      /* the socket may already be gone */
    }
  }

  function respond(res, work) {
    Promise.resolve()
      .then(work)
      .then((body) => send(res, 200, body))
      .catch((error) => send(res, 200, { ok: false, error: messageOf(error) }))
  }

  function messageOf(error) {
    try {
      return String((error && error.message) || error || 'unknown error')
    } catch {
      return 'unknown error'
    }
  }

  function count(value) {
    const number = Number(value)
    return Number.isFinite(number) && number > 0 ? number : 0
  }

  function normalizeLocale(raw) {
    const text = String(raw || '').trim()
    return /^[a-z]{2}(-[A-Za-z]{2,8})?$/.test(text) ? text : 'zh-CN'
  }

  function round(value) {
    return Math.round(value * 1e6) / 1e6
  }

  function walletList(wallets) {
    if (!Array.isArray(wallets)) return []
    const out = []
    for (const wallet of wallets) {
      if (!wallet) continue
      if (wallet.currency !== 'CNY' && wallet.currency !== 'USD') continue
      const amount = Number(wallet.balance)
      if (!Number.isFinite(amount)) continue
      out.push({ currency: wallet.currency, balance: round(amount) })
    }
    return out
  }

  function sumWallets(wallets) {
    const totals = {}
    for (const wallet of wallets) {
      totals[wallet.currency] = round((totals[wallet.currency] || 0) + wallet.balance)
    }
    return totals
  }

  function withStale(snapshot, stale) {
    return { ...snapshot, stale: Boolean(stale) }
  }

  function unavailableSnapshot() {
    return {
      ok: true,
      available: false,
      signedIn: false,
      reason: 'account-service-missing',
      profile: null,
      wallets: [],
      bonusWallets: [],
      totals: {},
      bonusTotals: {},
      links: null,
      updatedAt: Date.now(),
      stale: false,
    }
  }

  function withTimeout(promise, milliseconds) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), milliseconds)
      Promise.resolve(promise).then(
        (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        (error) => {
          clearTimeout(timer)
          reject(error)
        },
      )
    })
  }

  function settle(promise) {
    return Promise.resolve(promise).then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, error }),
    )
  }

  /** Read the Platform once and build a complete snapshot (may reject). */
  async function fetchSnapshot(account, locale) {
    const accountState = await withTimeout(account.getState(), REQUEST_TIMEOUT_MS)
    const links = (accountState && accountState.links) || null
    const now = Date.now()
    const snapshot = {
      ok: true,
      available: true,
      signedIn: Boolean(accountState && accountState.status === 'credential-stored'),
      profile: null,
      wallets: [],
      bonusWallets: [],
      totals: {},
      bonusTotals: {},
      links,
      updatedAt: now,
      stale: false,
    }

    if (!snapshot.signedIn) return snapshot

    const meta = {
      version: VERSION,
      locale: normalizeLocale(locale),
      timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
    }

    const profilePromise = state.profile && now - state.profileAt < PROFILE_TTL_MS
      ? Promise.resolve({ ok: true, value: state.profile })
      : settle(withTimeout(account.getProfile(meta), REQUEST_TIMEOUT_MS))

    const [profileResult, balanceResult] = await Promise.all([
      profilePromise,
      settle(withTimeout(account.getBalance(meta), REQUEST_TIMEOUT_MS)),
    ])

    if (profileResult.ok && profileResult.value && profileResult.value.status === 'ready') {
      const profile = profileResult.value.value || {}
      const normalized = {
        name: typeof profile.name === 'string' ? profile.name : null,
        avatarUrl: typeof profile.avatarUrl === 'string' ? profile.avatarUrl : null,
      }
      snapshot.profile = normalized
      state.profile = normalized
      state.profileAt = now
    } else if (state.profile) {
      snapshot.profile = state.profile
    }

    if (!balanceResult.ok || !balanceResult.value || balanceResult.value.status !== 'ready') {
      throw new Error('balance-unavailable')
    }

    snapshot.wallets = walletList(balanceResult.value.value)
    snapshot.bonusWallets = walletList(balanceResult.value.bonusWallets)
    snapshot.totals = sumWallets(snapshot.wallets)
    snapshot.bonusTotals = sumWallets(snapshot.bonusWallets)
    return snapshot
  }

  /** Start one Platform call unless one is already running. */
  function ensureFresh(locale, options) {
    const force = Boolean(options && options.force)
    const account = accountProvider()
    if (!account) return Promise.resolve(unavailableSnapshot())
    if (state.inFlight) return state.inFlight
    if (!force && Date.now() - state.lastAttemptAt < MIN_FETCH_GAP_MS) {
      return Promise.resolve(state.snapshot ? withStale(state.snapshot, true) : unavailableSnapshot())
    }

    state.lastAttemptAt = Date.now()
    let attempt
    attempt = fetchSnapshot(account, locale)
      .then((snapshot) => {
        state.snapshot = snapshot
        state.fetchedAt = snapshot.updatedAt
        return snapshot
      })
      .finally(() => {
        if (state.inFlight === attempt) state.inFlight = null
      })
    state.inFlight = attempt
    return attempt
  }

  function readSnapshot(locale, force) {
    if (!accountProvider()) return Promise.resolve(unavailableSnapshot())
    state.lastReadAt = Date.now()
    if (locale) state.locale = normalizeLocale(locale)
    const age = Date.now() - state.fetchedAt
    if (!force && state.snapshot && age < FRESH_MS) {
      return Promise.resolve(withStale(state.snapshot, false))
    }
    if (!force && state.snapshot) {
      // Serve immediately, refresh behind the response: a poll never blocks on
      // the network, and the next poll picks up the new number.
      ensureFresh(locale, { force: false }).catch(() => {})
      return Promise.resolve(withStale(state.snapshot, true))
    }
    return ensureFresh(locale, { force: true })
  }

  function scheduleTurnRefresh() {
    if (turnTimer !== null) return
    // Nobody has looked at the badge recently: skip the Platform round trip.
    if (Date.now() - state.lastReadAt > 120_000) return
    if (!accountProvider()) return
    turnTimer = setTimeout(() => {
      turnTimer = null
      ensureFresh(state.locale, { force: true }).catch(() => {})
    }, TURN_REFRESH_DELAY_MS)
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${API_PREFIX}/snapshot`,
    handler: (req, res) => respond(res, () => {
      if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
        return { ok: false, error: 'method-not-allowed' }
      }
      let search
      try {
        search = new URL(req.url || '/', 'http://localhost').searchParams
      } catch {
        search = new URLSearchParams()
      }
      const force = search.get('refresh') === '1' || search.get('refresh') === 'true'
      return readSnapshot(search.get('locale'), force)
    }),
  }), 'balance-badge: snapshot endpoint')

  ctx.effect(() => {
    const off = ctx.on('session/event', (session, event) => {
      if (!event || event.type !== 'turn/end') return
      scheduleTurnRefresh()
    })
    return () => {
      if (typeof off === 'function') off()
      if (turnTimer !== null) {
        clearTimeout(turnTimer)
        turnTimer = null
      }
    }
  }, 'balance-badge: refresh after a turn')
}
