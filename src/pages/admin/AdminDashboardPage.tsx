import { Link } from 'react-router-dom'
import { BarChart, DonutChart, HorizontalBars, TrendChart } from '../../components/Charts'
import { useData } from '../../lib/data-store'
import { formatMoney } from '../../lib/format'
import type { ActivityEvent, Role } from '../../lib/types'

const statuses = ['Pending', 'Preparing', 'Out for delivery', 'Delivered', 'Cancelled'] as const

const actionLabels: Record<string, string> = {
  'session.open': 'App opened',
  'session.login': 'Signed in',
  'user.signup': 'Account created',
  'catalogue.search': 'Product search',
  'catalogue.filter': 'Category filter',
  'catalogue.add': 'Added to basket',
  'catalogue.increase': 'Quantity increased',
  'catalogue.decrease': 'Quantity reduced',
  'cart.open': 'Basket opened',
  'checkout.start': 'Checkout started',
  'order.created': 'Order placed',
  'order.view': 'Order viewed',
  'notification.open': 'Notifications opened',
  'notification.read': 'Notification opened',
  'notification.read_all': 'All notifications read',
  'notification.enable': 'Device notifications enabled',
  'notification.prompt_dismiss': 'Notification prompt dismissed',
  'profile.update': 'Profile updated',
  'support.contact': 'Support contacted',
  'tab.open': 'Tab opened',
  'cart.remove': 'Removed from basket',
  'product.save': 'Product saved',
  'product.delete': 'Product deleted',
  'order.status_change': 'Order status changed',
  'customer.update': 'Customer updated',
  'customer.role_change': 'Role changed',
  'website.save': 'Website saved',
  'image.upload': 'Image uploaded',
}

function dayKey(value: string) {
  return value.slice(0, 10)
}

function todayKey() {
  return new Date().toISOString().slice(0, 10)
}

function lastDayKeys(count: number) {
  const days: string[] = []
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date()
    date.setDate(date.getDate() - offset)
    days.push(date.toISOString().slice(0, 10))
  }
  return days
}

function actorKey(event: ActivityEvent) {
  return event.actorId || event.actorEmail || 'unknown'
}

function actorSet(rows: ActivityEvent[]) {
  return new Set(rows.map(actorKey).filter((key) => key !== 'unknown'))
}

function uniqueActors(rows: ActivityEvent[]) {
  return actorSet(rows).size
}

function percent(numerator: number, denominator: number) {
  return denominator ? `${Math.min(100, Math.round((numerator / denominator) * 100))}%` : '0%'
}

function shortDate(value: string) {
  return dayKey(value) || '—'
}

function weekKey(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() || 7) - 1))
  return monday.toISOString().slice(0, 10)
}

function lastWeekKeys(count: number) {
  const now = new Date()
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() || 7) - 1))
  const weeks: string[] = []
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(monday)
    date.setUTCDate(date.getUTCDate() - offset * 7)
    weeks.push(date.toISOString().slice(0, 10))
  }
  return weeks
}

function hourKey(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? -1 : date.getUTCHours()
}

function detailText(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

export function AdminDashboardPage() {
  const { orders, products, customers, events } = useData()

  const activity = [...events].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const shopper = activity.filter((event) => event.actorRole === 'customer')

  const today = todayKey()
  const last7 = new Set(lastDayKeys(7))
  const last30 = new Set(lastDayKeys(30))
  const opens = activity.filter((event) => event.action === 'session.open' || event.action === 'session.login')
  const openIds = new Set(opens.map((event) => event.id))
  const inDays = (rows: ActivityEvent[], keys: Set<string>) => rows.filter((event) => keys.has(dayKey(event.createdAt)))
  const openActors = new Map<string, number>()
  for (const event of opens) {
    const key = actorKey(event)
    openActors.set(key, (openActors.get(key) ?? 0) + 1)
  }
  const returningCount = [...openActors.values()].filter((count) => count > 1).length

  const usageRows = [
    { label: 'People using today', value: String(uniqueActors(inDays(shopper, new Set([today])))), detail: 'Distinct customer accounts' },
    { label: 'People using (7 days)', value: String(uniqueActors(inDays(shopper, last7))), detail: 'Distinct customer accounts' },
    { label: 'People using (30 days)', value: String(uniqueActors(inDays(shopper, last30))), detail: 'Distinct customer accounts' },
    { label: 'App opens today', value: String(inDays(opens, new Set([today])).length), detail: 'Sign-ins and returning sessions' },
    { label: 'App opens (7 days)', value: String(inDays(opens, last7).length), detail: 'Sign-ins and returning sessions' },
    { label: 'App opens (30 days)', value: String(inDays(opens, last30).length), detail: 'Sign-ins and returning sessions' },
    { label: 'Returning accounts', value: String(returningCount), detail: 'Opened the app more than once' },
  ]

  const dailyUsage = lastDayKeys(14).reverse().map((date) => {
    const rows = shopper.filter((event) => dayKey(event.createdAt) === date)
    return { date, people: uniqueActors(rows), opens: rows.filter((event) => openIds.has(event.id)).length, events: rows.length }
  })
  const weeklyUsage = lastWeekKeys(8).reverse().map((date) => {
    const rows = shopper.filter((event) => weekKey(event.createdAt) === date)
    return { week: date, people: uniqueActors(rows), opens: rows.filter((event) => openIds.has(event.id)).length, events: rows.length }
  })
  const hourlyAll = Array.from({ length: 24 }, (_, hour) => {
    const rows = shopper.filter((event) => hourKey(event.createdAt) === hour)
    return { hour, people: uniqueActors(rows), events: rows.length }
  })
  const hourlyUsage = hourlyAll.filter((row) => row.events > 0)

  const locationGroups = new Map<string, { country: string; city: string; people: Set<string>; events: number; last: string }>()
  const deviceGroups = new Map<string, { device: string; browser: string; people: Set<string>; events: number }>()
  for (const event of activity) {
    const country = detailText(event.details.country)
    const city = detailText(event.details.city)
    const locationKey = `${country}|${city}`
    const location = locationGroups.get(locationKey) ?? { country, city, people: new Set<string>(), events: 0, last: event.createdAt }
    location.people.add(actorKey(event))
    location.events += 1
    if (event.createdAt > location.last) location.last = event.createdAt
    locationGroups.set(locationKey, location)

    const device = detailText(event.details.device) || 'Unknown'
    const browser = detailText(event.details.browser) || 'Unknown'
    const deviceKey = `${device}|${browser}`
    const deviceRow = deviceGroups.get(deviceKey) ?? { device, browser, people: new Set<string>(), events: 0 }
    deviceRow.people.add(actorKey(event))
    deviceRow.events += 1
    deviceGroups.set(deviceKey, deviceRow)
  }
  const locations = [...locationGroups.values()]
    .map((row) => ({ country: row.country || 'Unknown', city: row.city || '—', people: row.people.size, events: row.events, last: row.last }))
    .sort((a, b) => b.events - a.events).slice(0, 12)
  const devices = [...deviceGroups.values()]
    .map((row) => ({ device: row.device, browser: row.browser, people: row.people.size, events: row.events }))
    .sort((a, b) => b.events - a.events).slice(0, 10)

  const tabGroups = new Map<string, { people: Set<string>; opens: number }>()
  for (const event of activity.filter((item) => item.action === 'tab.open')) {
    const tab = event.targetId || 'unknown'
    const row = tabGroups.get(tab) ?? { people: new Set<string>(), opens: 0 }
    row.people.add(actorKey(event))
    row.opens += 1
    tabGroups.set(tab, row)
  }
  const tabUsage = [...tabGroups.entries()]
    .map(([tab, row]) => ({ tab, people: row.people.size, opens: row.opens }))
    .sort((a, b) => b.opens - a.opens)

  const days = lastDayKeys(7)
  const recentActivity = shopper.filter((event) => days.includes(dayKey(event.createdAt)))
  const rowsFor = (actions: string[], rows = shopper) => rows.filter((event) => actions.includes(event.action))
  const countFor = (actions: string[], rows = shopper) => rowsFor(actions, rows).length

  const sessions = rowsFor(['session.open', 'session.login', 'user.signup'], shopper)
  const catalogue = shopper.filter((event) => event.action.startsWith('catalogue.'))
  const basketAdds = rowsFor(['catalogue.add', 'catalogue.increase'], shopper)
  const searches = rowsFor(['catalogue.search'], shopper)
  const checkouts = rowsFor(['checkout.start'], shopper)
  const placedOrders = rowsFor(['order.created'], shopper)
  const notificationOptIns = rowsFor(['notification.enable'], shopper)
  const supportContacts = rowsFor(['support.contact'], shopper)

  const funnel = [
    { label: 'App sessions', rows: sessions },
    { label: 'Catalogue engagement', rows: catalogue },
    { label: 'Added to basket', rows: basketAdds },
    { label: 'Checkout started', rows: checkouts },
    { label: 'Order placed', rows: placedOrders },
  ].map((step, index, all) => {
    const current = actorSet(step.rows)
    if (index === 0) return { label: step.label, users: current.size, events: step.rows.length, conversion: '100%' }
    const prior = actorSet(all[index - 1].rows)
    const retained = [...current].filter((key) => prior.has(key)).length
    return {
      label: step.label,
      users: current.size,
      events: step.rows.length,
      conversion: percent(retained, prior.size),
    }
  })

  const behaviourRows = [
    { label: 'Active accounts (7 days)', value: String(uniqueActors(recentActivity)), detail: 'Distinct accounts with activity' },
    { label: 'Behaviour events', value: String(shopper.length), detail: 'Recorded across shopper accounts' },
    { label: 'Catalogue searches', value: String(searches.length), detail: `${uniqueActors(searches)} shoppers searched` },
    { label: 'Search-to-basket', value: percent(uniqueActors(basketAdds), uniqueActors(searches)), detail: 'Searched shoppers who added an item' },
    { label: 'Checkout starts', value: String(checkouts.length), detail: `${uniqueActors(checkouts)} shoppers` },
    { label: 'Checkout completion', value: percent(uniqueActors(placedOrders), uniqueActors(checkouts)), detail: 'Started checkout → placed order' },
    { label: 'Notification opt-ins', value: String(notificationOptIns.length), detail: 'Prompt and bell combined' },
    { label: 'Notification opens', value: String(countFor(['notification.open'])), detail: 'Bell sheet opened' },
    { label: 'Order detail views', value: String(countFor(['order.view'])), detail: 'Customer order popups' },
    { label: 'Support contacts', value: String(supportContacts.length), detail: 'WhatsApp and email clicks' },
    { label: 'Profile updates', value: String(countFor(['profile.update'])), detail: 'Saved account details' },
    { label: 'Staff actions', value: String(activity.filter((event) => event.actorRole !== 'customer').length), detail: 'Admin and manager activity' },
  ]

  const dailyBehaviour = [...days].reverse().map((date) => {
    const rows = shopper.filter((event) => dayKey(event.createdAt) === date)
    return {
      date,
      sessions: countFor(['session.open', 'session.login', 'user.signup'], rows),
      catalogue: rows.filter((event) => event.action.startsWith('catalogue.')).length,
      adds: countFor(['catalogue.add', 'catalogue.increase'], rows),
      checkouts: countFor(['checkout.start'], rows),
      orders: countFor(['order.created'], rows),
    }
  })

  const actionGroups = new Map<string, ActivityEvent[]>()
  for (const event of activity) {
    actionGroups.set(event.action, [...(actionGroups.get(event.action) ?? []), event])
  }
  const eventBreakdown = [...actionGroups.entries()]
    .map(([action, rows]) => ({
      label: actionLabels[action] ?? action,
      count: rows.length,
      users: uniqueActors(rows),
      last: rows[0]?.createdAt ?? '',
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10)

  const userGroups = new Map<string, { label: string; role: Role; count: number; last: string }>()
  for (const event of activity) {
    const key = actorKey(event)
    if (key === 'unknown') continue
    const row = userGroups.get(key) ?? {
      label: event.actorEmail || `${key.slice(0, 8)}…`,
      role: event.actorRole,
      count: 0,
      last: event.createdAt,
    }
    row.count += 1
    userGroups.set(key, row)
  }
  const topActiveUsers = [...userGroups.values()].sort((a, b) => b.count - a.count).slice(0, 8)

  const interestGroups = new Map<string, { label: string; kind: string; count: number; results: number }>()
  for (const event of shopper.filter((item) => item.action === 'catalogue.search' || item.action === 'catalogue.filter')) {
    const label = event.targetId || String(event.details.term ?? '')
    if (!label) continue
    const key = `${event.action}:${label.toLowerCase()}`
    const row = interestGroups.get(key) ?? {
      label,
      kind: event.action === 'catalogue.search' ? 'Search' : 'Category',
      count: 0,
      results: 0,
    }
    row.count += 1
    const results = Number(event.details.results)
    if (Number.isFinite(results)) row.results = results
    interestGroups.set(key, row)
  }
  const topInterests = [...interestGroups.values()].sort((a, b) => b.count - a.count).slice(0, 6)

  const roleGroups = new Map<Role, { count: number; users: Set<string> }>()
  for (const event of activity) {
    const row = roleGroups.get(event.actorRole) ?? { count: 0, users: new Set<string>() }
    row.count += 1
    row.users.add(actorKey(event))
    roleGroups.set(event.actorRole, row)
  }
  const audienceMix = [...roleGroups.entries()]
    .map(([role, row]) => ({ role, count: row.count, users: row.users.size, share: percent(row.count, activity.length) }))
    .sort((a, b) => b.count - a.count)

  const sorted = [...orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const billable = sorted.filter((order) => order.status !== 'Cancelled')
  const delivered = billable.filter((order) => order.status === 'Delivered')
  const revenue = billable.reduce((sum, order) => sum + order.total, 0)
  const average = billable.length ? revenue / billable.length : 0
  const pending = sorted.filter((order) => order.status === 'Pending').length
  const lowStock = products.filter((product) => product.stock <= 12)

  const daily = new Map<string, { orders: number; delivered: number; revenue: number }>()
  for (const order of sorted) {
    const key = dayKey(order.createdAt)
    const row = daily.get(key) ?? { orders: 0, delivered: 0, revenue: 0 }
    row.orders += 1
    if (order.status === 'Delivered') row.delivered += 1
    if (order.status !== 'Cancelled') row.revenue += order.total
    daily.set(key, row)
  }
  const trend = [...daily.entries()].sort(([a], [b]) => b.localeCompare(a)).slice(0, 7)

  const productStats = new Map<string, { name: string; units: number; revenue: number }>()
  for (const order of billable) {
    for (const item of order.items) {
      const key = item.productId || item.name
      const row = productStats.get(key) ?? { name: item.name, units: 0, revenue: 0 }
      row.units += item.quantity
      row.revenue += item.price * item.quantity
      productStats.set(key, row)
    }
  }
  const topProducts = [...productStats.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 6)

  const customerStats = new Map<string, { name: string; orders: number; spend: number; last: string }>()
  for (const order of billable) {
    const key = order.customer.trim().toLowerCase()
    const row = customerStats.get(key) ?? { name: order.customer, orders: 0, spend: 0, last: order.createdAt }
    row.orders += 1
    row.spend += order.total
    if (order.createdAt > row.last) row.last = order.createdAt
    customerStats.set(key, row)
  }
  const topCustomers = [...customerStats.values()].sort((a, b) => b.spend - a.spend).slice(0, 6)

  const overviewRows = [
    { label: 'Gross order value', value: formatMoney(revenue), detail: 'Excludes cancelled orders' },
    { label: 'Orders placed', value: String(sorted.length), detail: `${delivered.length} delivered` },
    { label: 'Average order value', value: formatMoney(average), detail: 'Across billable orders' },
    { label: 'Fulfilment rate', value: `${billable.length ? Math.round((delivered.length / billable.length) * 100) : 0}%`, detail: 'Delivered ÷ billable orders' },
    { label: 'Orders awaiting action', value: String(pending), detail: 'Pending only' },
    { label: 'Registered customers', value: String(customers.length), detail: `${customerStats.size} with billable orders` },
    { label: 'Catalogue size', value: String(products.length), detail: `${products.filter((product) => product.active !== false).length} active products` },
    { label: 'Inventory value', value: formatMoney(products.reduce((sum, product) => sum + product.price * product.stock, 0)), detail: 'Catalogue price × stock' },
  ]

  const revenueTrend = trend.map(([date, row]) => ({ label: date.slice(5), value: Math.round(row.revenue), detail: formatMoney(row.revenue) })).reverse()
  const funnelBars = funnel.map((step) => ({ label: step.label, value: step.users, detail: step.conversion }))
  const dailyBehaviourBars = dailyBehaviour.map((row) => ({ label: row.date.slice(5), value: row.sessions }))
  const usageTrend = dailyUsage.map((row) => ({ label: row.date.slice(5), value: row.people }))
  const dailyUsageBars = dailyUsage.map((row) => ({ label: row.date.slice(5), value: row.opens }))
  const weeklyUsageBars = weeklyUsage.map((row) => ({ label: row.week.slice(5), value: row.people }))
  const hourlyBars = hourlyAll.map((row) => ({ label: String(row.hour).padStart(2, '0'), value: row.events }))
  const locationSlices = locations.map((row) => ({ label: row.city !== '—' ? `${row.country} · ${row.city}` : row.country, value: row.events }))
  const deviceSlices = devices.map((row) => ({ label: `${row.device} · ${row.browser}`, value: row.events }))
  const tabBars = tabUsage.map((row) => ({ label: row.tab, value: row.opens, detail: `${row.people} people` }))
  const eventBars = eventBreakdown.map((row) => ({ label: row.label, value: row.count, detail: `${row.users} users` }))

  return (
    <div className="admin-page">
      <header className="admin-page__head">
        <div>
          <p className="eyebrow">Overview</p>
          <h1>Business overview</h1>
          <p>Sales, app usage, customer behaviour, order flow and inventory health across FreshPoint.</p>
        </div>
        <Link to="/admin/orders" className="btn btn--primary btn--small">Manage orders</Link>
      </header>

      <div className="stat-grid stat-grid--admin">
        <div className="stat-card"><strong>{formatMoney(revenue)}</strong><small>Order value</small></div>
        <div className="stat-card"><strong>{sorted.length}</strong><small>Orders placed</small></div>
        <div className="stat-card"><strong>{formatMoney(average)}</strong><small>Average order</small></div>
        <div className="stat-card"><strong>{pending}</strong><small>Pending orders</small></div>
        <div className="stat-card"><strong>{uniqueActors(activity)}</strong><small>Active accounts</small></div>
        <div className="stat-card"><strong>{checkouts.length}</strong><small>Checkouts started</small></div>
      </div>

      <section className="admin-panel analytics-panel">
        <div className="admin-panel__head"><h2>Overview</h2><span className="admin-muted">All time</span></div>
        <div className="analytics-scroll">
          <table className="analytics-table">
            <thead><tr><th>Metric</th><th>Value</th><th>Detail</th></tr></thead>
            <tbody>
              {overviewRows.map((row) => (
                <tr key={row.label}><th scope="row">{row.label}</th><td><strong>{row.value}</strong></td><td>{row.detail}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="admin-panel analytics-panel">
        <div className="admin-panel__head"><h2>Analytics</h2><span className="admin-muted">Latest 7 order days</span></div>
        {trend.length ? (
          <>
            <TrendChart data={revenueTrend} ariaLabel="Order value trend over the latest seven order days" />
            <div className="analytics-scroll">
              <table className="analytics-table">
                <thead><tr><th>Date</th><th>Orders</th><th>Delivered</th><th>Revenue</th><th>Avg order</th></tr></thead>
                <tbody>
                  {trend.map(([date, row]) => (
                    <tr key={date}>
                      <th scope="row">{date}</th>
                      <td>{row.orders}</td>
                      <td>{row.delivered}</td>
                      <td><strong>{formatMoney(row.revenue)}</strong></td>
                      <td>{formatMoney(row.orders ? row.revenue / row.orders : 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : <p className="admin-muted">No sales data yet. Placed orders will appear here.</p>}
      </section>

      <section className="admin-panel analytics-panel">
        <div className="admin-panel__head"><h2>Behaviour</h2><span className="admin-muted">Tracked across the app</span></div>
        <div className="analytics-scroll">
          <table className="analytics-table">
            <thead><tr><th>Signal</th><th>Value</th><th>Detail</th></tr></thead>
            <tbody>
              {behaviourRows.map((row) => (
                <tr key={row.label}><th scope="row">{row.label}</th><td><strong>{row.value}</strong></td><td>{row.detail}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="admin-panel analytics-panel">
        <div className="admin-panel__head"><h2>Conversion funnel</h2><span className="admin-muted">Unique accounts</span></div>
        <HorizontalBars data={funnelBars} ariaLabel="Conversion funnel by unique accounts" />
        <div className="analytics-scroll">
          <table className="analytics-table">
            <thead><tr><th>Step</th><th>Users</th><th>Events</th><th>Conversion</th></tr></thead>
            <tbody>
              {funnel.map((step) => (
                <tr key={step.label}>
                  <th scope="row">{step.label}</th>
                  <td>{step.users}</td>
                  <td>{step.events}</td>
                  <td><strong>{step.conversion}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="admin-panel analytics-panel">
        <div className="admin-panel__head"><h2>Daily behaviour</h2><span className="admin-muted">Latest 7 days, newest first</span></div>
        <BarChart data={dailyBehaviourBars} ariaLabel="Daily session counts for the last seven days" />
        <div className="analytics-scroll">
          <table className="analytics-table">
            <thead><tr><th>Date</th><th>Sessions</th><th>Catalogue</th><th>Adds</th><th>Checkouts</th><th>Orders</th></tr></thead>
            <tbody>
              {dailyBehaviour.map((row) => (
                <tr key={row.date}>
                  <th scope="row">{row.date}</th>
                  <td>{row.sessions}</td>
                  <td>{row.catalogue}</td>
                  <td>{row.adds}</td>
                  <td>{row.checkouts}</td>
                  <td><strong>{row.orders}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="admin-panel analytics-panel">
        <div className="admin-panel__head"><h2>App usage</h2><span className="admin-muted">Customer accounts · UTC</span></div>
        <TrendChart data={usageTrend} ariaLabel="Daily active customer accounts over the last fourteen days" color="#0ea5e9" />
        <div className="analytics-scroll">
          <table className="analytics-table">
            <thead><tr><th>Signal</th><th>Value</th><th>Detail</th></tr></thead>
            <tbody>
              {usageRows.map((row) => (
                <tr key={row.label}><th scope="row">{row.label}</th><td><strong>{row.value}</strong></td><td>{row.detail}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="admin-columns">
        <section className="admin-panel analytics-panel">
          <div className="admin-panel__head"><h2>Daily usage</h2><span className="admin-muted">Last 14 days</span></div>
          <BarChart data={dailyUsageBars} ariaLabel="App opens per day over the last fourteen days" />
          <div className="analytics-scroll">
            <table className="analytics-table">
              <thead><tr><th>Date</th><th>People</th><th>Opens</th><th>Events</th></tr></thead>
              <tbody>
                {dailyUsage.map((row) => (
                  <tr key={row.date}><th scope="row">{row.date}</th><td>{row.people}</td><td>{row.opens}</td><td><strong>{row.events}</strong></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="admin-panel analytics-panel">
          <div className="admin-panel__head"><h2>Weekly usage</h2><span className="admin-muted">Last 8 weeks, starting Monday</span></div>
          <BarChart data={weeklyUsageBars} ariaLabel="Active customer accounts per week over the last eight weeks" color="#0ea5e9" />
          <div className="analytics-scroll">
            <table className="analytics-table">
              <thead><tr><th>Week</th><th>People</th><th>Opens</th><th>Events</th></tr></thead>
              <tbody>
                {weeklyUsage.map((row) => (
                  <tr key={row.week}><th scope="row">{row.week}</th><td>{row.people}</td><td>{row.opens}</td><td><strong>{row.events}</strong></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div className="admin-columns">
        <section className="admin-panel analytics-panel">
          <div className="admin-panel__head"><h2>Usage by hour</h2><span className="admin-muted">Hour of day · UTC</span></div>
          <BarChart data={hourlyBars} ariaLabel="Histogram of app events by hour of day" color="#f59e0b" />
          {hourlyUsage.length ? (
            <>
              <div className="analytics-scroll">
                <table className="analytics-table">
                  <thead><tr><th>Hour</th><th>People</th><th>Events</th></tr></thead>
                  <tbody>
                    {hourlyUsage.map((row) => (
                      <tr key={row.hour}><th scope="row">{String(row.hour).padStart(2, '0')}:00</th><td>{row.people}</td><td><strong>{row.events}</strong></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="admin-muted analytics-footnote">Hours with no activity are hidden.</p>
            </>
          ) : <p className="admin-muted">Hourly activity will appear here once people use the app.</p>}
        </section>

        <section className="admin-panel analytics-panel">
          <div className="admin-panel__head"><h2>Where customers access from</h2><span className="admin-muted">All roles · derived on the server</span></div>
          <DonutChart data={locationSlices} ariaLabel="Share of app events by country and city" unit="events" />
          {locations.length ? (
            <div className="analytics-scroll">
              <table className="analytics-table">
                <thead><tr><th>Location</th><th>People</th><th>Events</th><th>Last seen</th></tr></thead>
                <tbody>
                  {locations.map((row) => (
                    <tr key={`${row.country}:${row.city}`}>
                      <th scope="row">{row.country}{row.city !== '—' ? ` · ${row.city}` : ''}</th>
                      <td>{row.people}</td><td><strong>{row.events}</strong></td><td>{shortDate(row.last)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="admin-muted">Location data appears as customers use the app.</p>}
        </section>
      </div>

      <div className="admin-columns">
        <section className="admin-panel analytics-panel">
          <div className="admin-panel__head"><h2>Devices & browsers</h2><span className="admin-muted">Derived from request headers</span></div>
          <DonutChart data={deviceSlices} ariaLabel="Share of app events by device and browser" unit="events" />
          {devices.length ? (
            <div className="analytics-scroll">
              <table className="analytics-table">
                <thead><tr><th>Device</th><th>Browser</th><th>People</th><th>Events</th></tr></thead>
                <tbody>
                  {devices.map((row) => (
                    <tr key={`${row.device}:${row.browser}`}>
                      <th scope="row">{row.device}</th><td>{row.browser}</td><td>{row.people}</td><td><strong>{row.events}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="admin-muted">Device and browser activity will appear here.</p>}
        </section>

        <section className="admin-panel analytics-panel">
          <div className="admin-panel__head"><h2>Tab usage</h2><span className="admin-muted">Which areas people open</span></div>
          <HorizontalBars data={tabBars} ariaLabel="Tab opens by app area" />
          {tabUsage.length ? (
            <div className="analytics-scroll">
              <table className="analytics-table">
                <thead><tr><th>Tab</th><th>People</th><th>Opens</th></tr></thead>
                <tbody>
                  {tabUsage.map((row) => (
                    <tr key={row.tab}><th scope="row">{row.tab}</th><td>{row.people}</td><td><strong>{row.opens}</strong></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="admin-muted">Tab activity will appear here.</p>}
        </section>
      </div>

      <div className="admin-columns">
        <section className="admin-panel analytics-panel">
          <div className="admin-panel__head"><h2>Event breakdown</h2><span className="admin-muted">Top 10 actions</span></div>
          <HorizontalBars data={eventBars} ariaLabel="Most frequent tracked actions" />
          {eventBreakdown.length ? (
            <div className="analytics-scroll">
              <table className="analytics-table">
                <thead><tr><th>Action</th><th>Events</th><th>Users</th><th>Last seen</th></tr></thead>
                <tbody>
                  {eventBreakdown.map((row) => (
                    <tr key={row.label}>
                      <th scope="row">{row.label}</th>
                      <td>{row.count}</td>
                      <td>{row.users}</td>
                      <td>{shortDate(row.last)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="admin-muted">No tracked activity yet. Interactions will appear here.</p>}
        </section>

        <section className="admin-panel analytics-panel">
          <div className="admin-panel__head"><h2>Top active users</h2><span className="admin-muted">By tracked events</span></div>
          {topActiveUsers.length ? (
            <div className="analytics-scroll">
              <table className="analytics-table">
                <thead><tr><th>Account</th><th>Role</th><th>Events</th><th>Last seen</th></tr></thead>
                <tbody>
                  {topActiveUsers.map((row) => (
                    <tr key={row.label}>
                      <th scope="row">{row.label}</th>
                      <td>{row.role}</td>
                      <td><strong>{row.count}</strong></td>
                      <td>{shortDate(row.last)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="admin-muted">No active accounts recorded yet.</p>}
        </section>
      </div>

      <div className="admin-columns">
        <section className="admin-panel analytics-panel">
          <div className="admin-panel__head"><h2>Catalogue interests</h2><span className="admin-muted">Searches and filters</span></div>
          {topInterests.length ? (
            <div className="analytics-scroll">
              <table className="analytics-table">
                <thead><tr><th>Term / category</th><th>Type</th><th>Uses</th><th>Results</th></tr></thead>
                <tbody>
                  {topInterests.map((row) => (
                    <tr key={`${row.kind}:${row.label}`}>
                      <th scope="row">{row.label}</th>
                      <td>{row.kind}</td>
                      <td><strong>{row.count}</strong></td>
                      <td>{row.results || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="admin-muted">Search and filter activity will appear here.</p>}
        </section>

        <section className="admin-panel analytics-panel">
          <div className="admin-panel__head"><h2>Audience mix</h2><span className="admin-muted">Activity by role</span></div>
          {audienceMix.length ? (
            <div className="analytics-scroll">
              <table className="analytics-table">
                <thead><tr><th>Role</th><th>Accounts</th><th>Events</th><th>Share</th></tr></thead>
                <tbody>
                  {audienceMix.map((row) => (
                    <tr key={row.role}>
                      <th scope="row">{row.role}</th>
                      <td>{row.users}</td>
                      <td><strong>{row.count}</strong></td>
                      <td>{row.share}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="admin-muted">Audience activity will appear here.</p>}
        </section>
      </div>

      <div className="admin-columns">
        <section className="admin-panel analytics-panel">
          <div className="admin-panel__head"><h2>Order status</h2></div>
          <div className="analytics-scroll">
            <table className="analytics-table">
              <thead><tr><th>Status</th><th>Orders</th><th>Value</th><th>Share</th></tr></thead>
              <tbody>
                {statuses.map((status) => {
                  const rows = sorted.filter((order) => order.status === status)
                  const value = rows.reduce((sum, order) => sum + order.total, 0)
                  return (
                    <tr key={status}>
                      <th scope="row">{status}</th>
                      <td>{rows.length}</td>
                      <td><strong>{formatMoney(value)}</strong></td>
                      <td>{sorted.length ? Math.round((rows.length / sorted.length) * 100) : 0}%</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="admin-panel analytics-panel">
          <div className="admin-panel__head"><h2>Top products</h2><Link to="/admin/products" className="text-link">Catalogue</Link></div>
          {topProducts.length ? (
            <div className="analytics-scroll">
              <table className="analytics-table">
                <thead><tr><th>Product</th><th>Units</th><th>Revenue</th><th>Share</th></tr></thead>
                <tbody>
                  {topProducts.map((product) => (
                    <tr key={product.name}>
                      <th scope="row">{product.name}</th>
                      <td>{product.units}</td>
                      <td><strong>{formatMoney(product.revenue)}</strong></td>
                      <td>{revenue ? Math.round((product.revenue / revenue) * 100) : 0}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="admin-muted">No product sales recorded yet.</p>}
        </section>
      </div>

      <div className="admin-columns">
        <section className="admin-panel analytics-panel">
          <div className="admin-panel__head"><h2>Top customers</h2><Link to="/admin/customers" className="text-link">Customers</Link></div>
          {topCustomers.length ? (
            <div className="analytics-scroll">
              <table className="analytics-table">
                <thead><tr><th>Customer</th><th>Orders</th><th>Spend</th><th>Last order</th></tr></thead>
                <tbody>
                  {topCustomers.map((customer) => (
                    <tr key={customer.name}>
                      <th scope="row">{customer.name}</th>
                      <td>{customer.orders}</td>
                      <td><strong>{formatMoney(customer.spend)}</strong></td>
                      <td>{dayKey(customer.last)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="admin-muted">No customer spending recorded yet.</p>}
        </section>

        <section className="admin-panel analytics-panel">
          <div className="admin-panel__head"><h2>Inventory health</h2><Link to="/admin/products" className="text-link">Products</Link></div>
          {products.length ? (
            <div className="analytics-scroll">
              <table className="analytics-table">
                <thead><tr><th>Product</th><th>Stock</th><th>Value</th><th>Status</th></tr></thead>
                <tbody>
                  {[...products].sort((a, b) => a.stock - b.stock).slice(0, 6).map((product) => (
                    <tr key={product.id}>
                      <th scope="row">{product.name}</th>
                      <td>{product.stock}</td>
                      <td><strong>{formatMoney(product.price * product.stock)}</strong></td>
                      <td>{product.stock <= 12 ? 'Low stock' : product.stock <= 30 ? 'Watch' : 'Healthy'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="admin-muted">The catalogue is empty.</p>}
        </section>
      </div>

      {lowStock.length ? (
        <p className="admin-muted analytics-footnote">{lowStock.length} product{lowStock.length === 1 ? '' : 's'} at or below 12 units in stock.</p>
      ) : null}
    </div>
  )
}
