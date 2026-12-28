import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ProductImage } from '../../components/ProductImage'
import { useAuth } from '../../lib/auth-context'
import { useData } from '../../lib/data-store'
import {
  SUBSTITUTION_LABELS,
  deliveryNudge,
  type SubstitutionChoice,
} from '../../lib/delivery'
import { formatMoney } from '../../lib/format'
import { useSiteSettings } from '../../lib/site-content'

export function CartPage() {
  const { user, session } = useAuth()
  const { cart, products, cartTotal, setCartQuantity, placeOrder, trackEvent } = useData()
  const { settings } = useSiteSettings()
  const copy = settings.interface.app.cart
  const whatsappDigits = (settings.contact.whatsapp || settings.contact.phone || '').replace(/\D/g, '')
  const whatsappUrl = whatsappDigits ? `https://wa.me/${whatsappDigits}` : '#'
  const navigate = useNavigate()

  const initialPhone = String(user?.user_metadata?.phone || user?.phone || '').trim()
  const [saved, setSaved] = useState({
    phone: initialPhone,
    address: String(user?.user_metadata?.address ?? '').trim(),
  })
  const [name, setName] = useState((user?.user_metadata?.full_name as string | undefined) ?? '')
  const [phone, setPhone] = useState(initialPhone || '+211 ')
  const [address, setAddress] = useState(String(user?.user_metadata?.address ?? '').trim())
  const [useSaved, setUseSaved] = useState(Boolean(saved.address))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [substitution, setSubstitution] = useState<SubstitutionChoice>('replace')
  const [paymentMethod, setPaymentMethod] = useState<'Cash on delivery' | 'Mobile Money'>('Cash on delivery')
  const [deliveryArea, setDeliveryArea] = useState('')
  const [landmark, setLandmark] = useState('')
  const [deliveryTime, setDeliveryTime] = useState('')

  useEffect(() => {
    let active = true
    const headers = session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}
    fetch('/api/customers?view=me', { headers, cache: 'no-store' })
      .then((response) => response.ok ? response.json() : null)
      .then((me) => {
        if (!active || !me) return
        const nextPhone = String(me.phone ?? '').trim()
        const next = { phone: nextPhone, address: String(me.address ?? '').trim() }
        setSaved(next)
        setPhone(nextPhone || '+211 ')
        setAddress(next.address)
        if (me.fullName) setName(String(me.fullName))
      })
      .catch(() => undefined)
    return () => { active = false }
  }, [session?.access_token])

  const trackedRef = useRef(false)
  useEffect(() => {
    if (trackedRef.current || !user?.id) return
    trackedRef.current = true
    trackEvent({
      action: 'cart.open',
      targetType: 'cart',
      targetId: 'basket',
      details: { items: cart.reduce((sum, line) => sum + line.quantity, 0) },
    })
  }, [user?.id, trackEvent, cart])

  function toggleSaved(next: boolean) {
    setUseSaved(next)
    if (next) {
      setPhone(saved.phone || '+211 ')
      setAddress(saved.address)
    } else if (!phone.trim() || phone.trim() === '+211') {
      setPhone('+211 ')
    }
  }

  const lines = cart.flatMap((line) => {
    const product = products.find((item) => item.id === line.productId)
    return product ? [{ ...line, product }] : []
  })

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError('')
    if (busy || !lines.length) return
    if (name.trim().length < 2) { setError(copy.nameError); return }
    if (phone.trim().length < 9) { setError(copy.phoneError); return }
    if (address.trim().length < 5) { setError(copy.addressError); return }

    trackEvent({
      action: 'checkout.start',
      targetType: 'checkout',
      targetId: 'basket',
      details: {
        items: lines.reduce((sum, line) => sum + line.quantity, 0),
        value: cartTotal,
        addressMode: useSaved ? 'saved' : 'custom',
      },
    })
    setBusy(true)
    try {
      await placeOrder({
        customer: name.trim(),
        phone: phone.trim(),
        address: address.trim(),
        substitution: SUBSTITUTION_LABELS[substitution],
        paymentMethod,
        deliveryArea: deliveryArea.trim(),
        landmark: landmark.trim(),
        deliveryTime,
      })
      navigate('/app/orders')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'We could not place your order. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (!lines.length) {
    return (
      <div className="app-page">
        <header className="app-page__head">
          <div><p className="eyebrow">{copy.eyebrow}</p><h1>{copy.heading}</h1></div>
        </header>
        <div className="empty-state">
          <h3>{copy.emptyHeading}</h3>
          <p>{copy.emptyBody}</p>
          <Link to="/app" className="btn btn--primary btn--small">{copy.browseProduce}</Link>
        </div>
      </div>
    )
  }

  return (
    <div className="app-page">
      <header className="app-page__head">
        <div><p className="eyebrow">{copy.eyebrow}</p><h1>{copy.heading}</h1><p>{copy.intro}</p></div>
      </header>

      <div className="delivery-promise">
        <strong>{settings.delivery.deliveryPromise}</strong>
        {(() => {
          const nudge = deliveryNudge(cartTotal, settings.delivery.freeDeliveryThreshold)
          return nudge.enabled ? (
            <>
              <small>{nudge.message}</small>
              <div className="delivery-progress" aria-hidden="true"><span style={{ width: `${nudge.progress}%` }} /></div>
            </>
          ) : null
        })()}
      </div>

      <div className="cart-list">
        {lines.map(({ product, quantity }) => (
          <article className="cart-line" key={product.id}>
            <ProductImage image={product.image} emoji={product.emoji} alt={product.name} className={`cart-line__art cart-line__art--${product.tone}`} />
            <div className="cart-line__info">
              <strong>{product.name}</strong>
              <small>{formatMoney(product.price)} · {product.unit}</small>
              <div className="qty-control">
                {(() => {
                  const step = /kg/i.test(product.unit) && !/5\s*kg/i.test(product.unit) ? 0.5 : 1
                  const label = Number.isInteger(quantity) ? String(quantity) : quantity.toFixed(1).replace(/\.0$/, '')
                  return (
                    <>
                      <button type="button" onClick={() => setCartQuantity(product.id, Math.round((quantity - step) * 2) / 2)} aria-label={copy.removeOne.replace('{name}', product.name)}>-</button>
                      <span>{label}</span>
                      <button type="button" onClick={() => setCartQuantity(product.id, Math.round((quantity + step) * 2) / 2)} disabled={quantity >= product.stock} aria-label={copy.addOne.replace('{name}', product.name)}>+</button>
                    </>
                  )
                })()}
              </div>
            </div>
            <div className="cart-line__right">
              <small className="cart-line__subtotal-label">Subtotal</small>
              <strong>{formatMoney(product.price * quantity)}</strong>
              <button
                type="button"
                className="cart-line__remove"
                onClick={() => {
                  setCartQuantity(product.id, 0)
                  trackEvent({ action: 'cart.remove', targetType: 'product', targetId: product.id, details: { name: product.name, quantity } })
                }}
                aria-label={copy.remove.replace('{name}', product.name)}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5" />
                </svg>
              </button>
            </div>
          </article>
        ))}
      </div>

      <form className="checkout-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <h2>{copy.deliveryTitle}</h2>
        {saved.address ? (
          <label className="checkout-saved">
            <input type="checkbox" checked={useSaved} onChange={(event) => toggleSaved(event.target.checked)} />
            <span>
              <strong>{copy.useVerifiedAddress}</strong>
              <small>{saved.phone} · {saved.address}</small>
            </span>
          </label>
        ) : (
          <p className="checkout-saved-hint">{copy.addAddressHint} <Link to="/app/account">{copy.updateProfile}</Link></p>
        )}
        <div className="checkout-form__grid">
          <div className="field">
            <label htmlFor="deliveryName">{copy.nameLabel}</label>
            <input id="deliveryName" value={name} onChange={(event) => setName(event.target.value)} placeholder={copy.namePlaceholder} autoComplete="name" />
          </div>
          <div className="field">
            <label htmlFor="deliveryPhone">{copy.phoneLabel}</label>
            <input id="deliveryPhone" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder={copy.phonePlaceholder} inputMode="tel" autoComplete="tel" disabled={useSaved} />
          </div>
        </div>
        <div className="checkout-form__grid">
          <div className="field">
            <label htmlFor="deliveryArea">Area / neighborhood</label>
            <input id="deliveryArea" value={deliveryArea} onChange={(event) => setDeliveryArea(event.target.value)} placeholder="e.g. Gudele, Hai Cinema, Thongpiny" />
          </div>
          <div className="field">
            <label htmlFor="deliveryTime">Preferred delivery time</label>
            <select id="deliveryTime" value={deliveryTime} onChange={(event) => setDeliveryTime(event.target.value)}>
              <option value="">Any time</option>
              <option value="Morning (8:00 AM - 12:00 PM)">Morning (8:00 AM - 12:00 PM)</option>
              <option value="Afternoon (12:00 PM - 4:00 PM)">Afternoon (12:00 PM - 4:00 PM)</option>
              <option value="Evening (4:00 PM - 7:00 PM)">Evening (4:00 PM - 7:00 PM)</option>
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="deliveryAddress">{copy.addressLabel}</label>
          <input id="deliveryAddress" value={address} onChange={(event) => setAddress(event.target.value)} placeholder={copy.addressPlaceholder} autoComplete="street-address" disabled={useSaved} />
        </div>
        <div className="field">
          <label htmlFor="deliveryLandmark">Landmark (helps the rider find you)</label>
          <input id="deliveryLandmark" value={landmark} onChange={(event) => setLandmark(event.target.value)} placeholder="e.g. Near Nile Petrol Station, blue gate" />
        </div>

        <fieldset className="substitution-field">
          <legend>Payment method</legend>
          <label>
            <input type="radio" name="paymentMethod" value="Cash on delivery" checked={paymentMethod === 'Cash on delivery'} onChange={() => setPaymentMethod('Cash on delivery')} />
            <span>Cash on delivery</span>
          </label>
          <label>
            <input type="radio" name="paymentMethod" value="Mobile Money" checked={paymentMethod === 'Mobile Money'} onChange={() => setPaymentMethod('Mobile Money')} />
            <span>Mobile Money (MTN / M-Gurush) — pay on confirmation</span>
          </label>
        </fieldset>

        <fieldset className="substitution-field">
          <legend>If an item is unavailable</legend>
          {(Object.keys(SUBSTITUTION_LABELS) as SubstitutionChoice[]).map((choice) => (
            <label key={choice}>
              <input
                type="radio"
                name="substitution"
                value={choice}
                checked={substitution === choice}
                onChange={() => setSubstitution(choice)}
              />
              <span>{SUBSTITUTION_LABELS[choice]}</span>
            </label>
          ))}
        </fieldset>
        {error ? <p className="field-error">{error}</p> : null}
        <div className="checkout-summary checkout-summary--breakdown">
          <div className="checkout-summary__row"><span>Subtotal ({lines.reduce((sum, l) => sum + l.quantity, 0)} items)</span><span>{formatMoney(cartTotal)}</span></div>
          <div className="checkout-summary__row">
            <span>Delivery</span>
            <span>{(() => {
              const nudge = deliveryNudge(cartTotal, settings.delivery.freeDeliveryThreshold)
              if (!nudge.enabled) return 'Arranged at confirmation'
              return nudge.unlocked ? 'Free' : `Free over ${formatMoney(settings.delivery.freeDeliveryThreshold)}`
            })()}</span>
          </div>
          <div className="checkout-summary__row"><span>Payment</span><span>{paymentMethod}</span></div>
          <div className="checkout-summary__row checkout-summary__row--total"><span>{copy.total}</span><strong>{formatMoney(cartTotal)}</strong></div>
        </div>
        <button className="btn btn--primary btn--block btn--large" type="submit" disabled={busy}>
          {busy ? 'Placing order…' : copy.placeOrder}
        </button>
        <p className="checkout-note">{copy.note} Freshness guaranteed — if anything arrives less than fresh, <a href={whatsappUrl} target="_blank" rel="noreferrer">chat with our Juba team on WhatsApp</a>.</p>
      </form>
    </div>
  )
}
