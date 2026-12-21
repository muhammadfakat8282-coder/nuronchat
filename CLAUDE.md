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

Also done: delete chat for yourself (chat_members.cleared_at; my_chats hides it until a new message) and group admins
deleting any message (0007); search (search_messages RPC + pg_trgm, chat list + in-chat with arrows, 0008); video
(kind video, thumb + duration, 50 MB bucket limit, 0009); group invite links (chats.invite, group_invite / invite_info /
join_invite, ?join=TOKEN kept through sign-in, 0010); profile sheet + full-size photos (People.tsx ProfileSheet).
Pins and roles (0011): chats.pinned + pin_message() (direct: both, groups: admins) with a 'pinned' system line;
set_role() lets the owner make or remove admins; guard_member_update only checks the authenticated role, so
security-definer functions may change roles.
Calls (0012): one-to-one voice/video over WebRTC. Table calls (ringing/accepted/declined/busy/missed/ended/failed),
INSERT rings the callee (realtime + push action 'call', ttl 60), signalling on private broadcast channel call:<id>
(ready -> offer -> answer, ice, bye, cam). Client src/call.ts + screens/Call.tsx; caller writes a kind 'call' message.
Edge Function `turn` (verify_jwt on) returns STUN + Cloudflare TURN credentials. The Cloudflare key is stored in
app_keys.turn_id / turn_token (0013; the secrets form was paused), env secrets CF_TURN_KEY_ID / CF_TURN_API_TOKEN win
if set. Key works (credentials generated); owner's Cloudflare account has a card, 1000 GB/month free. Tested with two headless browsers (fake camera): video both
ways, decline, cancel -> missed. Not yet tested on real phones.
Message menu (screens/MsgMenu.tsx): long press lifts the bubble (DOM clone) over a blurred chat, quick reactions +
full emoji sheet (src/emoji.ts; 0014 allows any emoji), actions below. Forward picks several chats with search.
Email sign-in (owner chose email for now, no SMS yet): Login starts with email OTP (signInWithOtp email, 8-digit code,
verifyOtp type 'email'); phone link kept for the test numbers, hidden unless the app was opened once with ?phone (localStorage nuronchat:phone). Usernames (0015): profiles.username unique ^[a-z][a-z0-9_]{3,31}$,
required at Setup; find_user takes @username or phone digits; personal link ?u=username opens a chat (Settings > Your link).
Email goes through custom SMTP = Resend (smtp.resend.com, domain nuronix.tech verified in the connected Resend account, sender login@nuronix.tech);
owner sets SMTP + email templates (supabase/templates/code.html, needs {{ .Token }}) in the dashboard (auth API is 403).
Test users now have usernames ali_test / reza_test.
Bottom tab bar (App.tsx): Chats / Calls (screens/Calls.tsx, call history from table calls) / Contacts (NewChat) /
Settings; hidden on phones while a chat is open. Empty pane on wide screens shows the floating logo on a dotted wall.
Speed: media signed links are 7-day, batched (createSignedUrls) and kept in localStorage (nuronchat:urls) so the
browser reuses cached files; the service worker caches photos/thumbs/avatars (cache 'media', key = path without token).
Photo send preview (Chat.tsx pend): HD switch, remembered in localStorage nuronchat:hd; standard = 1600 px q.85, HD = 4096 px q.92.
Video thumbs: videoInfo waits for loadeddata (iPhone); a video without thumb shows its own first frame (#t=0.1).
Theme switch (src/theme.ts, localStorage nuronchat:theme, data-theme on <html>). Delete account (0016):
delete_my_account() RPC; messages stay with sender null ("Deleted account"), owned groups pass to an admin/oldest member;
guard_message_update allows sender -> null only when the profile is gone. Client removes avatars first.
Stickers: a text message of 1-3 emoji renders big with no bubble (isSticker in Chat.tsx); smile button opens a tray of 32
emoji that send at once. No migration. GIFs would need a Tenor/Giphy key (not done).
Group calls (0017): table gcalls (chat, started_by, video, ended_at), INSERT rings members (realtime + push action 'gcall').
Mesh WebRTC up to 6 people (src/gcall.ts, screens/GroupCall.tsx): presence on private channel gcall:<id>, the smaller id
offers; last one out sets ended_at; an open call with nobody in it is closed as stale. Chat shows a green Join bar.
Tested with 3 headless browsers (all see 3 videos). One-to-one calls treat a group call as busy.
Check-up (session 3): Chat fetches missed messages when the app comes back (visibility/online); retry re-uploads files;
one caption for several photos; a group call still ringing rings when the app is opened; 0018 = advisor speed fixes
((select auth.uid()) in policies, foreign key indexes). The security definer warnings are on purpose (RPCs).
Mute (0019): chat_members.muted_until (null = always); muted counts while muted and (until null or ahead).
MuteSheet (ui.tsx): 8 hours / 1 week / always; from a long press (or right click) on a chat in the list, or the chat's
info page (shows 'Muted until ...'). push function v7 and group-call ringing skip muted members; one-to-one calls still ring.
Small features (0020): disappearing messages (chats.ttl 1/7/90 days, set_ttl RPC, 'ttl:<s>' system line; trigger sets
messages.expires_at, nobody can change it; RLS hides expired; pg_cron job 'nuronchat-sweep' every 5 min calls push
action 'sweep' (v8) which deletes expired rows and their files). Location (kind 'location', body 'lat,lng', OSM tiles,
tap opens Google Maps; attach menu under the clip button). Voice speed 1x/1.5x/2x (localStorage nuronchat:rate).
Group 'Message info' (long press on my message) lists who has read it (from last_read_at).
WhatsApp gaps 1-4 (0021): privacy in Settings (profiles.show_seen: last seen frozen + no presence, and you see nobody's;
read_receipts: off = chat_members.last_read_at not moved in one-to-one chats, private table read_marks drives unread;
group_add all/contacts/nobody enforced by can_add() in create_group/add_members, add_members returns how many were skipped).
Chat list long press: pin (chat_members.pinned_at), archive
(archived, own list behind an 'Archived' row), mark unread (marked_unread dot); my_chats returns them. @mentions in groups
(suggestions while typing, highlighted, push v9 lets a mention through a mute). Link previews: Edge Function `preview`
(verify_jwt on, blocks private addresses) -> messages.link jsonb, card while typing and in the bubble. Gallery on the info
page: media / links / files tabs.
Status, polls, view once, photo privacy (0022, 0023): Status tab (screens/Status.tsx, useStatuses in App for the tab dot):
table statuses (text on a color / photo / video <= 60 s + caption, 24 h, seen by people I share a chat with, not blocked),
status_views (owner sees who viewed), private bucket 'status'. Embeds need profiles!statuses_user_id_fkey (two paths).
Polls: kind 'poll', messages.poll {options 2-12, multi}, table poll_votes (realtime, replica identity full), attach menu.
View once: '1' switch in the photo preview (one photo), messages.view_once, private bucket 'once' with no read policy;
Edge Function `once` (verify_jwt on) records once_views and returns a 60 s link, once per member; the SW does not cache /once/.
Profile photo: profiles.photo_vis all/contacts/nobody; 'nobody' keeps avatar_url empty and the address in my_avatar (own only),
loadMe fills it back for my own screens; find_user hides photos from strangers unless 'all'.
push v10: poll text; sweep also deletes expired statuses (+files) and view-once files older than 14 days.
Check-up 2 (0024): trigger functions not callable over the API, indexes for new foreign keys; forwarding keeps poll/link
and skips call messages; file size LTR; Persian "شما ... کردید" in system lines (sysLine); narrow-phone chat header.
Motion: one curve (--ease), spring (--spring), slide (--slide) in index.css; useFlip (ui.tsx) glides chat-list rows when
they move (pin lifts the row); pin/archive/unread apply at once (ChatList override until the server agrees); new messages
grow in (.msg.new, kept in a ref so it is not cut); phones slide the pane in (back = other way); dialogs rise; keyframe
name "pop" was defined twice (stickers now "stk"). prefers-reduced-motion turns it all off.
Swipe rows (SwipeRow in ui.tsx, iOS/WhatsApp style): pull toward the end side for More / Delete (for me) / Archive,
the other way for Read-Unread / Pin; a long pull runs the outermost action; one row open at a time, scroll closes it.
Filter chips All / Unread / Groups above the chat list.
Floating glass tab bar: .tabbar is an absolute pill over the side column (backdrop blur), a .tb-ind lens slides to
the active tab via --i (TABS index in App.tsx, mirrored in RTL); lists/panels get bottom padding, FAB sits above it.
WhatsApp looks (0025): voice waveform = messages.wave (up to 48 letters a..z, loudness sampled every 100 ms while
recording with an AnalyserNode; live bars on a canvas in the composer; old notes get a made-up wave from the id; fixed by
guard_message_update, kept when forwarding). Favorites = chat_members.favorite (my_chats returns it), chip 'Favorites',
toggled from the chat sheet (long press / swipe More). Chat wallpaper (src/wall.ts, this device only, localStorage
nuronchat:wall / wallimg / walldim): <html data-wall> sets --chat-bg on .chatv; doodle pattern is an SVG mask, photo is
shrunk to 1280 px JPEG, optional dim in dark theme; Settings swatches use the same CSS.
Scheduled messages (0026): table scheduled (own rows only; 100 per person via trigger, a policy counting its own table
recursed), pg_cron job 'nuronchat-scheduled' every minute runs send_scheduled() (security definer, not callable over the
API) which turns due rows into normal text messages (still a member, not blocked). Client: long press / right click on
send, or attach menu 'Schedule'; bar above the composer lists them (send now / delete).
Voice quality: mono, echo/noise/gain on, 64 kbps Opus (webm) or 96 kbps AAC (mp4, iPhone); 32 kbps AAC sounded bad.
Live rec wave (RecWave): reads the analyser every frame, bars glide by sub-pixel shift, colour/size cached (no per-frame getComputedStyle).
First play silent on iPhone: audioSession.type = 'play-and-record' while recording, 'auto' after (only set when it
differs). Do NOT switch it on play (a switch interrupts the sound just starting: likely the 'first tap silent' cause),
and do not load() after a failed play() (drops the tap's permission); wait for 'canplay' and play again instead.
Still silent first play (owner, Dec 20): all real notes were WebM (new iOS records WebM), streamed by range requests.
Now: voice files are fetched whole when near the screen (IntersectionObserver, voiceBlob cache) and played from a blob URL;
recording prefers AAC MP4 (audio/mp4;codecs=mp4a.40.2), then WebM Opus (Chromium's plain audio/mp4 is Opus inside).
Voice scrub: drag on the waveform (pointer capture, stops the bubble long press) moves the spot, dot .vdot shows it;
a spot picked before load is applied on loadedmetadata / play. Bubble 260 px so the bars fit next to the 1x button.
Voice stops when the app is hidden (visibilitychange / pagehide) and when its bubble unmounts.
Username field (Setup in Auth.tsx): Gboard typed words again (aaa -> 10 a) because the value was rewritten mid-composition;
now cleaned only after compositionend / blur, inputMode email (Latin keyboard, no predictions).
Voice hold-to-record: hold the mic = record, let go = send, slide up = lock (old tap UI), slide to the start side = cancel;
a quick tap also starts a locked recording; pointer moves are followed on window and drawn through CSS vars (no re-render).
App lock (src/lock.ts, screens/Lock.tsx): 4-digit passcode kept on this device (PBKDF2 hash in localStorage nuronchat:lock),
optional Face ID / fingerprint through a WebAuthn platform passkey (only used as a local "is it you?"), lock after
immediately / 1 min (default) / 15 min / 1 h away; 5 wrong tries = 30 s wait; forgot = sign out (clears the lock).
Calls still ring over the lock screen (z-index 55 < call screens).
With Face ID on, the lock starts on a Face ID screen: a tap anywhere calls WebAuthn inside the tap, so Safari goes
straight to Face ID (called without a tap, iOS first shows a 'Sign in with passkey' sheet). Cancel/fail -> passcode pad.
Status viewer gestures: swipe up = viewers sheet (own), swipe down = close, swipe sideways / tap sides = prev/next,
tapping past the last status stays (only the clock, swipe down or × close). Contacts tab no longer autofocuses the
search box (only 'New chat' on a desktop does), so the phone keyboard does not jump up.
Channels (0027): chats.channel + chats.about; create_channel(t, d) RPC (owner, invite link made at once); the messages
insert policy lets only owner/admins post in a channel; join_invite writes no 'joined' line for channels; my_chats also
returns favorite, channel, my_role. Guard trigger chats_guard: authenticated may not change is_group / channel /
created_by / created_at. UI: FAB 'New channel' (NewChannel in People.tsx), megaphone icon in the list, readers get a
Mute/Unmute bar instead of the composer, no sender names/avatars/calls in channels, subscribers count, everyone sees the
link (only admins reset/turn it off), members list only for admins.
Drafts (src/drafts.ts): unsent text per chat in localStorage nuronchat:drafts, restored on open, not saved while
editing a message (the draft comes back after the edit); chat list shows red 'Draft:' (not for the open chat); cleared on logout.
Round video messages (0029): messages.round (only with kind 'video', fixed by guard_message_update, kept when forwarding).
Recorder screens/Round.tsx (attach menu 'Video message'): front camera in a circle, tap red = record up to 60 s, send / trash;
MP4 H.264+AAC first, else WebM VP8+Opus; square thumb from the preview. Bubble RoundVid in Chat.tsx: circle, tap = play with
sound, white progress ring. src/audio.ts holds the shared rules (one voice/round plays at a time, stop when hidden, audioMode).
Photo editor (screens/PhotoEdit.tsx): pencil in the send preview (one photo) or tap a photo (several). Crop (corner/edge
drag, move, rotate 90, reset), draw (8 colours, 3 sizes), text (colour, size slider, background, drag to move, tap to edit,
empty = delete), undo. Kept in the pixels of the rotated photo (max 3200 px); saved as JPEG q.93 and replaces the file.
Minimised calls: the pill used to unmount the remote <video> (sound and picture stopped). Now a 1:1 video call keeps a
small window (.callmini, tap = back to full), audio calls and group calls keep hidden elements (.call-keep) playing.
Tip: with session_replication_role = replica, ON DELETE CASCADE does not run (it is a trigger): delete parents normally.
Buttons: no text selection / iOS callout, touch-action manipulation (End call showed 'Copy' instead of pressing); .callv too.
Custom domain: chat.nuronix.tech (CNAME at Porkbun -> muhammadfakat8282-coder.github.io), workflow BASE=/.
Owner wants to approve each Supabase / GitHub action: do not add permission allow rules.
Dec 21: owner said finished, tested work may be pushed to GitHub straight away (no need to ask each time);
Supabase changes (migrations etc.) still need the owner's OK first.
Testing tip: phone OTP is limited to one code per number per minute, so reuse signed-in browser contexts.

Delete contact: Contacts list rows slide (SwipeRow) or long press -> Delete; hidden on this device only (src/contacts.ts,
localStorage nuronchat:hidden), the chat stays; opening the person again brings them back; cleared on logout.
Confirm dialogs: the red button text was red on red (.danger !important); .btn.danger:not(.ghost) is white now.
Chat info: the chat stays mounted (.keepchat.off, visibility hidden) under its info page (.pane-over), so back is
instant with the same scroll spot and no refetch (it used to remount and reload the messages).
Info page photo: until chat_members loads, use chat.peer_avatar / peer_id / my_role from the chat list (it flashed a letter first).
Contact email (owner's choice, Dec 21): nuronix@my.com = CONTACT in ui.tsx, shown on the landing page and in Settings
('Contact us', mailto). The site had no other personal details of the owner.
Chat opens at once: src/msgcache.ts keeps the last 40 messages of 30 recent chats in localStorage nuronchat:msgs, shown
while the server page loads (then replaced; pending kept). cleared_at and the first page are fetched in parallel
(refetch from after the cut if the page held cleared messages). Dropped on delete chat, cleared on logout/delete account.
Video call swap (WhatsApp): tap my small window = my camera big, the other side small (.local.big / .remote.small,
same <video> elements so nothing restarts); tap the small one again = back. Only while both pictures are on.
Played mic (0030): messages.played_at, set only by mark_played(m) (security definer, a member who is not the sender,
voice or round video, not in 1:1 when my read receipts are off); guard_message_update allows played_at only with the
nuronchat.played setting. UI: Mic in Chat.tsx (mine grey -> blue when played, theirs green until I play it).
Voice download ring: voiceBlob reads the body stream and reports progress (voiceProg listeners); while loading the play
button is a ring (.vload; fills by content-length, spins as .busy when unknown; class .spin is taken by the page spinner);
on failure an arrow button retries.
Blank page on return (owner, iPhone, Dec 21: empty white page with an empty address bar after switching apps): likely iOS
dropping the web app's page for memory. Now voice blobs are an LRU of 25 (older revoked after 60 s; a bubble whose blob
went re-fetches on audio error, max 2), and my sent files' blob links are revoked when the chat closes. Not confirmed yet.
Contact names (0031): table contact_names (owner_id, contact_id, name; own rows only). src/nicks.ts loads them (App) and
keeps a copy in localStorage nuronchat:nicks; nick(id) is used by chatName, Chat who(), Person rows, Calls, Status,
incoming call, group call tiles, group member list. SavedName (People.tsx) = pencil next to the name on a 1:1 info page
and in a member's profile sheet; '~ own name' under it; 'Use their name' removes it. Push notifications still show the
sender's own name (server side). Cleared on logout.

Android (Dec 21): owner built it with PWABuilder (same as Lingobars/Khat), package com.nuronchat.app; upload key SHA-256
in public/.well-known/assetlinks.json. When it goes on Google Play, add the Play app-signing SHA-256 there too.
The signing key stays with the owner (never in chat or the repo).
Next: owner to choose. Ideas: Android package (PWABuilder), real SMS provider, GIFs (needs a key).
Owner still to test push, voice and calls on a real iPhone/iPad.
