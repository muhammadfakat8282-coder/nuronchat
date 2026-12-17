// Nuronchat turn: the ICE servers a call uses to connect two phones (Verify JWT on: signed-in users only).
// Always STUN. With a Cloudflare Realtime TURN key (secrets CF_TURN_KEY_ID + CF_TURN_API_TOKEN, or
// app_keys.turn_id + turn_token), short-lived TURN credentials are added, so calls work on strict networks too.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }]

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const out = (iceServers: unknown) => new Response(JSON.stringify({ iceServers }), { headers: { ...cors, 'Content-Type': 'application/json' } })
  try {
    let id = Deno.env.get('CF_TURN_KEY_ID'), token = Deno.env.get('CF_TURN_API_TOKEN')
    if (!id || !token) {
      const { createClient } = await import('npm:@supabase/supabase-js@2')
      const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
      const { data } = await db.from('app_keys').select('turn_id, turn_token').eq('id', 1).single()
      id = data?.turn_id; token = data?.turn_token
    }
    if (!id || !token) return out(STUN)
    const base = `https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials`
    const init = { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 4 * 3600 }) }
    let r = await fetch(`${base}/generate-ice-servers`, init)
    if (r.ok) {
      const j = await r.json()
      return out([...STUN, ...(Array.isArray(j.iceServers) ? j.iceServers : [j.iceServers])])
    }
    r = await fetch(`${base}/generate`, init)
    if (!r.ok) throw new Error(`cloudflare ${r.status}`)
    const j = await r.json()
    return out([...STUN, j.iceServers])
  } catch (e) {
    console.error(e)
    return out(STUN)
  }
})
