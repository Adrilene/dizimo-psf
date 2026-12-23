import { DashboardLayout } from '../components/layout/DashboardLayout'
import { CommunityDashboard } from '../features/dashboard/CommunityDashboard'
import { AuthProvider, useAuth } from '../features/auth/AuthProvider'
import { ProtectedRoute } from '../features/auth/ProtectedRoute'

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
  if (!profile) return null

  return (
    <DashboardLayout profile={profile} onSignOut={signOut}>
      <CommunityDashboard communityName={profile.communityName ?? 'Administração paroquial'} />
    </DashboardLayout>
  )
}
