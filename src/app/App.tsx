import { DashboardLayout } from '../components/layout/DashboardLayout'
import { CommunityDashboard } from '../features/dashboard/CommunityDashboard'

export default function App() {
  return (
    <DashboardLayout>
      <CommunityDashboard />
    </DashboardLayout>
  )
}
