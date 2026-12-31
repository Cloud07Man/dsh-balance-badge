/**
 * Balance Badge — Host half.
 *
 * The Client half shows the balance of the selected model provider right in
 * the sidebar foot, so the data has to be fresh without the user clicking
 * anything. This half owns a small per-provider cache and serves it to the
 * browser as cheap local endpoints:
 *
 *   GET /api/balance-badge/providers?locale=zh-CN
 *   GET /api/balance-badge/snapshot?locale=zh-CN&provider=<id>[&refresh=1]
 *
 * Providers are projected from the same directory the Settings → Models page
 * uses: configured rows of `ctx.llm.listProviders()` joined with
 * `ctx.llm.listConfigurableProviders()`, resolved against `ctx.settings`.
 * Supported balance sources:
 *  - `deepseek-account`: the signed-in DeepSeek account service.
 *  - `deepseek-official`: DeepSeek API key via `GET /user/balance`.
 *  - custom OpenAI-compatible routes (pi-ai): `GET /v1/usage` (Moonveil-style
 *    `remaining`/`balance`/`unit`) with a DeepSeek-compatible `/user/balance`
 *    fallback.
 *
 * Freshness strategy (per provider):
 *  - A read served within FRESH_MS of the last successful call returns the
 *    cache untouched (the browser polls this route, it must stay cheap).
 *  - A read of an older cache returns the cache immediately and starts ONE
 *    background call, so a poll never waits on the network.
 *  - `refresh=1` (the badge's click/switch) awaits a real call.
 *  - `turn/end` triggers one debounced refresh of the active provider, so the
 *    number follows model spending within seconds of a reply finishing.
 *
 * Only `webServer` is required; the account/llm/settings/credentials services
 * are optional and their absence degrades gracefully instead of failing the
 * plugin.
 *
 * @module index.js
 */

/** Base path of the snapshot endpoint; the Client half uses the same value. */
const API_PREFIX = '/api/balance-badge'

/** Sent as the Client metadata version to the Platform. */
const VERSION = '1.4.1'

/** Serve the cache without a network/Platform call for this long. */
const FRESH_MS = 10_000
/** Minimum gap between two calls started by polling/events. */
const MIN_FETCH_GAP_MS = 3_000
/** Profile name and avatar change rarely; keep them for ten minutes. */
const PROFILE_TTL_MS = 10 * 60_000
/** One upstream call may not hold the browser request longer than this. */
const REQUEST_TIMEOUT_MS = 10_000
/** A finished turn schedules a refresh; bursts coalesce into one call. */
const TURN_REFRESH_DELAY_MS = 2_000
/** Keep the computed provider directory for a short moment between requests. */
const PROVIDERS_TTL_MS = 1_500

const DEEPSEEK_BALANCE_URL = 'https://api.deepseek.com/user/balance'
const DEEPSEEK_TOP_UP_URL = 'https://platform.deepseek.com/top_up'
const DEEPSEEK_PLATFORM_URL = 'https://platform.deepseek.com/usage'

export const inject = ['webServer']

export function apply(ctx) {
  const state = {
    locale: 'zh-CN',
    buckets: new Map(),
    lastReadAt: 0,
    activeProviderId: '',
    profile: null,
    profileAt: 0,
    providersCache: null,
    providersAt: 0,
    providersInFlight: null,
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

  function bucketOf(providerId) {
    let bucket = state.buckets.get(providerId)
    if (!bucket) {
      bucket = { snapshot: null, fetchedAt: 0, lastAttemptAt: 0, inFlight: null, lastError: null, lastErrorAt: 0, generation: 0 }
      state.buckets.set(providerId, bucket)
    }
    return bucket
  }

  function deriveKeyRef(provider) {
    return `${String(provider || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`
  }

  function getPathValue(root, path) {
    let current = root
    for (const key of path || []) {
      if (current === null || current === undefined || typeof current !== 'object') return undefined
      current = current[key]
    }
    return current
  }

  function readSettingsNamespaces() {
    const settings = optional('settings')
    if (!settings || typeof settings.describe !== 'function') return []
    try {
      const described = settings.describe({ redactSecrets: true })
      if (Array.isArray(described)) return described
      if (described && Array.isArray(described.namespaces)) return described.namespaces
      return []
    } catch {
      return []
    }
  }

  function unavailableSnapshot(provider) {
    return {
      ok: true,
      available: false,
      signedIn: false,
      status: 'unavailable',
      reason: 'account-service-missing',
      providerId: provider ? provider.id : null,
      providerName: provider ? provider.name : null,
      providerKind: provider ? provider.kind : null,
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

  function emptyProvidersSnapshot() {
    return {
      ok: true,
      available: false,
      signedIn: false,
      status: 'no-providers',
      reason: 'no-configured-providers',
      providerId: null,
      providerName: null,
      providerKind: null,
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

  function signedOutAccountSnapshot(provider, links) {
    return {
      ok: true,
      available: true,
      signedIn: false,
      status: 'signed-out',
      providerId: provider.id,
      providerName: provider.name,
      providerKind: provider.kind,
      profile: null,
      wallets: [],
      bonusWallets: [],
      totals: {},
      bonusTotals: {},
      links: links || null,
      updatedAt: Date.now(),
      stale: false,
    }
  }

  function statusSnapshot(provider, status) {
    return {
      ok: true,
      available: true,
      signedIn: false,
      status,
      reason: status,
      providerId: provider.id,
      providerName: provider.name,
      providerKind: provider.kind,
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

  function apiSnapshot(provider, wallets, bonusWallets, extra) {
    const options = extra || {}
    const cleanWallets = walletList(wallets)
    const cleanBonus = walletList(bonusWallets)
    return {
      ok: true,
      available: true,
      signedIn: true,
      status: 'ready',
      providerId: provider.id,
      providerName: provider.name,
      providerKind: provider.kind,
      profile: null,
      wallets: cleanWallets,
      bonusWallets: cleanBonus,
      totals: sumWallets(cleanWallets),
      bonusTotals: sumWallets(cleanBonus),
      links: options.links || null,
      ...(options.planName ? { planName: options.planName } : {}),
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

  function normalizeWebUrl(raw) {
    if (typeof raw !== 'string') return ''
    const text = raw.trim()
    if (!text) return ''
    try {
      const url = new URL(text)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
      return url.href
    } catch {
      return ''
    }
  }

  /**
   * Pick the page a provider entry should open. An explicit `website` /
   * `webUrl` / `dashboardUrl` / `consoleUrl` field wins when configured;
   * otherwise custom API routes fall back to the origin of their baseURL.
   */
  function providerWebUrl(profile, baseURL) {
    if (profile && typeof profile === 'object') {
      for (const key of ['webUrl', 'website', 'dashboardUrl', 'consoleUrl']) {
        const candidate = normalizeWebUrl(profile[key])
        if (candidate) return candidate
      }
    }
    const normalized = normalizeWebUrl(baseURL)
    if (!normalized) return ''
    try {
      return `${new URL(normalized).origin}/`
    } catch {
      return ''
    }
  }

  /**
   * Project the configured rows of the Settings → Models page.
   * Mirrors `joinProviderDirectory` + the `configured` filter + the
   * DeepSeek Account catalog visibility rule from the models settings store.
   * @returns {Promise<Array<{id:string,name:string,kind:string,apiKeyRef?:string,baseURL?:string,webUrl?:string}>>}
   */
  async function computeProviders() {
    const llm = optional('llm')
    if (!llm) return []

    let registered = []
    let directory = []
    try {
      if (typeof llm.listProviders === 'function') registered = llm.listProviders() || []
    } catch {
      registered = []
    }
    try {
      if (typeof llm.listConfigurableProviders === 'function') directory = llm.listConfigurableProviders() || []
    } catch {
      directory = []
    }
    if (!Array.isArray(registered)) registered = []
    if (!Array.isArray(directory)) directory = []

    const activeIds = new Set(registered.map((item) => item && item.id).filter(Boolean))
    const declared = new Set(directory.map((item) => item && item.provider).filter(Boolean))
    const rows = directory
      .filter((item) => item && item.provider)
      .map((item) => ({
        provider: item.provider,
        displayName: item.displayName || item.provider,
        settingsNs: item.settingsNs || '',
        settingsPath: Array.isArray(item.settingsPath) ? item.settingsPath : [],
        defaultBaseURL: typeof item.defaultBaseURL === 'string' ? item.defaultBaseURL : '',
      }))
    for (const item of registered) {
      if (!item || !item.id || declared.has(item.id)) continue
      rows.push({
        provider: item.id,
        displayName: item.name || item.id,
        settingsNs: '',
        settingsPath: [],
        defaultBaseURL: '',
      })
    }
    // Account and official routes first, then declaration order — same as Models.
    rows.sort((left, right) =>
      (left.provider === 'deepseek-account' ? 0 : left.provider === 'deepseek-official' ? 1 : 2)
      - (right.provider === 'deepseek-account' ? 0 : right.provider === 'deepseek-official' ? 1 : 2))

    const namespaces = readSettingsNamespaces()
    const nsById = new Map()
    for (const namespace of namespaces) {
      if (namespace && typeof namespace.ns === 'string') nsById.set(namespace.ns, namespace)
    }

    const providers = []
    for (const entry of rows) {
      const providerId = entry.provider
      if (activeIds.size > 0 && !activeIds.has(providerId)) continue
      const namespace = entry.settingsNs ? nsById.get(entry.settingsNs) : undefined
      if (!namespace) continue
      const profileValue = entry.settingsPath.length > 0
        ? getPathValue(namespace.value, entry.settingsPath)
        : namespace.value
      const configured = entry.settingsPath.length === 0 || profileValue !== undefined
      if (!configured) continue

      if (providerId === 'deepseek-account') {
        const account = accountProvider()
        if (!account) continue
        let models = []
        try {
          if (typeof llm.listModels === 'function') models = (await llm.listModels(providerId)) || []
        } catch {
          models = []
        }
        if (!Array.isArray(models) || models.length === 0) continue
        providers.push({
          id: providerId,
          name: entry.displayName || 'DeepSeek Account',
          kind: 'account',
          webUrl: DEEPSEEK_PLATFORM_URL,
        })
        continue
      }

      const profile = profileValue && typeof profileValue === 'object' ? profileValue : {}
      const apiKeyRef = typeof profile.apiKeyEnv === 'string' && profile.apiKeyEnv.length > 0
        ? profile.apiKeyEnv
        : deriveKeyRef(providerId)

      if (providerId === 'deepseek-official') {
        providers.push({
          id: providerId,
          name: entry.displayName || 'DeepSeek API',
          kind: 'deepseek-api',
          apiKeyRef,
          webUrl: DEEPSEEK_PLATFORM_URL,
        })
        continue
      }

      const configuredBase = typeof profile.baseURL === 'string' ? profile.baseURL.trim() : ''
      const baseURL = configuredBase || entry.defaultBaseURL
      providers.push({
        id: providerId,
        name: entry.displayName || profile.displayName || providerId,
        kind: baseURL ? 'usage-api' : 'unsupported',
        apiKeyRef,
        baseURL,
        webUrl: providerWebUrl(profile, baseURL),
      })
    }
    return providers
  }

  /** Cached provider directory projection. */
  function getProviders(force) {
    const now = Date.now()
    if (!force && state.providersCache && now - state.providersAt < PROVIDERS_TTL_MS) {
      return Promise.resolve(state.providersCache)
    }
    if (state.providersInFlight) return state.providersInFlight
    let attempt
    attempt = computeProviders()
      .then((providers) => {
        state.providersCache = providers
        state.providersAt = Date.now()
        return providers
      })
      .finally(() => {
        if (state.providersInFlight === attempt) state.providersInFlight = null
      })
    state.providersInFlight = attempt
    return attempt
  }

  async function resolveProvider(requestedId) {
    let providers = await getProviders(false)
    let provider = requestedId ? providers.find((item) => item.id === requestedId) : undefined
    if (!provider && requestedId) {
      providers = await getProviders(true)
      provider = providers.find((item) => item.id === requestedId)
    }
    // A signed-out account drops out of Settings → Models, but the badge may
    // still be pinned to it. Keep serving the account route so it can report
    // `signed-out` instead of silently falling back to another provider.
    if (!provider && requestedId === 'deepseek-account' && accountProvider()) {
      provider = { id: 'deepseek-account', name: 'DeepSeek Account', kind: 'account', webUrl: DEEPSEEK_PLATFORM_URL }
    }
    if (!provider) {
      provider = providers.find((item) => item.id === 'deepseek-account') || providers[0] || null
    }
    return { provider, providers }
  }

  async function resolveCredentialValue(ref) {
    if (!ref) return undefined
    const credentials = optional('credentials')
    if (credentials && typeof credentials.resolve === 'function') {
      try {
        const hit = await credentials.resolve(ref)
        const value = hit && typeof hit === 'object' ? hit.value : hit
        if (typeof value === 'string' && value.trim().length > 0) return value.trim()
      } catch {
        /* fall through to the launch environment */
      }
    }
    try {
      if (typeof process !== 'undefined' && process.env) {
        const value = process.env[ref]
        if (typeof value === 'string' && value.trim().length > 0) return value.trim()
      }
    } catch {
      /* environment unavailable */
    }
    return undefined
  }

  async function fetchJson(url, headers) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers,
        signal: controller ? controller.signal : undefined,
      })
      const text = await response.text()
      let body = null
      try {
        body = text ? JSON.parse(text) : null
      } catch {
        body = null
      }
      if (!response.ok) {
        let detail = ''
        if (body && typeof body === 'object') {
          const candidate = body.message || body.msg || body.code
            || (body.error && (body.error.message || body.error))
          if (typeof candidate === 'string' && candidate.length > 0) detail = candidate
        }
        throw new Error(`HTTP ${response.status}${detail ? ` ${detail.slice(0, 160)}` : ''}`)
      }
      return body
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  /** Parse a balance payload from Moonveil-style `/v1/usage` or DeepSeek-style `/user/balance`. */
  function parseBalancePayload(data) {
    if (!data || typeof data !== 'object') return null

    if (Array.isArray(data.balance_infos)) {
      const wallets = []
      const bonusWallets = []
      for (const info of data.balance_infos) {
        if (!info || typeof info !== 'object') continue
        const currency = String(info.currency || '').toUpperCase()
        if (currency !== 'CNY' && currency !== 'USD') continue
        const total = Number(info.total_balance)
        if (!Number.isFinite(total)) continue
        wallets.push({ currency, balance: total })
        const granted = Number(info.granted_balance)
        if (Number.isFinite(granted) && granted > 0) {
          bonusWallets.push({ currency, balance: granted })
        }
      }
      return wallets.length > 0 ? { wallets, bonusWallets } : null
    }

    const unitText = typeof data.unit === 'string' ? data.unit.trim().toUpperCase() : ''
    const currency = unitText === 'CNY' || unitText === 'USD' ? unitText : 'USD'
    for (const key of ['remaining', 'balance']) {
      const raw = data[key]
      if (raw === undefined || raw === null || raw === '') continue
      const amount = Number(raw)
      if (Number.isFinite(amount)) {
        return {
          wallets: [{ currency, balance: amount }],
          bonusWallets: [],
          ...(typeof data.planName === 'string' && data.planName ? { planName: data.planName } : {}),
        }
      }
    }
    return null
  }

  function usageEndpoints(baseURL) {
    const base = String(baseURL || '').trim().replace(/\/+$/, '')
    if (!/^https?:\/\//i.test(base)) return []
    const v1 = /\/v1$/i.test(base) ? base : `${base}/v1`
    const origin = base.replace(/\/v1$/i, '')
    return [`${v1}/usage`, `${origin}/user/balance`]
  }

  /** Read the signed-in DeepSeek Account Platform snapshot (may reject). */
  async function fetchAccountSnapshot(account, locale, provider) {
    const accountState = await withTimeout(account.getState(), REQUEST_TIMEOUT_MS)
    const links = (accountState && accountState.links) || null
    if (!accountState || accountState.status !== 'credential-stored') {
      return signedOutAccountSnapshot(provider, links)
    }
    const now = Date.now()
    const snapshot = {
      ok: true,
      available: true,
      signedIn: true,
      status: 'ready',
      providerId: provider.id,
      providerName: provider.name,
      providerKind: provider.kind,
      profile: null,
      wallets: [],
      bonusWallets: [],
      totals: {},
      bonusTotals: {},
      links,
      updatedAt: now,
      stale: false,
    }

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

  async function fetchDeepSeekApiSnapshot(provider, key) {
    if (!key) return statusSnapshot(provider, 'credential-missing')
    const data = await fetchJson(DEEPSEEK_BALANCE_URL, {
      authorization: `Bearer ${key}`,
      accept: 'application/json',
    })
    const parsed = parseBalancePayload(data)
    if (!parsed) throw new Error('balance-unavailable')
    return apiSnapshot(provider, parsed.wallets, parsed.bonusWallets, {
      links: { topUpUrl: DEEPSEEK_TOP_UP_URL },
    })
  }

  async function fetchUsageApiSnapshot(provider) {
    if (provider.kind === 'unsupported' || !provider.baseURL) {
      return statusSnapshot(provider, 'unsupported')
    }
    const key = await resolveCredentialValue(provider.apiKeyRef)
    if (!key) return statusSnapshot(provider, 'credential-missing')

    const endpoints = usageEndpoints(provider.baseURL)
    if (endpoints.length === 0) return statusSnapshot(provider, 'unsupported')

    let lastError = null
    let onlyNotFound = true
    for (const url of endpoints) {
      try {
        const data = await fetchJson(url, {
          authorization: `Bearer ${key}`,
          accept: 'application/json',
        })
        const parsed = parseBalancePayload(data)
        if (parsed) {
          return apiSnapshot(provider, parsed.wallets, parsed.bonusWallets, {
            ...(parsed.planName ? { planName: parsed.planName } : {}),
          })
        }
      } catch (error) {
        lastError = error
        const message = messageOf(error)
        if (/\b401\b/.test(message)) throw error
        if (!/\b404\b/.test(message)) onlyNotFound = false
      }
    }
    if (onlyNotFound) return statusSnapshot(provider, 'unsupported')
    throw lastError || new Error('balance-unavailable')
  }

  /** Read one provider's live balance and build a complete snapshot (may reject). */
  async function fetchSnapshotFor(provider, locale) {
    if (provider.kind === 'account') {
      const account = accountProvider()
      if (!account) return unavailableSnapshot(provider)
      return fetchAccountSnapshot(account, locale, provider)
    }
    if (provider.kind === 'deepseek-api') {
      const key = await resolveCredentialValue(provider.apiKeyRef)
      return fetchDeepSeekApiSnapshot(provider, key)
    }
    return fetchUsageApiSnapshot(provider)
  }

  /** Start one call for this provider unless one is already running. */
  function ensureFresh(provider, locale, options) {
    const force = Boolean(options && options.force)
    if (provider.kind === 'account' && !accountProvider()) {
      return Promise.resolve(unavailableSnapshot(provider))
    }
    const bucket = bucketOf(provider.id)
    if (bucket.inFlight) return bucket.inFlight
    if (!force && bucket.snapshot && Date.now() - bucket.lastAttemptAt < MIN_FETCH_GAP_MS) {
      return Promise.resolve(withStale(bucket.snapshot, true))
    }

    bucket.lastAttemptAt = Date.now()
    const generation = bucket.generation
    let attempt
    attempt = fetchSnapshotFor(provider, locale)
      .then((snapshot) => {
        if (bucket.generation !== generation) return bucket.snapshot || snapshot
        bucket.snapshot = snapshot
        bucket.fetchedAt = snapshot.updatedAt || Date.now()
        bucket.lastError = null
        bucket.lastErrorAt = 0
        return snapshot
      })
      .catch((error) => {
        if (bucket.generation !== generation && bucket.snapshot) return bucket.snapshot
        bucket.lastError = error
        bucket.lastErrorAt = Date.now()
        throw error
      })
      .finally(() => {
        if (bucket.inFlight === attempt) bucket.inFlight = null
      })
    bucket.inFlight = attempt
    return attempt
  }

  async function readSnapshot(requestedId, locale, force) {
    state.lastReadAt = Date.now()
    if (locale) state.locale = normalizeLocale(locale)
    const { provider } = await resolveProvider(requestedId)
    if (!provider) return emptyProvidersSnapshot()
    state.activeProviderId = provider.id
    if (provider.kind === 'account' && !accountProvider()) {
      return unavailableSnapshot(provider)
    }
    const bucket = bucketOf(provider.id)
    if (!force && bucket.lastError && Date.now() - bucket.lastErrorAt < FRESH_MS) {
      // Keep a failed read cheap for polls; a click/switch (`force`) retries now.
      if (bucket.snapshot) return withStale(bucket.snapshot, true)
      throw bucket.lastError
    }
    const age = Date.now() - bucket.fetchedAt
    if (!force && bucket.snapshot && age < FRESH_MS) {
      return withStale(bucket.snapshot, false)
    }
    if (!force && bucket.snapshot) {
      // Serve immediately, refresh behind the response: a poll never blocks on
      // the network, and the next poll picks up the new number.
      ensureFresh(provider, locale, { force: false }).catch(() => {})
      return withStale(bucket.snapshot, true)
    }
    return ensureFresh(provider, locale, { force: true })
  }

  function scheduleTurnRefresh() {
    if (turnTimer !== null) return
    // Nobody has looked at the badge recently: skip the upstream round trip.
    if (Date.now() - state.lastReadAt > 120_000) return
    const providerId = state.activeProviderId
    if (!providerId) return
    turnTimer = setTimeout(() => {
      turnTimer = null
      resolveProvider(providerId).then(({ provider }) => {
        if (!provider) return
        if (provider.kind === 'account' && !accountProvider()) return
        ensureFresh(provider, state.locale, { force: true }).catch(() => {})
      }).catch(() => {})
    }, TURN_REFRESH_DELAY_MS)
  }

  function invalidateAccountBucket(signedOut) {
    const bucket = bucketOf('deepseek-account')
    const previousLinks = bucket.snapshot && bucket.snapshot.links
    bucket.generation += 1
    bucket.inFlight = null
    bucket.lastAttemptAt = 0
    bucket.lastError = null
    bucket.lastErrorAt = 0
    if (signedOut) {
      bucket.snapshot = signedOutAccountSnapshot(
        { id: 'deepseek-account', name: 'DeepSeek Account', kind: 'account', webUrl: DEEPSEEK_PLATFORM_URL },
        previousLinks,
      )
      bucket.fetchedAt = Date.now()
    } else {
      bucket.snapshot = null
      bucket.fetchedAt = 0
    }
    state.profile = null
    state.profileAt = 0
    state.providersCache = null
    state.providersAt = 0
  }

  function queryParam(req, name) {
    try {
      return new URL(req.url || '/', 'http://localhost').searchParams.get(name)
    } catch {
      return null
    }
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${API_PREFIX}/providers`,
    handler: (req, res) => respond(res, () => {
      if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
        return { ok: false, error: 'method-not-allowed' }
      }
      return getProviders(true).then((providers) => ({
        ok: true,
        accountAvailable: Boolean(accountProvider()),
        providers: providers.map((provider) => ({
          id: provider.id,
          name: provider.name,
          kind: provider.kind,
          webUrl: provider.webUrl || '',
        })),
      }))
    }),
  }), 'balance-badge: providers endpoint')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${API_PREFIX}/snapshot`,
    handler: (req, res) => respond(res, () => {
      if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
        return { ok: false, error: 'method-not-allowed' }
      }
      const force = queryParam(req, 'refresh') === '1' || queryParam(req, 'refresh') === 'true'
      const provider = queryParam(req, 'provider') || ''
      return readSnapshot(provider, queryParam(req, 'locale'), force)
    }),
  }), 'balance-badge: snapshot endpoint')

  ctx.effect(() => {
    const onSignedOut = () => invalidateAccountBucket(true)
    const onCredentialUpdated = (key) => {
      if (typeof key !== 'string' || !key.startsWith('deepseek-account')) return
      const account = accountProvider()
      if (!account || typeof account.getState !== 'function') {
        invalidateAccountBucket(false)
        return
      }
      withTimeout(account.getState(), REQUEST_TIMEOUT_MS).then(
        (accountState) => invalidateAccountBucket(!(accountState && accountState.status === 'credential-stored')),
        () => invalidateAccountBucket(false),
      )
    }
    const offSignedOut = ctx.on('deepseek-account/signed-out', onSignedOut)
    const offCredential = ctx.on('credentials/record-updated', onCredentialUpdated)
    return () => {
      if (typeof offSignedOut === 'function') offSignedOut()
      if (typeof offCredential === 'function') offCredential()
    }
  }, 'balance-badge: track account sign-out')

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