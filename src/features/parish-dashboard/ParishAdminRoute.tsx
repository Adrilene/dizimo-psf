import type { ReactNode } from 'react'
import { useAuth } from '../auth/AuthProvider'

export function ParishAdminRoute({ children }: { children: ReactNode }) {
  const { profile } = useAuth()

  if (profile?.role !== 'admin_paroquial') {
    return (
      <main className="grid min-h-screen place-items-center bg-parish-cream px-6">
        <section role="alert" className="max-w-md rounded-2xl border border-parish-line bg-white p-6 text-center">
          <h1 className="m-0 text-xl font-semibold text-parish-ink">Acesso não autorizado</h1>
          <p className="mb-0 mt-3 text-sm leading-6 text-parish-muted">Esta área é exclusiva da administração paroquial.</p>
        </section>
      </main>
    )
  }

  return children
}
