/**
 * Balance Badge — browser half.
 *
 * Registers three seats in the Web shell:
 *   1. `sidebar.footer.action` (id `balance-badge`) — the wallet balance right
 *      above Settings, visible without opening anything.
 *   2. `conversation.input.dock` (id `balance-badge-banner`) — a low-balance
 *      bar above the composer while chatting.
 *   3. `settings.general.item` (id `balance-badge`) — the alert threshold.
 *
 * All three read one shared store, so the page keeps a single 4 s poll and one
 * Platform snapshot. The badge turns amber and reads `余额不足` once the wallet
 * drops below the threshold; the banner appears in the same state and can be
 * dismissed until the next dip.
 */
window.__ModuleLoader__.load({
  id: '@local/balance-badge',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { Fragment, useEffect, useRef, useState } = React

    const ACTION_ID = 'balance-badge'
    const BANNER_ID = 'balance-badge-banner'
    const SETTINGS_ID = 'balance-badge'
    const API = '/api/balance-badge'
    const NS = 'balanceBadge'
    const POLL_MS = 4_000
    /** Below this the badge warns; 0 disables the alert. Stored per browser. */
    const THRESHOLD_KEY = 'dsh.balance-badge.threshold'
    const DEFAULT_THRESHOLD = 5
    /** Which provider's balance the badge shows; stored per browser. */
    const PROVIDER_KEY = 'dsh.balance-badge.provider'
    const PROVIDER_EXPLICIT_KEY = 'dsh.balance-badge.provider.explicit'
    const DEEPSEEK_PLATFORM_URL = 'https://platform.deepseek.com/usage'

    function readStoredProvider() {
      try {
        const raw = window.localStorage.getItem(PROVIDER_KEY)
        return typeof raw === 'string' ? raw : ''
      } catch {
        return ''
      }
    }

    function writeStoredProvider(id) {
      try { window.localStorage.setItem(PROVIDER_KEY, String(id || '')) } catch { /* private mode */ }
    }

    function providerChoiceExplicit() {
      try {
        return window.localStorage.getItem(PROVIDER_EXPLICIT_KEY) === '1'
      } catch {
        return false
      }
    }

    function markProviderChoiceExplicit() {
      try { window.localStorage.setItem(PROVIDER_EXPLICIT_KEY, '1') } catch { /* private mode */ }
    }

    // ── copy ────────────────────────────────────────────────────────────────
    const DICT = {
      en: {
        nav: 'Balance',
        label: 'Balance',
        accountProvider: 'DeepSeek Account',
        low: 'Low balance',
        signedOut: 'Signed out',
        unavailable: 'Unavailable',
        noKey: 'No API key',
        unsupported: 'Not supported',
        noProviders: 'No configured model providers',
        openDeepSeekPlatform: 'Open DeepSeek Platform ↗',
        openProviderPage: 'Open {provider} API page ↗',
        loading: '…',
        error: 'Balance failed',
        bonus: 'Includes {amount} bonus',
        account: 'Account {name}',
        updated: 'Updated {time}',
        providerTip: 'Viewing: {provider}',
        tipNoKey: 'This provider has no API key configured. Add one in Settings → Models.',
        tipUnsupported: 'No balance endpoint is available for this provider.',
        clickRefresh: 'Left-click to refresh · Right-click to switch or open API',
        dragHint: 'Press and drag up or down to reorder',
        refreshing: 'Refreshing',
        refreshed: 'Refreshed',
        refreshFailed: 'Refresh failed',
        refreshingTip: 'Pulling the live balance from the Platform…',
        refreshedTip: 'Fresh balance read at {time}',
        failedTip: 'The refresh did not go through: {message}',
        tipBalance: 'Wallet balance {amount}',
        tipLow: 'Below the alert threshold {limit}',
        tipSignedOut: 'No account is signed in on this machine',
        tipUnavailable: 'The account service is not part of this composition',
        tipError: 'Last refresh failed: {message}',
        ariaBalance: 'Wallet balance {amount}, click to refresh',
        ariaLow: 'Wallet balance {amount}, below the alert threshold {limit}',
        ariaSignedOut: 'Wallet balance: signed out',
        ariaUnavailable: 'Wallet balance: unavailable',
        ariaError: 'Wallet balance could not be read, click to retry',
        lowBody: 'Current balance {amount} is below the alert threshold {limit}.',
        topUp: 'Top up',
        dismiss: 'Dismiss',
        threshold: 'Low balance alert',
        thresholdHint: 'Warn in the sidebar and above the composer when the wallet drops below this amount. 0 turns the alert off.',
        thresholdOff: 'Alert is off',
        thresholdValue: 'Current alert threshold {limit}',
        saved: 'Saved',
      },
      zh: {
        nav: '余额',
        label: '账户余额',
        accountProvider: 'DeepSeek 账号',
        low: '余额不足',
        signedOut: '未登录',
        unavailable: '不可用',
        noKey: '未配置密钥',
        unsupported: '暂不支持',
        noProviders: '没有已配置的模型提供商',
        openDeepSeekPlatform: '打开 DeepSeek 开放平台 ↗',
        openProviderPage: '打开 {provider} 的 API 网页 ↗',
        loading: '…',
        error: '余额读取失败',
        bonus: '含赠送 {amount}',
        account: '账号 {name}',
        updated: '更新于 {time}',
        providerTip: '正在查看：{provider}',
        tipNoKey: '这个提供商还没有可用的 API 密钥，请到 设置 → 模型 里配置',
        tipUnsupported: '没有找到这个提供商的余额查询接口',
        clickRefresh: '左键刷新余额，右键切换或打开 API 网页',
        dragHint: '按住上下拖动可调整位置',
        refreshing: '刷新中',
        refreshed: '已更新',
        refreshFailed: '刷新失败',
        refreshingTip: '正在向平台拉取实时余额…',
        refreshedTip: '已于 {time} 拉到最新余额',
        failedTip: '这次刷新没成功：{message}',
        tipBalance: '钱包余额 {amount}',
        tipLow: '已低于提醒阈值 {limit}',
        tipSignedOut: '本机尚未登录账号',
        tipUnavailable: '当前组合里没有账号服务',
        tipError: '最近一次刷新失败：{message}',
        ariaBalance: '钱包余额 {amount}，点击刷新',
        ariaLow: '钱包余额 {amount}，已低于提醒阈值 {limit}',
        ariaSignedOut: '钱包余额：未登录',
        ariaUnavailable: '钱包余额：不可用',
        ariaError: '钱包余额读取失败，点击重试',
        lowBody: '当前余额 {amount}，低于提醒阈值 {limit}。',
        topUp: '去充值',
        dismiss: '知道了',
        threshold: '余额不足提醒',
        thresholdHint: '余额低于该值时，侧栏角标会变红并在输入框上方提示；设为 0 关闭提醒。',
        thresholdOff: '提醒已关闭',
        thresholdValue: '当前提醒阈值 {limit}',
        saved: '已保存',
      },
    }

    // ── i18n ────────────────────────────────────────────────────────────────
    function pickLang(id) {
      return String(id || '').toLowerCase().startsWith('zh') ? 'zh' : 'en'
    }

    function activeLang(locale) {
      try {
        const snapshot = locale && typeof locale.getLocale === 'function' ? locale.getLocale() : null
        return pickLang(snapshot && snapshot.active)
      } catch {
        return 'en'
      }
    }

    /** The raw active locale id, for the Platform's client metadata. */
    function activeLocaleId(locale) {
      try {
        const snapshot = locale && typeof locale.getLocale === 'function' ? locale.getLocale() : null
        const id = snapshot && snapshot.active ? String(snapshot.active) : 'zh-CN'
        return /^[a-z]{2}(-[A-Za-z]{2,8})?$/.test(id) ? id : 'zh-CN'
      } catch {
        return 'zh-CN'
      }
    }

    function translate(locale, key, vars) {
      const lang = activeLang(locale)
      let text = ''
      if (locale && typeof locale.bind === 'function') {
        try {
          const bound = locale.bind(NS)
          if (typeof bound === 'function') text = bound(key)
        } catch {
          text = ''
        }
      }
      if (!text || text === key) text = DICT[lang][key] || DICT.en[key] || key
      if (!vars) return text
      return text.replace(/\{(\w+)\}/g, (match, name) => (
        vars[name] === undefined || vars[name] === null ? match : String(vars[name])
      ))
    }

    function useLocaleRevision(locale) {
      const [, setRevision] = useState(0)
      useEffect(() => {
        if (!locale || typeof locale.subscribe !== 'function') return undefined
        return locale.subscribe(() => setRevision((value) => value + 1))
      }, [locale])
    }

    // ── formatting ──────────────────────────────────────────────────────────
    function fmtMoney(currency, value) {
      const number = Number(value)
      const amount = Number.isFinite(number) ? number : 0
      const abs = Math.abs(amount)
      const digits = abs > 0 && abs < 0.01 ? 4 : 2
      let text
      if (abs >= 10_000) {
        try {
          text = abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        } catch {
          text = abs.toFixed(2)
        }
      } else {
        text = abs.toFixed(digits)
      }
      const sign = amount < 0 ? '-' : ''
      return `${sign}${currency === 'USD' ? '$' : '¥'}${text}`
    }

    function fmtCompact(currency, value) {
      const number = Number(value)
      const amount = Number.isFinite(number) ? number : 0
      const abs = Math.abs(amount)
      const digits = abs > 0 && abs < 0.1 ? 2 : 1
      const text = abs >= 1000 ? `${(abs / 1000).toFixed(1)}k` : abs.toFixed(digits)
      const sign = amount < 0 ? '-' : ''
      return `${sign}${currency === 'USD' ? '$' : '¥'}${text}`
    }

    function providerDisplayName(provider, t) {
      if (!provider) return ''
      if (provider.id === 'deepseek-account') return t('accountProvider')
      return provider.name || provider.id
    }

    function textDisplayWidth(text) {
      let width = 0
      for (const char of String(text || '')) {
        const code = char.codePointAt(0)
        const wide = code >= 0x1100 && (
          code <= 0x115f || code === 0x2329 || code === 0x232a
          || (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f)
          || (code >= 0xac00 && code <= 0xd7a3)
          || (code >= 0xf900 && code <= 0xfaff)
          || (code >= 0xfe30 && code <= 0xfe4f)
          || (code >= 0xff00 && code <= 0xff60)
          || (code >= 0xffe0 && code <= 0xffe6)
          || (code >= 0x20000 && code <= 0x3fffd)
        )
        width += wide ? 2 : 1
      }
      return width
    }

    function providerWebUrl(provider) {
      if (!provider) return ''
      let candidate = typeof provider.webUrl === 'string' ? provider.webUrl.trim() : ''
      if (!candidate) {
        if (provider.id === 'deepseek-account' || provider.id === 'deepseek-official'
          || provider.kind === 'account' || provider.kind === 'deepseek-api') {
          candidate = DEEPSEEK_PLATFORM_URL
        } else if (typeof provider.baseURL === 'string' && provider.baseURL.trim()) {
          try {
            candidate = `${new URL(provider.baseURL.trim()).origin}/`
          } catch {
            candidate = ''
          }
        }
      }
      if (!candidate) return ''
      try {
        const url = new URL(candidate)
        return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : ''
      } catch {
        return ''
      }
    }

    function providerWebLabel(provider, t) {
      if (!provider) return ''
      if (provider.id === 'deepseek-account' || provider.id === 'deepseek-official'
        || provider.kind === 'account' || provider.kind === 'deepseek-api') {
        return t('openDeepSeekPlatform')
      }
      return t('openProviderPage', { provider: providerDisplayName(provider, t) })
    }

    function openExternalUrl(raw) {
      let target = ''
      try {
        const url = new URL(String(raw || ''))
        if (url.protocol === 'http:' || url.protocol === 'https:') target = url.href
      } catch {
        target = ''
      }
      if (!target || typeof document === 'undefined') return
      const link = document.createElement('a')
      link.href = target
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      link.style.display = 'none'
      document.body.appendChild(link)
      try {
        link.click()
      } finally {
        link.remove()
      }
    }

    function fmtClock(time) {
      if (!time) return '—'
      const date = new Date(time)
      const pad = (value) => String(value).padStart(2, '0')
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    }

    function primaryCurrency(snapshot) {
      const totals = (snapshot && snapshot.totals) || {}
      const keys = Object.keys(totals)
      if (keys.length === 0) return null
      if (Object.prototype.hasOwnProperty.call(totals, 'CNY')) return 'CNY'
      return keys[0]
    }

    /** `null` unless the wallet is signed in, the threshold is on, and it is below it. */
    function lowState(snapshot, threshold) {
      if (!snapshot || snapshot.available === false || snapshot.signedIn === false) return null
      if (!(threshold > 0)) return null
      const currency = primaryCurrency(snapshot)
      if (!currency) return null
      const total = Number(snapshot.totals[currency])
      if (!Number.isFinite(total)) return null
      if (total >= threshold) return null
      return { currency, total, threshold }
    }

    async function fetchJson(url) {
      const response = await fetch(url, { cache: 'no-store', headers: { accept: 'application/json' } })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error((body && body.error) || `HTTP ${response.status}`)
      if (!body || body.ok !== true) throw new Error((body && body.error) || 'request failed')
      return body
    }

    // ── stores ──────────────────────────────────────────────────────────────
    /** One polling loop shared by every seat of this plugin. */
    function createBalanceStore(locale) {
      let state = {
        data: null,
        error: '',
        fetching: false,
        providers: [],
        providersLoaded: false,
        providersLoading: false,
        providerId: readStoredProvider(),
      }
      const listeners = new Set()
      let timer = null
      let abort = null
      let running = false
      let queued = false
      let providersPromise = null
      let providersAt = 0
      /** Requests run one at a time, so a click lands on a real read. */
      let chain = Promise.resolve()

      const emit = () => {
        const snapshot = state
        for (const listener of [...listeners]) {
          try { listener(snapshot) } catch { /* a bad subscriber must not stop polling */ }
        }
      }
      const update = (patch) => {
        state = { ...state, ...patch }
        emit()
      }

      /** Pull the Settings → Models configured provider list from the Host. */
      function loadProviders() {
        if (providersPromise) return providersPromise
        update({ providersLoading: true })
        providersPromise = (async () => {
          try {
            const url = `${API}/providers?locale=${encodeURIComponent(activeLocaleId(locale))}`
            const response = await fetch(url, { cache: 'no-store', headers: { accept: 'application/json' } })
            const body = await response.json().catch(() => null)
            if (!body || body.ok !== true || !Array.isArray(body.providers)) {
              throw new Error((body && body.error) || `HTTP ${response.status}`)
            }
            const providers = body.providers.filter((item) => item && typeof item.id === 'string')
            const accountAvailable = body.accountAvailable === true || providers.some((item) => item.id === 'deepseek-account')
            const has = (id) => providers.some((item) => item.id === id)
            const stored = readStoredProvider()
            let selected = state.providerId || stored
            if (!has(selected)) {
              if (selected === 'deepseek-account') {
                // Keep the signed-out account pinned; its snapshot reports
                // `signed-out` instead of silently showing another provider.
              } else if (stored === 'deepseek-account') {
                selected = 'deepseek-account'
              } else if (stored && has(stored)) {
                selected = stored
              } else if (has('deepseek-account')) {
                selected = 'deepseek-account'
              } else {
                selected = providers.length > 0 ? providers[0].id : ''
              }
            }
            if (!providerChoiceExplicit() && accountAvailable && stored === 'deepseek-official' && selected === 'deepseek-official') {
              // Repair selections persisted by the build that auto-fell back
              // from the account provider to deepseek-official after sign-out.
              selected = 'deepseek-account'
            }
            if (selected && selected !== stored) writeStoredProvider(selected)
            providersAt = Date.now()
            const switched = selected !== state.providerId
            update({
              providers,
              providersLoaded: true,
              providersLoading: false,
              ...(switched ? { providerId: selected, data: null, error: '' } : {}),
            })
          } catch {
            update({ providersLoading: false })
          } finally {
            providersPromise = null
          }
          return state.providers
        })()
        return providersPromise
      }

      async function read(force) {
        const providerAtRequest = state.providerId
        const controller = typeof AbortController === 'function' ? new AbortController() : null
        abort = controller
        update({ fetching: true })
        try {
          const params = new URLSearchParams()
          params.set('locale', activeLocaleId(locale))
          if (providerAtRequest) params.set('provider', providerAtRequest)
          if (force) params.set('refresh', '1')
          const url = `${API}/snapshot?${params.toString()}`
          const response = await fetch(url, {
            cache: 'no-store',
            headers: { accept: 'application/json' },
            signal: controller ? controller.signal : undefined,
          })
          const body = await response.json().catch(() => null)
          if (!body || body.ok !== true) throw new Error((body && body.error) || `HTTP ${response.status}`)
          if (state.providerId !== providerAtRequest) return
          const patch = { data: body, error: '', fetching: false }
          if (body.providerId && body.providerId !== state.providerId) {
            patch.providerId = body.providerId
            writeStoredProvider(body.providerId)
          }
          update(patch)
        } catch (error) {
          if (controller && controller.signal.aborted) {
            update({ fetching: false })
            return
          }
          if (state.providerId !== providerAtRequest) return
          update({ error: (error && error.message) || String(error || 'error'), fetching: false })
        } finally {
          if (!force) queued = false
          if (abort === controller) abort = null
        }
      }

      /**
       * Queue one snapshot read. Polls collapse into a single waiting request;
       * a click or a provider switch (`force`) always queues behind whatever
       * is running, so the promise it returns settles when the read finishes.
       */
      function request(force) {
        if (!force) {
          if (queued) return Promise.resolve(state)
          queued = true
        }
        const next = chain.then(() => read(Boolean(force)), () => read(Boolean(force)))
        chain = next.then(() => {}, () => {})
        return next
      }

      /** Switch the displayed provider and pull its live balance right away. */
      function selectProvider(id) {
        if (!id || typeof id !== 'string') return Promise.resolve()
        if (state.providerId === id) return Promise.resolve(state)
        markProviderChoiceExplicit()
        writeStoredProvider(id)
        update({ providerId: id, data: null, error: '' })
        return request(true)
      }

      function schedule() {
        if (!running) return
        clearTimeout(timer)
        timer = setTimeout(async () => {
          if (Date.now() - providersAt > 15_000) {
            try { await loadProviders() } catch { /* polling can still use the last list */ }
          }
          await request(false)
          schedule()
        }, POLL_MS)
      }

      function onVisible() {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          loadProviders().catch(() => {}).then(() => request(false))
        }
      }

      function start() {
        if (running) return
        running = true
        const boot = async () => {
          try { await loadProviders() } catch { /* the snapshot route still picks a default */ }
          await request(false)
          schedule()
        }
        boot()
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          document.addEventListener('visibilitychange', onVisible)
        }
      }

      function stop() {
        running = false
        clearTimeout(timer)
        if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
          document.removeEventListener('visibilitychange', onVisible)
        }
        if (abort) {
          try { abort.abort() } catch { /* already settled */ }
          abort = null
        }
      }

      return {
        get: () => state,
        refresh: (force) => request(Boolean(force)),
        loadProviders,
        selectProvider,
        subscribe(listener) {
          listeners.add(listener)
          if (listeners.size === 1) start()
          listener(state)
          return () => {
            listeners.delete(listener)
            if (listeners.size === 0) stop()
          }
        },
      }
    }

    /** The alert threshold, persisted for this browser profile. */
    function createThresholdStore() {
      const read = () => {
        try {
          const raw = window.localStorage.getItem(THRESHOLD_KEY)
          if (raw === null || raw === '') return DEFAULT_THRESHOLD
          const number = Number(raw)
          return Number.isFinite(number) && number >= 0 && number <= 1_000_000 ? number : DEFAULT_THRESHOLD
        } catch {
          return DEFAULT_THRESHOLD
        }
      }
      let value = read()
      const listeners = new Set()
      return {
        get: () => value,
        set(next) {
          const number = Number(next)
          if (!Number.isFinite(number)) return
          const clamped = Math.max(0, Math.min(1_000_000, Math.round(number * 100) / 100))
          if (clamped === value) return
          value = clamped
          try { window.localStorage.setItem(THRESHOLD_KEY, String(clamped)) } catch { /* private mode */ }
          for (const listener of [...listeners]) {
            try { listener(value) } catch { /* ignore */ }
          }
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
      }
    }

    function useStore(store) {
      const [value, setValue] = useState(store.get())
      useEffect(() => store.subscribe(setValue), [store])
      return value
    }

    // ── sidebar footer stacking / reorder ───────────────────────────────────
    const FOOTER_ORDER_KEY = 'dsh.balance-badge.footer.order'

    function readFooterOrder() {
      try {
        const raw = window.localStorage.getItem(FOOTER_ORDER_KEY)
        const parsed = raw ? JSON.parse(raw) : []
        return Array.isArray(parsed) ? parsed.filter((key) => typeof key === 'string') : []
      } catch {
        return []
      }
    }

    function writeFooterOrder(keys) {
      try {
        window.localStorage.setItem(FOOTER_ORDER_KEY, JSON.stringify(keys))
      } catch { /* private mode */ }
    }

    function footerItemElements(wrapper) {
      if (!wrapper) return []
      return Array.from(wrapper.children).filter((el) => {
        if (el.tagName === 'STYLE' || el.tagName === 'SCRIPT' || el.tagName === 'LINK') return false
        const style = window.getComputedStyle(el)
        return style.display !== 'none' && style.display !== 'contents'
      })
    }

    function footerItemBaseKey(wrapper) {
      if (wrapper.querySelector('[data-balance-badge]')) return 'balance-badge'
      const plugin = wrapper.getAttribute('data-plugin') || ''
      const child = footerItemElements(wrapper)[0]
      if (!child) return `${plugin || 'other'}:item`
      const raw = child.getAttribute('class') || ''
      const klass = raw.trim().split(/\s+/)[0] || child.tagName.toLowerCase()
      return `${plugin || 'other'}:${klass}`
    }

    function footerItemKeys(wrappers) {
      const counts = new Map()
      return wrappers.map((wrapper) => {
        const base = footerItemBaseKey(wrapper)
        const count = counts.get(base) || 0
        counts.set(base, count + 1)
        return count === 0 ? base : `${base}#${count}`
      })
    }

    function attachFooterReorder(root) {
      const anchor = root.closest('[data-slot="sidebar.footer.action"]')
      const host = anchor && anchor.parentElement
      if (!anchor || !host) return undefined

      const state = { drag: null, suppressClickUntil: 0, touched: new Set() }
      const activeWrappers = () => Array.from(anchor.children).filter(
        (el) => el.matches('[data-slot-item]') && footerItemElements(el).length > 0,
      )
      const keyMapFor = (all) => {
        const keys = footerItemKeys(all)
        return new Map(all.map((wrapper, index) => [wrapper, keys[index]]))
      }
      const itemRect = (wrapper) => {
        const els = footerItemElements(wrapper)
        if (els.length === 0) return null
        let top = Infinity
        let bottom = -Infinity
        let left = Infinity
        let right = -Infinity
        for (const el of els) {
          const rect = el.getBoundingClientRect()
          if (rect.width === 0 && rect.height === 0) continue
          if (rect.top < top) top = rect.top
          if (rect.bottom > bottom) bottom = rect.bottom
          if (rect.left < left) left = rect.left
          if (rect.right > right) right = rect.right
        }
        if (!Number.isFinite(top) || !Number.isFinite(bottom)) return null
        return { top, bottom, left, right, height: bottom - top, mid: (top + bottom) / 2 }
      }
      const visualWrappers = () => activeWrappers()
        .map((wrapper) => ({ wrapper, rect: itemRect(wrapper) }))
        .filter((item) => item.rect)
        .sort((a, b) => (a.rect.top - b.rect.top) || (a.rect.left - b.rect.left))
        .map((item) => item.wrapper)
      const assignOrder = (order) => {
        order.forEach((wrapper, index) => {
          for (const el of footerItemElements(wrapper)) {
            el.style.order = String(index)
            el.setAttribute('data-bb-footer-item', '')
            state.touched.add(el)
          }
        })
      }
      const applySavedOrder = () => {
        if (state.drag) return
        const all = activeWrappers()
        if (all.length === 0) return
        const keyMap = keyMapFor(all)
        const saved = readFooterOrder()
        const ordered = []
        for (const key of saved) {
          const found = all.find((wrapper) => keyMap.get(wrapper) === key && !ordered.includes(wrapper))
          if (found) ordered.push(found)
        }
        for (const wrapper of all) {
          if (!ordered.includes(wrapper)) ordered.push(wrapper)
        }
        assignOrder(ordered)
      }
      const removeWindowListeners = () => {
        window.removeEventListener('pointermove', onPointerMove, true)
        window.removeEventListener('pointerup', onPointerUp, true)
        window.removeEventListener('pointercancel', onPointerUp, true)
      }
      const finishDrag = (event) => {
        const drag = state.drag
        if (!drag || (event && event.pointerId !== drag.pointerId)) return
        if (drag.dragging) {
          if (event && event.cancelable) event.preventDefault()
          state.suppressClickUntil = performance.now() + 350
          const keyMap = keyMapFor(activeWrappers())
          writeFooterOrder(drag.order.map((wrapper) => keyMap.get(wrapper)).filter(Boolean))
          host.removeAttribute('data-bb-footer-dragging')
          document.body.classList.remove('bb-footer-reordering')
          for (const el of footerItemElements(drag.wrapper)) el.removeAttribute('data-bb-drag-source')
        }
        state.drag = null
        removeWindowListeners()
      }
      function onPointerMove(event) {
        const drag = state.drag
        if (!drag || event.pointerId !== drag.pointerId) return
        const dx = event.clientX - drag.startX
        const dy = event.clientY - drag.startY
        if (!drag.dragging) {
          if (Math.abs(dx) > 8 && Math.abs(dx) >= Math.abs(dy)) {
            state.drag = null
            removeWindowListeners()
            return
          }
          if (Math.abs(dy) <= 5 || Math.abs(dy) <= Math.abs(dx)) return
          drag.dragging = true
          host.setAttribute('data-bb-footer-dragging', '')
          document.body.classList.add('bb-footer-reordering')
          drag.order = visualWrappers()
          for (const el of footerItemElements(drag.wrapper)) el.setAttribute('data-bb-drag-source', '')
        }
        if (event.cancelable) event.preventDefault()
        const remaining = drag.order.filter((wrapper) => wrapper !== drag.wrapper)
        let insertIndex = remaining.length
        for (let i = 0; i < remaining.length; i += 1) {
          const rect = itemRect(remaining[i])
          if (rect && event.clientY < rect.mid) {
            insertIndex = i
            break
          }
        }
        const next = [...remaining.slice(0, insertIndex), drag.wrapper, ...remaining.slice(insertIndex)]
        if (next.some((wrapper, index) => wrapper !== drag.order[index])) {
          drag.order = next
          assignOrder(next)
        }
      }
      function onPointerUp(event) {
        finishDrag(event)
      }
      const onPointerDown = (event) => {
        if (event.button !== 0 || event.isPrimary === false) return
        const target = event.target
        if (!(target instanceof Element)) return
        const wrapper = target.closest('[data-slot-item]')
        if (!wrapper || wrapper.parentElement !== anchor) return
        if (footerItemElements(wrapper).length === 0) return
        state.drag = {
          wrapper,
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          dragging: false,
          order: null,
        }
        window.addEventListener('pointermove', onPointerMove, true)
        window.addEventListener('pointerup', onPointerUp, true)
        window.addEventListener('pointercancel', onPointerUp, true)
      }
      const onClickCapture = (event) => {
        if (performance.now() < state.suppressClickUntil) {
          event.preventDefault()
          event.stopPropagation()
          event.stopImmediatePropagation()
        }
      }

      const observer = new MutationObserver(() => {
        if (state.drag) return
        requestAnimationFrame(() => {
          if (!state.drag) applySavedOrder()
        })
      })
      observer.observe(anchor, { childList: true, subtree: true })
      anchor.addEventListener('pointerdown', onPointerDown, true)
      anchor.addEventListener('click', onClickCapture, true)
      applySavedOrder()

      return () => {
        observer.disconnect()
        anchor.removeEventListener('pointerdown', onPointerDown, true)
        anchor.removeEventListener('click', onClickCapture, true)
        removeWindowListeners()
        host.removeAttribute('data-bb-footer-dragging')
        document.body.classList.remove('bb-footer-reordering')
        for (const el of state.touched) {
          el.style.order = ''
          el.removeAttribute('data-bb-footer-item')
          el.removeAttribute('data-bb-drag-source')
        }
      }
    }

    // ── styles ──────────────────────────────────────────────────────────────
    const CSS = `
.bb-wrap,.bb-banner{
  --bb-ok:var(--dsw-alias-state-success-primary);
  --bb-warn:var(--dsw-alias-state-warn-primary);
  --bb-err:var(--dsw-alias-state-error-primary);
  --bb-ease:var(--ds-ease-in-out,cubic-bezier(.4,0,.2,1));
  --bb-fast:var(--ds-transition-duration-fast,.1s);
  --bb-tint-ok:color-mix(in srgb,var(--bb-ok) 12%,transparent);
  --bb-tint-warn:color-mix(in srgb,var(--bb-warn) 13%,transparent);
  --bb-tint-err:color-mix(in srgb,var(--bb-err) 12%,transparent);
  --bb-ink-warn:color-mix(in srgb,var(--bb-warn) 60%,var(--dsw-alias-label-primary));
  --bb-ink-ok:color-mix(in srgb,var(--bb-ok) 46%,var(--dsw-alias-label-primary));
  --bb-ink-err:color-mix(in srgb,var(--bb-err) 58%,var(--dsw-alias-label-primary))
}
.bb-wrap{display:flex;align-items:center;min-width:0;width:100%}
div[data-bb-footer-stack]{display:flex;flex-direction:column;align-items:stretch;gap:2px}
div[data-bb-footer-stack="rail"]{align-items:center}
div[data-bb-footer-stack="rail"] .bb-wrap{width:auto}
div[data-bb-footer-stack] [data-bb-footer-item]{transition:opacity .12s var(--bb-ease)}
div[data-bb-footer-stack] [data-bb-footer-item][data-bb-drag-source]{opacity:.4;outline:1px dashed color-mix(in srgb,var(--dsw-alias-label-tertiary) 60%,transparent);outline-offset:-1px;border-radius:var(--dsw-radius-sm,8px)}
body.bb-footer-reordering,body.bb-footer-reordering *{cursor:grabbing!important;user-select:none!important}
.bb-btn{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;column-gap:6px;
  box-sizing:border-box;width:100%;height:32px;min-width:0;
  padding:0 8px;border:1px solid transparent;border-radius:var(--dsw-radius-sm,8px);background:transparent;
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;line-height:1.4;cursor:pointer;
  white-space:nowrap;-webkit-user-select:none;user-select:none;
  transition:background var(--bb-fast) var(--bb-ease),border-color var(--bb-fast) var(--bb-ease),color var(--bb-fast) var(--bb-ease)}
.bb-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.bb-btn:active{transform:translateY(.5px)}
.bb-btn:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#4176E6));outline-offset:1px}
.bb-btn.is-rail{display:inline-flex;width:36px;height:36px;padding:0;gap:0;justify-content:center;border-radius:var(--dsw-radius-md,12px)}
.bb-main{display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden}
.bb-btn.is-refreshing{background:var(--dsw-alias-interactive-bg-hover);cursor:progress}
.bb-btn.is-low{background:var(--bb-tint-warn);border-color:color-mix(in srgb,var(--bb-warn) 26%,transparent)}
.bb-btn.is-low:hover{background:color-mix(in srgb,var(--bb-warn) 19%,transparent);border-color:color-mix(in srgb,var(--bb-warn) 42%,transparent)}
.bb-btn.is-done{background:var(--bb-tint-ok);border-color:color-mix(in srgb,var(--bb-ok) 28%,transparent)}
.bb-btn.is-fail{background:var(--bb-tint-err);border-color:color-mix(in srgb,var(--bb-err) 28%,transparent);animation:bb-shake .42s var(--bb-ease)}
.bb-dot{justify-self:end;margin-left:12px;flex:none;width:6px;height:6px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-idle-primary);
  transition:background var(--bb-fast) var(--bb-ease),box-shadow var(--bb-fast) var(--bb-ease)}
.bb-dot.is-ok{background:var(--bb-ok);box-shadow:0 0 0 2px color-mix(in srgb,var(--bb-ok) 16%,transparent)}
.bb-dot.is-stale,.bb-dot.is-warn{background:var(--bb-warn);box-shadow:0 0 0 2px color-mix(in srgb,var(--bb-warn) 18%,transparent)}
.bb-dot.is-err{background:var(--bb-err);box-shadow:0 0 0 2px color-mix(in srgb,var(--bb-err) 16%,transparent)}
.bb-spinner{flex:none;color:var(--dsw-alias-label-secondary);animation:bb-rotate .8s linear infinite}
.bb-icon{flex:none;color:var(--dsw-alias-label-tertiary);transition:color var(--bb-fast) var(--bb-ease)}
.bb-btn:hover .bb-icon{color:var(--dsw-alias-label-secondary)}
.bb-icon.is-low{color:var(--bb-ink-warn)}
.bb-check{flex:none;color:var(--bb-ok);animation:bb-pop .26s var(--bb-ease)}
.bb-label{min-width:0;overflow:hidden;text-overflow:ellipsis;font-size:13px;line-height:1.4;font-weight:400;letter-spacing:.01em;
  color:var(--dsw-alias-label-secondary);transition:color var(--bb-fast) var(--bb-ease)}
.bb-label.is-low{color:var(--bb-ink-warn);font-weight:500}
.bb-label.is-ok{color:var(--bb-ink-ok);font-weight:500}
.bb-label.is-err{color:var(--bb-ink-err);font-weight:500}
.bb-amount{justify-self:end;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  font-size:13px;line-height:1.4;font-weight:600;font-variant-numeric:tabular-nums;font-feature-settings:'tnum' 1;letter-spacing:-.01em;
  color:var(--dsw-alias-label-primary);animation:bb-tick .24s var(--bb-ease)}
.bb-amount.is-muted{font-weight:500;color:var(--dsw-alias-label-secondary)}
.bb-amount.is-low{color:var(--bb-ink-warn)}
.bb-rail{font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums;font-feature-settings:'tnum' 1;
  letter-spacing:-.02em;line-height:1;max-width:34px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  color:var(--dsw-alias-label-primary)}
.bb-rail.is-muted{font-weight:500;color:var(--dsw-alias-label-secondary)}
.bb-rail.is-low{color:var(--bb-ink-warn)}
.bb-banner-shell{box-sizing:border-box;width:100%;padding:0 var(--dsh-composer-side-clearance,16px);margin:0 0 8px}
.bb-banner{display:flex;flex-wrap:wrap;align-items:center;gap:12px;box-sizing:border-box;width:100%;max-width:var(--dsh-composer-card-max-width,912px);margin:0 auto;padding:11px 14px;
  border-radius:var(--dsw-radius-md,12px);border:1px solid color-mix(in srgb,var(--bb-warn) 30%,transparent);
  background:color-mix(in srgb,var(--bb-warn) 10%,var(--dsw-alias-bg-layer-1));
  color:var(--dsw-alias-label-primary);font-size:13.5px;line-height:1.5}
.bb-banner-icon{flex:none;display:inline-flex;color:var(--bb-warn)}
.bb-banner-body{flex:1 1 160px;min-width:0}
.bb-banner-title{font-size:13.5px;font-weight:600;color:var(--bb-ink-warn);letter-spacing:.01em}
.bb-banner-text{margin-top:1px;color:var(--dsw-alias-label-secondary)}
.bb-banner-link{flex:none;display:inline-flex;align-items:center;height:28px;padding:0 12px;border-radius:999px;
  background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-layer-1);font-size:13px;font-weight:500;
  text-decoration:none;white-space:nowrap;transition:opacity var(--bb-fast) var(--bb-ease)}
.bb-banner-link:hover{opacity:.85;text-decoration:none}
.bb-banner-close{flex:none;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;
  border:0;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-tertiary);
  cursor:pointer;font-size:17px;line-height:1;transition:background var(--bb-fast) var(--bb-ease),color var(--bb-fast) var(--bb-ease)}
.bb-banner-close:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.bb-row{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:6px 0}
.bb-row-main{min-width:0}
.bb-row-title{font-size:14px;font-weight:500;color:var(--dsw-alias-label-primary);letter-spacing:.01em}
.bb-row-hint{margin-top:3px;font-size:12px;color:var(--dsw-alias-label-tertiary)}
.bb-row-control{display:inline-flex;align-items:center;gap:4px;flex:none;height:32px;padding:0 8px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-bg-base);
  transition:border-color var(--bb-fast) var(--bb-ease)}
.bb-row-control:focus-within{border-color:var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#4176E6))}
.bb-row-currency{font-size:13px;color:var(--dsw-alias-label-tertiary)}
.bb-input{width:62px;height:28px;box-sizing:border-box;padding:0;border:0;background:transparent;
  color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;font-weight:500;text-align:right;
  font-variant-numeric:tabular-nums;font-feature-settings:'tnum' 1}
.bb-input:focus{outline:none}
@keyframes bb-pulse{0%,100%{opacity:1}50%{opacity:.35}}
@keyframes bb-rotate{to{transform:rotate(360deg)}}
@keyframes bb-pop{from{transform:scale(.55);opacity:0}to{transform:scale(1);opacity:1}}
@keyframes bb-tick{from{opacity:.35;transform:translateY(2px)}to{opacity:1;transform:translateY(0)}}
@keyframes bb-shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-2px)}40%{transform:translateX(2px)}60%{transform:translateX(-1px)}80%{transform:translateX(1px)}}
@media (prefers-reduced-motion:reduce){
  .bb-btn,.bb-label,.bb-dot,.bb-icon,.bb-banner-link,.bb-banner-close{transition:none}
  .bb-spinner{animation:bb-pulse 1.2s ease-in-out infinite}
  .bb-btn.is-fail,.bb-check,.bb-amount{animation:none}}
`

    function WalletGlyph(props) {
      const size = props.size || 16
      return h('svg', {
        className: `bb-icon${props.low ? ' is-low' : ''}`,
        width: size,
        height: size,
        viewBox: '7 7 51 47',
        fill: 'none',
        xmlns: 'http://www.w3.org/2000/svg',
        'aria-hidden': true,
      },
        h('defs', null,
          h('linearGradient', { id: 'bbWalletBody', x1: '10', y1: '17', x2: '46', y2: '54', gradientUnits: 'userSpaceOnUse' },
            h('stop', { offset: '0', stopColor: '#7390FF' }),
            h('stop', { offset: '0.5', stopColor: '#4D6BFE' }),
            h('stop', { offset: '1', stopColor: '#2E46D8' }),
          ),
          h('linearGradient', { id: 'bbWalletPocket', x1: '34', y1: '31', x2: '55', y2: '49', gradientUnits: 'userSpaceOnUse' },
            h('stop', { offset: '0', stopColor: '#FFFFFF' }),
            h('stop', { offset: '1', stopColor: '#DCE7FF' }),
          ),
          h('linearGradient', { id: 'bbWalletCheck', x1: '40', y1: '10', x2: '54', y2: '28', gradientUnits: 'userSpaceOnUse' },
            h('stop', { offset: '0', stopColor: '#3DDE9A' }),
            h('stop', { offset: '1', stopColor: '#0B9A63' }),
          ),
        ),
        h('rect', { x: 8, y: 23, width: 43, height: 30, rx: 10, fill: 'url(#bbWalletBody)' }),
        h('path', { d: 'M13.5 28.6c2-1.4 4.4-2 7.5-2h15.5', fill: 'none', stroke: '#FFFFFF', strokeWidth: 1.8, strokeLinecap: 'round', opacity: 0.45 }),
        h('rect', { x: 31, y: 32, width: 26, height: 16, rx: 8, fill: 'url(#bbWalletPocket)' }),
        h('circle', { cx: 49.5, cy: 40, r: 2.5, fill: '#3D5AFE' }),
        h('circle', { cx: 47, cy: 18.5, r: 10.3, fill: '#FFFFFF' }),
        h('circle', { cx: 47, cy: 18.5, r: 8.3, fill: 'url(#bbWalletCheck)' }),
        h('path', { d: 'M43.2 18.7l2.5 2.5 4.9-5.1', fill: 'none', stroke: '#FFFFFF', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function WarnGlyph(props) {
      const size = props.size || 18
      return h('svg', {
        className: 'bb-banner-icon',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('path', { d: 'M12 3.6l9 15.6H3z' }),
        h('path', { d: 'M12 9.4v4.6' }),
        h('circle', { cx: 12, cy: 16.9, r: 0.9, fill: 'currentColor', stroke: 'none' }),
      )
    }

    /** Rotating ring while a manual refresh is in flight. */
    function SpinnerGlyph(props) {
      const size = props.size || 13
      return h('svg', {
        className: 'bb-spinner',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'aria-hidden': true,
      },
        h('circle', { cx: 12, cy: 12, r: 9, strokeWidth: 2.4, opacity: 0.25 }),
        h('path', { d: 'M21 12a9 9 0 0 0-9-9', strokeWidth: 2.4, strokeLinecap: 'round' }),
      )
    }

    /** Pops in for a moment once a manual refresh has landed. */
    function CheckGlyph(props) {
      const size = props.size || 13
      return h('svg', {
        className: 'bb-check',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      }, h('path', { d: 'M4.6 12.6l4.7 4.7L19.6 6.9' }))
    }

    // ── sidebar badge ───────────────────────────────────────────────────────
    function createAction(locale, store, thresholdStore, showProviderMenu) {
      return function BalanceAction(owner) {
        useLocaleRevision(locale)
        const t = (key, vars) => translate(locale, key, vars)
        const state = useStore(store)
        const threshold = useStore(thresholdStore)
        /** idle → pending → done | fail → idle; the click's own feedback cycle. */
        const [flash, setFlash] = useState('idle')
        const [refs] = useState(() => ({ flash: null, guard: null, alive: true }))
        const rootRef = useRef(null)
        const snapshot = state.data
        const rail = Boolean(owner) && owner.wide === false
        const pending = flash === 'pending'
        const settled = flash === 'done'
        const broken = flash === 'fail'

        useEffect(() => () => {
          refs.alive = false
          clearTimeout(refs.flash)
          clearTimeout(refs.guard)
        }, [])

        useEffect(() => {
          const root = rootRef.current
          const anchor = root && root.closest('[data-slot="sidebar.footer.action"]')
          const host = anchor && anchor.parentElement
          if (!host) return undefined
          host.setAttribute('data-bb-footer-stack', rail ? 'rail' : 'wide')
          return () => {
            host.removeAttribute('data-bb-footer-stack')
          }
        }, [rail])

        useEffect(() => {
          const root = rootRef.current
          if (!root) return undefined
          return attachFooterReorder(root)
        }, [])

        const refresh = () => {
          if (pending) return
          clearTimeout(refs.flash)
          clearTimeout(refs.guard)
          setFlash('pending')
          const end = (next) => {
            if (!refs.alive) return
            clearTimeout(refs.guard)
            setFlash(next)
            clearTimeout(refs.flash)
            refs.flash = setTimeout(() => {
              if (refs.alive) setFlash('idle')
            }, next === 'fail' ? 2600 : 1600)
          }
          // A read that never answers must not leave the badge spinning forever.
          refs.guard = setTimeout(() => end('fail'), 12_000)
          Promise.resolve(store.refresh(true)).then(
            () => end(store.get().error ? 'fail' : 'done'),
            () => end('fail'),
          )
        }

        const providers = Array.isArray(state.providers) ? state.providers : []
        const providerId = state.providerId || (snapshot && snapshot.providerId) || ''
        const currentProvider = providers.find((item) => item.id === providerId) || null
        const snapshotProvider = snapshot && snapshot.providerId
          ? (providers.find((item) => item.id === snapshot.providerId) || {
            id: snapshot.providerId,
            name: snapshot.providerName || snapshot.providerId,
            kind: snapshot.providerKind,
          })
          : null
        const activeProvider = currentProvider || snapshotProvider
        const providerName = activeProvider ? providerDisplayName(activeProvider, t) : ''
        const customLabel = Boolean(
          (currentProvider && currentProvider.id !== 'deepseek-account')
          || (!currentProvider && snapshot && snapshot.providerKind && snapshot.providerKind !== 'account'))
        const baseLabel = customLabel && providerName ? providerName : t('label')

        const currency = primaryCurrency(snapshot)
        const amount = currency ? fmtMoney(currency, snapshot.totals[currency]) : null
        const compactAmount = currency ? fmtCompact(currency, snapshot.totals[currency]) : null
        const bonus = currency && snapshot.bonusTotals && snapshot.bonusTotals[currency]
          ? fmtMoney(currency, snapshot.bonusTotals[currency])
          : null
        const low = lowState(snapshot, threshold)

        const signedIn = Boolean(snapshot && snapshot.available !== false && snapshot.signedIn)
        const available = !snapshot || snapshot.available !== false
        const staleByAge = Boolean(snapshot && snapshot.updatedAt && Date.now() - snapshot.updatedAt > 45_000)

        let tone = 'idle'
        let display = t('loading')
        if (state.error && !snapshot) {
          tone = 'err'
          display = t('error')
        } else if (snapshot && snapshot.status === 'credential-missing') {
          tone = 'idle'
          display = t('noKey')
        } else if (snapshot && snapshot.status === 'unsupported') {
          tone = 'idle'
          display = t('unsupported')
        } else if (snapshot && snapshot.available === false) {
          tone = 'idle'
          display = t('unavailable')
        } else if (snapshot && snapshot.signedIn === false) {
          tone = 'idle'
          display = t('signedOut')
        } else if (low) {
          tone = 'warn'
          display = amount
        } else if (amount) {
          tone = state.error || staleByAge ? 'stale' : 'ok'
          display = amount
        }

        const titleLines = []
        if (providerName) titleLines.push(t('providerTip', { provider: providerName }))
        if (broken) titleLines.push(t('failedTip', { message: state.error || '—' }))
        if (!available) titleLines.push(t('tipUnavailable'))
        else if (snapshot && snapshot.status === 'credential-missing') titleLines.push(t('tipNoKey'))
        else if (snapshot && snapshot.status === 'unsupported') titleLines.push(t('tipUnsupported'))
        else if (snapshot && snapshot.signedIn === false) titleLines.push(t('tipSignedOut'))
        else if (low) titleLines.push(t('tipLow', { limit: fmtMoney(low.currency, low.threshold) }))
        if (amount) titleLines.push(t('tipBalance', { amount }))
        else if (state.error) titleLines.push(t('tipError', { message: state.error }))
        if (bonus) titleLines.push(t('bonus', { amount: bonus }))
        if (snapshot && snapshot.profile && snapshot.profile.name) {
          titleLines.push(t('account', { name: snapshot.profile.name }))
        }
        if (snapshot && snapshot.updatedAt) {
          titleLines.push(settled
            ? t('refreshedTip', { time: fmtClock(snapshot.updatedAt) })
            : t('updated', { time: fmtClock(snapshot.updatedAt) }))
        }
        if (state.error && snapshot) titleLines.push(t('tipError', { message: state.error }))
        titleLines.push(t('clickRefresh'))
        titleLines.push(t('dragHint'))
        const title = pending ? t('refreshingTip') : titleLines.join('\n')

        let aria = t('ariaBalance', { amount: amount || display })
        if (snapshot && snapshot.status === 'credential-missing') aria = t('noKey')
        else if (snapshot && snapshot.status === 'unsupported') aria = t('unsupported')
        else if (!available) aria = t('ariaUnavailable')
        else if (snapshot && snapshot.signedIn === false) aria = t('ariaSignedOut')
        else if (state.error && !snapshot) aria = t('ariaError')
        else if (low) aria = t('ariaLow', { amount, limit: fmtMoney(low.currency, low.threshold) })
        if (pending) aria = t('refreshing')

        let dotTone = tone
        if (broken) dotTone = 'err'
        else if (settled) dotTone = 'ok'

        let label = low ? t('low') : baseLabel
        let labelClass = low ? ' is-low' : ''
        if (pending) {
          label = t('refreshing')
          labelClass = ''
        } else if (settled) {
          label = t('refreshed')
          labelClass = ' is-ok'
        } else if (broken) {
          label = t('refreshFailed')
          labelClass = ' is-err'
        }

        const openMenuAt = (x, y) => {
          if (typeof showProviderMenu === 'function') showProviderMenu(x, y)
        }
        const onContextMenu = (event) => {
          event.preventDefault()
          event.stopPropagation()
          const rect = event.currentTarget.getBoundingClientRect()
          const keyboardless = event.clientX === 0 && event.clientY === 0
          openMenuAt(keyboardless ? rect.left : event.clientX, keyboardless ? rect.bottom : event.clientY)
        }
        const onKeyDown = (event) => {
          if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            event.preventDefault()
            const rect = event.currentTarget.getBoundingClientRect()
            openMenuAt(rect.left, rect.bottom)
          }
        }

        const children = rail
          ? [pending
            ? h(SpinnerGlyph, { key: 'spin', size: 13 })
            : h('span', {
              key: 'rail',
              className: `bb-rail${amount && signedIn ? '' : ' is-muted'}${low && !broken ? ' is-low' : ''}`,
            }, amount ? compactAmount : display)]
          : [
            h('span', { key: 'main', className: 'bb-main' },
              pending
                ? h(SpinnerGlyph, { key: 'spin', size: 15 })
                : settled
                  ? h(CheckGlyph, { key: 'check', size: 15 })
                  : h(WalletGlyph, { key: 'glyph', size: 16, low: Boolean(low) }),
              h('span', { key: 'label', className: `bb-label${labelClass}` }, label)),
            h('span', {
              key: `amount-${display}`,
              className: `bb-amount${amount && signedIn ? '' : ' is-muted'}${low && !broken ? ' is-low' : ''}`,
            }, display),
            h('span', { key: 'dot', className: `bb-dot is-${dotTone}` }),
          ]

        return h(Fragment, null,
          h('style', { key: 'css' }, CSS),
          h('span', { className: 'bb-wrap', ref: rootRef },
            h('button', {
              type: 'button',
              className: `bb-btn${rail ? ' is-rail' : ''}${pending ? ' is-refreshing' : ''}`
                + `${settled ? ' is-done' : ''}${broken ? ' is-fail' : ''}${low && !pending ? ' is-low' : ''}`,
              title,
              'aria-label': aria,
              'aria-busy': pending ? 'true' : 'false',
              'aria-haspopup': 'menu',
              'data-balance-badge': true,
              'data-tone': dotTone,
              'data-flash': flash,
              'data-provider': providerId || undefined,
              onClick: refresh,
              onContextMenu,
              onKeyDown,
            }, children)))
      }
    }

    // ── composer banner ─────────────────────────────────────────────────────
    function createBanner(locale, store, thresholdStore) {
      return function BalanceBanner() {
        useLocaleRevision(locale)
        const t = (key, vars) => translate(locale, key, vars)
        const state = useStore(store)
        const threshold = useStore(thresholdStore)
        const low = lowState(state.data, threshold)
        const active = Boolean(low)
        const [dismissed, setDismissed] = useState(false)

        useEffect(() => {
          if (!active) setDismissed(false)
        }, [active])

        if (!low || dismissed) return null

        const topUp = state.data && state.data.links ? state.data.links.topUpUrl : ''
        return h(Fragment, null,
          h('style', { key: 'css' }, CSS),
          h('div', { className: 'bb-banner-shell' },
            h('div', { className: 'bb-banner', role: 'status' },
              h(WarnGlyph, { key: 'icon' }),
              h('div', { className: 'bb-banner-body' },
                h('div', { className: 'bb-banner-title' }, t('low')),
                h('div', { className: 'bb-banner-text' },
                  t('lowBody', {
                    amount: fmtMoney(low.currency, low.total),
                    limit: fmtMoney(low.currency, low.threshold),
                  }))),
              topUp
                ? h('a', {
                  key: 'topup',
                  className: 'bb-banner-link',
                  href: topUp,
                  target: '_blank',
                  rel: 'noreferrer noopener',
                }, t('topUp'))
                : null,
              h('button', {
                key: 'close',
                type: 'button',
                className: 'bb-banner-close',
                'aria-label': t('dismiss'),
                title: t('dismiss'),
                onClick: () => setDismissed(true),
              }, '×'))))
      }
    }

    // ── settings row ────────────────────────────────────────────────────────
    function createThresholdRow(locale, thresholdStore) {
      return function ThresholdRow() {
        useLocaleRevision(locale)
        const t = (key, vars) => translate(locale, key, vars)
        const threshold = useStore(thresholdStore)
        const [draft, setDraft] = useState(String(threshold))

        useEffect(() => {
          setDraft(String(threshold))
        }, [threshold])

        const commit = () => {
          const number = Number(draft)
          if (Number.isFinite(number) && number >= 0) {
            thresholdStore.set(number)
            setDraft(String(thresholdStore.get()))
          } else {
            setDraft(String(thresholdStore.get()))
          }
        }

        return h(Fragment, null,
          h('style', { key: 'css' }, CSS),
          h('div', { className: 'bb-row' },
            h('div', { className: 'bb-row-main' },
              h('div', { className: 'bb-row-title' }, t('threshold')),
              h('div', { className: 'bb-row-hint' },
                threshold > 0 ? t('thresholdHint') : t('thresholdOff'))),
            h('div', { className: 'bb-row-control' },
              h('span', { className: 'bb-row-currency' }, '¥'),
              h('input', {
                className: 'bb-input',
                type: 'number',
                min: '0',
                step: '1',
                inputMode: 'decimal',
                value: draft,
                'aria-label': t('threshold'),
                onChange: (event) => setDraft(event.target.value),
                onBlur: commit,
                onKeyDown: (event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    event.currentTarget.blur()
                  }
                },
              }))))
      }
    }

    // ── plugin ──────────────────────────────────────────────────────────────
    function apply(ctx) {
      const service = (name) => {
        try {
          const viaGet = typeof ctx.get === 'function' ? ctx.get(name) : undefined
          if (viaGet) return viaGet
        } catch {
          /* fall through to the direct property */
        }
        try {
          return ctx[name]
        } catch {
          return undefined
        }
      }
      const effect = (callback, label) => {
        try {
          if (typeof ctx.effect === 'function') return ctx.effect(callback, label)
        } catch {
          /* fall through to a direct call */
        }
        const off = callback()
        return typeof off === 'function' ? off : () => {}
      }

      const locale = service('locale')

      if (locale && typeof locale.register === 'function') {
        effect(() => {
          const disposers = []
          const registered = new Set()
          const add = (id, dictionary) => {
            if (registered.has(id)) return
            registered.add(id)
            try {
              const off = locale.register(NS, id, dictionary)
              if (typeof off === 'function') disposers.push(off)
            } catch {
              registered.delete(id)
            }
          }
          add('en', DICT.en)
          add('zh', DICT.zh)
          try {
            const snapshot = locale.getLocale()
            for (const definition of (snapshot && snapshot.locales) || []) {
              if (!definition || !definition.id) continue
              const lang = pickLang(definition.id)
              if (definition.id !== lang) add(definition.id, DICT[lang])
            }
          } catch {
            /* the snapshot is advisory */
          }
          return () => {
            for (const off of disposers) {
              try { off() } catch { /* already disposed */ }
            }
          }
        }, 'balance-badge: dictionaries')
      }

      const t = (key, vars) => translate(locale, key, vars)
      const slots = service('slots')
      if (!slots) {
        console.error('[balance-badge] the slot service is missing; the badge cannot be registered')
        return
      }

      const store = createBalanceStore(locale)
      const thresholdStore = createThresholdStore()

      let disposeMenu = null
      let menuHost = null
      const ensureProviderMenu = () => {
        let contextMenus = null
        try {
          contextMenus = service('contextMenus')
        } catch {
          contextMenus = null
        }
        if (!contextMenus || typeof contextMenus.open !== 'function') return null
        if (menuHost !== contextMenus) {
          if (typeof disposeMenu === 'function') {
            try { disposeMenu() } catch { /* stale registry */ }
          }
          disposeMenu = null
          menuHost = contextMenus
        }
        if (!disposeMenu && typeof contextMenus.register === 'function') {
          try {
            disposeMenu = contextMenus.register({
              id: 'balance-badge.providers',
              target: 'balance-badge.provider',
              order: 0,
              resolve: async () => {
                const list = await store.loadProviders()
                const selected = store.get().providerId
                if (!Array.isArray(list) || list.length === 0) {
                  return [{ id: 'empty', label: t('noProviders'), disabled: true }]
                }
                const providerNames = list.map((provider) => providerDisplayName(provider, t))
                const maxProviderWidth = Math.max(...providerNames.map(textDisplayWidth))
                const providerRows = list.map((provider, index) => {
                  const name = providerNames[index]
                  const checkGap = '\u00a0'.repeat(Math.max(0, maxProviderWidth - textDisplayWidth(name)) + 2)
                  return {
                    id: `provider:${provider.id}`,
                    label: provider.id === selected ? `${name}${checkGap}✓` : name,
                    run: () => store.selectProvider(provider.id),
                  }
                })
                const webLinks = []
                const seenUrls = new Set()
                for (const provider of list) {
                  const url = providerWebUrl(provider)
                  if (!url || seenUrls.has(url)) continue
                  seenUrls.add(url)
                  webLinks.push({
                    id: `provider-web:${provider.id}`,
                    label: providerWebLabel(provider, t),
                    ...(webLinks.length === 0 ? { separatorBefore: true } : {}),
                    run: () => openExternalUrl(url),
                  })
                }
                return providerRows.concat(webLinks)
              },
            })
          } catch {
            disposeMenu = null
          }
        }
        return contextMenus
      }

      effect(() => () => {
        if (typeof disposeMenu === 'function') {
          try { disposeMenu() } catch { /* already disposed */ }
          disposeMenu = null
        }
        menuHost = null
      }, 'balance-badge: provider menu')

      ensureProviderMenu()

      const showProviderMenu = (x, y) => {
        const contextMenus = ensureProviderMenu()
        if (!contextMenus) return
        try {
          contextMenus.open({ kind: 'balance-badge.provider', value: {} }, { x, y })
        } catch {
          /* the shell may be tearing down */
        }
      }

      const Action = createAction(locale, store, thresholdStore, showProviderMenu)
      const Banner = createBanner(locale, store, thresholdStore)
      const ThresholdRow = createThresholdRow(locale, thresholdStore)

      slots.inject('sidebar.footer.action', () => slots.register({
        name: 'sidebar.footer.action',
        id: ACTION_ID,
        order: -1,
        label: () => t('nav'),
      }, Action))

      slots.inject('conversation.input.dock', () => slots.register({
        name: 'conversation.input.dock',
        id: BANNER_ID,
        order: 5,
      }, Banner))

      slots.inject('settings.general.item', () => slots.register({
        name: 'settings.general.item',
        id: SETTINGS_ID,
        order: 25,
        label: () => t('threshold'),
      }, ThresholdRow))
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
