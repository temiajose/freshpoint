import assert from 'node:assert/strict'
import test from 'node:test'
import { clientEventContext } from '../server/freshpoint.ts'

const iphoneSafari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
const desktopChrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

test('event context captures server geo headers without storing an IP', () => {
  const context = clientEventContext({
    'x-vercel-ip-country': 'SS',
    'x-vercel-ip-country-region': 'Central Equatoria',
    'x-vercel-ip-city': 'Juba',
    'user-agent': iphoneSafari,
    'x-forwarded-for': '1.2.3.4',
  })
  assert.deepEqual(context, {
    country: 'SS',
    region: 'Central Equatoria',
    city: 'Juba',
    device: 'Mobile',
    browser: 'Safari',
  })
  assert.equal(JSON.stringify(context).includes('1.2.3.4'), false)
})

test('event context falls back to Cloudflare country and decodes city', () => {
  const context = clientEventContext({
    'cf-ipcountry': 'UG',
    'x-vercel-ip-city': 'Kampala%20Central',
    'user-agent': desktopChrome,
  })
  assert.equal(context.country, 'UG')
  assert.equal(context.city, 'Kampala Central')
  assert.equal(context.device, 'Desktop')
  assert.equal(context.browser, 'Chrome')
})

test('event context ignores malformed geo data and reads array headers', () => {
  const context = clientEventContext({
    'x-vercel-ip-country': 'not-a-country',
    'x-vercel-ip-city': '   ',
    'user-agent': ['curl/8.0', 'ignored'],
  })
  assert.deepEqual(context, { device: 'Desktop', browser: 'Other' })
})

test('event context identifies tablets and edge browser', () => {
  const context = clientEventContext({
    'cf-ipcountry': 'ke',
    'user-agent': 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/120.0 Mobile/15E148 Safari/605.1.15',
  })
  assert.equal(context.country, 'KE')
  assert.equal(context.device, 'Tablet')
  assert.equal(context.browser, 'Edge')
})
