import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { processPendingProfileAuthQueue } from '../manage-users/workflow.ts'

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405)

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const authorization = req.headers.get('Authorization')
  if (!serviceKey || authorization !== `Bearer ${serviceKey}`) {
    return json({ error: 'Acesso interno negado' }, 401)
  }

  const url = Deno.env.get('SUPABASE_URL')
  if (!url) return json({ error: 'SUPABASE_URL ausente' }, 500)
  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15000) }) },
  })
  const result = await processPendingProfileAuthQueue(admin, 20)
  if (result.error) return json({ error: result.error, processed: result.processed }, 500)
  return json({ processed: result.processed.length, results: result.processed })
})

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}
