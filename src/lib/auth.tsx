import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useLocation } from 'react-router-dom'
import { AuthContext } from './auth-context'

const PRIVATE_ROUTES = ['/app', '/admin', '/manager']
const AUTH_ROUTES = ['/login', '/signup', '/verify', '/forgot-password', '/reset-password', '/account']

/** Only these routes need Supabase; the public marketing pages load without it. */
function routeNeedsAuth(pathname: string) {
  return (
    PRIVATE_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`)) ||
    AUTH_ROUTES.includes(pathname)
  )
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const needsAuth = routeNeedsAuth(pathname)
  const [session, setSession] = useState<Session | null>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready'>('idle')
  const started = useRef(false)
  const unsubscribe = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (started.current || !needsAuth) return
    started.current = true
    let active = true
    setStatus('loading')
    // Supabase is imported on demand so the landing page never pays for it.
    void (async () => {
      try {
        const { supabase } = await import('./supabase')
        if (!active) return
        const { data } = await supabase.auth.getSession()
        if (!active) return
        setSession(data.session)
        setStatus('ready')
        if (data.session) {
          // Only pay for a network refresh when the token is close to expiring;
          // the Supabase client already refreshes it as needed.
          const expiresAt = (data.session.expires_at ?? 0) * 1000
          if (expiresAt - Date.now() < 10 * 60 * 1000) {
            // Refresh so a role change made by an admin takes effect on the next visit.
            supabase.auth.refreshSession().then(({ data: refreshed }) => {
              if (active && refreshed.session) setSession(refreshed.session)
            }).catch(() => undefined)
          }
        }
        const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
          setSession(nextSession)
          setStatus('ready')
        })
        unsubscribe.current = () => listener.subscription.unsubscribe()
      } catch {
        if (active) setStatus('ready')
      }
    })()
    return () => {
      active = false
    }
  }, [needsAuth])

  useEffect(() => () => unsubscribe.current?.(), [])

  async function signOut() {
    const { supabase } = await import('./supabase')
    await supabase.auth.signOut()
  }

  // While an auth route is waiting for the on-demand Supabase load, stay in
  // the loading state so guards do not redirect a signed-in user away.
  const loading = status === 'loading' || (needsAuth && status === 'idle')

  return (
    <AuthContext.Provider value={{ session, user: session?.user ?? null, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}
