import type { ReactNode } from 'react'
import { LoginPage } from './LoginPage'
import { useAuth } from './AuthProvider'

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { status } = useAuth()

  if (status === 'loading') {
    return <main className="grid min-h-screen place-items-center px-6" aria-live="polite"><p className="text-sm text-parish-muted">Verificando sua sessão…</p></main>
  }
  if (status === 'configuration-error') {
    return <main className="grid min-h-screen place-items-center px-6"><section className="max-w-md rounded-2xl border border-parish-line bg-white p-6 text-center"><h1 className="m-0 text-xl font-semibold">Configuração necessária</h1><p className="mb-0 mt-3 text-sm leading-6 text-parish-muted">Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no arquivo .env.local para conectar ao Supabase.</p></section></main>
  }
  if (status !== 'authenticated') return <LoginPage />
  return children
}
