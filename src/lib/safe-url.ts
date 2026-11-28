/** Only allow same-origin relative paths for notification navigation. */
export function safeNotificationUrl(value: unknown, fallback = '/app/orders') {
  if (typeof value !== 'string') return fallback
  if (!value.startsWith('/') || value.startsWith('//')) return fallback
  return value
}
