// Cookie-free product, search, click, latency, and source telemetry for congress.govdataatlas.com.
// Wrapped in an IIFE exposing one prefixed symbol so ESM concatenation in src/write.ts never collides.
export const __civicTrack = (() => {
  const ENDPOINT = 'https://govdataatlas.com/api/e';
  const PROD_HOST = 'congress.govdataatlas.com';
  const DEFAULT_SETTLE_MS = 1500;
  const ALLOWED_EVENTS = new Set(['view_open', 'search', 'result_click', 'action', 'data_perf', 'client_error']);
  const RESULT_COUNT_EVENTS = new Set(['search', 'action']);

  const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]+/g;
  const URL_IN_TEXT_RE = /https?:\/\/\S+/i;
  const STANDALONE_ZIP_RE = /^(\d{3})\d{2}(?:[-\s]\d{4})?$/;
  const KEYED_ZIP_RE = /\b(zip(?:code)?[=:\s]+)(\d{3})\d{2}(?:[-\s]?\d{4})?\b/g;
  const EMBEDDED_ZIP4_RE = /\b(\d{3})\d{2}-\d{4}\b/g;
  const EMAIL_RE = /(?<![a-z0-9._%+-])[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/g;
  const SSN_DASH_RE = /\b\d{3}-\d{2}-\d{4}\b/g;
  const SSN_PLAIN_RE = /\b\d{9}\b/g;
  const PHONE_RE = /(?<!\d)(?:\+?1[-.\s]?)?(?:\([2-9]\d{2}\)[-.\s]?|[2-9]\d{2}[-.\s]?)[2-9]\d{2}[-.\s]?\d{4}(?!\d)/g;
  const STREET_ADDR_RE = /\b(\d{1,5})((?:\s+[a-z0-9.'-]+){1,4})\s+(st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|ct|court|way|pl|place|pkwy|parkway|cir|circle|ter|terrace|trl|trail)\b\.?/g;
  const IPV4_HOST_RE = /^\d+(?:\.\d+){3}$/;

  const AMBIGUOUS_SUFFIXES = new Set(['place', 'court', 'drive', 'way', 'trail']);
  const CIVIC_WORDS = new Set('polling voting election elections supreme district federal appeals circuit tax bankruptcy claims military municipal superior appellate registration voter voters ballot paper audit budget rights reform bill act hearing hearings congress senate house'.split(' '));
  const CROSS_SITE = new Set(['govdataatlas.com', 'spicygov.ai', 'vote.civictechdc.org', 'civictechdc.org', 'civictechdc.github.io', 'ref.formspec.org']);
  const AI_HOSTS = new Set(['chatgpt.com', 'chat.openai.com', 'claude.ai', 'perplexity.ai', 'gemini.google.com', 'copilot.microsoft.com']);
  const SEARCH_HOSTS = new Set(['bing.com', 'duckduckgo.com', 'search.yahoo.com', 'yahoo.com', 'search.brave.com', 'kagi.com', 'ecosia.org', 'startpage.com', 'baidu.com']);
  const SOCIAL_HOSTS = new Set(['t.co', 'x.com', 'twitter.com', 'bsky.app', 'reddit.com', 'news.ycombinator.com', 'linkedin.com', 'facebook.com', 'threads.net', 'youtube.com', 'youtu.be', 'instagram.com']);

  const defaultNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  const sanitizeText = (raw, maxLen) => (typeof raw === 'string' ? raw.replace(CONTROL_CHARS_RE, ' ').trim().replace(/\s+/g, ' ').slice(0, maxLen).trimEnd() : '');
  const matchesDomain = (host, base) => host === base || host.endsWith(`.${base}`);
  const isCrossSiteHost = (host) => CROSS_SITE.has(host) || host.endsWith('.govdataatlas.com') || host.endsWith('.spicygov.ai');

  function extractSafeUrlHost(urlText) {
    let host = '';
    try { host = new URL(urlText).hostname.toLowerCase(); } catch {
      host = urlText.replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '').replace(/^.*@/, '').replace(/:\d+$/, '').toLowerCase();
    }
    if (!host || host.includes(':') || IPV4_HOST_RE.test(host)) return '[redacted]';
    const clean = host.replace(/[^a-z0-9.-]/g, '').replace(/\.+$/, '');
    return clean && !IPV4_HOST_RE.test(clean) ? `url:${clean}`.slice(0, 120) : '[redacted]';
  }

  function redactStreet(match, _num, mid, suffix) {
    return AMBIGUOUS_SUFFIXES.has(suffix) && mid.trim().split(/\s+/).some((w) => CIVIC_WORDS.has(w)) ? match : '[redacted]';
  }

  /** Defense-in-depth PII, URL, and ZIP scrubber preserving civic identifiers and phrases. */
  function scrubQuery(raw) {
    if (typeof raw !== 'string') return '';
    let text = raw.replace(CONTROL_CHARS_RE, ' ').trim().replace(/\s+/g, ' ').toLowerCase();
    if (!text) return '';
    const urlMatch = URL_IN_TEXT_RE.exec(text);
    if (urlMatch) return extractSafeUrlHost(urlMatch[0]);
    const zipMatch = STANDALONE_ZIP_RE.exec(text);
    if (zipMatch) return `zip:${zipMatch[1]}xx`;
    text = text.replace(KEYED_ZIP_RE, '$1$2xx').replace(EMBEDDED_ZIP4_RE, 'zip:$1xx');
    if (text.includes('@')) text = text.replace(EMAIL_RE, '[redacted]');
    return text.replace(SSN_DASH_RE, '[redacted]').replace(SSN_PLAIN_RE, '[redacted]').replace(PHONE_RE, '[redacted]').replace(STREET_ADDR_RE, redactStreet).replace(/\s+/g, ' ').trim().slice(0, 120).trimEnd();
  }

  function stripBase(pathname, base = '/') {
    let path = `/${(typeof pathname === 'string' ? pathname.split(/[?#]/)[0] : '').replace(/^\/+/, '').replace(/\/{2,}/g, '/')}`;
    if (typeof base === 'string' && base.length > 1) {
      const prefix = `/${base.replace(/^\/+|\/+$/g, '')}`;
      if (path === prefix || path === `${prefix}/`) return '/';
      if (path.startsWith(`${prefix}/`)) path = path.slice(prefix.length);
    }
    return path;
  }

  const CONGRESS_RE = /^\d{2,3}$/;
  const BILL_SEG_RE = /^(?:hr|s|hjres|sjres|hconres|sconres|hres|sres)\d+$/;
  const HEARING_ID_RE = /^\d+$/;
  const LAWMAKER_ID_RE = /^[A-Z]\d{6}$/;
  const SLUG_RE = /^[a-z][a-z0-9-]*$/;
  const VOTE_SEG_RE = /^[a-z0-9][a-z0-9-]*$/;

  /** Maps a static site pathname into a low-cardinality route_template, surface, and validated public item_id. */
  function classifyRoute(pathname, base = '/') {
    const segs = stripBase(pathname, base).split('/').filter(Boolean);
    if (!segs.length) return { route_template: '/', surface: 'home', item_id: '' };
    const [a, b, c] = segs;
    if (a === 'bills') {
      if (segs.length === 1) return { route_template: '/bills/', surface: 'bills', item_id: '' };
      if (segs.length === 2) return { route_template: '/bills/:congress', surface: 'bills', item_id: CONGRESS_RE.test(b) ? b : '' };
      return { route_template: '/bills/:congress/:id', surface: 'bill', item_id: CONGRESS_RE.test(b) && BILL_SEG_RE.test(c) ? `${b}/${c}` : '' };
    }
    if (a === 'hearings') {
      if (segs.length === 1) return { route_template: '/hearings/', surface: 'hearings', item_id: '' };
      if (CONGRESS_RE.test(b)) return { route_template: '/hearings/:congress', surface: 'hearings', item_id: b };
      return { route_template: '/hearings/:id', surface: 'hearing', item_id: HEARING_ID_RE.test(b) ? b : '' };
    }
    if (a === 'lawmakers') {
      if (segs.length === 1) return { route_template: '/lawmakers/', surface: 'lawmakers', item_id: '' };
      return { route_template: '/lawmakers/:id', surface: 'lawmaker', item_id: LAWMAKER_ID_RE.test(b) ? b : '' };
    }
    if (a === 'topics') {
      if (segs.length === 1) return { route_template: '/topics/', surface: 'topics', item_id: '' };
      if (segs.length === 2) return { route_template: '/topics/:slug', surface: 'topic', item_id: SLUG_RE.test(b) ? b : '' };
      return { route_template: '/topics/:slug/:congress', surface: 'topic', item_id: SLUG_RE.test(b) && CONGRESS_RE.test(c) ? `${b}/${c}` : '' };
    }
    if (a === 'findings') {
      if (segs.length === 1) return { route_template: '/findings/', surface: 'findings', item_id: '' };
      if (segs.length === 2) return { route_template: '/findings/:congress', surface: 'findings', item_id: CONGRESS_RE.test(b) ? b : '' };
      return { route_template: '/findings/:congress/:slug', surface: 'finding', item_id: CONGRESS_RE.test(b) && SLUG_RE.test(c) ? `${b}/${c}` : '' };
    }
    if (a === 'committees') {
      if (segs.length === 1) return { route_template: '/committees/', surface: 'committees', item_id: '' };
      return { route_template: '/committees/:slug', surface: 'committee', item_id: SLUG_RE.test(b) ? b : '' };
    }
    if (a === 'votes') {
      if (segs.length === 1) return { route_template: '/votes/', surface: 'votes', item_id: '' };
      if (segs.length === 2) return { route_template: '/votes/:congress', surface: 'votes', item_id: CONGRESS_RE.test(b) ? b : '' };
      const d = segs[3] || '';
      return {
        route_template: '/votes/:congress/:chamber/:roll',
        surface: 'vote',
        item_id: CONGRESS_RE.test(b) && (c === 'house' || c === 'senate') && VOTE_SEG_RE.test(d) ? `${b}/${c}/${d}` : '',
      };
    }
    if (a === 'search') return { route_template: '/search/', surface: 'search', item_id: '' };
    if (a === 'how-we-know') return { route_template: '/how-we-know/', surface: 'how', item_id: '' };
    if (a === '404.html') return { route_template: '/404', surface: 'not_found', item_id: '' };
    return { route_template: '/other', surface: 'other', item_id: '' };
  }

  /** Classifies document.referrer into a coarse privacy-safe bucket. */
  function classifyReferrer(referrer, currentHost = PROD_HOST) {
    if (typeof referrer !== 'string' || !referrer.trim()) return 'direct';
    let host;
    try { host = new URL(referrer).hostname.toLowerCase().replace(/^www\./, ''); } catch { return 'external'; }
    if (!host) return 'external';
    const own = (typeof currentHost === 'string' && currentHost ? currentHost : PROD_HOST).toLowerCase().replace(/^www\./, '');
    if (host === own) return 'internal';
    if (isCrossSiteHost(host)) return 'cross_site';
    if (AI_HOSTS.has(host)) return 'ai';
    if (SEARCH_HOSTS.has(host) || /^(?:google|yandex)\.[a-z.]+$/.test(host)) return 'search';
    if (SOCIAL_HOSTS.has(host) || ['reddit.com', 'facebook.com', 'instagram.com', 'youtube.com'].some((d) => matchesDomain(host, d)) || host.startsWith('mastodon.')) return 'social';
    if (host.endsWith('.gov') || host.endsWith('.mil')) return 'gov';
    return 'external';
  }

  /** Classifies an outbound anchor click into play_video, cross_site, or outbound_source. */
  function classifyOutbound(urlOrHref, anchorText = '') {
    let host = '';
    try { host = (urlOrHref instanceof URL ? urlOrHref : new URL(String(urlOrHref))).hostname.toLowerCase().replace(/^www\./, ''); } catch { return 'outbound_source'; }
    const label = typeof anchorText === 'string' ? anchorText.trim().toLowerCase() : '';
    if (host === 'youtu.be' || ['youtube.com', 'youtube-nocookie.com', 'vimeo.com', 'c-span.org'].some((d) => matchesDomain(host, d)) || /^(?:watch|recording|video)\b/.test(label)) return 'play_video';
    return isCrossSiteHost(host) ? 'cross_site' : 'outbound_source';
  }

  /** Extracts result_kind and normalized relative path item_id from a search/list result link. */
  function classifyResultLink(rawHref, base = '/') {
    const href = typeof rawHref === 'string' ? rawHref : '';
    let pathname = '/';
    let hash = '';
    try {
      const parsed = new URL(href, 'https://congress.govdataatlas.com/');
      pathname = stripBase(parsed.pathname, base);
      hash = parsed.hash || '';
    } catch { pathname = stripBase(href, base); }
    const first = pathname.split('/').filter(Boolean)[0] ?? '';
    const kinds = { bills: 'bill', hearings: 'hearing', committees: 'committee', lawmakers: 'lawmaker', findings: 'finding', topics: 'topic' };
    const result_kind = hash.startsWith('#vote-') || first === 'votes' ? 'vote' : (kinds[first] ?? 'other');
    return { result_kind, item_id: `${pathname}${hash.startsWith('#vote-') ? hash : ''}`.slice(0, 96) };
  }

  /** Generates an ephemeral 16-char hex ID correlating a single search with its result clicks. */
  function newSearchId() {
    try {
      if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        const buf = new Uint8Array(8);
        crypto.getRandomValues(buf);
        return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch {}
    let out = '';
    while (out.length < 16) out += Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
    return out.slice(0, 16);
  }

  function preparePayload(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const event = typeof raw.event === 'string' ? raw.event.trim() : '';
    if (!ALLOWED_EVENTS.has(event)) return null;
    const clean = { event };
    for (const [k, max] of [['surface', 48], ['route_template', 96], ['item_id', 96], ['engine_path', 40], ['result_kind', 32], ['action_name', 40], ['status', 32], ['referrer_kind', 64]]) {
      const s = sanitizeText(raw[k], max);
      if (s) clean[k] = s;
    }
    if (event === 'search') {
      const q = scrubQuery(typeof raw.query_norm === 'string' ? raw.query_norm : raw.query);
      if (q) clean.query_norm = q;
    }
    if (typeof raw.search_id === 'string') {
      const sid = raw.search_id.replace(/[^A-Za-z0-9-]/g, '').slice(0, 16);
      if (sid) clean.search_id = sid;
    }
    if (typeof raw.filters === 'string') {
      const f = scrubQuery(raw.filters);
      if (f) clean.filters = f;
    }
    const fin = (v) => typeof v === 'number' && Number.isFinite(v);
    if (fin(raw.latency_ms) && raw.latency_ms >= 0) clean.latency_ms = Math.round(raw.latency_ms);
    if (RESULT_COUNT_EVENTS.has(event) && fin(raw.result_count) && raw.result_count >= 0) clean.result_count = Math.trunc(raw.result_count);
    if (fin(raw.rank) && raw.rank > 0) clean.rank = Math.trunc(raw.rank);
    if (fin(raw.bytes) && raw.bytes >= 0) clean.bytes = Math.round(raw.bytes);
    if (fin(raw.http_status) && raw.http_status >= 0) clean.http_status = Math.min(Math.trunc(raw.http_status), 999);
    return clean;
  }

  /** Creates a testable telemetry tracker bound to a host gate and sendBeacon transport. */
  function createTracker(options = {}) {
    const endpoint = options.endpoint ?? ENDPOINT;
    const prodHost = options.prodHost ?? PROD_HOST;
    const getLocation = options.getLocation ?? (() => (typeof location !== 'undefined' ? location : null));
    const getNavigator = options.getNavigator ?? (() => (typeof navigator !== 'undefined' ? navigator : null));
    const now = options.now ?? defaultNow;
    const defaultSettleMs = options.settleMs ?? DEFAULT_SETTLE_MS;
    const defaultSetTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    const defaultClearTimer = options.clearTimer ?? ((id) => clearTimeout(id));

    function isEnabled() {
      try { return Boolean(getLocation()?.hostname === prodHost); } catch { return false; }
    }

    function send(payload) {
      if (!isEnabled()) return false;
      try {
        const nav = getNavigator();
        if (!nav || typeof nav.sendBeacon !== 'function') return false;
        const clean = preparePayload(payload);
        return clean ? Boolean(nav.sendBeacon(endpoint, JSON.stringify(clean))) : false;
      } catch { return false; }
    }

    /** Anti-storm search controller: emits only on submit, initial ?q=, 1500ms idle settle, or flush-on-click. */
    function createSearchSession(sessionOpts = {}) {
      const settleMs = sessionOpts.settleMs ?? defaultSettleMs;
      const clock = sessionOpts.now ?? now;
      const setTimer = sessionOpts.setTimer ?? defaultSetTimer;
      const clearTimer = sessionOpts.clearTimer ?? defaultClearTimer;
      let timer = null;
      let pending = null;
      let active = null;
      let lastSentKey = '';

      const cancelTimer = () => { if (timer !== null) { clearTimer(timer); timer = null; } };
      const clear = () => { cancelTimer(); pending = null; active = null; lastSentKey = ''; };

      function emitPending() {
        cancelTimer();
        if (!pending) return active;
        const item = pending;
        pending = null;
        if (item.key !== lastSentKey) {
          send(item.payload);
          lastSentKey = item.key;
          active = { key: item.key, search_id: item.search_id, settledAt: item.recordedAt };
        }
        return active;
      }

      function recordSearch(info) {
        const rawQuery = typeof info?.query === 'string' ? info.query.trim() : '';
        if (rawQuery.length < 2) { clear(); return null; }
        const queryNorm = scrubQuery(rawQuery);
        if (!queryNorm) { clear(); return null; }
        const surface = typeof info.surface === 'string' ? info.surface : '';
        const filters = typeof info.filters === 'string' ? scrubQuery(info.filters) : '';
        const key = `${surface}\0${queryNorm}\0${filters}`;
        if (active && active.key === key && lastSentKey === key) {
          cancelTimer();
          pending = null;
          return active;
        }
        cancelTimer();
        const searchId = pending && pending.key === key ? pending.search_id : newSearchId();
        const resultCount = typeof info.result_count === 'number' && Number.isFinite(info.result_count) && info.result_count >= 0 ? Math.trunc(info.result_count) : 0;
        const recordedAt = clock();
        const payload = {
          event: 'search', surface, route_template: info.route_template || '/', query_norm: queryNorm,
          result_count: resultCount, status: resultCount === 0 ? 'zero' : 'ok',
          latency_ms: Math.max(0, Math.round(info.latency_ms || 0)),
          engine_path: info.engine_path || 'static-index', search_id: searchId, ...(filters ? { filters } : {}),
        };
        pending = { payload, key, search_id: searchId, recordedAt };
        if (info.immediate) return emitPending();
        timer = setTimer(() => { timer = null; emitPending(); }, settleMs);
        return { key, search_id: searchId, settledAt: recordedAt };
      }

      return { record: recordSearch, flush: () => (pending ? emitPending() : active), clear };
    }

    return { isEnabled, send, createSearchSession, scrubQuery, classifyRoute, classifyReferrer, classifyOutbound, classifyResultLink, newSearchId };
  }

  return { ...createTracker(), ENDPOINT, PROD_HOST, createTracker };
})();
