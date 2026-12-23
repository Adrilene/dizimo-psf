import { useEffect, useState } from 'react'
import { formatCompetence, formatCurrencyCents } from './community-filters'
import { loadParishCommunityDetail, type ParishCommunityDetailData } from './data/parish-dashboard.repository'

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

export function ParishCommunityDetail({ communityId, loadData = loadParishCommunityDetail }: {
  communityId: string
  loadData?: DetailLoader
}) {
  const [competence, setCompetence] = useState(currentCompetence)
  const [state, setState] = useState<{
    key: string
    status: 'loading' | 'ready' | 'error'
    data: ParishCommunityDetailData | null
  }>(() => ({ key: '', status: 'loading', data: null }))
  const requestKey = `${communityId}:${competence}`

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
  }, [communityId, competence, loadData, requestKey])

  const invalidId = !isUuid(communityId)
  const loading = !invalidId && (state.key !== requestKey || state.status === 'loading')
  const data = !invalidId && !loading && state.status === 'ready' ? state.data : null
  const notFound = invalidId || (!loading && state.status === 'ready' && !data)
  const unavailable = 'Dados ainda não disponíveis'
  const competenceLabel = formatCompetence(competence)

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <a href="#visao-paroquial" className="inline-flex min-h-10 items-center rounded-xl border border-parish-line bg-white px-4 text-sm font-semibold text-parish-dark hover:bg-parish-highlight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-parish-dark">
        <span aria-hidden="true" className="mr-2">←</span> Voltar à visão paroquial
      </a>

      {loading && <p role="status" className="m-0 rounded-2xl border border-parish-line bg-white p-5 text-sm text-parish-muted">Carregando comunidade…</p>}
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
              <SummaryCard label={`Dízimos válidos · ${competenceLabel}`} value={data.monthlyTitheCents === null ? unavailable : formatCurrencyCents(data.monthlyTitheCents)} />
              <SummaryCard label="Saldo principal" value={unavailable} />
              <SummaryCard label="Saldo de doações" value={unavailable} />
              <SummaryCard label="Ofertas do mês" value={unavailable} />
              <SummaryCard label="Doações do mês" value={unavailable} />
              <SummaryCard label="Despesas do mês" value={unavailable} />
              <SummaryCard label="Repasses calculados" value={unavailable} />
            </div>
          </section>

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
