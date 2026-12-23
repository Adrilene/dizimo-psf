import { useEffect, useState } from 'react'
import { DashboardLayout } from '../components/layout/DashboardLayout'
import { CommunityDashboard } from '../features/dashboard/CommunityDashboard'
import { AuthProvider, useAuth } from '../features/auth/AuthProvider'
import { ProtectedRoute } from '../features/auth/ProtectedRoute'
import { ParishAdminRoute } from '../features/parish-dashboard/ParishAdminRoute'
import { ParishDashboard } from '../features/parish-dashboard/ParishDashboard'
import { ParishCommunityDetail } from '../features/parish-dashboard/ParishCommunityDetail'

function getCommunityRoute(hash: string) {
  const match = hash.match(/^#comunidade\/([^/]+)$/)
  if (!match) return null
  try {
    return decodeURIComponent(match[1])
  } catch {
    return ''
  }
}

export default function App() {
  return (
    <AuthProvider>
      <ProtectedRoute>
        <AuthenticatedApp />
      </ProtectedRoute>
    </AuthProvider>
  )
}

function AuthenticatedApp() {
  const { profile, signOut } = useAuth()
  const [hash, setHash] = useState(() => window.location.hash)

  useEffect(() => {
    const updateHash = () => setHash(window.location.hash)
    window.addEventListener('hashchange', updateHash)
    return () => window.removeEventListener('hashchange', updateHash)
  }, [])

  if (!profile) return null

  if (profile.role === 'admin_paroquial') {
    const communityId = getCommunityRoute(hash)
    return (
      <ParishAdminRoute>
        <DashboardLayout profile={profile} onSignOut={signOut} variant="parish">
          {communityId === null ? <ParishDashboard /> : <ParishCommunityDetail communityId={communityId} />}
        </DashboardLayout>
      </ParishAdminRoute>
    )
  }

  const communityId = getCommunityRoute(hash)
  if ((profile.role === 'coordenador' || profile.role === 'tesoureiro')
    && communityId !== null && communityId === profile.communityId) {
    return (
      <DashboardLayout profile={profile} onSignOut={signOut}>
        <ParishCommunityDetail communityId={communityId} />
      </DashboardLayout>
    )
  }

  return (
    <DashboardLayout profile={profile} onSignOut={signOut}>
      <CommunityDashboard communityName={profile.communityName ?? 'Administração paroquial'} />
    </DashboardLayout>
  )
}
