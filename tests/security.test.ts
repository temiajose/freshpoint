import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import {
  isValidPushEndpoint,
  loginIdentityKey,
  loginIpKey,
  otpRateKey,
  send,
  type ApiResponse,
} from '../server/freshpoint.ts'
import { safeNotificationUrl } from '../src/lib/safe-url.ts'

function fakeResponse() {
  const result = { statusCode: 0, headers: {} as Record<string, string>, body: '' }
  const res: ApiResponse = {
    set statusCode(value: number) { result.statusCode = value },
    get statusCode() { return result.statusCode },
    setHeader(name: string, value: string) { result.headers[name] = value },
    end(body = '') { result.body = body },
  }
  return { res, result }
}

test('push endpoints accept only public https hosts', () => {
  assert.equal(isValidPushEndpoint('https://fcm.googleapis.com/fcm/send/abc'), true)
  assert.equal(isValidPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/xyz'), true)
  assert.equal(isValidPushEndpoint('http://fcm.googleapis.com/fcm/send/abc'), false)
  assert.equal(isValidPushEndpoint('https://localhost/send'), false)
  assert.equal(isValidPushEndpoint('https://api.localhost/send'), false)
  assert.equal(isValidPushEndpoint('https://127.0.0.1/send'), false)
  assert.equal(isValidPushEndpoint('https://[::1]/send'), false)
  assert.equal(isValidPushEndpoint('not a url'), false)
})

test('notification navigation stays on-site', () => {
  assert.equal(safeNotificationUrl('/app/orders'), '/app/orders')
  assert.equal(safeNotificationUrl('/admin/orders?order=42'), '/admin/orders?order=42')
  assert.equal(safeNotificationUrl('https://evil.test/steal'), '/app/orders')
  assert.equal(safeNotificationUrl('//evil.test/steal'), '/app/orders')
  assert.equal(safeNotificationUrl(null), '/app/orders')
})

test('rate-limit keys are opaque, deterministic and scoped', () => {
  const a = loginIdentityKey('customer', 'Arama@FreshPointLtd.com')
  const b = loginIdentityKey('customer', 'arama@freshpointltd.com')
  assert.equal(a, b)
  assert.notEqual(a, loginIdentityKey('admin', 'arama@freshpointltd.com'))
  assert.ok(a.startsWith('login:'))
  assert.ok(!a.toLowerCase().includes('freshpointltd.com'))

  assert.equal(otpRateKey('verify-email', 'A@Example.com'), otpRateKey('verify-email', 'a@example.com'))
  assert.notEqual(otpRateKey('verify-email', 'a@example.com'), otpRateKey('reset-password', 'a@example.com'))
})

test('login IP key prefers the trusted proxy header and never exposes the IP', () => {
  const key = loginIpKey({
    headers: { 'x-vercel-forwarded-for': '203.0.113.9, 10.0.0.1', 'x-forwarded-for': '198.51.100.4' },
  })
  assert.ok(key.startsWith('login-ip:'))
  assert.ok(!key.includes('203.0.113.9'))
  assert.equal(key, loginIpKey({ headers: { 'x-vercel-forwarded-for': ['203.0.113.9, 10.0.0.1'] } }))
  assert.equal(loginIpKey({ headers: {} }), loginIpKey({ headers: {} }))
})

test('login configuration check does not require the email provider', () => {
  const child = spawnSync(process.execPath, [
    '--experimental-strip-types',
    '-e',
    "import('./server/freshpoint.ts').then((module) => { module.assertAuthConfigured(); console.log('ok') }).catch(() => process.exit(1))",
  ], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: {
      ...process.env,
      VITE_SUPABASE_URL: 'https://example.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'anon',
      SUPABASE_SECRET_KEY: 'secret',
      RESEND_API_KEY: '',
    },
  })
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.equal(child.stdout.trim(), 'ok')
})

test('send writes JSON responses', () => {
  const { res, result } = fakeResponse()
  send(res, 429, { error: 'Slow down', retryAfter: 15 })
  assert.equal(result.statusCode, 429)
  assert.equal(result.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(result.body), { error: 'Slow down', retryAfter: 15 })
})
