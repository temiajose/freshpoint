import { useCallback, useDeferredValue, useEffect, useState } from 'react'
import { useAuth } from '../../lib/auth-context'

const PAGE_SIZE = 25

type AuditEntry = {
  id: string
  createdAt: string
  actorEmail: string
  actorRole: string
  action: string
  targetType: string
  targetId: string
  details: Record<string, unknown>
}

type AuditFilters = {
  search: string
  action: string
  from: string
  to: string
}

type AuditPayload = {
  entries: AuditEntry[]
  total: number
  limit: number
  offset: number
  actions: string[]
}

const emptyFilters: AuditFilters = { search: '', action: '', from: '', to: '' }

export function AdminAuditPage() {
  const { session } = useAuth()
  const token = session?.access_token
  const [entries, setEntries] = useState<AuditEntry[]>([])
  const [total, setTotal] = useState(0)
  const [actions, setActions] = useState<string[]>([])
  const [page, setPage] = useState(1)
  const [filters, setFilters] = useState<AuditFilters>(emptyFilters)
  const [refreshKey, setRefreshKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const deferredFilters = useDeferredValue(filters)
  const hasFilters = Boolean(filters.search || filters.action || filters.from || filters.to)
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!token) return
    setLoading(true)
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String((currentPage - 1) * PAGE_SIZE),
        refresh: String(refreshKey),
      })
      if (deferredFilters.search) params.set('search', deferredFilters.search)
      if (deferredFilters.action) params.set('action', deferredFilters.action)
      if (deferredFilters.from) params.set('from', deferredFilters.from)
      if (deferredFilters.to) params.set('to', deferredFilters.to)
      const response = await fetch(`/api/customers?view=audit&${params}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal,
      })
      const payload = await response.json().catch(() => null) as (Partial<AuditPayload> & { error?: string }) | null
      const rows = payload?.entries
      if (!response.ok || !Array.isArray(rows)) {
        throw new Error((!response.ok && typeof payload?.error === 'string' && payload.error) || 'The audit log could not be loaded.')
      }
      setEntries(rows as AuditEntry[])
      setTotal(Number(payload?.total) || 0)
      setActions(Array.isArray(payload?.actions) ? payload.actions : [])
      setError('')
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return
      setError(cause instanceof Error ? cause.message : 'The audit log could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [token, currentPage, deferredFilters, refreshKey])

  useEffect(() => {
    const controller = new AbortController()
    // eslint-disable-next-line react/set-state-in-effect
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  function updateFilter<K extends keyof AuditFilters>(key: K, value: AuditFilters[K]) {
    setPage(1)
    setFilters((current) => ({ ...current, [key]: value }))
  }

  function clearFilters() {
    setPage(1)
    setFilters(emptyFilters)
  }

  function formatDate(value: string) {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
  }

  function formatDetails(details: Record<string, unknown>) {
    const parts = Object.entries(details).map(([key, value]) => `${key}: ${String(value)}`)
    return parts.join(' · ')
  }

  const first = total ? (currentPage - 1) * PAGE_SIZE + 1 : 0
  const last = Math.min(currentPage * PAGE_SIZE, total)

  return (
    <div className="admin-page">
      <header className="admin-page__head">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>Audit log</h1>
          <p>Every staff change is recorded here with the person who made it.</p>
        </div>
        <button
          type="button"
          className="btn btn--outline btn--small"
          onClick={() => { setError(''); setRefreshKey((value) => value + 1) }}
        >
          Refresh
        </button>
      </header>

      <div className="audit-filters">
        <div className="field audit-filters__search">
          <label htmlFor="audit-search">Search</label>
          <input
            id="audit-search"
            type="search"
            value={filters.search}
            placeholder="Person, action or target"
            onChange={(event) => updateFilter('search', event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="audit-action">Action</label>
          <select
            id="audit-action"
            value={filters.action}
            onChange={(event) => updateFilter('action', event.target.value)}
          >
            <option value="">All actions</option>
            {actions.map((action) => <option key={action} value={action}>{action}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="audit-from">From</label>
          <input
            id="audit-from"
            type="date"
            value={filters.from}
            onChange={(event) => updateFilter('from', event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="audit-to">To</label>
          <input
            id="audit-to"
            type="date"
            value={filters.to}
            onChange={(event) => updateFilter('to', event.target.value)}
          />
        </div>
        {hasFilters ? (
          <button type="button" className="btn btn--outline btn--small audit-filters__clear" onClick={clearFilters}>
            Clear
          </button>
        ) : null}
      </div>

      <div className="audit-toolbar">
        <span className="audit-count">
          {loading ? 'Loading…' : total ? `${first}–${last} of ${total}` : 'No matching activity'}
        </span>
        <div className="audit-pagination">
          <button
            type="button"
            className="btn btn--outline btn--small"
            disabled={loading || currentPage <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
            Previous
          </button>
          <span className="audit-count">Page {currentPage} of {totalPages}</span>
          <button
            type="button"
            className="btn btn--outline btn--small"
            disabled={loading || currentPage >= totalPages}
            onClick={() => setPage((value) => value + 1)}
          >
            Next
          </button>
        </div>
      </div>

      {error ? <div className="audit-empty">{error}</div> : null}
      {!loading && !error && !entries.length ? (
        <div className="audit-empty">
          <strong>{hasFilters ? 'No matching activity.' : 'No activity recorded yet.'}</strong>
          <span>{hasFilters ? 'Try a different action, search or date range.' : 'Product, order, customer, website and image changes will appear here.'}</span>
        </div>
      ) : null}

      {entries.length ? (
        <div className="audit-list">
          {entries.map((entry) => (
            <article className="audit-row" key={entry.id}>
              <div className="audit-row__main">
                <strong>{entry.action}</strong>
                <small>{entry.actorEmail || 'Staff member'} · {entry.actorRole}</small>
              </div>
              <div className="audit-row__meta">
                <span>{entry.targetType}: {entry.targetId || '—'}</span>
                <time dateTime={entry.createdAt}>{formatDate(entry.createdAt)}</time>
              </div>
              {Object.keys(entry.details).length ? (
                <p className="audit-row__details">{formatDetails(entry.details)}</p>
              ) : null}
            </article>
          ))}
        </div>
      ) : null}

      {entries.length && totalPages > 1 ? (
        <div className="audit-pagination audit-pagination--bottom">
          <button
            type="button"
            className="btn btn--outline btn--small"
            disabled={loading || currentPage <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
            Previous
          </button>
          <span className="audit-count">Page {currentPage} of {totalPages}</span>
          <button
            type="button"
            className="btn btn--outline btn--small"
            disabled={loading || currentPage >= totalPages}
            onClick={() => setPage((value) => value + 1)}
          >
            Next
          </button>
        </div>
      ) : null}
    </div>
  )
}
