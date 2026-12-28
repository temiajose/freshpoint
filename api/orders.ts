import { randomInt } from 'node:crypto'
import {
  AuthError, ForbiddenError, InputError, dbFetch, deductStock, readJson, recordAudit, requireStaff, requireUser,
  restoreStock, roleFromUser, send, sendPush, type ApiRequest, type ApiResponse, type AuthUser,
} from '../server/freshpoint.js'

type OrderRow = {
  id: string
  customer: string
  phone: string
  address: string
  total: number | string
  status: string
  created_at: string
}

type ItemRow = {
  order_id: string
  product_id: string | null
  name: string
  quantity: number
  price: number | string
  emoji: string | null
  image: string | null
}

type ProductRow = {
  id: string
  name: string
  price: number | string
  emoji: string | null
  image: string | null
  is_active: boolean
  stock: number
}

const statuses = new Set(['Pending', 'Preparing', 'Out for delivery', 'Delivered', 'Cancelled'])
const orderColumns = 'id,customer,phone,address,total,status,created_at'
const itemColumns = 'order_id,product_id,name,quantity,price,emoji,image'

type AuditRow = {
  id: number | string
  created_at: string
  action: string
  target_id: string
  details: Record<string, unknown>
}

const statusTitles: Record<string, string> = {
  Pending: 'Order received',
  Preparing: 'Order approved',
  'Out for delivery': 'On the way',
  Delivered: 'Delivered',
  Cancelled: 'Order cancelled',
}

function mapNotification(row: AuditRow) {
  const status = String(row.details?.status ?? '')
  const orderId = row.target_id || ''
  return {
    id: String(row.id),
    title: row.action === 'order.created' ? 'Order placed' : statusTitles[status] ?? 'Order update',
    body: row.action === 'order.created'
      ? `Order ${orderId} was received and is being reviewed.`
      : `Order ${orderId} is now ${status.toLowerCase()}.`,
    orderId,
    status,
    createdAt: row.created_at,
  }
}

function mapOrder(row: OrderRow, items: ItemRow[] = []) {
  return {
    id: row.id,
    customer: row.customer,
    phone: row.phone,
    address: row.address,
    items: items.map((item) => ({
      name: item.name,
      quantity: Number(item.quantity),
      price: Number(item.price),
      emoji: '',
      image: item.image,
      productId: item.product_id,
    })),
    total: Number(row.total),
    status: row.status,
    createdAt: row.created_at,
  }
}

async function hasAuditAction(action: string, targetId: string, since?: string) {
  const filter = since ? `&created_at=gt.${encodeURIComponent(since)}` : ''
  const response = await dbFetch(
    `/audit_logs?select=id&action=eq.${encodeURIComponent(action)}&target_id=eq.${encodeURIComponent(targetId)}${filter}&limit=1`,
  )
  if (!response.ok) throw new Error('Audit lookup failed')
  return (await response.json() as unknown[]).length > 0
}

async function latestAuditTime(action: string, targetId: string) {
  const response = await dbFetch(
    `/audit_logs?select=created_at&action=eq.${encodeURIComponent(action)}&target_id=eq.${encodeURIComponent(targetId)}&order=created_at.desc&limit=1`,
  )
  if (!response.ok) throw new Error('Audit lookup failed')
  const rows = await response.json() as Array<{ created_at: string }>
  return rows[0]?.created_at ?? ''
}

async function loadOrderStockItems(orderId: string) {
  const response = await dbFetch(`/order_items?select=product_id,quantity&order_id=eq.${encodeURIComponent(orderId)}`)
  if (!response.ok) throw new Error('Order item lookup failed')
  const rows = await response.json() as Array<{ product_id: string | null; quantity: number }>
  return rows.flatMap((item) => item.product_id
    ? [{ productId: item.product_id, quantity: Number(item.quantity) }]
    : [])
}

async function loadOrders(user: AuthUser) {
  const role = roleFromUser(user)
  const filter = role === 'admin' || role === 'manager' ? '' : `&user_id=eq.${encodeURIComponent(user.id)}`
  const response = await dbFetch(
    `/orders?select=${orderColumns},order_items(${itemColumns})&order=created_at.desc&limit=200${filter}`,
  )
  if (!response.ok) throw new Error('Order lookup failed')
  const rows = await response.json() as Array<OrderRow & { order_items?: ItemRow[] }>
  return rows.map((row) => mapOrder(row, row.order_items ?? []))
}

async function loadNotifications(user: AuthUser) {
  const role = roleFromUser(user)
  const staff = role === 'admin' || role === 'manager'
  const ownerFilter = staff ? '' : `&user_id=eq.${encodeURIComponent(user.id)}`
  const ordersResponse = await dbFetch(`/orders?select=id${ownerFilter}&limit=200`)
  if (!ordersResponse.ok) throw new Error('Order lookup failed')
  const orderRows = await ordersResponse.json() as Array<{ id: string }>
  const orderIds = new Set(orderRows.map((row) => row.id))

  const audienceFilter = staff ? '' : `&details->>userId=eq.${encodeURIComponent(user.id)}`
  const response = await dbFetch(
    `/audit_logs?select=id,created_at,action,target_id,details&action=in.(order.created,order.status_change)${audienceFilter}&order=created_at.desc&limit=100`,
  )
  if (!response.ok) throw new Error('Notification lookup failed')
  const rows = await response.json() as AuditRow[]
  return rows.filter((row) => orderIds.has(row.target_id)).map(mapNotification)
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    if (req.method === 'GET') {
      const user = await requireUser(req)
      const view = new URL(req.url ?? '', 'http://localhost').searchParams.get('view')
      if (view === 'notifications') return send(res, 200, await loadNotifications(user))
      if (view === 'bootstrap') {
        const [orders, notifications] = await Promise.all([loadOrders(user), loadNotifications(user)])
        return send(res, 200, { orders, notifications })
      }
      return send(res, 200, await loadOrders(user))
    }

    if (req.method === 'POST') {
      const user = await requireUser(req)
      const body = await readJson(req)
      const customer = String(body.customer ?? '').trim()
      const phone = String(body.phone ?? '').trim()
      const address = String(body.address ?? '').trim()
      const substitution = String(body.substitution ?? '').trim().slice(0, 200)
      const paymentMethod = String(body.paymentMethod ?? 'Cash on delivery').trim().slice(0, 60) || 'Cash on delivery'
      const deliveryArea = String(body.deliveryArea ?? '').trim().slice(0, 120)
      const landmark = String(body.landmark ?? '').trim().slice(0, 200)
      const deliveryTime = String(body.deliveryTime ?? '').trim().slice(0, 80)
      if (customer.length < 2) throw new InputError('Enter a delivery name.')
      if (phone.length < 9) throw new InputError('Enter a valid phone number.')
      if (address.length < 5) throw new InputError('Enter a delivery address or landmark.')
      const fullAddress = [deliveryArea, address, landmark ? `Landmark: ${landmark}` : '', deliveryTime ? `Preferred time: ${deliveryTime}` : ''].filter(Boolean).join(' · ')

      const rawItems = body.items
      if (!Array.isArray(rawItems) || !rawItems.length) throw new InputError('Your basket is empty.')
      const seen = new Set<string>()
      const requested = rawItems.flatMap((entry) => {
        if (!entry || typeof entry !== 'object') return []
        const item = entry as { productId?: unknown; quantity?: unknown }
        const productId = String(item.productId ?? '').trim()
        const quantity = Number(item.quantity)
        const validQty = Number.isFinite(quantity) && quantity >= 0.5 && quantity <= 99 && Math.abs(quantity * 2 - Math.round(quantity * 2)) < 0.0001
        if (!productId || seen.has(productId) || !validQty) return []
        seen.add(productId)
        return [{ productId, quantity }]
      })
      if (!requested.length) throw new InputError('Your basket is empty.')

      const productResponse = await dbFetch(`/products?select=id,name,price,emoji,image,is_active,stock&id=in.(${requested.map((item) => item.productId).join(',')})`)
      if (!productResponse.ok) throw new Error('Product lookup failed')
      const products = await productResponse.json() as ProductRow[]
      const byId = new Map(products.map((product) => [product.id, product]))

      const items = requested.flatMap(({ productId, quantity }) => {
        const product = byId.get(productId)
        if (!product || product.is_active === false || product.stock < quantity) return []
        return [{
          product_id: productId,
          name: product.name,
          quantity,
          price: Number(product.price),
          emoji: '',
          image: product.image,
        }]
      })
      if (items.length !== requested.length) throw new InputError('Some products are no longer available. Review your basket and try again.')

      await deductStock(items.map((item) => ({ productId: item.product_id, quantity: item.quantity })))

      const total = items.reduce((sum, item) => sum + item.price * item.quantity, 0)
      const baseOrder = {
        id: `FP-${Date.now()}-${randomInt(10, 99)}`,
        user_id: user.id,
        customer,
        phone,
        address: fullAddress,
        total,
        status: 'Pending',
      }
      const order = {
        ...baseOrder,
        payment_method: paymentMethod,
        delivery_area: deliveryArea,
        landmark,
        delivery_time: deliveryTime,
        delivery_note: substitution,
      }
      let orderResponse = await dbFetch('/orders', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(order),
      })
      if (!orderResponse.ok) {
        // Backward compat if delivery/payment columns are not migrated yet.
        orderResponse = await dbFetch('/orders', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(baseOrder),
        })
      }
      if (!orderResponse.ok) throw new Error('Order creation failed')
      const orderRows = await orderResponse.json() as OrderRow[]

      const itemResponse = await dbFetch('/order_items', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(items.map((item) => ({ ...item, order_id: order.id }))),
      })
      if (!itemResponse.ok) {
        await dbFetch(`/orders?id=eq.${encodeURIComponent(order.id)}`, { method: 'DELETE' }).catch(() => undefined)
        await restoreStock(items.map((item) => ({ productId: item.product_id, quantity: item.quantity })))
          .catch((error) => console.error('Stock rollback failed:', error))
        throw new Error('Order item creation failed')
      }
      await recordAudit(user, 'stock.deducted', 'order', order.id, {
        userId: user.id,
        items: items.map((item) => ({ productId: item.product_id, quantity: item.quantity })),
      })
      await recordAudit(user, 'order.created', 'order', order.id, { userId: user.id, status: 'Pending', paymentMethod, deliveryArea, landmark, deliveryTime, ...(substitution ? { substitution } : {}) })
      await sendPush(
        'Order placed',
        `Order ${order.id} was received and is being reviewed.`,
        '/app/orders',
        { userIds: [user.id] },
      ).catch((error) => console.error('Customer push failed:', error))
      await sendPush(
        'New order placed',
        `${customer} placed order ${order.id}.`,
        '/admin/orders',
        { staff: true },
      ).catch((error) => console.error('Staff push failed:', error))

      return send(res, 200, {
        order: mapOrder(
          orderRows[0] ?? { ...order, created_at: new Date().toISOString() },
          items.map((item) => ({ ...item, order_id: order.id })),
        ),
      })
    }

    if (req.method === 'PATCH') {
      const actor = await requireStaff(req)
      const body = await readJson(req)
      const orderId = String(body.orderId ?? '').trim()
      const status = String(body.status ?? '').trim()
      if (!orderId) throw new InputError('Choose an order to update.')
      if (!statuses.has(status)) throw new InputError('Choose a valid order status.')

      const existingResponse = await dbFetch(`/orders?select=user_id,status&id=eq.${encodeURIComponent(orderId)}`)
      if (!existingResponse.ok) throw new Error('Order lookup failed')
      const existingRows = await existingResponse.json() as Array<{ user_id: string; status: string }>
      if (!existingRows.length) throw new InputError('That order could not be found.')
      const previous = existingRows[0]

      let reDeducted = false
      if (status !== 'Cancelled' && previous.status === 'Cancelled') {
        const restoredAt = await latestAuditTime('stock.restored', orderId)
        if (restoredAt && !await hasAuditAction('stock.deducted', orderId, restoredAt)) {
          const items = await loadOrderStockItems(orderId)
          await deductStock(items)
          await recordAudit(actor, 'stock.deducted', 'order', orderId, {
            userId: previous.user_id,
            items,
            reason: 'reopened',
          })
          reDeducted = true
        }
      }

      const response = await dbFetch(`/orders?id=eq.${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ status }),
      })
      if (!response.ok) throw new Error('Order update failed')
      const rows = await response.json() as OrderRow[]
      if (!rows.length) throw new InputError('That order could not be found.')
      let restocked = false
      const restoredAt = await latestAuditTime('stock.restored', orderId)
      if (status === 'Cancelled' && await hasAuditAction('stock.deducted', orderId, restoredAt)) {
        const restock = await loadOrderStockItems(orderId)
        if (restock.length) {
          await restoreStock(restock)
          await recordAudit(actor, 'stock.restored', 'order', orderId, {
            userId: previous.user_id,
            items: restock,
          })
          restocked = true
        }
      }
      await recordAudit(actor, 'order.status_change', 'order', orderId, {
        userId: previous.user_id,
        from: previous.status,
        status,
      })
      await sendPush(
        statusTitles[status] ?? 'Order update',
        `Order ${orderId} is now ${status.toLowerCase()}.`,
        '/app/orders',
        { userIds: [previous.user_id] },
      ).catch((error) => console.error('Status push failed:', error))
      return send(res, 200, { order: mapOrder(rows[0]), restocked, reDeducted })
    }

    return send(res, 405, { error: 'Method not allowed' })
  } catch (error) {
    if (error instanceof AuthError || error instanceof ForbiddenError) {
      return send(res, error instanceof AuthError ? 401 : 403, { error: error.message })
    }
    if (error instanceof InputError) return send(res, 400, { error: error.message })
    console.error('Orders API failed:', error)
    return send(res, 500, { error: 'Orders are temporarily unavailable. Please try again.' })
  }
}
