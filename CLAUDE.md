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

Next:
1. Run `supabase/migrations/0001_init.sql` on the project (Management API: POST /v1/projects/{ref}/database/query).
2. Auth config: enable phone sign-in; while testing use test numbers with fixed codes (sms_test_otp), no SMS provider cost.
   Site URL = the live address.
3. Commit `.env.production` with VITE_SUPABASE_URL=https://yjfopmkoohlrkcendihz.supabase.co and the publishable key, push.
4. Test end to end with two test numbers (sign in, profile, direct chat, group, photo, read ticks).
5. Then: push notifications (reuse Lingobars' push-sw.js and bars-push function), custom domain, PWABuilder Android package
   (package com.nuronchat.app; put its SHA-256 fingerprints in public/.well-known/assetlinks.json).
