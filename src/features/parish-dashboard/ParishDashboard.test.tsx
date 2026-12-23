import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ParishDashboard } from './ParishDashboard'
import type { ParishDashboardData } from './data/parish-dashboard.repository'

afterEach(cleanup)

const sampleData: ParishDashboardData = {
  communities: [
    { id: 'community-1', name: 'São Francisco', patronSaint: 'São Francisco de Assis', address: 'Rua A', phone: null, active: true },
    { id: 'community-2', name: 'Santa Clara', patronSaint: null, address: null, phone: '85999990000', active: false },
    { id: 'community-3', name: 'Nossa Senhora', patronSaint: 'Nossa Senhora', address: null, phone: null, active: true },
  ],
  monthlyTitheCents: 123456n,
  monthlyTitheCentsByCommunity: { 'community-1': 123456n, 'community-3': 0n },
}

describe('dashboard paroquial', () => {
  it('apresenta comunidades e somente o indicador financeiro disponível', async () => {
    const loadData = vi.fn().mockResolvedValue(sampleData)
    render(<ParishDashboard loadData={loadData} />)

    expect(await screen.findByText('São Francisco')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Abrir detalhes de São Francisco' }).getAttribute('href')).toBe('#comunidade/community-1')
    expect(screen.getByText('Comunidades ativas').parentElement?.textContent).toContain('2')
    expect(screen.getByText('Comunidades inativas').parentElement?.textContent).toContain('1')
    expect(screen.getAllByText('R$ 1.234,56').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Dados ainda não disponíveis').length).toBeGreaterThan(1)
    expect(loadData).toHaveBeenCalledTimes(1)
  })

  it('filtra pelo nome e pela situação ativa/inativa', async () => {
    const user = userEvent.setup()
    render(<ParishDashboard loadData={vi.fn().mockResolvedValue(sampleData)} />)
    await screen.findByText('São Francisco')

    await user.type(screen.getByLabelText('Pesquisar comunidade'), 'são francisco')
    expect(screen.getByText('São Francisco')).toBeTruthy()
    expect(screen.queryByText('Santa Clara')).toBeNull()
    expect(screen.queryByText('Nossa Senhora')).toBeNull()

    await user.clear(screen.getByLabelText('Pesquisar comunidade'))
    await user.selectOptions(screen.getByLabelText('Situação'), 'inactive')
    expect(screen.getByText('Santa Clara')).toBeTruthy()
    expect(screen.queryByText('São Francisco')).toBeNull()
    expect(screen.queryByText('Nossa Senhora')).toBeNull()
  })

  it('mostra estado real vazio sem inventar valores financeiros', async () => {
    const emptyData: ParishDashboardData = {
      communities: [],
      monthlyTitheCents: 0n,
      monthlyTitheCentsByCommunity: {},
    }
    render(<ParishDashboard loadData={vi.fn().mockResolvedValue(emptyData)} />)

    expect(await screen.findByText('Nenhuma comunidade cadastrada no banco.')).toBeTruthy()
    expect(screen.getByText('Comunidades ativas').parentElement?.textContent).toContain('0')
    expect(screen.getByText('Comunidades inativas').parentElement?.textContent).toContain('0')
    expect(screen.getByText('R$ 0,00')).toBeTruthy()
    expect(screen.getByText('Saldo principal consolidado').parentElement?.textContent).toContain('Dados ainda não disponíveis')
  })

  it('mantém dízimos como indisponíveis se a consulta financeira falhar', async () => {
    const data: ParishDashboardData = { ...sampleData, monthlyTitheCents: null, monthlyTitheCentsByCommunity: {} }
    render(<ParishDashboard loadData={vi.fn().mockResolvedValue(data)} />)

    expect(await screen.findByText('São Francisco')).toBeTruthy()
    expect(screen.getByText(/Total de dízimos válidos ·/)).toBeTruthy()
    expect(screen.getAllByText('Dados ainda não disponíveis').length).toBeGreaterThan(2)
  })
})
