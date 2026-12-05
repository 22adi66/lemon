# Lemontea Emergency Response Platform

Real-time, multi-device emergency response network connecting **Citizens (`/citizen`)**, **Ambulance Fleets (`/driver`)**, and **Hospital ERs (`/hospital`)**, powered by **React + TypeScript + Vite + Supabase Realtime + Leaflet/OSRM**.

## Routes
- `/` — Command Hub & Live Network Telemetry
- `/citizen` — Citizen SOS App (1-Tap SOS, Silent SOS, Mass-Casualty report, Medical ID, live ambulance tracking & ER bed availability)
- `/driver` — Driver Fleet App (shift login, online radar, 15s countdown SOS offers, live GPS / Simulated Road Drive, on-scene vitals, handover receipts)
- `/hospital` — Hospital ER Portal (live arrival alerts, live map tracking, two-way chat with ECG/photo uploads, live bed/ICU capacity editor, Mass-Casualty Mode, history)
- `/demo` — 3-Screen Side-by-Side Live Sync Demo

## 1. One-Time Supabase Setup
1. Open your Supabase project → **SQL Editor** → **New Query**.
2. Paste the contents of [`supabase/schema.sql`](./supabase/schema.sql) and click **Run**.
   - Creates `hospitals`, `drivers`, `incidents`, `chat_messages`, `mci_events`
   - Enables **Supabase Realtime** on all 5 tables
   - Creates the `lemontea-attachments` storage bucket for ECG/photo uploads
   - Seeds 3 Hyderabad partner hospitals

## 2. Local Development
```bash
npm install
npm run dev
```

## 3. Deploy to Vercel or Netlify
- **Vercel:** Import this folder/repo, add environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, and deploy (`vercel.json` is already configured).
- **Netlify:** Import this folder/repo, add the same 2 env vars, and deploy (`netlify.toml` is already configured).
