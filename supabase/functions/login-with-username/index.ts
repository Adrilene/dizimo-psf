import { createClient } from 'npm:@supabase/supabase-js@2.121.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'Não foi possível entrar.' }, 405)

  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anonKey || !serviceRoleKey) return json({ error: 'Serviço de autenticação indisponível.' }, 503)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Usuário ou senha inválidos.' }, 401)
  }

  const credentials = asCredentials(body)
  if (!credentials) return json({ error: 'Usuário ou senha inválidos.' }, 401)

  const admin = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const auth = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const usernamePattern = credentials.username.replace(/[\\%_]/g, '\\$&')
  const { data: profile, error: profileError } = await admin.from('profiles')
    .select('id,active')
    .ilike('username', usernamePattern)
    .maybeSingle()

  if (profileError || !profile?.active) return invalidCredentials()

  const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(profile.id)
  const email = authUser.user?.email
  if (authUserError || !email) return invalidCredentials()

  const { data: signInData, error: signInError } = await auth.auth.signInWithPassword({
    email,
    password: credentials.password,
  })
  if (signInError || !signInData.session) return invalidCredentials()

  return json({
    session: {
      access_token: signInData.session.access_token,
      refresh_token: signInData.session.refresh_token,
    },
  })
})

function asCredentials(value: unknown): { username: string; password: string } | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (typeof record.username !== 'string' || typeof record.password !== 'string') return null

  const username = record.username.trim()
  if (!username || username.length > 100 || !record.password || record.password.length > 1024) return null
  return { username, password: record.password }
}

function invalidCredentials() {
  return json({ error: 'Usuário ou senha inválidos.' }, 401)
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
