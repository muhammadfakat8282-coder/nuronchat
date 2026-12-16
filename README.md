# Nuronchat

A fast, simple messenger by Nuronix. Sign in with a phone number and chat one-to-one or in groups.

## Features (v0.1)

- Phone sign-in with an SMS code (Supabase Auth)
- One-to-one chats, found by phone number; groups with owner, admins and members
- Messages arrive live; sent and read ticks; "typing…"; online and last seen
- Photos (resized before upload), videos with a preview, voice messages and files up to 50 MB, private to the chat's members
- Reply, edit, delete, copy, forward, reactions; links become clickable
- Search messages across chats and inside a chat; delete a chat for yourself
- Group invite links; group admins can delete any message; block people in one-to-one chats
- Unread counts, mute, profile with photo and bio
- Interface in English, Русский, Тоҷикӣ, فارسی, العربية, Türkçe (right-to-left where needed)
- Push notifications for new messages (Edge Function `push`, no keys to set)
- Installable app (PWA), light and dark theme, phone and desktop layouts

## Run

```bash
cp .env.example .env.local   # fill in the Supabase URL and publishable key
npm install
npm run dev
```

## Server setup (Supabase)

1. Run the files in `supabase/migrations/` in order in the SQL editor (or `supabase db push`).
2. Authentication → Sign In / Providers → Phone: enable it and choose an SMS provider (Twilio, Vonage, MessageBird or Textlocal).
3. While testing, add test numbers with fixed codes there (e.g. `992900000001=123456`): no SMS is sent and nothing is charged.
4. Authentication → URL Configuration: set the Site URL to the app's address.
5. Notifications: run `0003_push.sql` and deploy `supabase/functions/push` with Verify JWT off
   (the URL in `notify_push()` names the project; change it for another project).

## Layout

- `src/screens/Auth.tsx`: welcome, phone, code, profile
- `src/screens/ChatList.tsx`: chat list and its live updates
- `src/screens/Chat.tsx`: messages, composer, attachments
- `src/screens/People.tsx`: new chat, new group, contact and group info, settings
- `src/i18n.ts`: every interface string in six languages
- `src/sb.ts`: Supabase client, session, presence, media links

## Android app (PWABuilder)

1. Open pwabuilder.com, enter the app's address and choose Android → Google Play.
2. Package ID: `com.nuronchat.app`. Download the package and keep its signing key safe.
3. Put the SHA-256 fingerprints from the package (and from Play Console → App signing) in
   `public/.well-known/assetlinks.json`, then push: the app then opens without the browser bar.
