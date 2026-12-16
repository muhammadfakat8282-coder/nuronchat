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

Next:
1. Owner must do in the dashboard (the connector gets 403 on auth config): Authentication → Sign In / Providers →
   Phone: enable; add test numbers with fixed codes, e.g. `992900000001=123456, 992900000002=123456`
   (an SMS provider may still be required by the form: any placeholder works for test numbers).
   Authentication → URL Configuration: Site URL = https://muhammadfakat8282-coder.github.io/nuronchat/
2. Test end to end in the browser with the two test numbers (sign in, profile, direct chat, group, photo, read ticks).
3. Then: push notifications (reuse Lingobars' push-sw.js and bars-push function), custom domain, PWABuilder Android package
   (package com.nuronchat.app; put its SHA-256 fingerprints in public/.well-known/assetlinks.json).
