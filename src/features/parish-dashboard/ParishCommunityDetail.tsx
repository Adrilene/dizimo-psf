import { useEffect, useState, type FormEvent } from 'react'
import { formatCompetence, formatCurrencyCents } from './community-filters'
import { useAuth } from '../auth/AuthProvider'
import {
  correctCommunityInitialBalance,
  loadParishCommunityDetail,
  registerCommunityInitialBalance,
  type ParishCommunityDetailData,
} from './data/parish-dashboard.repository'

type DetailLoader = typeof loadParishCommunityDetail

function currentCompetence() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <article className="rounded-2xl border border-parish-line bg-white p-4 sm:p-5">
      <h3 className="m-0 text-xs font-medium leading-5 text-parish-muted">{label}</h3>
      <p className="mb-0 mt-3 text-lg font-semibold text-parish-dark">{value}</p>
    </article>
  )
}

function parseCents(value: string): bigint | null {
  const normalized = value.trim().replace(',', '.')
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null
  const [whole, fraction = ''] = normalized.split('.')
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
}

function today() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function InitialBalanceForm({ communityId, mode, principalInitial = '', donationsInitial = '', onCancel, onSaved }: {
  communityId: string
  mode: 'register' | 'correct'
  principalInitial?: string
  donationsInitial?: string
  onCancel: () => void
  onSaved: (message: string) => void
}) {
  const [principal, setPrincipal] = useState(principalInitial)
  const [donations, setDonations] = useState(donationsInitial)
  const [referenceDate, setReferenceDate] = useState(today())
  const [notes, setNotes] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const principalCents = parseCents(principal)
    const donationsCents = parseCents(donations)
    if (principalCents === null || donationsCents === null) {
      setError('Informe valores zero ou positivos com no máximo duas casas decimais.')
      return
    }
    if (mode === 'register' && !referenceDate) {
      setError('Informe a data de referência.')
      return
    }
    if (mode === 'correct' && !reason.trim()) {
      setError('A justificativa da correção é obrigatória.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      if (mode === 'register') {
        await registerCommunityInitialBalance({ communityId, principalCents, donationsCents, referenceDate, notes })
        onSaved('Saldo inicial cadastrado.')
      } else {
        const result = await correctCommunityInitialBalance({ communityId, principalCents, donationsCents, reason })
        onSaved(result.status === 'pending_after_closing'
          ? 'Solicitação registrada para análise financeira após fechamento.'
          : 'Correção aplicada e registrada no histórico.')
      }
    } catch {
      setError(mode === 'register'
        ? 'Não foi possível cadastrar. Confira as permissões e se já existe saldo inicial.'
        : 'Não foi possível registrar a correção. Confira os valores, a justificativa e as permissões.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(event) => { void submit(event) }} className="mt-4 grid gap-4 border-t border-parish-line pt-4 sm:grid-cols-2">
      <div>
        <label htmlFor={`${mode}-principal`} className="mb-1.5 block text-xs font-semibold text-parish-ink">Saldo inicial principal</label>
        <input id={`${mode}-principal`} required inputMode="decimal" value={principal} onChange={(event) => setPrincipal(event.target.value)} placeholder="0,00" className="min-h-11 w-full rounded-xl border border-parish-line px-3 text-sm" />
      </div>
      <div>
        <label htmlFor={`${mode}-donations`} className="mb-1.5 block text-xs font-semibold text-parish-ink">Saldo inicial de doações</label>
        <input id={`${mode}-donations`} required inputMode="decimal" value={donations} onChange={(event) => setDonations(event.target.value)} placeholder="0,00" className="min-h-11 w-full rounded-xl border border-parish-line px-3 text-sm" />
      </div>
      {mode === 'register' ? <>
        <div>
          <label htmlFor="opening-reference-date" className="mb-1.5 block text-xs font-semibold text-parish-ink">Data de referência</label>
          <input id="opening-reference-date" type="date" required value={referenceDate} onChange={(event) => setReferenceDate(event.target.value)} className="min-h-11 w-full rounded-xl border border-parish-line px-3 text-sm" />
        </div>
        <div>
          <label htmlFor="opening-notes" className="mb-1.5 block text-xs font-semibold text-parish-ink">Observações (opcional)</label>
          <input id="opening-notes" maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} className="min-h-11 w-full rounded-xl border border-parish-line px-3 text-sm" />
        </div>
      </> : <div className="sm:col-span-2">
        <label htmlFor="opening-correction-reason" className="mb-1.5 block text-xs font-semibold text-parish-ink">Justificativa obrigatória</label>
        <textarea id="opening-correction-reason" required minLength={1} maxLength={2000} value={reason} onChange={(event) => setReason(event.target.value)} className="min-h-24 w-full rounded-xl border border-parish-line px-3 py-2 text-sm" />
      </div>}
      {error && <p role="alert" className="m-0 text-sm text-[#702C25] sm:col-span-2">{error}</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button disabled={busy} type="submit" className="min-h-10 rounded-xl bg-parish-dark px-4 text-sm font-semibold text-white disabled:opacity-60">{busy ? 'Salvando…' : mode === 'register' ? 'Salvar saldo inicial' : 'Registrar correção'}</button>
        <button disabled={busy} type="button" onClick={onCancel} className="min-h-10 rounded-xl border border-parish-line px-4 text-sm font-medium text-parish-dark">Cancelar</button>
      </div>
    </form>
  )
}

export function ParishCommunityDetail({ communityId, loadData = loadParishCommunityDetail }: {
  communityId: string
  loadData?: DetailLoader
}) {
  const { profile } = useAuth()
  const [competence, setCompetence] = useState(currentCompetence)
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [formMode, setFormMode] = useState<'register' | 'correct' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [state, setState] = useState<{
    key: string
    status: 'loading' | 'ready' | 'error'
    data: ParishCommunityDetailData | null
  }>(() => ({ key: '', status: 'loading', data: null }))
  const requestKey = `${communityId}:${competence}:${refreshVersion}`

  useEffect(() => {
    const controller = new AbortController()
    if (!isUuid(communityId)) {
      return () => controller.abort()
    }

    void loadData(communityId, competence, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ key: requestKey, status: 'ready', data })
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ key: requestKey, status: 'error', data: null })
      })

    return () => controller.abort()
  }, [communityId, competence, loadData, requestKey, refreshVersion])

  const invalidId = !isUuid(communityId)
  const loading = !invalidId && (state.key !== requestKey || state.status === 'loading')
  const data = !invalidId && !loading && state.status === 'ready' ? state.data : null
  const notFound = invalidId || (!loading && state.status === 'ready' && !data)
  const unavailable = 'Dados ainda não disponíveis'
  const competenceLabel = formatCompetence(competence)
  const canManageOpening = profile?.role === 'admin_paroquial' || profile?.role === 'coordenador'
  const hasOpening = Boolean(data?.initialBalance)

  function refreshAfterSave(message: string) {
    setFormMode(null)
    setNotice(message)
    setRefreshVersion((version) => version + 1)
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <a href="#visao-paroquial" className="inline-flex min-h-10 items-center rounded-xl border border-parish-line bg-white px-4 text-sm font-semibold text-parish-dark hover:bg-parish-highlight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-parish-dark">
        <span aria-hidden="true" className="mr-2">←</span> Voltar à visão paroquial
      </a>

      {loading && <p role="status" className="m-0 rounded-2xl border border-parish-line bg-white p-5 text-sm text-parish-muted">Carregando comunidade…</p>}
      {notice && <p role="status" className="m-0 rounded-xl border border-parish-line bg-parish-highlight px-4 py-3 text-sm text-parish-dark">{notice}</p>}
      {!loading && state.status === 'error' && <section role="alert" className="rounded-2xl border border-[#D9A6A0] bg-[#FAECEA] p-5 text-sm text-[#702C25]">Não foi possível carregar os dados da comunidade. Verifique a conexão e tente novamente.</section>}
      {notFound && <section role="status" className="rounded-2xl border border-parish-line bg-white p-6"><h1 className="m-0 text-xl font-semibold text-parish-ink">Comunidade não encontrada</h1><p className="mb-0 mt-2 text-sm leading-6 text-parish-muted">A comunidade informada não existe ou não está disponível para esta sessão.</p></section>}

      {data && (
        <>
          <header className="rounded-[1.5rem] bg-parish-dark px-5 py-7 text-white sm:px-8 sm:py-9">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[.15em] text-white/75">DETALHAMENTO DA COMUNIDADE</p>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h1 className="m-0 text-2xl font-semibold tracking-tight sm:text-3xl">{data.community.name}</h1>
                <p className="mb-0 mt-2 text-sm text-white/80">{data.community.patronSaint ? `Padroeiro: ${data.community.patronSaint}` : 'Padroeiro não informado'}</p>
              </div>
              <span className={`w-fit rounded-full px-3 py-1.5 text-xs font-semibold ${data.community.active ? 'bg-[#E6EEE4] text-[#34543A]' : 'bg-parish-sand text-parish-dark'}`}>
                {data.community.active ? 'Ativa' : 'Inativa'}
              </span>
            </div>
          </header>

          <section aria-labelledby="community-contact-title" className="rounded-2xl border border-parish-line bg-white p-5 sm:p-6">
            <h2 id="community-contact-title" className="m-0 text-lg font-semibold text-parish-ink">Identificação</h2>
            <dl className="mb-0 mt-4 grid gap-4 sm:grid-cols-2">
              <div><dt className="text-xs text-parish-muted">Padroeiro</dt><dd className="mb-0 mt-1 text-sm text-parish-ink">{data.community.patronSaint || 'Não informado'}</dd></div>
              <div><dt className="text-xs text-parish-muted">Endereço</dt><dd className="mb-0 mt-1 text-sm text-parish-ink">{data.community.address || 'Não informado'}</dd></div>
              <div><dt className="text-xs text-parish-muted">Telefone</dt><dd className="mb-0 mt-1 text-sm text-parish-ink">{data.community.phone || 'Não informado'}</dd></div>
            </dl>
          </section>

          <section aria-labelledby="community-financial-title">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div><p className="mb-1 text-xs font-medium text-parish-medium">RESUMO FINANCEIRO</p><h2 id="community-financial-title" className="m-0 text-lg font-semibold text-parish-ink">Indicadores da comunidade</h2></div>
              <div><label htmlFor="community-competence" className="mb-1.5 block text-xs font-semibold text-parish-ink">Competência</label><input id="community-competence" type="month" value={competence} onChange={(event) => setCompetence(event.target.value)} className="min-h-11 w-full rounded-xl border border-parish-line bg-white px-3 text-sm text-parish-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-parish-dark sm:w-56" /></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <SummaryCard label="Saldo principal" value={data.initialBalance ? formatCurrencyCents(data.initialBalance.principalCents) : unavailable} />
              <SummaryCard label="Saldo de doações" value={data.initialBalance ? formatCurrencyCents(data.initialBalance.donationsCents) : unavailable} />
              <SummaryCard label={`Dízimos válidos · ${competenceLabel}`} value={data.monthlyTitheCents === null ? unavailable : formatCurrencyCents(data.monthlyTitheCents)} />
              <SummaryCard label="Ofertas do mês" value={unavailable} />
              <SummaryCard label="Doações do mês" value={unavailable} />
              <SummaryCard label="Despesas do mês" value={unavailable} />
              <SummaryCard label="Repasses calculados" value={unavailable} />
            </div>
          </section>

          {!hasOpening ? (
            <section aria-labelledby="financial-opening-title" className="rounded-2xl border border-[#CDB89D] bg-[#F7F3ED] p-5 sm:p-6">
              <p className="mb-1 text-xs font-semibold uppercase tracking-[.12em] text-parish-medium">IMPLANTAÇÃO FINANCEIRA</p>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><h2 id="financial-opening-title" className="m-0 text-lg font-semibold text-parish-dark">Saldo inicial pendente</h2><p className="mb-0 mt-1 text-sm text-parish-muted">A comunidade precisa de saldo inicial antes de registrar movimentações.</p></div>
                <span className="rounded-full bg-parish-sand px-3 py-1 text-xs font-semibold text-parish-dark">Pendente</span>
              </div>
              {canManageOpening && !formMode && <button type="button" onClick={() => setFormMode('register')} className="mt-4 min-h-10 rounded-xl bg-parish-dark px-4 text-sm font-semibold text-white">Cadastrar saldo inicial</button>}
              {canManageOpening && formMode === 'register' && <InitialBalanceForm communityId={communityId} mode="register" onCancel={() => setFormMode(null)} onSaved={refreshAfterSave} />}
            </section>
          ) : (
            <section aria-labelledby="financial-opening-title" className="rounded-2xl border border-parish-line bg-white p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="mb-1 text-xs font-medium text-parish-medium">IMPLANTAÇÃO FINANCEIRA</p><h2 id="financial-opening-title" className="m-0 text-lg font-semibold text-parish-ink">Saldo inicial cadastrado</h2></div>
                <span className="rounded-full bg-[#E6EEE4] px-3 py-1 text-xs font-semibold text-[#34543A]">Cadastrado</span>
              </div>
              <dl className="mb-0 mt-4 grid gap-4 border-t border-parish-line pt-4 sm:grid-cols-2">
                <div><dt className="text-xs text-parish-muted">Data de referência</dt><dd className="mb-0 mt-1 text-sm text-parish-ink">{data.initialBalance?.referenceDate}</dd></div>
                <div><dt className="text-xs text-parish-muted">Observações</dt><dd className="mb-0 mt-1 text-sm text-parish-ink">{data.initialBalance?.notes || 'Nenhuma'}</dd></div>
              </dl>
              {canManageOpening && !formMode && <button type="button" onClick={() => setFormMode('correct')} className="mt-4 min-h-10 rounded-xl border border-parish-line px-4 text-sm font-semibold text-parish-dark hover:bg-parish-highlight">Solicitar correção</button>}
              {canManageOpening && formMode === 'correct' && data.initialBalance && <InitialBalanceForm communityId={communityId} mode="correct" principalInitial={formatEditableAmount(data.initialBalance.principalCents)} donationsInitial={formatEditableAmount(data.initialBalance.donationsCents)} onCancel={() => setFormMode(null)} onSaved={refreshAfterSave} />}
              {data.correctionHistory === null ? <p className="mb-0 mt-4 text-xs text-parish-muted">Histórico de correções indisponível nesta consulta.</p> : data.correctionHistory.length > 0 && <div className="mt-5 border-t border-parish-line pt-4"><h3 className="m-0 text-sm font-semibold text-parish-ink">Histórico de correções</h3><ul className="mb-0 mt-3 space-y-3 pl-5">{data.correctionHistory.map((item) => <li key={item.id} className="text-xs leading-5 text-parish-muted"><span className="font-semibold text-parish-dark">{item.status === 'applied' ? 'Aplicada' : 'Pendente após fechamento'}</span> · Principal {formatCurrencyCents(item.previousPrincipalCents)} → {formatCurrencyCents(item.newPrincipalCents)}; doações {formatCurrencyCents(item.previousDonationsCents)} → {formatCurrencyCents(item.newDonationsCents)}. {item.reason}</li>)}</ul></div>}
            </section>
          )}

          <section aria-labelledby="community-admin-title" className="rounded-2xl border border-parish-line bg-parish-highlight p-5 sm:p-6">
            <p className="mb-1 text-xs font-medium text-parish-medium">ACOMPANHAMENTO</p>
            <h2 id="community-admin-title" className="m-0 text-lg font-semibold text-parish-dark">Situação administrativa</h2>
            <dl className="mb-0 mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2">
              <div><dt className="text-xs text-parish-muted">Saldo inicial</dt><dd className="mb-0 mt-1 text-sm text-parish-dark">{unavailable}</dd></div>
              <div><dt className="text-xs text-parish-muted">Competência atual</dt><dd className="mb-0 mt-1 text-sm text-parish-dark">{unavailable}</dd></div>
              <div><dt className="text-xs text-parish-muted">Última prestação de contas</dt><dd className="mb-0 mt-1 text-sm text-parish-dark">{unavailable}</dd></div>
              <div><dt className="text-xs text-parish-muted">Situação dos repasses</dt><dd className="mb-0 mt-1 text-sm text-parish-dark">{unavailable}</dd></div>
              <div><dt className="text-xs text-parish-muted">Pendências</dt><dd className="mb-0 mt-1 text-sm text-parish-dark">{unavailable}</dd></div>
            </dl>
          </section>
        </>
      )}
    </div>
  )
}

function formatEditableAmount(cents: bigint) {
  return `${cents / 100n},${String(cents % 100n).padStart(2, '0')}`
}
