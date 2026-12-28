import { useEffect, useMemo, useRef, useState } from 'react'
import { AnnouncementSlider } from './AnnouncementSlider'
import { ProductImage } from './ProductImage'
import { SheetCloseButton } from './SheetCloseButton'
import { useData } from '../lib/data-store'
import { formatMoney } from '../lib/format'
import { imageUrl } from '../lib/assets'
import { useSiteSettings } from '../lib/site-content'
import type { Product } from '../lib/types'

function isKgUnit(unit: string) {
  return /kg/i.test(unit) && !/5\s*kg/i.test(unit)
}

function formatQty(quantity: number) {
  return Number.isInteger(quantity) ? String(quantity) : quantity.toFixed(1).replace(/\.0$/, '')
}

export function ProductCatalogue() {
  const { products, cart, setCartQuantity, trackEvent } = useData()
  const { settings } = useSiteSettings()
  const copy = settings.interface.app.shop
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All')
  const [selected, setSelected] = useState<Product | null>(null)

  const visible = useMemo(() => products.filter((product) => product.active !== false && product.stock > 0), [products])
  const categoryOptions = ['All', ...Array.from(new Set(visible.map((product) => product.category)))]
  const activeCategory = categoryOptions.includes(category) ? category : 'All'
  const filtered = useMemo(() => visible.filter((product) => {
    const matchesCategory = activeCategory === 'All' || product.category === activeCategory
    const term = query.trim().toLowerCase()
    const matchesQuery = !term || product.name.toLowerCase().includes(term) || product.category.toLowerCase().includes(term)
    return matchesCategory && matchesQuery
  }), [visible, activeCategory, query])

  const resultsRef = useRef(filtered.length)
  const categoryRef = useRef(activeCategory)

  useEffect(() => {
    resultsRef.current = filtered.length
    categoryRef.current = activeCategory
  }, [filtered.length, activeCategory])

  useEffect(() => {
    const term = query.trim()
    if (term.length < 2) return
    const timer = window.setTimeout(() => {
      trackEvent({
        action: 'catalogue.search',
        targetType: 'search',
        targetId: term.slice(0, 120),
        details: { results: resultsRef.current, category: categoryRef.current },
      })
    }, 700)
    return () => window.clearTimeout(timer)
  }, [query, trackEvent])

  function add(productId: string, quantity: number, step: number, stock: number, name: string) {
    const next = Math.min(stock, Math.round((quantity + step) * 2) / 2)
    if (next <= quantity) return
    setCartQuantity(productId, next)
    trackEvent({
      action: quantity > 0 ? 'catalogue.increase' : 'catalogue.add',
      targetType: 'product',
      targetId: productId,
      details: { name, quantity: next },
    })
  }

  const selectedQty = selected ? (cart.find((line) => line.productId === selected.id)?.quantity ?? 0) : 0

  return (
    <>
      <label className="search-field">
        <input
          type="search"
          placeholder={copy.searchPlaceholder}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label={copy.searchPlaceholder}
        />
      </label>

      <AnnouncementSlider slides={settings.announcements.items} />

      <div className="filter-chips" role="group" aria-label={copy.filterLabel}>
        {categoryOptions.map((item) => (
          <button
            key={item}
            type="button"
            className={`filter-chip${activeCategory === item ? ' filter-chip--active' : ''}`}
            onClick={() => {
              setCategory(item)
              trackEvent({ action: 'catalogue.filter', targetType: 'filter', targetId: item, details: { from: activeCategory } })
            }}
          >
            {item === 'All' ? copy.all : item}
          </button>
        ))}
      </div>

      {filtered.length ? (
        <div className="shop-grid">
          {filtered.map((product) => {
            const quantity = cart.find((line) => line.productId === product.id)?.quantity ?? 0
            const atMax = quantity >= product.stock
            const kg = isKgUnit(product.unit)
            const step = kg ? 0.5 : 1
            return (
              <article className={`shop-card${quantity > 0 ? ' shop-card--in-cart' : ''}`} key={product.id}>
                <button
                  className="shop-card__pick"
                  type="button"
                  onClick={() => setSelected(product)}
                  aria-label={`View ${product.name} details`}
                >
                  <div className={`shop-card__art shop-card__art--${product.tone}`} aria-hidden="true">
                    <ProductImage image={product.image} />
                    {product.stock <= 10 ? <em>{copy.lowStock}</em> : null}
                  </div>
                  <div className="shop-card__meta">
                    <h3>{product.name}</h3>
                    <small>{product.category} · {product.unit}</small>
                    {product.vendorName ? <small className="shop-card__vendor">By {product.vendorName}</small> : null}
                    <strong>{formatMoney(product.price)}</strong>
                  </div>
                </button>
                <div className="shop-card__body">
                  {quantity > 0 ? (
                    <div className="qty-control qty-control--card">
                      <button
                        type="button"
                        onClick={() => {
                          const next = Math.round((quantity - step) * 2) / 2
                          setCartQuantity(product.id, next)
                          trackEvent({ action: 'catalogue.decrease', targetType: 'product', targetId: product.id, details: { name: product.name, quantity: Math.max(0, next) } })
                        }}
                        aria-label={copy.decreaseLabel.replace('{name}', product.name)}
                      >
                        -
                      </button>
                      <span aria-live="polite">{formatQty(quantity)}</span>
                      <button
                        type="button"
                        onClick={() => add(product.id, quantity, step, product.stock, product.name)}
                        disabled={atMax}
                        aria-label={copy.increaseLabel.replace('{name}', product.name)}
                      >
                        +
                      </button>
                    </div>
                  ) : kg ? (
                    <div className="shop-card__add-actions">
                      <button className="btn btn--outline btn--small" type="button" onClick={() => add(product.id, 0, 0.5, product.stock, product.name)} aria-label={`Add half kg ${product.name}`}>½ kg</button>
                      <button className="btn btn--primary btn--small" type="button" onClick={() => add(product.id, 0, 1, product.stock, product.name)} aria-label={`Add 1 kg ${product.name}`}>1 kg</button>
                    </div>
                  ) : (
                    <button className="btn btn--primary btn--block btn--small" type="button" onClick={() => add(product.id, 0, 1, product.stock, product.name)} aria-label={`${copy.addToBasket}: ${product.name}`}>{copy.addToBasket}</button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="empty-state">
          <h3>{copy.nothingFound}</h3>
          <p>{copy.nothingFoundHint}</p>
        </div>
      )}

      {selected ? (
        <div className="sheet-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null) }}>
          <div className="product-sheet" role="dialog" aria-modal="true" aria-labelledby="product-sheet-title">
            <div className="product-sheet__head">
              <div>
                <p className="eyebrow">{selected.category}</p>
                <h2 id="product-sheet-title">{selected.name}</h2>
                <p className="product-sheet__price">{formatMoney(selected.price)} <span>/ {selected.unit}</span></p>
              </div>
              <SheetCloseButton label="Close product details" onClick={() => setSelected(null)} />
            </div>
            <div className={`product-sheet__image product-sheet__image--${selected.tone}`}>
              <ProductImage image={selected.image} alt={selected.name} className="product-sheet__img" />
            </div>
            {(selected.vendorName || selected.vendorPhoto || selected.vendorNote) ? (
              <div className="product-sheet__vendor">
                <div className="product-sheet__vendor-photo">
                  {selected.vendorPhoto ? <img src={imageUrl(selected.vendorPhoto)} alt={selected.vendorName || 'Vendor'} /> : <span aria-hidden="true">🧑🏾‍🌾</span>}
                </div>
                <div>
                  <strong>{selected.vendorName || 'FreshPoint vendor'}</strong>
                  <small>{selected.vendorNote || 'Trusted FreshPoint supplier'}</small>
                </div>
              </div>
            ) : null}
            <div className="product-sheet__actions">
              {selectedQty > 0 ? (
                <div className="qty-control qty-control--card">
                  <button type="button" onClick={() => setCartQuantity(selected.id, Math.round((selectedQty - (isKgUnit(selected.unit) ? 0.5 : 1)) * 2) / 2)} aria-label={copy.decreaseLabel.replace('{name}', selected.name)}>-</button>
                  <span aria-live="polite">{formatQty(selectedQty)}</span>
                  <button type="button" onClick={() => add(selected.id, selectedQty, isKgUnit(selected.unit) ? 0.5 : 1, selected.stock, selected.name)} disabled={selectedQty >= selected.stock} aria-label={copy.increaseLabel.replace('{name}', selected.name)}>+</button>
                </div>
              ) : isKgUnit(selected.unit) ? (
                <div className="shop-card__add-actions">
                  <button className="btn btn--outline btn--small" type="button" onClick={() => add(selected.id, 0, 0.5, selected.stock, selected.name)}>½ kg</button>
                  <button className="btn btn--primary btn--small" type="button" onClick={() => add(selected.id, 0, 1, selected.stock, selected.name)}>1 kg</button>
                </div>
              ) : (
                <button className="btn btn--primary btn--block" type="button" onClick={() => add(selected.id, 0, 1, selected.stock, selected.name)}>{copy.addToBasket}</button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
