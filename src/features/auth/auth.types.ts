import type { Session } from '@supabase/supabase-js'
import type { ProfileRole } from '../../lib/supabase/database.types'

export interface AuthProfile {
  id: string
  fullName: string
  username: string
  role: ProfileRole
  communityId: string | null
  communityName: string | null
  active: boolean
}

export type AuthStatus = 'loading' | 'unauthenticated' | 'authenticated' | 'configuration-error'

export interface AuthState {
  status: AuthStatus
  session: Session | null
  profile: AuthProfile | null
  errorMessage: string | null
}
