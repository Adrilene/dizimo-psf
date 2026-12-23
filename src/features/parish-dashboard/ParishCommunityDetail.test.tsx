import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ParishAdminRoute } from './ParishAdminRoute'
import { ParishCommunityDetail } from './ParishCommunityDetail'
import type { ParishCommunityDetailData } from './data/parish-dashboard.repository'
import { useAuth } from '../auth/AuthProvider'

vi.mock('../auth/AuthProvider', () => ({ useAuth: vi.fn() }))
beforeEach(() => vi.mocked(useAuth).mockReturnValue({ profile: null } as ReturnType<typeof useAuth>))
afterEach(cleanup)

const communityId = '98765432-1234-4234-8234-123456789abc'
const sample: ParishCommunityDetailData = {
  community: { id: communityId, name: 'Comunidade Teste São Francisco', patronSaint: 'São Francisco de Assis', address: 'Rua da Igreja', phone: null, active: true },
  monthlyTitheCents: 24000n,
  initialBalance: null,
  correctionHistory: [],
}

describe('detalhamento paroquial da comunidade', () => {
  it('abre uma comunidade existente usando seu ID real e apresenta dados disponíveis', async () => {
    const loadData = vi.fn().mockResolvedValue(sample)
    render(<ParishCommunityDetail communityId={communityId} loadData={loadData} />)

    expect(await screen.findByRole('heading', { name: sample.community.name })).toBeTruthy()
    expect(screen.getByText('São Francisco de Assis')).toBeTruthy()
    expect(screen.getByText('R$ 240,00')).toBeTruthy()
    expect(loadData).toHaveBeenCalledWith(communityId, expect.stringMatching(/^\d{4}-\d{2}$/), expect.any(AbortSignal))
    expect(screen.getByRole('link', { name: /Voltar à visão paroquial/ }).getAttribute('href')).toBe('#visao-paroquial')
  })

  it('trata ID inválido e comunidade inexistente como não encontrada', async () => {
    const loadData = vi.fn()
    const { rerender } = render(<ParishCommunityDetail communityId="id-invalido" loadData={loadData} />)
    expect(await screen.findByRole('heading', { name: 'Comunidade não encontrada' })).toBeTruthy()
    expect(loadData).not.toHaveBeenCalled()

    rerender(<ParishCommunityDetail communityId={communityId} loadData={vi.fn().mockResolvedValue(null)} />)
    expect(await screen.findByRole('heading', { name: 'Comunidade não encontrada' })).toBeTruthy()
  })

  it('apresenta erro da consulta e não substitui ausência de dado por zero', async () => {
    const { rerender } = render(<ParishCommunityDetail communityId={communityId} loadData={vi.fn().mockRejectedValue(new Error('offline'))} />)
    expect((await screen.findByRole('alert')).textContent).toContain('Não foi possível carregar os dados da comunidade')

    rerender(<ParishCommunityDetail communityId={communityId} loadData={vi.fn().mockResolvedValue({ ...sample, monthlyTitheCents: null })} />)
    expect((await screen.findAllByText('Dados ainda não disponíveis')).length).toBeGreaterThan(0)
    expect(screen.queryByText('R$ 0,00')).toBeNull()
  })

  it('restringe a página a admin_paroquial', async () => {
    vi.mocked(useAuth).mockReturnValue({ profile: { role: 'tesoureiro' } } as ReturnType<typeof useAuth>)
    render(<ParishAdminRoute><ParishCommunityDetail communityId={communityId} loadData={vi.fn().mockResolvedValue(sample)} /></ParishAdminRoute>)
    expect(screen.getByRole('alert').textContent).toContain('Acesso não autorizado')
    expect(screen.queryByRole('heading', { name: sample.community.name })).toBeNull()
  })

  it('oferece cadastro para coordenador e não oferece cadastro ao tesoureiro', async () => {
    const user = userEvent.setup()
    vi.mocked(useAuth).mockReturnValue({ profile: { role: 'coordenador', communityId } } as ReturnType<typeof useAuth>)
    const { rerender } = render(<ParishCommunityDetail communityId={communityId} loadData={vi.fn().mockResolvedValue(sample)} />)
    await user.click(await screen.findByRole('button', { name: 'Cadastrar saldo inicial' }))
    expect(screen.getByLabelText('Data de referência')).toBeTruthy()
    expect(screen.getByLabelText('Saldo inicial principal')).toBeTruthy()

    vi.mocked(useAuth).mockReturnValue({ profile: { role: 'tesoureiro', communityId } } as ReturnType<typeof useAuth>)
    rerender(<ParishCommunityDetail communityId={communityId} loadData={vi.fn().mockResolvedValue(sample)} />)
    expect(screen.queryByRole('button', { name: 'Cadastrar saldo inicial' })).toBeNull()
  })

  it('usa layout adaptável e o retorno é um link para a visão paroquial', async () => {
    const user = userEvent.setup()
    render(<ParishCommunityDetail communityId={communityId} loadData={vi.fn().mockResolvedValue(sample)} />)
    const backLink = await screen.findByRole('link', { name: /Voltar à visão paroquial/ })
    expect(backLink.getAttribute('href')).toBe('#visao-paroquial')
    expect(document.querySelector('[aria-labelledby="community-financial-title"] .grid')?.className).toContain('sm:grid-cols-2')
    await user.click(backLink)
    expect(window.location.hash).toBe('#visao-paroquial')
  })
})
