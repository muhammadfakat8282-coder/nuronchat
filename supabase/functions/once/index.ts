// Nuronchat view-once photos: a Supabase Edge Function (verify_jwt on).
//   POST { id } -> { url }: a 60-second link to the photo, given once to each member who is not the sender.
// The 'once' bucket has no read policy, so this is the only way to see the file; once_views records who opened it.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
    const { data: u } = await db.auth.getUser(token)
    const uid = u?.user?.id
    if (!uid) return json({ error: 'auth' }, 401)
    const { id } = await req.json().catch(() => ({}))
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'bad id' }, 400)

    const { data: m } = await db.from('messages').select('chat_id, sender_id, media_path, view_once, deleted, expires_at').eq('id', id).maybeSingle()
    if (!m || !m.view_once || m.deleted || !m.media_path || (m.expires_at && new Date(m.expires_at) < new Date())) return json({ error: 'gone' }, 410)
    if (m.sender_id === uid) return json({ error: 'sender' }, 403)
    const { data: mem } = await db.from('chat_members').select('user_id').eq('chat_id', m.chat_id).eq('user_id', uid).maybeSingle()
    if (!mem) return json({ error: 'forbidden' }, 403)

    // The insert is the lock: a second open hits the primary key and gets nothing.
    const { error: ie } = await db.from('once_views').insert({ message_id: id, user_id: uid })
    if (ie) return json({ error: 'opened' }, 410)
    const { data: s, error: se } = await db.storage.from('once').createSignedUrl(m.media_path, 60)
    if (se || !s) return json({ error: 'file' }, 410)
    return json({ url: s.signedUrl })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
