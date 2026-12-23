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
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: {
      profile_role: ProfileRole
    }
    CompositeTypes: Record<string, never>
  }
}
