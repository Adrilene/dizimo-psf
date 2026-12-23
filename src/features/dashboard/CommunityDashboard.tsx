import { useState } from 'react'
import { FinancialStatusCard } from './components/FinancialStatusCard'
import { MetricCard } from './components/MetricCard'
import { QuickActionLink } from './components/QuickActionLink'
import { RecentMovementList } from './components/RecentMovementList'
import { competenceOptions, getDashboardSnapshot } from './data/dashboard.mock'
import type { CompetenceId } from './model/dashboard.types'

const quickActions = [
  { label: 'Registrar dízimo', symbol: 'D' },
  { label: 'Registrar oferta', symbol: 'O' },
  { label: 'Registrar doação', symbol: '+' },
  { label: 'Registrar despesa', symbol: '−' },
]

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export function CommunityDashboard({ communityName }: { communityName: string }) {
  const [competence, setCompetence] = useState<CompetenceId>('2026-12')
  const dashboard = getDashboardSnapshot(competence)
  const displayedDashboard = { ...dashboard, communityName }

  return (
    <div className="mx-auto max-w-7xl">
      <header className="mb-8 flex flex-col gap-5 border-b border-parish-line pb-6 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[.14em] text-parish-medium">PAINEL DA COMUNIDADE</p>
          <h1 className="m-0 text-2xl font-semibold tracking-tight text-parish-ink sm:text-3xl">Visão geral</h1>
          <p className="mb-0 mt-2 text-sm text-parish-muted">{displayedDashboard.communityName}</p>
        </div>
        <div className="w-full md:w-60">
          <label htmlFor="competence" className="mb-2 block text-xs font-semibold text-parish-ink">Competência mensal</label>
          <select
            id="competence"
            value={competence}
            onChange={(event) => setCompetence(event.target.value as CompetenceId)}
            className="min-h-11 w-full rounded-xl border border-parish-medium bg-white px-3 text-sm text-parish-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-parish-dark"
          >
            {competenceOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </div>
      </header>

      <div role="note" className="mb-8 rounded-xl border border-parish-line bg-parish-highlight px-4 py-3 text-sm leading-6 text-parish-dark">
        Dados demonstrativos de {dashboard.competenceLabel}. Os valores e situações são exemplos e não representam dados reais nem regras financeiras definitivas.
      </div>

      <section aria-labelledby="financial-summary-title" className="mb-9">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2"><div><p className="mb-1 text-xs font-medium text-parish-medium">RESUMO DA COMPETÊNCIA</p><h2 id="financial-summary-title" className="m-0 text-lg font-semibold text-parish-ink">Indicadores financeiros</h2></div><span className="text-xs text-parish-muted">Valores demonstrativos</span></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {dashboard.metrics.map((metric, index) => <MetricCard key={metric.id} metric={metric} emphasis={index === 0} />)}
        </div>
      </section>

      <section aria-labelledby="quick-actions-title" className="mb-9">
        <div className="mb-4"><p className="mb-1 text-xs font-medium text-parish-medium">ATALHOS</p><h2 id="quick-actions-title" className="m-0 text-lg font-semibold text-parish-ink">Acesso rápido</h2></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {quickActions.map((action) => <QuickActionLink key={action.label} {...action} />)}
        </div>
      </section>

      <section aria-labelledby="financial-status-title" className="mb-9">
        <div className="mb-4"><p className="mb-1 text-xs font-medium text-parish-medium">ACOMPANHAMENTO</p><h2 id="financial-status-title" className="m-0 text-lg font-semibold text-parish-ink">Situação financeira</h2></div>
        <div className="grid gap-3 lg:grid-cols-3">
          <FinancialStatusCard title="Fechamento da competência" value={dashboard.closing.status} description={dashboard.closing.description} symbol="✓" />
          <FinancialStatusCard title="Valor calculado do repasse" value={currency.format(dashboard.transfer.calculatedAmount)} description={dashboard.transfer.description} symbol="$" />
          <FinancialStatusCard title="Recebimento do repasse" value={dashboard.transfer.status} description="Situação demonstrativa, sem confirmação externa" symbol="↗" />
        </div>
      </section>

      <section aria-labelledby="recent-movements-title" className="mb-8 rounded-2xl border border-parish-line bg-white p-5 sm:p-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-2"><div><p className="mb-1 text-xs font-medium text-parish-medium">ATIVIDADE</p><h2 id="recent-movements-title" className="m-0 text-lg font-semibold text-parish-ink">Movimentações recentes</h2></div><span className="text-xs text-parish-muted">{dashboard.competenceLabel} · demonstração</span></div>
        <RecentMovementList movements={dashboard.recentMovements} />
      </section>

      <section id="recursos-em-desenvolvimento" aria-labelledby="pending-features-title" className="rounded-xl border border-parish-line bg-parish-highlight px-4 py-4 sm:px-5">
        <h2 id="pending-features-title" className="m-0 text-sm font-semibold text-parish-dark">Atalhos ainda não implementados</h2>
        <p id="quick-actions-note" className="mb-0 mt-1 text-sm leading-6 text-parish-muted">As telas de registro ainda estão em desenvolvimento. Nenhum lançamento será gravado por estes atalhos.</p>
      </section>

      <footer className="mt-8 border-t border-parish-line py-5 text-xs text-parish-muted">Dízimo PSF <span aria-hidden="true">·</span> {displayedDashboard.communityName}</footer>
    </div>
  )
}
