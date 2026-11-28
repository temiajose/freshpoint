import { useState, type FormEvent } from 'react'
import { ProductImage } from '../../components/ProductImage'
import { SheetCloseButton } from '../../components/SheetCloseButton'
import { useData } from '../../lib/data-store'
import { formatMoney } from '../../lib/format'
import { useSheetDismiss } from '../../lib/use-sheet-dismiss'
import type { Product } from '../../lib/types'

type StockStatus = 'out' | 'low' | 'ok'
type Filter = 'all' | 'needs' | StockStatus

function baseline(product: Product) {
  return product.reorderLevel ?? 10
}

function statusOf(product: Product): StockStatus {
  if (product.stock <= 0) return 'out'
  if (product.stock <= baseline(product)) return 'low'
  return 'ok'
}

const statusLabel: Record<StockStatus, string> = {
  out: 'Out of stock',
  low: 'Restock soon',
  ok: 'Healthy',
}

export function AdminInventoryPage() {
  const { products, saveProduct, trackEvent } = useData()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [selected, setSelected] = useState<Product | null>(null)
  const [stock, setStock] = useState(0)
  const [reorderLevel, setReorderLevel] = useState(10)
  const [received, setReceived] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useSheetDismiss(Boolean(selected), closeSheet)

  const outCount = products.filter((product) => statusOf(product) === 'out').length
  const lowCount = products.filter((product) => statusOf(product) === 'low').length
  const needsCount = outCount + lowCount
  const healthyCount = products.filter((product) => statusOf(product) === 'ok').length
  const inventoryValue = products.reduce((sum, product) => sum + product.stock * product.price, 0)

  const query = search.trim().toLowerCase()
  const visible = products.filter((product) => {
    const matchesQuery = !query
      || product.name.toLowerCase().includes(query)
      || product.category.toLowerCase().includes(query)
    const status = statusOf(product)
    const matchesFilter = filter === 'all'
      || (filter === 'needs' ? status !== 'ok' : status === filter)
    return matchesQuery && matchesFilter
  })

  function closeSheet() {
    if (busy) return
    setSelected(null)
    setError('')
  }

  function showAdjust(product: Product) {
    setSelected(product)
    setStock(product.stock)
    setReorderLevel(baseline(product))
    setReceived(0)
    setError('')
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!selected || busy) return
    if (!Number.isInteger(stock) || stock < 0) { setError('Enter a valid stock quantity.'); return }
    if (!Number.isInteger(reorderLevel) || reorderLevel < 0) { setError('Enter a valid restock baseline.'); return }
    if (!Number.isInteger(received) || received < 0) { setError('Enter a valid amount received.'); return }

    const nextStock = stock + received
    setBusy(true)
    setError('')
    try {
      await saveProduct({ ...selected, stock: nextStock, reorderLevel })
      trackEvent({
        action: 'inventory.adjust',
        targetType: 'product',
        targetId: selected.id,
        details: { name: selected.name, from: selected.stock, to: nextStock, reorderLevel },
      })
      setSelected(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'We could not update this stock level. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="admin-page inventory-page">
      <header className="admin-page__head">
        <div>
          <p className="eyebrow">Stock control</p>
          <h1>Inventory</h1>
          <p>Track every product level, set restock baselines and act on low stock alerts.</p>
        </div>
      </header>

      <div className="inventory-summary" aria-label="Inventory summary">
        <div className="catalogue-summary__card"><strong>{products.length}</strong><span>All items</span></div>
        <div className="catalogue-summary__card"><strong>{outCount}</strong><span>Out of stock</span></div>
        <div className="catalogue-summary__card"><strong>{lowCount}</strong><span>Need restocking</span></div>
        <div className="catalogue-summary__card"><strong>{healthyCount}</strong><span>Healthy</span></div>
      </div>

      <div className="inventory-value">
        <span>Current stock value</span>
        <strong>{formatMoney(inventoryValue)}</strong>
      </div>

      {needsCount > 0 ? (
        <div className="inventory-alert">
          <div>
            <strong>{needsCount} {needsCount === 1 ? 'item needs' : 'items need'} attention</strong>
            <span>Out-of-stock and low-stock products are listed below.</span>
          </div>
          <button type="button" className="btn btn--outline btn--small" onClick={() => setFilter('needs')}>
            Show alerts
          </button>
        </div>
      ) : null}

      <div className="admin-panel inventory-panel">
        <div className="admin-panel__head"><h2>Stock register</h2><span className="admin-muted">{visible.length} of {products.length} items</span></div>
        <div className="inventory-toolbar">
          <label className="inventory-search">
            <span className="sr-only">Search inventory</span>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search products or categories" />
          </label>
          <label className="inventory-filter">
            <span className="sr-only">Filter by stock status</span>
            <select value={filter} onChange={(event) => setFilter(event.target.value as Filter)}>
              <option value="all">All statuses</option>
              <option value="needs">Needs attention</option>
              <option value="out">Out of stock</option>
              <option value="low">Restock soon</option>
              <option value="ok">Healthy</option>
            </select>
          </label>
        </div>

        {visible.length ? (
          <div className="stock-list">
            {visible.map((product) => {
              const status = statusOf(product)
              return (
                <article className="stock-row" key={product.id}>
                  <button type="button" className="stock-row__open" onClick={() => showAdjust(product)} aria-label={`Adjust stock for ${product.name}`}>
                    <span className="stock-row__art">
                      <ProductImage image={product.image} emoji="" className={`cart-line__art cart-line__art--${product.tone}`} />
                    </span>
                    <span className="stock-row__main">
                      <strong>{product.name}</strong>
                      <small>{product.category} · Baseline {baseline(product)}</small>
                    </span>
                    <span className="stock-row__meta">
                      <strong>{product.stock} left</strong>
                      <span className={`stock-pill stock-pill--${status === 'ok' ? 'ok' : 'low'}`}>{statusLabel[status]}</span>
                    </span>
                  </button>
                  <div className="stock-row__actions">
                    <button type="button" onClick={() => showAdjust(product)} aria-label={`Restock ${product.name}`} title="Adjust or restock">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M12 5v14M5 12h14" />
                      </svg>
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <div className="empty-state"><h3>No matching items</h3><p>Try another search or stock status.</p></div>
        )}
      </div>

      {selected ? (
        <div className="sheet-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeSheet() }}>
          <div className="editor-sheet" role="dialog" aria-modal="true" aria-labelledby="inventory-sheet-title">
            <div className="editor-sheet__head">
              <div>
                <p className="eyebrow">Inventory</p>
                <h2 id="inventory-sheet-title">Adjust stock</h2>
              </div>
              <SheetCloseButton label="Close stock editor" onClick={closeSheet} />
            </div>

            <form className="admin-form editor-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
              <div className="inventory-dialog__summary">
                <strong>{selected.name}</strong>
                <span>Current stock: {selected.stock} · {statusLabel[statusOf(selected)]}</span>
              </div>
              <div className="admin-form__grid">
                <div className="field"><label htmlFor="inventoryStock">Set stock to</label>
                  <input id="inventoryStock" type="number" min="0" value={stock} onChange={(event) => setStock(Number(event.target.value))} inputMode="numeric" />
                </div>
                <div className="field"><label htmlFor="inventoryReceived">Add stock received</label>
                  <input id="inventoryReceived" type="number" min="0" value={received} onChange={(event) => setReceived(Number(event.target.value))} inputMode="numeric" />
                  <p className="section-hint">Optional. Added to the stock level above.</p>
                </div>
                <div className="field"><label htmlFor="inventoryBaseline">Restock baseline</label>
                  <input id="inventoryBaseline" type="number" min="0" value={reorderLevel} onChange={(event) => setReorderLevel(Number(event.target.value))} inputMode="numeric" />
                  <p className="section-hint">Alerts start when stock reaches this level.</p>
                </div>
              </div>
              <p className="inventory-dialog__total">Final stock after saving: <strong>{Math.max(0, stock) + Math.max(0, received)}</strong></p>
              {error ? <p className="field-error">{error}</p> : null}
              <div className="admin-form__actions">
                <button className="btn btn--primary btn--block btn--large" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save stock'}</button>
                <button className="btn btn--outline btn--block" type="button" disabled={busy} onClick={closeSheet}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  )
}
