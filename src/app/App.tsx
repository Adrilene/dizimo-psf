import { DashboardLayout } from '../components/layout/DashboardLayout'
import { WelcomePanel } from '../features/home/WelcomePanel'

export default function App() {
  return (
    <DashboardLayout>
      <WelcomePanel />
    </DashboardLayout>
  )
}
