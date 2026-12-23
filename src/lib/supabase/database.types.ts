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
      community_initial_balances: {
        Row: {
          id: string
          community_id: string
          principal_balance: number
          donation_balance: number
          reference_date: string
          notes: string | null
          registered_by: string
          registered_at: string
        }
        Insert: {
          id?: string
          community_id: string
          principal_balance: number
          donation_balance: number
          reference_date: string
          notes?: string | null
          registered_by: string
          registered_at?: string
        }
        Update: Partial<Database['public']['Tables']['community_initial_balances']['Insert']>
        Relationships: []
      }
      community_initial_balance_corrections: {
        Row: {
          id: string
          community_id: string
          initial_balance_id: string
          previous_principal_balance: number
          new_principal_balance: number
          previous_donation_balance: number
          new_donation_balance: number
          reason: string
          status: 'applied' | 'pending_after_closing'
          actor_id: string
          created_at: string
        }
        Insert: {
          id?: string
          community_id: string
          initial_balance_id: string
          previous_principal_balance: number
          new_principal_balance: number
          previous_donation_balance: number
          new_donation_balance: number
          reason: string
          status: 'applied' | 'pending_after_closing'
          actor_id: string
          created_at?: string
        }
        Update: Partial<Database['public']['Tables']['community_initial_balance_corrections']['Insert']>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      community_has_financial_opening: {
        Args: { p_community_id: string }
        Returns: boolean
      }
      register_community_initial_balance: {
        Args: {
          p_community_id: string
          p_principal_balance: string
          p_donation_balance: string
          p_reference_date: string
          p_notes?: string | null
        }
        Returns: string
      }
      correct_community_initial_balance: {
        Args: {
          p_community_id: string
          p_principal_balance: string
          p_donation_balance: string
          p_reason: string
        }
        Returns: { correction_id: string; status: string }
      }
    }
    Enums: {
      profile_role: ProfileRole
      contribution_payment_method: 'cash' | 'pix'
      contribution_status: 'valid' | 'cancelled'
    }
    CompositeTypes: Record<string, never>
  }
}
