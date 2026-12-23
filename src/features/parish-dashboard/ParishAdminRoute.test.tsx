import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAuth } from '../auth/AuthProvider'
import { ParishAdminRoute } from './ParishAdminRoute'

vi.mock('../auth/AuthProvider', () => ({ useAuth: vi.fn() }))
afterEach(cleanup)

describe('acesso ao dashboard paroquial', () => {
  it('nega o conteúdo paroquial a perfis que não são admin_paroquial', () => {
    vi.mocked(useAuth).mockReturnValue({ profile: { role: 'coordenador' } } as ReturnType<typeof useAuth>)
    render(<ParishAdminRoute><p>Conteúdo administrativo</p></ParishAdminRoute>)

    expect(screen.getByRole('alert').textContent).toContain('Acesso não autorizado')
    expect(screen.queryByText('Conteúdo administrativo')).toBeNull()
  })

  it('permite o conteúdo ao administrador paroquial', () => {
    vi.mocked(useAuth).mockReturnValue({ profile: { role: 'admin_paroquial' } } as ReturnType<typeof useAuth>)
    render(<ParishAdminRoute><p>Conteúdo administrativo</p></ParishAdminRoute>)

    expect(screen.getByText('Conteúdo administrativo')).toBeTruthy()
  })
})
