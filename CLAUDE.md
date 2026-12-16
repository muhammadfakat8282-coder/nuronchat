# Working with the owner

- Your name here is Ali (علی). The owner calls you Ali.
- Reply in short, simple Persian.
- Do the whole job without asking about each step.
- Never ask for API keys, passwords or tokens in chat: they go in Supabase secrets or a secure form.

# Project

Nuronchat: a messenger (Vite + React + TypeScript, Supabase for auth, database, realtime and storage).
Hosted on GitHub Pages (`.github/workflows/pages.yml`). Database schema in `supabase/migrations/`.

# Status and next steps (left for the next session)

Done: app code (v0.1), pushed to GitHub; GitHub Pages on (Source: GitHub Actions), live at
https://muhammadfakat8282-coder.github.io/nuronchat/ (BASE=/nuronchat/ in the workflow until a custom domain).
Supabase project created by the owner: name Nuronchat, ref `yjfopmkoohlrkcendihz`, eu-central-1, org Nuronix.

Done (session 2): migrations 0001 and 0002 applied to the project (tables, RLS, realtime, storage buckets;
0002 locks function access). DB logic tested with fake users in a rolled-back transaction: direct chat, message,
edit, chat list, group all work. `.env.production` committed with the publishable key.

Done (session 2, later): owner enabled phone auth with test numbers 992900000001 / 992900000002 (code 123456)
and set the Site URL. Browser test on the live site passed: sign-in, profile, direct chat both ways, read ticks,
online status, photo arriving live, group creation. Test users "Ali" and "Reza" and their chats are left in the DB.
Supabase host is allowed in the Default cloud environment.

Done (session 2, push): Web Push. Migration 0003 (push_subs, app_keys with VAPID pair + trigger secret, trigger
messages_push -> pg_net -> Edge Function `push`, verify_jwt off, guarded by x-hook). Source in supabase/functions/push.
Client: src/push.ts, public/push-sw.js (workbox importScripts), Settings toggle, chat-list banner, tap opens chat (?chat=).
Tested: trigger -> function -> encrypted send (fake endpoint), encryption decrypts with http_ece. Not yet tested on a
real phone (headless Chromium has no push). iPhone needs Add to Home Screen first.
Note: new projects grant nothing to service_role either; 0003 grants what the function reads.

Done (session 2, features): chat history quotes of unloaded messages + jump back to them; voice messages
(migration 0004: kind 'voice' + duration; MediaRecorder webm/opus or mp4 on Safari; player in Chat.tsx; push text).
Also done: reactions (table reactions, one per person, un-react = emoji null so realtime UPDATE carries it),
forwarding (messages.fwd label, storage copy into the target chat folder), blocking (table blocks, blocked_in() in the
messages insert policy; one-to-one chats only). Migrations 0005, 0006.

Next (order agreed with the owner; Android/PWABuilder comes last):
1. Delete for everyone (exists for own messages) + delete/clear a whole chat.
2. Search inside messages.
3. Video messages with preview.
4. Group invite links.
5. View a profile and its photo full size.
Owner still to test push on a real device. Real SMS provider before public launch.
