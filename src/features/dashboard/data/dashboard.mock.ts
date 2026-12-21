import type { CompetenceId, DashboardSnapshot } from '../model/dashboard.types'

export const competenceOptions: { id: CompetenceId; label: string }[] = [
  { id: '2026-12', label: 'Dezembro de 2026' },
  { id: '2026-11', label: 'Novembro de 2026' },
  { id: '2026-10', label: 'Outubro de 2026' },
]

// Valores fixos de demonstração. Não representam dados reais nem regras de cálculo.
const dashboardByCompetence: Record<CompetenceId, DashboardSnapshot> = {
  '2026-12': {
    competence: '2026-12',
    competenceLabel: 'Dezembro de 2026',
    communityName: 'Comunidade São Francisco de Assis · Conjunto Palmeiras',
    metrics: [
      { id: 'main-balance', label: 'Saldo principal', value: 18640.5, description: 'Saldo demonstrativo da comunidade' },
      { id: 'donation-balance', label: 'Saldo de doações', value: 4250, description: 'Saldo demonstrativo de doações' },
      { id: 'tithes', label: 'Total de dízimos', value: 12180, description: 'Movimentação no mês' },
      { id: 'offerings', label: 'Total de ofertas', value: 3810, description: 'Movimentação no mês' },
      { id: 'donations', label: 'Total de doações', value: 4250, description: 'Movimentação no mês' },
      { id: 'expenses', label: 'Total de despesas', value: 3340, description: 'Movimentação no mês' },
    ],
    closing: { status: 'Em conferência', description: 'Competência ainda não encerrada' },
    transfer: { calculatedAmount: 2940, status: 'Aguardando recebimento', description: 'Valor demonstrativo informado para esta competência' },
    recentMovements: [
      { id: 'dec-1', kind: 'Dízimo', person: 'Contribuinte demonstrativo A', date: '18 dez', amount: 180 },
      { id: 'dec-2', kind: 'Oferta', person: 'Celebração comunitária', date: '15 dez', amount: 95 },
      { id: 'dec-3', kind: 'Doação', person: 'Doador demonstrativo B', date: '12 dez', amount: 250 },
      { id: 'dec-4', kind: 'Despesa', person: 'Material de apoio', date: '10 dez', amount: -120 },
    ],
  },
  '2026-11': {
    competence: '2026-11',
    competenceLabel: 'Novembro de 2026',
    communityName: 'Comunidade São Francisco de Assis · Conjunto Palmeiras',
    metrics: [
      { id: 'main-balance', label: 'Saldo principal', value: 17420.5, description: 'Saldo demonstrativo da comunidade' },
      { id: 'donation-balance', label: 'Saldo de doações', value: 4000, description: 'Saldo demonstrativo de doações' },
      { id: 'tithes', label: 'Total de dízimos', value: 10960, description: 'Movimentação no mês' },
      { id: 'offerings', label: 'Total de ofertas', value: 3525, description: 'Movimentação no mês' },
      { id: 'donations', label: 'Total de doações', value: 4000, description: 'Movimentação no mês' },
      { id: 'expenses', label: 'Total de despesas', value: 2980, description: 'Movimentação no mês' },
    ],
    closing: { status: 'Fechamento demonstrativo', description: 'Exemplo de competência encerrada' },
    transfer: { calculatedAmount: 2680, status: 'Recebido · demonstrativo', description: 'Situação ilustrativa, sem confirmação real' },
    recentMovements: [
      { id: 'nov-1', kind: 'Dízimo', person: 'Contribuinte demonstrativo C', date: '27 nov', amount: 220 },
      { id: 'nov-2', kind: 'Oferta', person: 'Celebração comunitária', date: '22 nov', amount: 130 },
      { id: 'nov-3', kind: 'Despesa', person: 'Serviço demonstrativo', date: '17 nov', amount: -180 },
      { id: 'nov-4', kind: 'Doação', person: 'Doador demonstrativo D', date: '08 nov', amount: 300 },
    ],
  },
  '2026-10': {
    competence: '2026-10',
    competenceLabel: 'Outubro de 2026',
    communityName: 'Comunidade São Francisco de Assis · Conjunto Palmeiras',
    metrics: [
      { id: 'main-balance', label: 'Saldo principal', value: 15840.5, description: 'Saldo demonstrativo da comunidade' },
      { id: 'donation-balance', label: 'Saldo de doações', value: 3720, description: 'Saldo demonstrativo de doações' },
      { id: 'tithes', label: 'Total de dízimos', value: 9870, description: 'Movimentação no mês' },
      { id: 'offerings', label: 'Total de ofertas', value: 3290, description: 'Movimentação no mês' },
      { id: 'donations', label: 'Total de doações', value: 3720, description: 'Movimentação no mês' },
      { id: 'expenses', label: 'Total de despesas', value: 3150, description: 'Movimentação no mês' },
    ],
    closing: { status: 'Fechamento demonstrativo', description: 'Exemplo de competência encerrada' },
    transfer: { calculatedAmount: 2410, status: 'Em análise · demonstrativo', description: 'Situação ilustrativa, sem confirmação real' },
    recentMovements: [
      { id: 'oct-1', kind: 'Dízimo', person: 'Contribuinte demonstrativo E', date: '28 out', amount: 150 },
      { id: 'oct-2', kind: 'Oferta', person: 'Celebração comunitária', date: '19 out', amount: 110 },
      { id: 'oct-3', kind: 'Doação', person: 'Doador demonstrativo F', date: '13 out', amount: 275 },
      { id: 'oct-4', kind: 'Despesa', person: 'Manutenção demonstrativa', date: '06 out', amount: -210 },
    ],
  },
}

export function getDashboardSnapshot(competence: CompetenceId): DashboardSnapshot {
  return dashboardByCompetence[competence]
}
