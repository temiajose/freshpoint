import {
  InputError, adminFetch, assertConfigured, checkOtpRate, clearOtpRate, hashCode,
  readJson, send, sendPasswordChangedEmail, verifyCodeRecord, type ApiRequest, type ApiResponse,
} from '../server/freshpoint.js'

type Reset = {
  user_id: string
  code_hash: string
  full_name: string
  attempts: number
  expires_at: string
}

const INVALID = 'That code isn’t valid or has expired. Request a new one.'

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' })

  try {
    assertConfigured()
    const body = await readJson(req)
    const email = String(body.email ?? '').trim().toLowerCase()
    const code = String(body.code ?? '').replace(/\D/g, '')
    const password = String(body.password ?? '')

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || code.length !== 6) {
      throw new InputError(INVALID)
    }
    if (password.length < 8) throw new InputError('Use a password of at least 8 characters.')

    const rate = await checkOtpRate(req, 'reset-password', email)
    if (!rate.allowed) {
      return send(res, 429, { error: 'Too many attempts. Please try again shortly.', retryAfter: rate.retryAfter })
    }

    const verified = await verifyCodeRecord<Reset>('password_resets', email, hashCode(code))
    if (!verified.valid || !verified.record) throw new InputError(INVALID)
    const record = verified.record

    const updateResponse = await adminFetch(`/auth/v1/admin/users/${record.user_id}`, {
      method: 'PUT',
      body: JSON.stringify({ password }),
    })
    if (!updateResponse.ok) {
      console.error('Password update failed:', updateResponse.status, await updateResponse.text())
      throw new Error('Could not update password')
    }

    try {
      await sendPasswordChangedEmail(email, record.full_name)
    } catch (emailError) {
      console.error('Password changed email failed:', emailError)
    }

    await clearOtpRate('reset-password', email)

    return send(res, 200, { ok: true })
  } catch (error) {
    if (error instanceof InputError) return send(res, 400, { error: error.message })
    console.error('Password reset failed:', error)
    return send(res, 500, { error: 'We could not reset your password. Please try again.' })
  }
}
