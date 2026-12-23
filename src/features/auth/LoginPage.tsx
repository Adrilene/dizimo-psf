import { useState, type FormEvent } from 'react'
import { useAuth } from './AuthProvider'

export function LoginPage() {
  const { errorMessage: profileError, signIn } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)
    setSubmitting(true)
    try {
      await signIn(username, password)
      setPassword('')
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Não foi possível entrar. Tente novamente.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-parish-cream px-4 py-8">
      <section className="w-full max-w-md rounded-[1.75rem] border border-parish-line bg-white p-6 shadow-sm sm:p-9" aria-labelledby="login-title">
        <div className="mb-7 flex flex-col items-center text-center">
          <img
            src={`${import.meta.env.BASE_URL}images/logo-paroquia.png`}
            alt="Paróquia São Francisco de Assis — Conjunto Palmeiras"
            className="mb-4 size-24 object-contain"
          />
          <p className="mb-1 text-xs font-semibold uppercase tracking-[.16em] text-parish-medium">Dízimo PSF</p>
          <h1 id="login-title" className="m-0 text-2xl font-semibold tracking-tight text-parish-ink">Acesse sua conta</h1>
          <p className="mb-0 mt-2 text-sm leading-6 text-parish-muted">Entre com o usuário e a senha fornecidos pela administração paroquial.</p>
        </div>

        <form onSubmit={(event) => { void handleSubmit(event) }} className="space-y-4">
          <div>
            <label htmlFor="username" className="mb-1.5 block text-sm font-medium text-parish-ink">Usuário</label>
            <input
              id="username"
              name="username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              className="min-h-12 w-full rounded-xl border border-parish-line bg-white px-3.5 text-sm text-parish-ink outline-none focus-visible:border-parish-dark focus-visible:ring-2 focus-visible:ring-parish-beige"
            />
          </div>
          <div>
            <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-parish-ink">Senha</label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="min-h-12 w-full rounded-xl border border-parish-line bg-white px-3.5 text-sm text-parish-ink outline-none focus-visible:border-parish-dark focus-visible:ring-2 focus-visible:ring-parish-beige"
            />
          </div>

          {(formError || profileError) && <p role="alert" className="m-0 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm leading-5 text-red-900">{formError ?? profileError}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="flex min-h-12 w-full items-center justify-center rounded-xl bg-parish-dark px-4 font-semibold text-white transition-colors hover:bg-parish-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-parish-dark disabled:cursor-wait disabled:opacity-70"
          >
            {submitting ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
        <p className="mb-0 mt-5 text-center text-xs leading-5 text-parish-muted">O acesso é criado pela administração. Não há cadastro público.</p>
      </section>
    </main>
  )
}
