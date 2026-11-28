import { createHash, createHmac, randomInt } from 'node:crypto'
import { sendNotification, setVapidDetails } from 'web-push'

export type ApiRequest = {
  method?: string
  url?: string
  headers: Record<string, string | string[] | undefined>
  [Symbol.asyncIterator](): AsyncIterator<Buffer | string>
}

export type ApiResponse = {
  statusCode: number
  setHeader(name: string, value: string): void
  end(body?: string): void
}

export class InputError extends Error {}
export class AuthError extends Error {}
export class ForbiddenError extends Error {}

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024

const imageTypes = {
  jpg: { extension: 'jpg', contentType: 'image/jpeg' },
  png: { extension: 'png', contentType: 'image/png' },
  webp: { extension: 'webp', contentType: 'image/webp' },
} as const

export function detectImage(buffer: Buffer): keyof typeof imageTypes | null {
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return buffer[buffer.length - 2] === 0xff && buffer[buffer.length - 1] === 0xd9 ? 'jpg' : null
  }
  if (buffer.length >= 24
    && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    && buffer.subarray(12, 16).toString() === 'IHDR') {
    return 'png'
  }
  if (buffer.length >= 20
    && buffer.subarray(0, 4).toString() === 'RIFF'
    && buffer.subarray(8, 12).toString() === 'WEBP'
    && buffer.readUInt32LE(4) === buffer.length - 8
    && ['VP8 ', 'VP8L', 'VP8X'].includes(buffer.subarray(12, 16).toString())) {
    return 'webp'
  }
  return null
}

export async function readUploadedImage(
  req: ApiRequest,
  maxBytes = MAX_IMAGE_BYTES,
): Promise<{ buffer: Buffer; contentType: string; extension: string }> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
    size += buffer.length
    if (size > maxBytes) {
      throw new InputError(`Images must be smaller than ${Math.round(maxBytes / 1024 / 1024)} MB.`)
    }
    chunks.push(buffer)
  }
  if (!size) throw new InputError('Choose an image to upload.')

  const buffer = Buffer.concat(chunks)
  const kind = detectImage(buffer)
  if (!kind) throw new InputError('Choose a valid JPEG, PNG or WebP image.')
  return { buffer, ...imageTypes[kind] }
}

const supabaseUrl = (process.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '')
const anonKey = process.env.VITE_SUPABASE_ANON_KEY ?? ''
const secretKey = process.env.SUPABASE_SECRET_KEY ?? ''
const resendKey = process.env.RESEND_API_KEY ?? ''
const fromEmail = process.env.RESEND_FROM_EMAIL || 'FreshPoint <hello@freshpointltd.com>'
const siteUrl = (process.env.SITE_URL || 'https://freshpointltd.com').replace(/\/+$/, '')
const siteHost = siteUrl.replace(/^https?:\/\//, '').split('/')[0]
const r2Base = (process.env.VITE_R2_PUBLIC_BASE_URL ?? '').replace(/\/+$/, '')
const heroKey = process.env.VITE_R2_HERO_KEY || 'hero-market.jpg'
const vapidPublicKey = process.env.VAPID_PUBLIC_KEY ?? ''
const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY ?? ''
const vapidSubject = process.env.VAPID_SUBJECT || 'mailto:hello@freshpointltd.com'

const logoUrl = r2Base ? `${r2Base}/brand/logo-light.png` : `${siteUrl}/logo-light.png`
const heroUrl = r2Base ? `${r2Base}/${heroKey}` : `${siteUrl}/images/hero-market.jpg`
const CODE_TTL_MS = 10 * 60 * 1000

export function send(res: ApiResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

export async function readJson(req: ApiRequest): Promise<Record<string, unknown>> {
  // Vercel's local dev server pre-parses the body; production streams it.
  const parsed = (req as ApiRequest & { body?: unknown }).body
  if (typeof parsed === 'string' || Buffer.isBuffer(parsed)) {
    return JSON.parse(Buffer.isBuffer(parsed) ? parsed.toString('utf8') : parsed) as Record<string, unknown>
  }
  if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>

  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
}

export function assertConfigured() {
  if (!supabaseUrl || !anonKey || !secretKey || !resendKey) {
    throw new Error('Email services are not configured')
  }
}

export function assertAuthConfigured() {
  if (!supabaseUrl || !anonKey || !secretKey) {
    throw new Error('Authentication is not configured')
  }
}

function authHeaders(key: string): Record<string, string> {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  }
}

export function adminFetch(path: string, init: RequestInit = {}) {
  return fetch(`${supabaseUrl}${path}`, {
    ...init,
    headers: { ...authHeaders(secretKey), ...(init.headers as Record<string, string>) },
  })
}

export function publicFetch(path: string, init: RequestInit = {}) {
  return fetch(`${supabaseUrl}${path}`, {
    ...init,
    headers: { ...authHeaders(anonKey), ...(init.headers as Record<string, string>) },
  })
}

export function dbFetch(path: string, init: RequestInit = {}) {
  return adminFetch(`/rest/v1${path}`, init)
}

type StockItem = { productId: string; quantity: number }
type StockRow = { id: string; stock: number | string; is_active?: boolean; updated_at: string }

function stockUnavailable() {
  return new InputError('Some products are no longer available. Review your basket and try again.')
}

function missingStockRpc(payload: string, status: number) {
  if (status === 404) return true
  const message = payload.toLowerCase()
  return message.includes('could not find the function public.deduct_stock')
    || message.includes('could not find the function public.restock_order')
    || message.includes('pgrst202')
}

async function readStockRow(productId: string) {
  const response = await dbFetch(`/products?select=id,stock,is_active,updated_at&id=eq.${encodeURIComponent(productId)}`)
  if (!response.ok) throw new Error('Stock lookup failed')
  const rows = await response.json() as StockRow[]
  return rows[0] ?? null
}

async function patchStock(item: StockItem, nextStock: number, previous: StockRow) {
  const response = await dbFetch(
    `/products?id=eq.${encodeURIComponent(item.productId)}&updated_at=eq.${encodeURIComponent(previous.updated_at)}`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ stock: nextStock }),
    },
  )
  if (!response.ok) throw new Error('Stock update failed')
  return (await response.json() as StockRow[]).length > 0
}

async function deductStockFallback(items: StockItem[]) {
  const applied: StockItem[] = []
  try {
    for (const item of items) {
      let updated = false
      for (let attempt = 0; attempt < 8 && !updated; attempt += 1) {
        const product = await readStockRow(item.productId)
        if (!product || product.is_active === false || Number(product.stock) < item.quantity) throw stockUnavailable()
        updated = await patchStock(item, Number(product.stock) - item.quantity, product)
      }
      if (!updated) throw stockUnavailable()
      applied.push(item)
    }
  } catch (error) {
    await restoreStock(applied).catch((restoreError) => console.error('Stock rollback failed:', restoreError))
    throw error
  }
}

export async function deductStock(items: StockItem[]) {
  if (!items.length) return
  const payload = JSON.stringify({ p_items: items.map((item) => ({ productId: item.productId, quantity: item.quantity })) })
  const response = await adminFetch('/rest/v1/rpc/deduct_stock', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: payload,
  })
  if (response.ok) {
    const rows = await response.json() as unknown
    if (!Array.isArray(rows) || rows.length !== items.length) throw stockUnavailable()
    return
  }
  const text = await response.text()
  if (missingStockRpc(text, response.status)) {
    await deductStockFallback(items)
    return
  }
  if (text.toLowerCase().includes('insufficient stock') || text.toLowerCase().includes('unavailable product')) {
    throw stockUnavailable()
  }
  throw new Error('Stock deduction failed')
}

export async function restoreStock(items: StockItem[]) {
  if (!items.length) return
  const response = await adminFetch('/rest/v1/rpc/restock_order_items', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ p_items: items.map((item) => ({ productId: item.productId, quantity: item.quantity })) }),
  })
  if (response.ok) return
  const text = await response.text()
  if (!missingStockRpc(text, response.status)) throw new Error('Stock restore failed')

  for (const item of items) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const product = await readStockRow(item.productId)
      if (!product) break
      if (await patchStock(item, Number(product.stock) + item.quantity, product)) break
    }
  }
}

export type ProfileIdentity = {
  id: string
  username?: string | null
  email?: string | null
  phone?: string | null
}

/** Resolve a username without depending on the identity RPCs' grants. */
export async function findProfileByUsername(username: string): Promise<ProfileIdentity | null> {
  const response = await dbFetch(`/profiles?select=id,username,email,phone&username=ilike.${encodeURIComponent(username)}`)
  if (!response.ok) throw new Error('Username lookup failed')
  const rows = await response.json() as ProfileIdentity[]
  const expected = username.toLowerCase()
  return rows.find((row) => String(row.username ?? '').toLowerCase() === expected) ?? null
}

/** Resolve a phone number regardless of how the stored profile formats it. */
export async function findProfileByPhone(phone: string): Promise<ProfileIdentity | null> {
  const response = await dbFetch('/profiles?select=id,username,email,phone&phone=not.is.null')
  if (!response.ok) throw new Error('Phone lookup failed')
  const digits = phone.replace(/\D/g, '')
  const rows = await response.json() as ProfileIdentity[]
  return rows.find((row) => String(row.phone ?? '').replace(/\D/g, '') === digits) ?? null
}

export type PendingConfirmation = {
  email: string
  full_name: string
  created_at: string
  expires_at: string
}

export async function getPendingConfirmation(email: string): Promise<PendingConfirmation | null> {
  const response = await dbFetch(`/email_confirmations?select=email,full_name,created_at,expires_at&email=eq.${encodeURIComponent(email)}`)
  if (!response.ok) throw new Error('Confirmation lookup failed')
  const rows = await response.json() as PendingConfirmation[]
  return rows[0] ?? null
}

/** Usernames and phones reserved by signups that are still awaiting confirmation. */
export async function pendingIdentityExists(field: 'username' | 'phone', value: string): Promise<boolean> {
  const path = field === 'username'
    ? `/email_confirmations?select=username&username=ilike.${encodeURIComponent(value)}`
    : '/email_confirmations?select=phone&phone=not.is.null'
  const response = await dbFetch(path)
  if (response.status === 404) return false
  if (!response.ok) throw new Error('Pending identity lookup failed')
  const rows = await response.json() as Array<{ username?: string | null; phone?: string | null }>
  const expected = field === 'username' ? value.toLowerCase() : value.replace(/\D/g, '')
  return rows.some((row) => {
    const stored = String(row[field] ?? '')
    return field === 'username' ? stored.toLowerCase() === expected : stored.replace(/\D/g, '') === expected
  })
}

export type AuthUser = {
  id: string
  email?: string | null
  app_metadata?: { role?: string; [key: string]: unknown }
  user_metadata?: Record<string, unknown>
}

export type Role = 'admin' | 'manager' | 'customer'

export function roleFromUser(user: AuthUser | null | undefined): Role {
  const role = user?.app_metadata?.role
  return role === 'admin' || role === 'manager' ? role : 'customer'
}

export type AuditEntry = {
  id: string
  createdAt: string
  actorId: string
  actorEmail: string
  actorRole: Role
  action: string
  targetType: string
  targetId: string
  details: Record<string, unknown>
}

export async function recordAudit(
  actor: AuthUser | null | undefined,
  action: string,
  targetType: string,
  targetId: string,
  details: Record<string, unknown> = {},
) {
  if (!actor) return
  const response = await dbFetch('/audit_logs', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      actor_id: actor.id,
      actor_email: actor.email ?? '',
      actor_role: roleFromUser(actor),
      action,
      target_type: targetType,
      target_id: targetId,
      details,
    }),
  })
  if (!response.ok) console.warn('Audit log write failed:', response.status)
}

export function clientEventContext(headers: Record<string, string | string[] | undefined>): Record<string, string> {
  const read = (name: string) => {
    const value = headers[name]
    const raw = Array.isArray(value) ? value[0] : value
    return typeof raw === 'string' ? raw.trim() : ''
  }
  const context: Record<string, string> = {}
  const country = (read('x-vercel-ip-country') || read('cf-ipcountry')).toUpperCase()
  if (/^[A-Z]{2}$/.test(country)) context.country = country
  const region = read('x-vercel-ip-country-region').slice(0, 80)
  if (region) context.region = region
  const rawCity = read('x-vercel-ip-city')
  if (rawCity) {
    let city = rawCity
    try { city = decodeURIComponent(rawCity) } catch { /* keep raw header value */ }
    context.city = city.slice(0, 80)
  }
  const agent = read('user-agent').toLowerCase()
  if (agent) {
    context.device = /ipad|tablet|kindle|silk/.test(agent)
      ? 'Tablet'
      : /iphone|android|mobile|windows phone/.test(agent)
        ? 'Mobile'
        : 'Desktop'
    context.browser = /edg(?:e|ios)?\//.test(agent) ? 'Edge'
      : /firefox\//.test(agent) ? 'Firefox'
        : /chrome\//.test(agent) ? 'Chrome'
          : /safari\//.test(agent) ? 'Safari'
            : 'Other'
  }
  return context
}

export type LoginRateCheck = {
  allowed: boolean
  retryAfter: number
  attemptsRemaining: number
}

export type TokenSession = {
  access_token: string
  refresh_token: string
  expires_in: number
  token_type: string
  user: AuthUser
}

function loginHash(value: string) {
  return createHmac('sha256', secretKey).update(value).digest('hex')
}

export function loginIdentityKey(surface: string, identifier: string) {
  return `login:${loginHash(`${surface}:${identifier.trim().toLowerCase()}`)}`
}

export function otpRateKey(kind: string, identifier: string) {
  return `otp:${loginHash(`${kind}:${identifier.trim().toLowerCase()}`)}`
}

export function loginIpKey(req: ApiRequest) {
  const headerNames = ['x-vercel-forwarded-for', 'x-real-ip', 'x-forwarded-for']
  let raw = ''
  for (const name of headerNames) {
    const value = req.headers[name]
    if (value) {
      raw = Array.isArray(value) ? value[0] : value
      break
    }
  }
  const ip = String(raw ?? '').split(',')[0].trim().slice(0, 64) || 'unknown'
  return `login-ip:${loginHash(ip)}`
}

type RateRow = {
  attempts: number
  created_at: string
  expires_at: string
  updated_at: string
}

async function consumeLoginAttemptFromStore(
  key: string,
  limit: number,
  windowSeconds: number,
  blockSeconds: number,
): Promise<LoginRateCheck> {
  for (let round = 0; round < 5; round += 1) {
    const now = Date.now()
    const nowIso = new Date(now).toISOString()
    const read = await dbFetch(`/email_confirmations?select=attempts,created_at,expires_at,updated_at&email=eq.${encodeURIComponent(key)}`)
    if (!read.ok) throw new Error('Rate limit lookup failed')
    const row = (await read.json() as RateRow[])[0]

    if (!row) {
      const insert = await dbFetch('/email_confirmations', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          email: key,
          user_id: '00000000-0000-0000-0000-000000000000',
          code_hash: key,
          full_name: 'login',
          username: 'attempt',
          account_type: 'household',
          attempts: 1,
          expires_at: nowIso,
          created_at: nowIso,
          updated_at: nowIso,
        }),
      })
      if (insert.ok) return { allowed: true, retryAfter: 0, attemptsRemaining: Math.max(limit - 1, 0) }
      if (insert.status === 409) continue
      throw new Error('Rate limit write failed')
    }

    const blockedUntil = new Date(row.expires_at).getTime()
    if (Number.isFinite(blockedUntil) && blockedUntil > now && row.attempts >= limit) {
      return {
        allowed: false,
        retryAfter: Math.max(1, Math.ceil((blockedUntil - now) / 1000)),
        attemptsRemaining: 0,
      }
    }

    const firstFailure = new Date(row.created_at).getTime()
    const expired = !Number.isFinite(firstFailure) || firstFailure <= now - windowSeconds * 1000
    const attempts = expired ? 1 : row.attempts + 1
    const expiresAt = new Date(attempts >= limit ? now + blockSeconds * 1000 : now).toISOString()
    const update = await dbFetch(
      `/email_confirmations?email=eq.${encodeURIComponent(key)}&updated_at=eq.${encodeURIComponent(row.updated_at)}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          attempts,
          created_at: expired ? nowIso : row.created_at,
          expires_at: expiresAt,
          updated_at: nowIso,
        }),
      },
    )
    if (!update.ok) throw new Error('Rate limit write failed')
    if ((await update.json() as unknown[]).length) {
      if (attempts >= limit) return { allowed: false, retryAfter: blockSeconds, attemptsRemaining: 0 }
      return { allowed: true, retryAfter: 0, attemptsRemaining: Math.max(limit - attempts, 0) }
    }
  }
  throw new Error('Rate limit conflict')
}

export async function consumeLoginAttempt(
  key: string,
  limit: number,
  windowSeconds: number,
  blockSeconds: number,
): Promise<LoginRateCheck> {
  const rpc = await dbFetch('/rpc/consume_login_attempt', {
    method: 'POST',
    body: JSON.stringify({
      p_key: key,
      p_limit: limit,
      p_window_seconds: windowSeconds,
      p_block_seconds: blockSeconds,
    }),
  }).catch(() => null)

  if (rpc?.ok) {
    const payload = await rpc.json() as unknown
    const rows = Array.isArray(payload) ? payload : [payload]
    const row = rows[0] as { allowed?: boolean; retry_after?: number; attempts_remaining?: number } | undefined
    if (row && typeof row.allowed === 'boolean') {
      return {
        allowed: row.allowed,
        retryAfter: Math.max(0, Number(row.retry_after) || 0),
        attemptsRemaining: Math.max(0, Number(row.attempts_remaining) || 0),
      }
    }
  }

  return consumeLoginAttemptFromStore(key, limit, windowSeconds, blockSeconds)
}

export async function clearLoginAttempts(keys: string[]) {
  if (!keys.length) return
  await Promise.allSettled(keys.map(async (key) => {
    await dbFetch(`/login_rate_limits?attempt_key=eq.${encodeURIComponent(key)}`, {
      method: 'DELETE',
      headers: { Prefer: 'return=minimal' },
    })
    await dbFetch(`/email_confirmations?email=eq.${encodeURIComponent(key)}`, {
      method: 'DELETE',
      headers: { Prefer: 'return=minimal' },
    })
  }))
}

export async function checkOtpRate(req: ApiRequest, kind: string, identifier: string) {
  const accountKey = otpRateKey(kind, identifier)
  const ipKey = otpRateKey(`${kind}-ip`, loginIpKey(req))
  const checks = await Promise.all([
    consumeLoginAttempt(accountKey, 20, 900, 900),
    consumeLoginAttempt(ipKey, 100, 900, 900),
  ])
  const limited = checks.find((check) => !check.allowed)
  return { allowed: !limited, retryAfter: limited?.retryAfter ?? 0, accountKey }
}

export async function clearOtpRate(kind: string, identifier: string) {
  await clearLoginAttempts([otpRateKey(kind, identifier)])
}

export type VerifiedCode<T> = {
  valid: boolean
  attemptsRemaining: number
  record: T | null
}

/** Atomically consume a one-time code with compare-and-swap concurrency safety. */
export async function verifyCodeRecord<T extends Record<string, unknown>>(
  table: 'email_confirmations' | 'password_resets',
  email: string,
  codeHash: string,
  maxAttempts = 5,
): Promise<VerifiedCode<T>> {
  const rpc = await dbFetch('/rpc/consume_otp_attempt', {
    method: 'POST',
    body: JSON.stringify({ p_table: table, p_email: email, p_code_hash: codeHash, p_max_attempts: maxAttempts }),
  }).catch(() => null)
  if (rpc?.ok) {
    const payload = await rpc.json() as unknown
    const rows = Array.isArray(payload) ? payload : [payload]
    const row = rows[0] as { valid?: boolean; attempts_remaining?: number; payload?: T } | undefined
    if (row && typeof row.valid === 'boolean') {
      return {
        valid: row.valid,
        attemptsRemaining: Math.max(0, Number(row.attempts_remaining) || 0),
        record: row.valid ? row.payload ?? null : null,
      }
    }
  }

  for (let round = 0; round < 5; round += 1) {
    const read = await dbFetch(`/${table}?select=*&email=eq.${encodeURIComponent(email)}`)
    if (!read.ok) throw new Error('Code lookup failed')
    const record = (await read.json() as Array<T & {
      attempts: number
      code_hash: string
      expires_at: string
      updated_at: string
    }>)[0]
    if (!record || record.attempts >= maxAttempts || Date.parse(record.expires_at) < Date.now()) {
      return { valid: false, attemptsRemaining: 0, record: null }
    }

    if (record.code_hash !== codeHash) {
      const update = await dbFetch(
        `/${table}?email=eq.${encodeURIComponent(email)}&updated_at=eq.${encodeURIComponent(record.updated_at)}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ attempts: record.attempts + 1 }),
        },
      )
      if (!update.ok) throw new Error('Code attempt update failed')
      if ((await update.json() as unknown[]).length) {
        return {
          valid: false,
          attemptsRemaining: Math.max(maxAttempts - record.attempts - 1, 0),
          record: null,
        }
      }
      continue
    }

    const removed = await dbFetch(
      `/${table}?email=eq.${encodeURIComponent(email)}&code_hash=eq.${encodeURIComponent(codeHash)}&attempts=eq.${record.attempts}`,
      { method: 'DELETE', headers: { Prefer: 'return=representation' } },
    )
    if (!removed.ok) throw new Error('Code consumption failed')
    if ((await removed.json() as unknown[]).length) {
      return { valid: true, attemptsRemaining: maxAttempts - record.attempts, record }
    }
  }
  throw new Error('Code verification conflict')
}

export async function refreshConfirmationCode(
  email: string,
  codeHash: string,
  expiresAt: string,
): Promise<{ throttled: boolean; fullName: string }> {
  for (let round = 0; round < 5; round += 1) {
    const read = await dbFetch(`/email_confirmations?select=full_name,created_at,updated_at&email=eq.${encodeURIComponent(email)}`)
    if (!read.ok) throw new Error('Confirmation lookup failed')
    const row = (await read.json() as Array<{ full_name: string; created_at: string; updated_at: string }>)[0]
    if (!row) throw new InputError('Start signup again to receive a new code.')
    if (Date.now() - new Date(row.created_at).getTime() < 30_000) {
      return { throttled: true, fullName: row.full_name }
    }

    const update = await dbFetch(
      `/email_confirmations?email=eq.${encodeURIComponent(email)}&updated_at=eq.${encodeURIComponent(row.updated_at)}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          code_hash: codeHash,
          attempts: 0,
          expires_at: expiresAt,
          created_at: new Date().toISOString(),
        }),
      },
    )
    if (!update.ok) throw new Error('Could not refresh code')
    if ((await update.json() as unknown[]).length) {
      return { throttled: false, fullName: row.full_name }
    }
  }
  throw new Error('Code refresh conflict')
}

export async function signInWithPassword(
  identifier: string,
  password: string,
  usePhone: boolean,
): Promise<TokenSession | null> {
  const response = await publicFetch('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ [usePhone ? 'phone' : 'email']: identifier, password }),
  })
  if (!response.ok) return null
  const data = await response.json() as Partial<TokenSession>
  if (!data.access_token || !data.refresh_token) return null
  return data as TokenSession
}

export type AuditLogFilters = {
  action?: string
  search?: string
  from?: string
  to?: string
}

export type AuditLogPage = {
  entries: AuditEntry[]
  total: number
  limit: number
  offset: number
  actions: string[]
}

function auditDateBound(value: string | undefined, end = false) {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return ''
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value}T${end ? '23:59:59.999' : '00:00:00.000'}Z`
    : value
}

function auditFilterQuery(filters: AuditLogFilters) {
  const parts = ['action=neq.auth.login_attempt']
  const action = String(filters.action ?? '').trim().slice(0, 80)
  if (action) parts.push(`action=eq.${encodeURIComponent(action)}`)
  const from = auditDateBound(filters.from)
  if (from) parts.push(`created_at=gte.${encodeURIComponent(from)}`)
  const to = auditDateBound(filters.to, true)
  if (to) parts.push(`created_at=lte.${encodeURIComponent(to)}`)
  const search = String(filters.search ?? '').trim().slice(0, 100)
  if (search) {
    const escaped = search.replace(/[\\%_]/g, (char) => `\\${char}`)
    const term = encodeURIComponent(`%${escaped}%`)
    parts.push(`or=(actor_email.ilike.${term},action.ilike.${term},target_type.ilike.${term},target_id.ilike.${term})`)
  }
  return parts.join('&')
}

export async function listAuditLogPage(limit: number, offset: number, filters: AuditLogFilters): Promise<AuditLogPage> {
  const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 100)
  const safeOffset = Math.max(Math.floor(offset), 0)
  const query = auditFilterQuery(filters)
  const response = await dbFetch(
    `/audit_logs?select=id,created_at,actor_id,actor_email,actor_role,action,target_type,target_id,details&${query}&order=created_at.desc&limit=${safeLimit}&offset=${safeOffset}`,
    { headers: { Prefer: 'count=exact' } },
  )
  if (!response.ok) throw new Error('Audit log lookup failed')
  const range = response.headers.get('content-range') ?? ''
  const total = Math.max(0, Number(range.split('/').pop()) || 0)
  const actionsResponse = await dbFetch('/audit_logs?select=action&action=neq.auth.login_attempt&order=action.asc&limit=1000')
  if (!actionsResponse.ok) throw new Error('Audit actions lookup failed')
  const actionRows = await actionsResponse.json() as Array<{ action: string }>
  const actions = [...new Set(actionRows.map((row) => row.action).filter(Boolean))]
  return {
    entries: mapAuditRows(await response.json() as AuditRow[]),
    total,
    limit: safeLimit,
    offset: safeOffset,
    actions,
  }
}

type AuditRow = {
  id: number | string
  created_at: string
  actor_id: string | null
  actor_email: string | null
  actor_role: string | null
  action: string
  target_type: string
  target_id: string | null
  details: Record<string, unknown> | null
}

function mapAuditRows(rows: AuditRow[]): AuditEntry[] {
  return rows.map((row) => ({
    id: String(row.id),
    createdAt: row.created_at,
    actorId: row.actor_id ?? '',
    actorEmail: row.actor_email ?? '',
    actorRole: roleFromUser({ id: '', app_metadata: { role: row.actor_role ?? undefined } }),
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id ?? '',
    details: row.details ?? {},
  }))
}

export async function listAuditLogs(limit = 200, offset = 0): Promise<AuditEntry[]> {
  const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 1000)
  const safeOffset = Math.max(Math.floor(offset), 0)
  const response = await dbFetch(`/audit_logs?select=id,created_at,actor_id,actor_email,actor_role,action,target_type,target_id,details&action=neq.auth.login_attempt&order=created_at.desc&limit=${safeLimit}&offset=${safeOffset}`)
  if (!response.ok) throw new Error('Audit log lookup failed')
  return mapAuditRows(await response.json() as AuditRow[])
}

function bearerToken(req: ApiRequest) {
  const raw = req.headers.authorization ?? req.headers.Authorization
  const header = Array.isArray(raw) ? raw[0] : raw
  return header?.startsWith('Bearer ') ? header.slice(7).trim() : ''
}

export async function requireUser(req: ApiRequest): Promise<AuthUser> {
  const token = bearerToken(req)
  if (!token) throw new AuthError('Sign in to continue.')
  if (!supabaseUrl || !anonKey) throw new Error('Authentication is not configured')

  const response = await publicFetch('/auth/v1/user', {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok) throw new AuthError('Your session has expired. Please sign in again.')
  return await response.json() as AuthUser
}

export async function requireStaff(req: ApiRequest): Promise<AuthUser> {
  const user = await requireUser(req)
  const role = roleFromUser(user)
  if (role !== 'admin' && role !== 'manager') throw new ForbiddenError('Staff access required.')
  return user
}

export async function requireAdmin(req: ApiRequest): Promise<AuthUser> {
  const user = await requireUser(req)
  if (roleFromUser(user) !== 'admin') throw new ForbiddenError('Admin access required.')
  return user
}

export function newCode() {
  return String(randomInt(100000, 1000000))
}

export function hashCode(code: string) {
  return createHash('sha256').update(`${code}:${secretKey}`).digest('hex')
}

export function codeExpiry() {
  return new Date(Date.now() + CODE_TTL_MS).toISOString()
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char] ?? char)
}

function greeting(name: string) {
  return escapeHtml(name.trim().split(/\s+/)[0] || 'there')
}

function layout(content: string, preheader: string) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>FreshPoint</title></head>
<body style="margin:0;padding:0;background:#f1f5f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#142b1d;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f2;padding:28px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 12px 32px rgba(20,75,40,.10);">
<tr><td style="height:4px;background:#16a34a;"></td></tr>
<tr><td style="background:#166534;padding:24px 32px;">
<img src="${logoUrl}" alt="FreshPoint" width="140" style="display:block;max-width:140px;height:auto;border:0;" />
<p style="margin:10px 0 0;color:#dcfce7;font-size:11px;letter-spacing:.14em;text-transform:uppercase;">Your everyday fresh market</p>
</td></tr>
<tr><td style="padding:36px 32px 32px;">${content}</td></tr>
<tr><td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:22px 32px;color:#64748b;font-size:12px;line-height:1.6;">
<strong style="color:#166534;">FreshPoint</strong> · Fresh vegetables, fruits, grains and everyday essentials.<br />
Delivered across South Sudan · <a href="${siteUrl}" style="color:#166534;text-decoration:none;">${escapeHtml(siteHost)}</a>
</td></tr>
</table>
</td></tr></table>
</body></html>`
}

function button(href: string, label: string) {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;background:#166534;color:#ffffff;text-decoration:none;padding:13px 26px;border-radius:9px;font-weight:600;font-size:15px;line-height:1.2;">${escapeHtml(label)}</a>`
}

function codeBlock(code: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 22px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;"><tr><td style="padding:18px 26px;font-family:'SFMono-Regular',Consolas,'Courier New',monospace;font-size:30px;letter-spacing:8px;color:#14532d;font-weight:700;">${escapeHtml(code)}</td></tr></table>`
}

function finePrint(text: string) {
  return `<p style="margin:20px 0 0;color:#64748b;font-size:12px;line-height:1.6;">${text}</p>`
}

export async function sendConfirmationEmail(email: string, name: string, code: string) {
  const content = `
<h1 style="margin:0 0 12px;font-size:24px;line-height:1.3;color:#14532d;">Confirm your email</h1>
<p style="margin:0 0 22px;font-size:15px;line-height:1.7;">Hi ${greeting(name)}, use the code below to finish creating your FreshPoint account.</p>
${codeBlock(code)}
${finePrint('This code expires in 10 minutes. If you did not sign up, you can safely ignore this email.')}`
  await sendEmail(email, 'Confirm your FreshPoint email', layout(content, 'Confirm your email to finish setting up your FreshPoint account.'))
}

export async function sendWelcomeEmail(email: string, name: string) {
  const content = `
<img src="${heroUrl}" alt="Fresh produce at a market" width="536" style="display:block;width:100%;max-width:536px;height:auto;border-radius:12px;margin-bottom:24px;" />
<h1 style="margin:0 0 12px;font-size:26px;line-height:1.3;color:#14532d;">Welcome to FreshPoint, ${greeting(name)}.</h1>
<p style="margin:0 0 18px;font-size:15px;line-height:1.7;">Your account is ready. Browse fresh vegetables, fruits, grains and everyday essentials, then order for delivery in Juba.</p>
<p style="margin:0 0 24px;font-size:15px;line-height:1.7;">You can sign in with your email, username or phone number — whichever is easiest for you.</p>
${button(`${siteUrl}/app/shop`, 'Browse the shop')}
${finePrint('Need help? Just reply to this email and our team will assist you.')}`
  await sendEmail(email, 'Welcome to FreshPoint — your account is ready', layout(content, 'Your FreshPoint account is ready. Start shopping fresh produce today.'))
}

export async function sendPasswordResetEmail(email: string, name: string, code: string) {
  const resetUrl = `${siteUrl}/reset-password?email=${encodeURIComponent(email)}&code=${encodeURIComponent(code)}`
  const content = `
<h1 style="margin:0 0 12px;font-size:24px;line-height:1.3;color:#14532d;">Reset your password</h1>
<p style="margin:0 0 22px;font-size:15px;line-height:1.7;">Hi ${greeting(name)}, use the code below or the button to choose a new password for your FreshPoint account.</p>
${codeBlock(code)}
${button(resetUrl, 'Choose a new password')}
${finePrint('This code expires in 10 minutes and can be used once. If you did not request a reset, no action is needed — your password stays unchanged.')}`
  await sendEmail(email, 'Reset your FreshPoint password', layout(content, 'Use this code to choose a new FreshPoint password.'))
}

export async function sendPasswordChangedEmail(email: string, name: string) {
  const content = `
<h1 style="margin:0 0 12px;font-size:24px;line-height:1.3;color:#14532d;">Password updated</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:1.7;">Hi ${greeting(name)}, your FreshPoint password was changed successfully.</p>
${button(`${siteUrl}/login`, 'Go to login')}
${finePrint('If you did not make this change, reply to this email or contact FreshPoint support right away.')}`
  await sendEmail(email, 'Your FreshPoint password was updated', layout(content, 'Your FreshPoint password was changed successfully.'))
}

async function sendEmail(to: string, subject: string, html: string) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: fromEmail, to: [to], subject, html }),
  })
  if (!response.ok) {
    console.error('Resend rejected email:', response.status, await response.text())
    throw new Error('Email delivery failed')
  }
}

type PushUser = {
  id: string
  app_metadata?: { role?: string }
  user_metadata?: Record<string, unknown>
}

export type PushSubscriptionRow = { endpoint: string; keys: { p256dh: string; auth: string } }

/** Temporary compatibility for databases that have not run push-subscriptions.sql yet. */
export function pushSubscriptionsFromMetadata(user: AuthUser): PushSubscriptionRow[] {
  const stored = user.user_metadata?.pushSubscriptions
  if (!Array.isArray(stored)) return []
  const rows: PushSubscriptionRow[] = []
  for (const entry of stored) {
    const candidate = entry as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }
    const endpoint = String(candidate?.endpoint ?? '')
    const p256dh = String(candidate?.keys?.p256dh ?? '')
    const auth = String(candidate?.keys?.auth ?? '')
    if (isValidPushEndpoint(endpoint) && p256dh && auth) rows.push({ endpoint, keys: { p256dh, auth } })
  }
  return rows
}

export function vapidPublicKeyForClient() {
  return vapidPublicKey
}

export function isValidPushEndpoint(value: string) {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:') return false
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    if (host === 'localhost' || host.endsWith('.localhost')) return false
    if (host === '0.0.0.0' || host === '::1' || host.includes(':')) return false
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return false
    return true
  } catch {
    return false
  }
}

export async function sendPush(
  title: string,
  body: string,
  url: string,
  audience: { userIds?: string[]; staff?: boolean } = {},
) {
  if (!vapidPublicKey || !vapidPrivateKey) return

  const storedResponse = await dbFetch('/push_subscriptions?select=user_id,endpoint,keys&limit=1000')
  const useMetadata = storedResponse.status === 404
  if (!storedResponse.ok && !useMetadata) return

  let users: PushUser[] = []
  if (audience.staff || useMetadata) {
    const response = await adminFetch('/auth/v1/admin/users?per_page=500')
    if (!response.ok) return
    users = ((await response.json()) as { users?: PushUser[] }).users ?? []
  }

  let allowedIds: Set<string> | null = null
  if (audience.staff) {
    allowedIds = new Set(
      users
        .filter((user) => user.app_metadata?.role === 'admin' || user.app_metadata?.role === 'manager')
        .map((user) => user.id),
    )
  } else if (audience.userIds) {
    allowedIds = new Set(audience.userIds)
  }

  let stored: Array<{ user_id: string; endpoint: string; keys: { p256dh?: string; auth?: string } }>
  if (useMetadata) {
    stored = users.flatMap((user) => pushSubscriptionsFromMetadata(user).map((subscription) => ({
      user_id: user.id,
      endpoint: subscription.endpoint,
      keys: subscription.keys,
    })))
  } else {
    stored = await storedResponse.json() as typeof stored
  }

  type PushTarget = { userId: string; endpoint: string; keys: { p256dh: string; auth: string } }
  const subscriptions: PushTarget[] = []
  for (const row of stored) {
    if (allowedIds && !allowedIds.has(row.user_id)) continue
    const endpoint = String(row.endpoint ?? '')
    const p256dh = String(row.keys?.p256dh ?? '')
    const auth = String(row.keys?.auth ?? '')
    if (isValidPushEndpoint(endpoint) && p256dh && auth) {
      subscriptions.push({ userId: row.user_id, endpoint, keys: { p256dh, auth } })
    }
  }
  if (!subscriptions.length) return

  setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey)
  const message = JSON.stringify({ title, body, url, tag: `freshpoint-${Date.now()}` })
  const results = await Promise.allSettled(
    subscriptions.map((subscription) => sendNotification(
      { endpoint: subscription.endpoint, keys: subscription.keys } as Parameters<typeof sendNotification>[0],
      message,
    )),
  )

  const expiredByUser = new Map<string, Set<string>>()
  results.forEach((result, index) => {
    if (result.status !== 'rejected') return
    const statusCode = (result.reason as { statusCode?: number } | undefined)?.statusCode
    if (statusCode === 404 || statusCode === 410) {
      const target = subscriptions[index]
      const endpoints = expiredByUser.get(target.userId) ?? new Set<string>()
      endpoints.add(target.endpoint)
      expiredByUser.set(target.userId, endpoints)
      return
    }
    console.error('Push delivery failed:', statusCode ?? 'unknown error')
  })

  if (!expiredByUser.size) return

  if (useMetadata) {
    await Promise.allSettled([...expiredByUser.entries()].map(async ([userId, endpoints]) => {
      const user = users.find((item) => item.id === userId)
      if (!user) return
      const next = pushSubscriptionsFromMetadata(user)
        .filter((subscription) => !endpoints.has(subscription.endpoint))
        .map((subscription) => ({ ...subscription, createdAt: new Date().toISOString() }))
      await adminFetch(`/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PUT',
        body: JSON.stringify({ user_metadata: { ...user.user_metadata, pushSubscriptions: next } }),
      })
    }))
    return
  }

  const expired = [...expiredByUser.values()].flatMap((endpoints) => [...endpoints])
  await Promise.allSettled(expired.map((endpoint) => dbFetch(
    `/push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`,
    { method: 'DELETE', headers: { Prefer: 'return=minimal' } },
  )))
}
