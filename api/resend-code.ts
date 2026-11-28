import {
  InputError, assertConfigured, checkOtpRate, hashCode, newCode, codeExpiry,
  readJson, refreshConfirmationCode, send, sendConfirmationEmail, type ApiRequest, type ApiResponse,
} from '../server/freshpoint.js'

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' })

  try {
    assertConfigured()
    const body = await readJson(req)
    const email = String(body.email ?? '').trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new InputError('Enter a valid email address.')

    const rate = await checkOtpRate(req, 'resend-code', email)
    if (!rate.allowed) {
      return send(res, 429, { error: 'Too many requests. Please try again shortly.', retryAfter: rate.retryAfter })
    }

    const code = newCode()
    const refreshed = await refreshConfirmationCode(email, hashCode(code), codeExpiry())
    if (refreshed.throttled) return send(res, 200, { ok: true, throttled: true })

    await sendConfirmationEmail(email, refreshed.fullName, code)
    return send(res, 200, { ok: true })
  } catch (error) {
    if (error instanceof InputError) return send(res, 400, { error: error.message })
    console.error('Resend code failed:', error)
    return send(res, 500, { error: 'We could not resend the code. Please try again.' })
  }
}
