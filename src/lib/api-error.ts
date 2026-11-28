/** Read a server error without leaking HTML error pages into the UI. */
export async function responseError(response: Response, fallback: string): Promise<Error> {
  try {
    const payload = await response.json() as { error?: unknown }
    if (typeof payload?.error === 'string' && payload.error) return new Error(payload.error)
  } catch {
    // Non-JSON responses are usually proxy or server errors.
  }
  return new Error(fallback)
}
