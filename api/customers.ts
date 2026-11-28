import { randomUUID } from 'node:crypto'
import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import {
  AuthError, ForbiddenError, InputError, adminFetch, assertAuthConfigured, clearLoginAttempts,
  consumeLoginAttempt, dbFetch, findProfileByPhone, findProfileByUsername, isValidPushEndpoint,
  listAuditLogPage, listAuditLogs, loginIdentityKey, loginIpKey, pushSubscriptionsFromMetadata, readJson, readUploadedImage,
  recordAudit, requireAdmin, requireStaff,
  requireUser, roleFromUser, signInWithPassword, vapidPublicKeyForClient, send, clientEventContext,
  type AuthUser, type ApiRequest, type ApiResponse,
} from '../server/freshpoint.js'
import { r2Config, r2Url } from '../server/r2.js'

type ProfileRow = {
  id: string
  full_name: string | null
  username: string | null
  phone: string | null
  email: string | null
  role: string | null
  created_at: string
}

type AuthUserRow = {
  id: string
  app_metadata?: { role?: string }
  user_metadata?: Record<string, unknown>
}

const ACCOUNT_ATTEMPT_LIMIT = 8
const IP_ATTEMPT_LIMIT = 200
const ATTEMPT_WINDOW_SECONDS = 15 * 60
const ATTEMPT_BLOCK_SECONDS = 15 * 60

type LoginRoute = {
  identifier: string
  usePhone: boolean
  normalized: string
}

const CLIENT_EVENTS = new Set([
  'session.open',
  'session.login',
  'catalogue.search',
  'catalogue.filter',
  'catalogue.add',
  'catalogue.increase',
  'catalogue.decrease',
  'cart.open',
  'checkout.start',
  'order.view',
  'notification.open',
  'notification.read',
  'notification.read_all',
  'notification.enable',
  'notification.prompt_dismiss',
  'profile.update',
  'support.contact',
  'tab.open',
  'cart.remove',
])

function cleanEventDetails(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  return Object.fromEntries(
    Object.entries(input as Record<string, unknown>)
      .filter(([key, value]) => key.length <= 32 && (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'))
      .slice(0, 10)
      .map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, 120) : value]),
  )
}

function normalizeLoginInput(method: string, raw: string) {
  if (method === 'email') {
    const value = raw.trim().toLowerCase()
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : ''
  }
  if (method === 'phone') {
    const digits = raw.replace(/\D/g, '')
    return digits.length >= 7 && digits.length <= 15 ? `+${digits}` : ''
  }
  if (method === 'username') {
    const value = raw.trim().toLowerCase()
    return /^[a-z0-9_]{3,20}$/.test(value) ? value : ''
  }
  return ''
}

function normalizePhoneInput(raw: string, defaultDial = '+211') {
  const digits = raw.replace(/\D/g, '')
  if (!digits) return ''
  const dialDigits = defaultDial.replace(/\D/g, '')
  if (raw.trim().startsWith('+')) return `+${digits}`
  if (digits.startsWith('0')) return `+${dialDigits}${digits.replace(/^0+/, '')}`
  if (digits.startsWith(dialDigits)) return `+${digits}`
  return `+${dialDigits}${digits}`
}

type SubscriptionRow = { endpoint: string; keys: { p256dh: string; auth: string } }

async function loadPushSubscriptions(user: AuthUser): Promise<SubscriptionRow[]> {
  const response = await dbFetch(`/push_subscriptions?select=endpoint,keys&user_id=eq.${encodeURIComponent(user.id)}`)
  if (response.status === 404) return pushSubscriptionsFromMetadata(user)
  if (!response.ok) throw new Error('Subscription lookup failed')
  const rows = await response.json() as Array<{ endpoint: string; keys?: { p256dh?: string; auth?: string } }>
  return rows.flatMap((row) => {
    const p256dh = String(row.keys?.p256dh ?? '')
    const auth = String(row.keys?.auth ?? '')
    return isValidPushEndpoint(row.endpoint) && p256dh && auth
      ? [{ endpoint: row.endpoint, keys: { p256dh, auth } }]
      : []
  })
}

async function resolveLoginRoute(method: string, normalized: string): Promise<LoginRoute | null> {
  if (method === 'email') return { identifier: normalized, usePhone: false, normalized }
  if (method === 'phone') {
    const profile = await findProfileByPhone(normalized)
    if (profile?.email) return { identifier: profile.email, usePhone: false, normalized }
    return { identifier: normalized, usePhone: true, normalized }
  }

  const profile = await findProfileByUsername(normalized)
  if (!profile) return null
  if (profile.email) return { identifier: profile.email, usePhone: false, normalized }
  if (!profile.phone) return null
  return {
    identifier: `+${profile.phone.replace(/\D/g, '')}`,
    usePhone: true,
    normalized,
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const requestUrl = new URL(req.url ?? '', 'http://localhost')
  const isPhotoView = requestUrl.searchParams.get('view') === 'photo'

  try {
    const isPushView = requestUrl.searchParams.get('view') === 'push'
    const isEventsView = requestUrl.searchParams.get('view') === 'events'
    const isLoginView = requestUrl.searchParams.get('view') === 'login'

    if (isPhotoView) {
      if (req.method !== 'PUT' && req.method !== 'POST' && req.method !== 'DELETE') {
        return send(res, 405, { error: 'Method not allowed' })
      }
      const user = await requireUser(req)
      const { client, bucket, publicBase } = r2Config()
      const lookup = await adminFetch(`/auth/v1/admin/users/${encodeURIComponent(user.id)}`)
      if (!lookup.ok) throw new Error('Account lookup failed')
      const target = await lookup.json() as AuthUserRow
      const previousKey = String(target.user_metadata?.avatar ?? '').trim()

      async function saveAvatar(key: string | null) {
        const metadata: Record<string, unknown> = { ...target.user_metadata }
        // Auth metadata is merged, so an explicit empty value is needed to clear it.
        metadata.avatar = key ?? ''
        const response = await adminFetch(`/auth/v1/admin/users/${encodeURIComponent(user.id)}`, {
          method: 'PUT',
          body: JSON.stringify({ user_metadata: metadata }),
        })
        if (!response.ok) throw new Error('Could not save your profile photo')
      }

      if (req.method === 'DELETE') {
        await saveAvatar(null)
        if (previousKey) {
          await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: previousKey })).catch(() => undefined)
        }
        await recordAudit(user, 'profile.update', 'profile', user.id, { photo: false })
        return send(res, 200, { ok: true, key: '', url: '' })
      }

      // The browser resizes and re-encodes the photo before sending it.
      const { buffer, contentType, extension } = await readUploadedImage(req)
      const key = `avatars/${user.id}/${randomUUID()}.${extension}`
      await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: buffer,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }))

      try {
        await saveAvatar(key)
      } catch (error) {
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined)
        throw error
      }
      if (previousKey && previousKey !== key) {
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: previousKey })).catch(() => undefined)
      }
      await recordAudit(user, 'profile.update', 'profile', user.id, { photo: true })
      return send(res, 200, { ok: true, key, url: r2Url(publicBase, key) })
    }

    if (isLoginView && req.method === 'POST') {
      assertAuthConfigured()
      const body = await readJson(req)
      const surface = body.surface === 'admin' ? 'admin' : 'customer'
      const method = String(body.method ?? '').trim().toLowerCase()
      const rawIdentifier = String(body.identifier ?? '').trim()
      const password = String(body.password ?? '')
      if (!['email', 'phone', 'username'].includes(method)) throw new InputError('Choose a valid sign-in method.')
      if (surface === 'admin' && method === 'phone') throw new InputError('Phone sign-in is not available here.')
      if (!rawIdentifier || rawIdentifier.length > 200 || !password || password.length > 200) {
        throw new InputError('Enter your sign-in details.')
      }
      const normalized = normalizeLoginInput(method, rawIdentifier)
      if (!normalized) throw new InputError('Enter valid sign-in details.')

      const identityKey = loginIdentityKey(surface, normalized)
      const ipKey = loginIpKey(req)
      const rateChecks = await Promise.all([
        consumeLoginAttempt(identityKey, ACCOUNT_ATTEMPT_LIMIT, ATTEMPT_WINDOW_SECONDS, ATTEMPT_BLOCK_SECONDS),
        consumeLoginAttempt(ipKey, IP_ATTEMPT_LIMIT, ATTEMPT_WINDOW_SECONDS, ATTEMPT_BLOCK_SECONDS),
      ])
      const limited = rateChecks.find((check) => !check.allowed)
      if (limited) {
        return send(res, 429, {
          error: 'Too many login attempts. Please try again shortly.',
          retryAfter: limited.retryAfter,
        })
      }

      const route = await resolveLoginRoute(method, normalized)
      const session = route
        ? await signInWithPassword(route.identifier, password, route.usePhone)
        : await signInWithPassword('no-such-account@freshpoint.invalid', password, false)
      if (!session) return send(res, 401, { error: 'The details you entered are incorrect.' })
      if (surface === 'admin' && roleFromUser(session.user) !== 'admin') {
        return send(res, 403, { error: 'This account cannot access the admin area.' })
      }

      await clearLoginAttempts([identityKey, ipKey])
      return send(res, 200, {
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        expires_in: session.expires_in,
        token_type: session.token_type,
        user: session.user,
      })
    }

    if (isEventsView && req.method === 'POST') {
      const user = await requireUser(req)
      const body = await readJson(req)
      const action = String(body.action ?? '').trim()
      const targetType = String(body.targetType ?? 'activity').trim().slice(0, 40) || 'activity'
      const targetId = String(body.targetId ?? '').trim().slice(0, 200)
      if (!CLIENT_EVENTS.has(action)) throw new InputError('That activity event is not supported.')
      await recordAudit(user, action, targetType, targetId, {
        ...cleanEventDetails(body.details),
        ...clientEventContext(req.headers),
      })
      return send(res, 200, { ok: true })
    }

    if (isPushView && (req.method === 'POST' || req.method === 'DELETE')) {
      const user = await requireUser(req)
      const body = req.method === 'POST' ? await readJson(req) : {}
      const endpoint = String(body.endpoint ?? '').trim()
      const keys = body.keys as { p256dh?: unknown; auth?: unknown } | undefined
      const p256dh = String(keys?.p256dh ?? '').trim()
      const auth = String(keys?.auth ?? '').trim()

      if (req.method === 'POST' && (!isValidPushEndpoint(endpoint) || !p256dh || !auth
        || p256dh.length > 2048 || auth.length > 2048)) {
        throw new InputError('That notification subscription is not valid.')
      }

      const stored = await loadPushSubscriptions(user)
      let next = stored.map((entry) => entry.endpoint)

      if (req.method === 'DELETE') {
        next = next.filter((value) => value !== endpoint)
      } else if (!next.includes(endpoint)) {
        if (next.length >= 5) throw new InputError('This account already has too many devices.')
        next = [...next, endpoint]
      }

      const clear = await dbFetch(`/push_subscriptions?user_id=eq.${encodeURIComponent(user.id)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      })

      if (clear.status === 404) {
        const entries = next.map((value) => {
          const existing = stored.find((entry) => entry.endpoint === value)
          return {
            endpoint: value,
            keys: value === endpoint ? { p256dh, auth } : existing?.keys ?? {},
            createdAt: new Date().toISOString(),
          }
        })
        const metadata = await adminFetch(`/auth/v1/admin/users/${encodeURIComponent(user.id)}`, {
          method: 'PUT',
          body: JSON.stringify({ user_metadata: { ...user.user_metadata, pushSubscriptions: entries } }),
        })
        if (!metadata.ok) throw new Error('Could not save the notification subscription')
      } else {
        if (!clear.ok) throw new Error('Could not update notification subscriptions')
        if (next.length) {
          const rows = next.map((value) => {
            const existing = stored.find((entry) => entry.endpoint === value)
            return {
              user_id: user.id,
              endpoint: value,
              keys: value === endpoint ? { p256dh, auth } : existing?.keys ?? {},
            }
          })
          const save = await dbFetch('/push_subscriptions', {
            method: 'POST',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify(rows),
          })
          if (!save.ok) throw new Error('Could not save the notification subscription')
        }
      }
      return send(res, 200, { ok: true, count: next.length })
    }

    if (req.method === 'PATCH') {
      const actor = await requireUser(req)
      const body = await readJson(req)
      const userId = String(body.userId ?? '').trim()
      const isAdminEdit = Boolean(userId)
      if (isAdminEdit && roleFromUser(actor) !== 'admin') throw new ForbiddenError('Admin access required.')
      const targetId = userId || actor.id
      const fullName = String(body.fullName ?? '').trim()
      const username = String(body.username ?? '').trim().toLowerCase()
      const email = String(body.email ?? '').trim().toLowerCase()
      const rawPhone = String(body.phone ?? '').trim()
      const phone = normalizePhoneInput(rawPhone)
      const address = String(body.address ?? '').trim()

      if (fullName.length < 2 || fullName.length > 80) throw new InputError('Enter a name between 2 and 80 characters.')
      if (!/^[a-z0-9_]{3,20}$/.test(username)) throw new InputError('Use 3–20 letters, numbers or underscores for your username.')
      if (email && !isAdminEdit) throw new ForbiddenError('Ask an administrator to change your email address.')
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new InputError('Enter a valid email address.')
      if (phone && !/^\+[1-9]\d{6,14}$/.test(phone)) throw new InputError('Enter a valid phone number.')
      if (address.length > 200) throw new InputError('Enter a shorter delivery address.')

      const taken = await dbFetch(`/profiles?username=eq.${encodeURIComponent(username)}&id=neq.${encodeURIComponent(targetId)}&select=id&limit=1`)
      if (!taken.ok) throw new Error('Username lookup failed')
      if ((await taken.json() as unknown[]).length > 0) throw new InputError('That username is taken. Choose another.')

      if (phone) {
        const phoneTaken = await dbFetch(`/profiles?phone=eq.${encodeURIComponent(phone)}&id=neq.${encodeURIComponent(targetId)}&select=id&limit=1`)
        if (!phoneTaken.ok) throw new Error('Phone lookup failed')
        if ((await phoneTaken.json() as unknown[]).length > 0) throw new InputError('That phone number is already in use.')
      }

      const lookup = await adminFetch(`/auth/v1/admin/users/${encodeURIComponent(targetId)}`)
      if (!lookup.ok) throw new Error('Account lookup failed')
      const target = await lookup.json() as AuthUserRow

      let nextRole: string | undefined
      if (isAdminEdit) {
        if (body.role === 'manager' || body.role === 'customer') nextRole = body.role
        if (targetId === actor.id || target.app_metadata?.role === 'admin') nextRole = undefined
      }

      const userMetadata: Record<string, unknown> = { ...target.user_metadata, full_name: fullName, username }
      if (email) userMetadata.email = email
      if (phone) userMetadata.phone = phone
      else delete userMetadata.phone
      if (address) userMetadata.address = address
      else delete userMetadata.address

      const authUpdate: Record<string, unknown> = { user_metadata: userMetadata, phone: phone || null }
      if (email) {
        authUpdate.email = email
        authUpdate.email_confirm = true
      }
      if (nextRole) authUpdate.app_metadata = { ...target.app_metadata, role: nextRole }

      const metadata = await adminFetch(`/auth/v1/admin/users/${encodeURIComponent(targetId)}`, {
        method: 'PUT',
        body: JSON.stringify(authUpdate),
      })
      if (!metadata.ok) {
        const detail = await metadata.text()
        if (metadata.status === 409 || metadata.status === 422) throw new InputError('That email or phone number is already in use.')
        console.error('Account update failed:', metadata.status, detail)
        throw new Error('Could not update account details')
      }

      const profileUpdate: Record<string, unknown> = {
        full_name: fullName,
        username,
        phone: phone || null,
        updated_at: new Date().toISOString(),
      }
      if (email) profileUpdate.email = email
      if (nextRole) profileUpdate.role = nextRole

      const profile = await dbFetch(`/profiles?id=eq.${encodeURIComponent(targetId)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(profileUpdate),
      })
      if (!profile.ok) throw new Error('Could not update profile')

      if (isAdminEdit) {
        await recordAudit(actor, 'customer.update', 'customer', targetId, {
          name: fullName,
          username,
          email,
          phone,
          address,
        })
        if (nextRole) {
          await recordAudit(actor, 'customer.role_change', 'customer', targetId, {
            from: target.app_metadata?.role ?? 'customer',
            to: nextRole,
          })
        }
      }

      return send(res, 200, { ok: true, fullName, username, email, phone, address, role: nextRole ?? target.app_metadata?.role ?? 'customer' })
    }

    if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' })

    if (requestUrl.searchParams.get('view') === 'push') {
      const user = await requireUser(req)
      const subscriptions = await loadPushSubscriptions(user)
      return send(res, 200, { publicKey: vapidPublicKeyForClient(), subscriptions })
    }

    if (requestUrl.searchParams.get('view') === 'me') {
      const user = await requireUser(req)
      const response = await dbFetch(`/profiles?id=eq.${encodeURIComponent(user.id)}&select=full_name,username,phone,email`)
      if (!response.ok) throw new Error('Profile lookup failed')
      const rows = await response.json() as Array<{ full_name: string | null; username: string | null; phone: string | null; email: string | null }>
      const profile = rows[0] ?? { full_name: null, username: null, phone: null, email: null }
      return send(res, 200, {
        fullName: profile.full_name ?? '',
        username: profile.username ?? '',
        phone: profile.phone ?? '',
        email: profile.email ?? '',
        address: String(user.user_metadata?.address ?? ''),
        photo: String(user.user_metadata?.avatar ?? ''),
      })
    }

    if (requestUrl.searchParams.get('view') === 'events') {
      await requireAdmin(req)
      const limit = Math.min(1000, Math.max(1, Number(requestUrl.searchParams.get('limit')) || 1000))
      const offset = Math.max(0, Number(requestUrl.searchParams.get('offset')) || 0)
      return send(res, 200, await listAuditLogs(limit, offset))
    }

    if (requestUrl.searchParams.get('view') === 'audit') {
      await requireAdmin(req)
      const limit = Math.min(100, Math.max(1, Number(requestUrl.searchParams.get('limit')) || 25))
      const offset = Math.max(0, Number(requestUrl.searchParams.get('offset')) || 0)
      return send(res, 200, await listAuditLogPage(limit, offset, {
        action: requestUrl.searchParams.get('action') ?? '',
        search: requestUrl.searchParams.get('search') ?? '',
        from: requestUrl.searchParams.get('from') ?? '',
        to: requestUrl.searchParams.get('to') ?? '',
      }))
    }

    await requireStaff(req)
    const response = await dbFetch('/profiles?select=id,full_name,username,phone,email,role,created_at&order=created_at.desc')
    if (!response.ok) throw new Error('Customer lookup failed')
    const profiles = await response.json() as ProfileRow[]

    const usersResponse = await adminFetch('/auth/v1/admin/users?per_page=500')
    if (!usersResponse.ok) throw new Error('Account lookup failed')
    const usersPayload = await usersResponse.json() as { users?: AuthUserRow[] }
    const roles = new Map((usersPayload.users ?? []).map((user) => [user.id, user.app_metadata?.role]))
    const addresses = new Map((usersPayload.users ?? []).map((user) => [user.id, String(user.user_metadata?.address ?? '')]))
    const photos = new Map((usersPayload.users ?? []).map((user) => [user.id, String(user.user_metadata?.avatar ?? '')]))

    const customers = profiles.map((profile) => {
      const metadataRole = roles.get(profile.id)
      const role = metadataRole === 'admin' || metadataRole === 'manager' ? metadataRole : 'customer'
      return {
        id: profile.id,
        name: profile.full_name?.trim() || profile.email?.split('@')[0] || 'FreshPoint customer',
        username: profile.username?.trim() || profile.email?.split('@')[0] || 'customer',
        phone: profile.phone ?? '',
        address: addresses.get(profile.id) ?? '',
        photo: photos.get(profile.id) ?? '',
        email: profile.email ?? '',
        joinedAt: profile.created_at,
        role,
      }
    })

    return send(res, 200, customers)
  } catch (error) {
    if (error instanceof AuthError || error instanceof ForbiddenError) {
      return send(res, error instanceof AuthError ? 401 : 403, { error: error.message })
    }
    if (error instanceof InputError) return send(res, 400, { error: error.message })
    console.error('Customers API failed:', error)
    return send(res, 500, {
      error: isPhotoView
        ? 'We could not update your profile photo. Please try again.'
        : 'Customers are temporarily unavailable. Please try again.',
    })
  }
}
