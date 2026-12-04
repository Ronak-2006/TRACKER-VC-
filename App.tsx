import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  Activity, ArrowUpRight, Bell, BellRing, BriefcaseBusiness, Check,
  ChevronDown, CircleHelp, Clock3, ExternalLink, Filter, Globe2, MapPin,
  Plus, Radio, RefreshCw, Search, Settings2, ShieldCheck, Sparkles, Trash2, X,
} from 'lucide-react'
import './App.css'

type Feed = { id: string; label: string; url: string }
type Opportunity = { title: string; link: string; description: string; publishedAt: string; source: string }
type ScanResult = { source: string; items: Opportunity[]; error: string }

const DEFAULT_FEEDS: Feed[] = [
  { id: 'india-search', label: 'India hiring watch', url: 'https://news.google.com/rss/search?q=%28%22VC+internship%22+OR+%22venture+capital+intern%22+OR+%22investment+intern%22+OR+%22VC+hiring%22+OR+%22venture+capital+hiring%22%29+India&hl=en-IN&gl=IN&ceid=IN%3Aen' },
  { id: 'remote-search', label: 'Global & remote watch', url: 'https://news.google.com/rss/search?q=%28%22VC+internship%22+OR+%22venture+capital+intern%22+OR+%22investment+intern%22+OR+%22VC+hiring%22+OR+%22venture+capital+hiring%22%29+%28remote+OR+global%29&hl=en&gl=US&ceid=US%3Aen' },
]
const DEFAULT_TERMS = 'venture capital intern, vc internship, investment intern, venture fellow, venture capital analyst intern, vc hiring, venture capital hiring'
const FEEDS_KEY = 'venture-scout-feeds'
const TERMS_KEY = 'venture-scout-terms'
const POLL_KEY = 'venture-scout-poll-seconds'
const SEEN_KEY = 'venture-scout-seen'
const UNREAD_KEY = 'venture-scout-unread'

function readStorage<T>(key: string, fallback: T): T {
  try { const stored = localStorage.getItem(key); return stored ? JSON.parse(stored) as T : fallback } catch { return fallback }
}
function makeId(item: Opportunity) { return item.link || `${item.title}|${item.source}` }
function cleanText(value: string) { return new DOMParser().parseFromString(value, 'text/html').body.textContent?.replace(/\s+/g, ' ').trim() || '' }
function relativeDate(value: string) {
  if (!value) return 'Date unavailable'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Date unavailable'
  const minutes = Math.floor(Math.max(0, Date.now() - date.getTime()) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  if (minutes < 1_440) return `${Math.floor(minutes / 60)}h ago`
  return `${Math.floor(minutes / 1_440)}d ago`
}
function isRelevant(item: Opportunity, terms: string) {
  const corpus = `${item.title} ${cleanText(item.description)} ${item.source}`.toLowerCase()
  const words = terms.split(',').map((term) => term.trim().toLowerCase()).filter(Boolean)
  return words.length === 0 || words.some((term) => corpus.includes(term))
}
function isRecent(item: Opportunity) {
  const timestamp = Date.parse(item.publishedAt)
  return Number.isNaN(timestamp) || Date.now() - timestamp <= 90 * 24 * 60 * 60 * 1_000
}

function App() {
  const [feeds, setFeeds] = useState<Feed[]>(() => readStorage(FEEDS_KEY, DEFAULT_FEEDS))
  const [terms, setTerms] = useState(() => localStorage.getItem(TERMS_KEY) || DEFAULT_TERMS)
  const [pollSeconds, setPollSeconds] = useState(() => readStorage(POLL_KEY, 30))
  const [items, setItems] = useState<Opportunity[]>([])
  const [feedResults, setFeedResults] = useState<ScanResult[]>([])
  const [checkedAt, setCheckedAt] = useState('')
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'new'>('all')
  const [unreadIds, setUnreadIds] = useState<Set<string>>(() => new Set(readStorage(UNREAD_KEY, [] as string[])))
  const [notifications, setNotifications] = useState(() => typeof Notification !== 'undefined' && Notification.permission === 'granted')
  const [showSettings, setShowSettings] = useState(false)
  const [showAddFeed, setShowAddFeed] = useState(false)
  const [toast, setToast] = useState('')
  const isFirstScan = useRef(true)
  const seen = useRef<Set<string>>(new Set(readStorage(SEEN_KEY, [] as string[])))

  useEffect(() => { localStorage.setItem(FEEDS_KEY, JSON.stringify(feeds)) }, [feeds])
  useEffect(() => { localStorage.setItem(TERMS_KEY, terms) }, [terms])
  useEffect(() => { localStorage.setItem(POLL_KEY, JSON.stringify(pollSeconds)) }, [pollSeconds])
  useEffect(() => { localStorage.setItem(UNREAD_KEY, JSON.stringify([...unreadIds])) }, [unreadIds])

  const scan = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const response = await fetch('/api/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ feeds: feeds.map((feed) => feed.url) }) })
      if (!response.ok) throw new Error('The scanner could not reach the feed service.')
      const data = await response.json() as { results: ScanResult[]; checkedAt: string }
      const all = data.results.flatMap((result, index) => result.items.map((item) => ({ ...item, source: feeds[index]?.label || result.source })))
      const unique = [...new Map(all.map((item) => [makeId(item), item])).values()]
        .filter((item) => isRelevant(item, terms) && isRecent(item))
        .sort((a, b) => new Date(b.publishedAt || 0).getTime() - new Date(a.publishedAt || 0).getTime())
      const fresh = unique.filter((item) => !seen.current.has(makeId(item)))
      if (!isFirstScan.current) {
        setUnreadIds((current) => new Set([...current, ...fresh.map(makeId)]))
        if (notifications && typeof Notification !== 'undefined') fresh.slice(0, 4).forEach((item) => {
          const notice = new Notification('New VC internship match', { body: `${item.title} · ${item.source}`, icon: '/favicon.svg', tag: makeId(item) })
          notice.onclick = () => { window.focus(); window.open(item.link, '_blank', 'noopener,noreferrer') }
        })
      }
      unique.forEach((item) => seen.current.add(makeId(item)))
      localStorage.setItem(SEEN_KEY, JSON.stringify([...seen.current].slice(-1_000)))
      setItems(unique)
      setFeedResults(data.results)
      setCheckedAt(data.checkedAt)
      isFirstScan.current = false
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Something went wrong while scanning.')
    } finally { setLoading(false) }
  }, [feeds, terms, notifications])

  useEffect(() => {
    const initialScan = window.setTimeout(() => { void scan() }, 0)
    const timer = window.setInterval(() => { void scan(true) }, pollSeconds * 1_000)
    return () => { window.clearTimeout(initialScan); window.clearInterval(timer) }
  }, [scan, pollSeconds])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 4_000)
    return () => window.clearTimeout(timer)
  }, [toast])

  const visibleItems = useMemo(() => items.filter((item) => {
    const matchesQuery = `${item.title} ${cleanText(item.description)} ${item.source}`.toLowerCase().includes(query.toLowerCase())
    return matchesQuery && (filter === 'all' || unreadIds.has(makeId(item)))
  }), [items, query, filter, unreadIds])
  const errors = feedResults.filter((result) => result.error)
  const sourceCount = feedResults.filter((result) => !result.error).length
  const freshCount = unreadIds.size

  async function enableNotifications() {
    if (!('Notification' in window)) { setToast('This browser does not support desktop notifications.'); return }
    const permission = await Notification.requestPermission()
    const enabled = permission === 'granted'
    setNotifications(enabled)
    setToast(enabled ? 'Desktop alerts are on for this browser.' : 'Notifications were not allowed. You can enable them in browser settings.')
  }
  function addFeed(feed: Feed) {
    if (feeds.length >= 8) { setToast('You can monitor up to 8 feeds at a time.'); return }
    setFeeds((current) => [...current, feed])
    setShowAddFeed(false)
    setToast('Feed added. The next scan will check it.')
  }
  function removeUnread(id: string) { setUnreadIds((current) => { const next = new Set(current); next.delete(id); return next }) }

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Activity size={19} strokeWidth={2.5} /></div><span>venture<span className="brand-light">scout</span></span></div>
      <div className="workspace-label">WORKSPACE</div>
      <button className="nav-item active"><Radio size={17} /><span>Live monitor</span><span className="nav-dot" /></button>
      <button className="nav-item" onClick={() => setShowSettings(true)}><Settings2 size={17} /><span>Preferences</span></button>
      <div className="side-divider" />
      <div className="side-section-title"><span>YOUR WATCHLISTS</span><button aria-label="Add feed" onClick={() => setShowAddFeed(true)}><Plus size={16} /></button></div>
      {feeds.map((feed) => <div className="watch-row" key={feed.id}><span className="watch-bullet" /><span className="watch-name">{feed.label}</span><button aria-label={`Remove ${feed.label}`} onClick={() => setFeeds((current) => current.filter((entry) => entry.id !== feed.id))}><X size={14} /></button></div>)}
      <button className="add-watch" onClick={() => setShowAddFeed(true)}><Plus size={15} /> Add source</button>
      <div className="sidebar-bottom"><div className="privacy-card"><ShieldCheck size={17} /><div><strong>Private by design</strong><span>Your watchlist stays on this device.</span></div></div><div className="profile-row"><div className="avatar">VS</div><div className="profile-copy"><strong>Scout desk</strong><span>Personal workspace</span></div><ChevronDown size={16} className="profile-chevron" /></div></div>
    </aside>

    <main className="main-content">
      <header className="topbar"><div className="breadcrumb">Workspace <span>/</span> <strong>Live monitor</strong></div><div className="top-actions"><div className="live-pill"><span /> Monitoring active</div><button className={`icon-button ${notifications ? 'notification-on' : ''}`} title={notifications ? 'Desktop alerts enabled' : 'Enable desktop alerts'} onClick={enableNotifications}>{notifications ? <BellRing size={18} /> : <Bell size={18} />}</button><button className="settings-button" onClick={() => setShowSettings(true)}><Settings2 size={16} /><span>Settings</span></button></div></header>
      <div className="content-wrap">
        <section className="hero-row"><div><div className="eyebrow"><span className="eyebrow-mark"><Sparkles size={13} /></span> THE EARLY-MOVER EDGE</div><h1>Find your next <em>venture</em>.</h1><p className="hero-subtitle">A live radar for VC internships and early-career roles across India and remote-first teams.</p></div><div className="hero-actions"><button className="primary-button" onClick={() => setShowAddFeed(true)}><Plus size={17} /> Add a source</button><button className="secondary-button" onClick={() => void scan()}><RefreshCw size={16} className={loading ? 'spin' : ''} /> Scan now</button></div></section>
        <section className="metrics-grid" aria-label="Tracker status">
          <div className="metric-card"><div className="metric-top"><span>LIVE MATCHES</span><div className="metric-icon green"><BriefcaseBusiness size={16} /></div></div><div className="metric-value">{items.length}<span className="metric-trend"><ArrowUpRight size={14} /> live</span></div><div className="metric-foot">From your monitored sources</div></div>
          <div className="metric-card"><div className="metric-top"><span>NEW SINCE LAST VISIT</span><div className="metric-icon amber"><Sparkles size={16} /></div></div><div className="metric-value">{freshCount}<span className="metric-trend neutral">unread</span></div><div className="metric-foot">Opportunities you haven’t opened</div></div>
          <div className="metric-card"><div className="metric-top"><span>ACTIVE SOURCES</span><div className="metric-icon blue"><Globe2 size={16} /></div></div><div className="metric-value">{sourceCount}<span className="metric-muted"> / {feeds.length}</span></div><div className="metric-foot">India + global remote coverage</div></div>
          <div className="metric-card"><div className="metric-top"><span>CHECK FREQUENCY</span><div className="metric-icon purple"><Clock3 size={16} /></div></div><div className="metric-value">{pollSeconds}<span className="unit"> sec</span></div><div className="metric-foot">Last checked {checkedAt ? relativeDate(checkedAt) : 'just now'}</div></div>
        </section>
        <section className="monitor-banner"><div className="banner-pulse"><Radio size={18} /></div><div className="banner-copy"><strong>Your radar is on</strong><span>Watching {feeds.length} sources for venture internships, analyst roles & fellowships</span></div><div className="banner-meta"><span className="pulse-dot" /> AUTO-SCANNING EVERY {pollSeconds}S</div><button className="banner-settings" onClick={() => setShowSettings(true)}><Settings2 size={16} /></button></section>
        <section className="opportunities-section">
          <div className="section-head"><div><div className="section-title-line"><h2>Opportunity feed</h2><span className="count-badge">{visibleItems.length}</span></div><p>Fresh signals, before they hit everyone’s radar.</p></div><div className="feed-controls"><label className="search-box"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search roles, firms..." /></label><button className={`filter-button ${filter === 'new' ? 'selected' : ''}`} onClick={() => setFilter(filter === 'all' ? 'new' : 'all')}><Filter size={15} /> {filter === 'new' ? 'New only' : 'Filter'}<ChevronDown size={14} /></button></div></div>
          {errors.length > 0 && <div className="feed-warning"><CircleHelp size={17} /><span>{errors.length} source{errors.length > 1 ? 's' : ''} couldn’t be read. Check the source settings or try again later.</span><button onClick={() => setShowSettings(true)}>View details</button></div>}
          {loading && items.length === 0 ? <div className="loading-state"><span className="loader" /><strong>Scanning your radar...</strong><span>Checking public hiring signals across your sources.</span></div> : visibleItems.length > 0 ? <div className="opportunity-list">{visibleItems.map((item) => <OpportunityCard item={item} fresh={unreadIds.has(makeId(item))} onOpen={() => removeUnread(makeId(item))} key={makeId(item)} />)}</div> : <div className="empty-state"><div className="empty-icon"><Search size={22} /></div><strong>{items.length ? 'No matches for this view' : 'Your radar is warming up'}</strong><p>{items.length ? 'Try another search or switch off the new-only filter.' : 'We haven’t found a matching post yet. Add sources that publish VC roles, or check back after the next scan.'}</p><button className="text-button" onClick={() => setShowAddFeed(true)}>Add another source <ArrowUpRight size={15} /></button></div>}
          <div className="feed-footer"><span><span className="status-dot" /> {loading ? 'Scanning sources' : `Updated ${checkedAt ? new Date(checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}`}</span><button onClick={() => void scan()}><RefreshCw size={14} /> Refresh feed</button></div>
        </section>
        <section className="bottom-grid"><div className="tip-card"><div className="tip-icon"><Sparkles size={17} /></div><div><span className="tip-label">SCOUT TIP</span><strong>Get to the hiring manager before the post gets crowded.</strong><p>VC teams often share intern roles on their own feeds first. Add a Google Alerts RSS or firm careers feed to your radar.</p></div></div><div className="coverage-card"><div className="coverage-title"><span>RADAR COVERAGE</span><button onClick={() => setShowSettings(true)}>Manage <ArrowUpRight size={13} /></button></div><div className="coverage-row"><span><MapPin size={14} /> India</span><span className="coverage-active">ACTIVE</span></div><div className="coverage-row"><span><Globe2 size={14} /> Global remote</span><span className="coverage-active">ACTIVE</span></div></div></section>
        <footer className="disclaimer"><ShieldCheck size={14} /> Public RSS sources only. Upstream feeds control when posts appear; polling frequency cannot make an unpublished post visible sooner.</footer>
      </div>
    </main>
    {showSettings && <SettingsModal feeds={feeds} terms={terms} setTerms={setTerms} pollSeconds={pollSeconds} setPollSeconds={setPollSeconds} results={feedResults} onClose={() => setShowSettings(false)} onRemove={(id) => setFeeds((current) => current.filter((feed) => feed.id !== id))} />}
    {showAddFeed && <AddFeedModal onClose={() => setShowAddFeed(false)} onAdd={addFeed} />}
    {toast && <div className="toast"><Check size={16} /> {toast}<button aria-label="Dismiss" onClick={() => setToast('')}><X size={15} /></button></div>}
  </div>
}

function OpportunityCard({ item, fresh, onOpen }: { item: Opportunity; fresh: boolean; onOpen: () => void }) {
  const domain = (() => { try { return new URL(item.link).hostname.replace(/^www\./, '') } catch { return item.source } })()
  const summary = cleanText(item.description)
  const location = /remote|worldwide|global|anywhere/i.test(`${item.title} ${summary}`) ? 'Remote / Global' : /india|mumbai|bengaluru|bangalore|delhi|gurugram|hyderabad|chennai|pune/i.test(`${item.title} ${summary}`) ? 'India' : 'Location varies'
  return <article className="opportunity-card"><div className="company-avatar">{domain.slice(0, 1).toUpperCase()}</div><div className="opportunity-main"><div className="opportunity-topline"><span className="company-name">{item.source || domain}</span>{fresh && <span className="new-tag"><span /> NEW</span>}<span className="post-age"><Clock3 size={13} /> {relativeDate(item.publishedAt)}</span></div><h3>{item.title}</h3><div className="opportunity-tags"><span><MapPin size={12} /> {location}</span><span><BriefcaseBusiness size={12} /> Internship / Early career</span></div>{summary && <p className="opportunity-summary">{summary.slice(0, 190)}{summary.length > 190 ? '…' : ''}</p>}<div className="source-link"><span className="source-favicon">{domain.slice(0, 1).toUpperCase()}</span>{domain}</div></div><a className="open-link" href={item.link} target="_blank" rel="noreferrer" aria-label={`Open ${item.title}`} onClick={onOpen}><ExternalLink size={16} /></a></article>
}

function AddFeedModal({ onClose, onAdd }: { onClose: () => void; onAdd: (feed: Feed) => void }) {
  const [label, setLabel] = useState('My hiring feed')
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  function submit(event: FormEvent) {
    event.preventDefault()
    try { const parsed = new URL(url.trim()); if (parsed.protocol !== 'https:') throw new Error('Use an HTTPS feed URL.'); onAdd({ id: crypto.randomUUID(), label: label.trim() || parsed.hostname, url: parsed.toString() }) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Enter a valid feed URL.') }
  }
  return <Modal title="Add a source" subtitle="Connect a public RSS or Atom feed to your radar." onClose={onClose}><form onSubmit={submit} className="modal-form"><label>Source name<input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="e.g. Firm career pages" /></label><label>RSS / Atom feed URL<input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://…" type="url" required /></label>{error && <div className="form-error">{error}</div>}<div className="source-help"><strong>Good sources to add</strong><p>Google Alerts RSS for phrases like “VC internship India”, venture fund career feeds, and public recruiting blogs. LinkedIn and other social posts may not expose RSS feeds.</p><a href="https://www.google.com/alerts" target="_blank" rel="noreferrer">Create a Google Alert <ExternalLink size={13} /></a></div><div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button"><Plus size={15} /> Add to radar</button></div></form></Modal>
}

function SettingsModal({ feeds, terms, setTerms, pollSeconds, setPollSeconds, results, onClose, onRemove }: { feeds: Feed[]; terms: string; setTerms: (value: string) => void; pollSeconds: number; setPollSeconds: (value: number) => void; results: ScanResult[]; onClose: () => void; onRemove: (id: string) => void }) {
  return <Modal title="Radar settings" subtitle="Tune what Venture Scout watches and how often it checks." onClose={onClose}><div className="settings-content"><label className="settings-label">MATCHING PHRASES <span>Comma-separated; any phrase can match</span></label><textarea className="terms-input" value={terms} onChange={(event) => setTerms(event.target.value)} rows={3} /><label className="settings-label polling-label">SCAN FREQUENCY <span>{pollSeconds} seconds</span></label><input className="range-input" type="range" min="15" max="120" step="15" value={pollSeconds} onChange={(event) => setPollSeconds(Number(event.target.value))} /><div className="range-labels"><span>15s · faster</span><span>120s · lighter</span></div><div className="settings-source-head"><span className="settings-label">CONNECTED SOURCES</span><span>{feeds.length} / 8</span></div>{feeds.map((feed, index) => { const result = results[index]; return <div className="settings-source" key={feed.id}><div className="source-status"><span className={result?.error ? 'source-dot error' : 'source-dot'} /><div><strong>{feed.label}</strong><small>{result?.error || new URL(feed.url).hostname}</small></div></div><button onClick={() => onRemove(feed.id)} aria-label={`Remove ${feed.label}`}><Trash2 size={15} /></button></div> })}<div className="settings-note"><ShieldCheck size={15} /> Feed URLs are stored only in this browser. The scanner accepts public HTTPS feeds and blocks private network destinations.</div><div className="modal-actions"><button className="primary-button" onClick={onClose}><Check size={15} /> Done</button></div></div></Modal>
}

function Modal({ title, subtitle, children, onClose }: { title: string; subtitle: string; children: ReactNode; onClose: () => void }) {
  useEffect(() => { function onKey(event: KeyboardEvent) { if (event.key === 'Escape') onClose() }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey) }, [onClose])
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-header"><div><h2 id="modal-title">{title}</h2><p>{subtitle}</p></div><button className="modal-close" onClick={onClose} aria-label="Close"><X size={18} /></button></div>{children}</section></div>
}

export default App
