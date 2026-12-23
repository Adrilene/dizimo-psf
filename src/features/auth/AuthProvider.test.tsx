import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAuth, AuthProvider } from './AuthProvider'
import { ProtectedRoute } from './ProtectedRoute'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../lib/supabase/database.types'

afterEach(cleanup)

function makeSession(id: string): Session {
  return {
    access_token: `access-${id}`,
    refresh_token: `refresh-${id}`,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: {
      id,
      aud: 'authenticated',
      role: 'authenticated',
      email: `${id}@example.invalid`,
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: {},
      created_at: new Date().toISOString(),
    },
  }
}

function makeProfile(id: string, active = true) {
  return {
    id,
    full_name: `Pessoa ${id}`,
    username: `usuario-${id}`,
    role: 'tesoureiro' as const,
    community_id: 'community-1',
    active,
  }
}

function createClient(options: {
  initialSession?: Session | null
  profileRows?: Record<string, ReturnType<typeof makeProfile>>
  getSession?: () => Promise<{ data: { session: Session | null }; error: null }>
  loginSession?: Session
} = {}) {
  const listeners: Array<(event: string, session: Session | null) => void> = []
  const profiles = options.profileRows ?? { user1: makeProfile('user1') }
  const activeSession = options.loginSession ?? makeSession('user1')

  const client = {
    auth: {
      getSession: vi.fn(options.getSession ?? (async () => ({ data: { session: options.initialSession ?? null }, error: null }))),
      onAuthStateChange: vi.fn((callback: (event: string, session: Session | null) => void) => {
        listeners.push(callback)
        return { data: { subscription: { unsubscribe: vi.fn() } } }
      }),
      setSession: vi.fn(async () => {
        listeners.forEach((listener) => listener('SIGNED_IN', activeSession))
        return { data: { session: activeSession, user: activeSession.user }, error: null }
      }),
      signOut: vi.fn(async () => {
        listeners.forEach((listener) => listener('SIGNED_OUT', null))
        return { error: null }
      }),
    },
    functions: {
      invoke: vi.fn(async () => ({
        data: { session: { access_token: activeSession.access_token, refresh_token: activeSession.refresh_token } },
        error: null,
      })),
    },
    from: vi.fn((table: string) => ({
      select: () => ({
        eq: (_column: string, value: string) => ({
          maybeSingle: async () => ({
            data: table === 'profiles'
              ? profiles[value] ?? null
              : { id: value, name: 'Comunidade São Francisco', active: true },
            error: null,
          }),
        }),
      }),
    })),
    emit: (event: string, session: Session | null) => listeners.forEach((listener) => listener(event, session)),
  }

  return client as unknown as SupabaseClient<Database> & {
    emit: (event: string, session: Session | null) => void
    functions: { invoke: ReturnType<typeof vi.fn> }
  }
}

function AuthenticatedPanel() {
  const { profile, signOut } = useAuth()
  return (
    <section>
      <p>{profile?.fullName}</p>
      <button onClick={() => { void signOut() }}>Sair</button>
    </section>
  )
}

function renderProtected(client: SupabaseClient<Database>) {
  return render(
    <AuthProvider clientOverride={client}>
      <ProtectedRoute><AuthenticatedPanel /></ProtectedRoute>
    </AuthProvider>,
  )
}

describe('autenticação e proteção de acesso', () => {
  it('recupera a sessão persistida, carrega perfil e comunidade antes de liberar conteúdo', async () => {
    const client = createClient({ initialSession: makeSession('user1') })
    renderProtected(client)

    expect(await screen.findByText('Pessoa user1')).toBeTruthy()
    expect(client.from).toHaveBeenCalledWith('profiles')
    expect(client.from).toHaveBeenCalledWith('communities')
  })

  it('usa login por username, persiste os tokens pelo cliente Supabase e libera após validar o perfil', async () => {
    const client = createClient()
    renderProtected(client)
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText('Usuário'), 'usuario-user1')
    await user.type(screen.getByLabelText('Senha'), 'senha-de-teste')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(await screen.findByText('Pessoa user1')).toBeTruthy()
    expect(client.functions.invoke).toHaveBeenCalledWith('login-with-username', {
      body: { username: 'usuario-user1', password: 'senha-de-teste' },
    })
    expect(client.auth.setSession).toHaveBeenCalled()
  })

  it('encerra sessão e volta à tela de login ao sair', async () => {
    const client = createClient({ initialSession: makeSession('user1') })
    renderProtected(client)

    await screen.findByText('Pessoa user1')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sair' }))

    expect(await screen.findByRole('heading', { name: 'Acesse sua conta' })).toBeTruthy()
    expect(client.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('não libera conteúdo e encerra sessão se o perfil estiver inativo', async () => {
    const client = createClient({
      initialSession: makeSession('user1'),
      profileRows: { user1: makeProfile('user1', false) },
    })
    renderProtected(client)

    expect((await screen.findByRole('alert')).textContent).toContain('Não foi possível validar seu perfil ativo')
    expect(screen.queryByText('Pessoa user1')).toBeNull()
    await waitFor(() => expect(client.auth.signOut).toHaveBeenCalledWith({ scope: 'local' }))
  })

  it('não libera conteúdo quando não existe perfil correspondente', async () => {
    const client = createClient({ initialSession: makeSession('user1'), profileRows: {} })
    renderProtected(client)

    expect((await screen.findByRole('alert')).textContent).toContain('Não foi possível validar seu perfil ativo')
    expect(screen.queryByText('Pessoa user1')).toBeNull()
    await waitFor(() => expect(client.auth.signOut).toHaveBeenCalledWith({ scope: 'local' }))
  })

  it('ignora uma recuperação inicial antiga se um evento de autenticação mais recente chegar primeiro', async () => {
    let resolveInitial: ((value: { data: { session: Session | null }; error: null }) => void) | undefined
    const client = createClient({
      getSession: () => new Promise((resolve) => { resolveInitial = resolve }),
      profileRows: {
        old: makeProfile('old'),
        new: { ...makeProfile('new'), full_name: 'Sessão mais recente' },
      },
    })
    renderProtected(client)

    act(() => client.emit('SIGNED_IN', makeSession('new')))
    expect(await screen.findByText('Sessão mais recente')).toBeTruthy()
    await act(async () => { resolveInitial?.({ data: { session: makeSession('old') }, error: null }) })

    expect(screen.getByText('Sessão mais recente')).toBeTruthy()
    expect(screen.queryByText('Pessoa old')).toBeNull()
  })
})
