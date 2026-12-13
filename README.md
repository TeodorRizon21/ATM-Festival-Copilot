# Festival Buddy

**The festival's AI copilot.** It plans your night with your squad, shows where it's crowded, takes your order before you reach the bar, and makes your aftermovie. For the organizer: the live festival on one screen.

Built at HACKSTAGE 2026 (Live & Festivals challenge). It is designed as a white-label module inside a festival's official app.

## Presentation

Here is the presentation: **[open it in your browser](https://rawcdn.githack.com/TeodorRizon21/ATM-Festival-Copilot/0323e5a1ceceac85edb1c1b747d04273fb7ed821/pitch/Festival-Buddy-pitch.html)** (file: [`pitch/Festival-Buddy-pitch.html`](pitch/Festival-Buddy-pitch.html)). PDF version: [`pitch/Festival-Buddy-pitch.pdf`](pitch/Festival-Buddy-pitch.pdf).

## Repo layout

| Path | What |
|---|---|
| `app/` | Expo (SDK 58) + Expo Router + TypeScript mobile app. It runs in Expo Go |
| `app/src/lib/planner.ts` | Deterministic group plan algorithm (runs on the phone, works offline) |
| `app/src/lib/crowd.ts` | Queue simulation and 15-minute queue prediction |
| `supabase/migrations/` | Postgres schema plus **fictional** demo data |
| `supabase/functions/` | Edge Functions that call Claude (the API key lives only in Supabase secrets) |
| `AI_USAGE.md` | AI tools used, and which parts were generated or assisted by AI |

## Run it

```bash
cd app
cp .env.example .env      # fill in the Supabase URL and publishable key
npm install
npx expo start            # scan the QR code with Expo Go (add --tunnel if the Wi-Fi isolates devices)
```

Backend (once):
```bash
npx supabase link --project-ref <ref>
npx supabase db push                                   # tables + demo data
npx supabase secrets set ANTHROPIC_API_KEY=...         # or: Dashboard > Edge Functions > Secrets
npx supabase functions deploy plan-explain assistant --use-api
```

## What's real and what's simulated in the demo

Real: the group plan, live map with realtime updates, ordering flow, points, and the AI briefings and assistant.
Simulated: crowd sensors and cashless data (driven from the organizer screen), and payments.
