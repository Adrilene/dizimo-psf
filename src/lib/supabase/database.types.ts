export type ProfileRole = 'admin_paroquial' | 'coordenador' | 'tesoureiro' | 'consulta'

export interface Database {
  public: {
    Tables: {
      communities: {
        Row: {
          id: string
          name: string
          patron_saint: string | null
          address: string | null
          phone: string | null
          active: boolean
          created_at: string
        }
        Insert: {
          id?: string
          name: string
          patron_saint?: string | null
          address?: string | null
          phone?: string | null
          active?: boolean
          created_at?: string
        }
        Update: Partial<Database['public']['Tables']['communities']['Insert']>
        Relationships: []
      }
      profiles: {
        Row: {
          id: string
          full_name: string
          username: string
          role: ProfileRole
          community_id: string | null
          active: boolean
          created_at: string
          management_version: number
        }
        Insert: {
          id: string
          full_name: string
          username: string
          role: ProfileRole
          community_id?: string | null
          active?: boolean
          created_at?: string
          management_version?: number
        }
        Update: Partial<Database['public']['Tables']['profiles']['Insert']>
        Relationships: [
          {
            foreignKeyName: 'profiles_community_id_fkey'
            columns: ['community_id']
            isOneToOne: false
            referencedRelation: 'communities'
            referencedColumns: ['id']
          },
        ]
      }
      tithe_contributions: {
        Row: {
          id: string
          community_id: string
          dizimista_id: string
          contribution_date: string
          amount: number
          payment_method: Database['public']['Enums']['contribution_payment_method']
          status: Database['public']['Enums']['contribution_status']
          created_by: string
          created_at: string
          cancelled_at: string | null
          cancelled_by: string | null
          cancellation_reason: string | null
        }
        Insert: {
          id?: string
          community_id: string
          dizimista_id: string
          contribution_date?: string
          amount: number
          payment_method: Database['public']['Enums']['contribution_payment_method']
          status?: Database['public']['Enums']['contribution_status']
          created_by: string
          created_at?: string
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancellation_reason?: string | null
        }
        Update: Partial<Database['public']['Tables']['tithe_contributions']['Insert']>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: {
      profile_role: ProfileRole
      contribution_payment_method: 'cash' | 'pix'
      contribution_status: 'valid' | 'cancelled'
    }
    CompositeTypes: Record<string, never>
  }
}
