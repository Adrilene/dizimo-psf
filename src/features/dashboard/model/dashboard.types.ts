export type CompetenceId = '2026-10' | '2026-11' | '2026-12'

export type DashboardMetric = {
  id: string
  label: string
  value: number
  description: string
}

export type RecentMovement = {
  id: string
  kind: string
  person: string
  date: string
  amount: number
}

export type DashboardSnapshot = {
  competence: CompetenceId
  competenceLabel: string
  communityName: string
  metrics: DashboardMetric[]
  closing: {
    status: string
    description: string
  }
  transfer: {
    calculatedAmount: number
    status: string
    description: string
  }
  recentMovements: RecentMovement[]
}
