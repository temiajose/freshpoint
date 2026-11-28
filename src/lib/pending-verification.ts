const KEY = 'freshpoint.pendingVerification'

export function savePendingVerification(email: string) {
  try {
    window.localStorage.setItem(KEY, email.trim().toLowerCase())
  } catch {
    // Storage can be disabled; the in-memory navigation state still works.
  }
}

export function readPendingVerification() {
  try {
    return window.localStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}

export function clearPendingVerification() {
  try {
    window.localStorage.removeItem(KEY)
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}
