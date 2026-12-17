// Nuronchat turn: the ICE servers a call uses to connect two phones (Verify JWT on: signed-in users only).
// Always STUN. With the secrets CF_TURN_KEY_ID and CF_TURN_API_TOKEN (a free Cloudflare Realtime TURN key),
// short-lived TURN credentials are added too, so calls also work behind strict mobile and office networks.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }]

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const out = (iceServers: unknown) => new Response(JSON.stringify({ iceServers }), { headers: { ...cors, 'Content-Type': 'application/json' } })
  const id = Deno.env.get('CF_TURN_KEY_ID'), token = Deno.env.get('CF_TURN_API_TOKEN')
  if (!id || !token) return out(STUN)
  try {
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
