import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { getSupabaseClient } from '../../lib/supabase/client'
import type { Database } from '../../lib/supabase/database.types'
import type { AuthProfile, AuthState } from './auth.types'

interface AuthContextValue extends AuthState {
  signIn: (username: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

interface AuthProviderProps {
  children: ReactNode
  clientOverride?: SupabaseClient<Database> | null
}

interface UsernameLoginResponse {
  session: Pick<Session, 'access_token' | 'refresh_token'>
}

const AuthContext = createContext<AuthContextValue | null>(null)
const inaccessibleProfileMessage = 'Não foi possível validar seu perfil ativo. Fale com a administração da paróquia.'

export function AuthProvider({ children, clientOverride }: AuthProviderProps) {
  const [client] = useState(() => clientOverride === undefined ? getSupabaseClient() : clientOverride)
  const [auth, setAuth] = useState<AuthState>(() => client
    ? { status: 'loading', session: null, profile: null, errorMessage: null }
    : { status: 'configuration-error', session: null, profile: null, errorMessage: null })
  const revision = useRef(0)
  const signOutMessage = useRef<string | null>(null)

  const loadProfile = useCallback(async (session: Session, requestRevision: number) => {
    if (!client) return

    try {
      const { data: row, error } = await client.from('profiles')
        .select('id,full_name,username,role,community_id,active')
        .eq('id', session.user.id)
        .maybeSingle()

      if (error) throw error
      if (!row || !row.active) throw new Error(inaccessibleProfileMessage)

      let communityName: string | null = null
      if (row.community_id) {
        const { data: community, error: communityError } = await client.from('communities')
          .select('id,name,active')
          .eq('id', row.community_id)
          .maybeSingle()
        if (communityError || !community) throw communityError ?? new Error(inaccessibleProfileMessage)
        communityName = community.name
      }

      if (revision.current !== requestRevision) return
      const profile: AuthProfile = {
        id: row.id,
        fullName: row.full_name,
        username: row.username,
        role: row.role,
        communityId: row.community_id,
        communityName,
        active: row.active,
      }
      setAuth({ status: 'authenticated', session, profile, errorMessage: null })
    } catch {
      if (revision.current !== requestRevision) return
      signOutMessage.current = inaccessibleProfileMessage
      await client.auth.signOut({ scope: 'local' })
      if (revision.current === requestRevision) {
        revision.current += 1
        setAuth({ status: 'unauthenticated', session: null, profile: null, errorMessage: inaccessibleProfileMessage })
      }
    }
  }, [client])

  useEffect(() => {
    if (!client) return
    let mounted = true
    const initialRevision = revision.current

    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      const eventRevision = ++revision.current
      if (!session) {
        const errorMessage = signOutMessage.current
        signOutMessage.current = null
        setAuth({ status: 'unauthenticated', session: null, profile: null, errorMessage })
        return
      }

      setAuth({ status: 'loading', session, profile: null, errorMessage: null })
      queueMicrotask(() => { void loadProfile(session, eventRevision) })
    })

    void client.auth.getSession().then(({ data, error }) => {
      if (!mounted || revision.current !== initialRevision) return
      const session = error ? null : data.session
      const requestRevision = ++revision.current
      if (!session) {
        setAuth({
          status: 'unauthenticated',
          session: null,
          profile: null,
          errorMessage: error ? 'Não foi possível recuperar sua sessão. Tente entrar novamente.' : null,
        })
        return
      }
      setAuth({ status: 'loading', session, profile: null, errorMessage: null })
      void loadProfile(session, requestRevision)
    })

    return () => {
      mounted = false
      revision.current += 1
      subscription.unsubscribe()
    }
  }, [client, loadProfile])

  const signIn = useCallback(async (username: string, password: string) => {
    if (!client) return
    setAuth((current) => ({ ...current, errorMessage: null }))
    const { data, error } = await client.functions.invoke<UsernameLoginResponse>('login-with-username', {
      body: { username: username.trim(), password },
    })
    if (error || !data?.session?.access_token || !data.session.refresh_token) {
      throw new Error('Usuário ou senha inválidos. Confira os dados e tente novamente.')
    }

    const { error: sessionError } = await client.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    })
    if (sessionError) throw new Error('Não foi possível iniciar sua sessão. Tente novamente.')
  }, [client])

  const signOut = useCallback(async () => {
    if (!client) return
    const { error } = await client.auth.signOut({ scope: 'local' })
    if (error) throw new Error('Não foi possível encerrar a sessão neste dispositivo. Tente novamente.')
    setAuth({ status: 'unauthenticated', session: null, profile: null, errorMessage: null })
  }, [client])

  return (
    <AuthContext.Provider value={{ ...auth, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth deve ser usado dentro de AuthProvider')
  return context
}
