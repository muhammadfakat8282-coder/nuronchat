-- Cloudflare TURN key for calls, read only by the `turn` Edge Function (service role). Values are set outside migrations.
alter table public.app_keys add column if not exists turn_id text, add column if not exists turn_token text;
