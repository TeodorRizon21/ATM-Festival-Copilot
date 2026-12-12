# Team setup and who owns what

## 1. Setup after `git clone` (everyone, about 5 minutes)

```powershell
git clone https://github.com/TeodorRizon21/ATM-Festival-Copilot.git
cd ATM-Festival-Copilot/app
npm install
copy .env.example .env     # then paste the 2 values the captain sends privately (NOT in git)
npx expo start             # scan the QR code with Expo Go
```

- If the phone can't connect: `npx expo start --tunnel` (or use a phone hotspot).
- On first launch the app asks **"Who are you?"**. Pick a different squad member on each phone.
- If the app shows "Could not find the table": the database hasn't been created yet (`npx supabase db push`, done once by the captain).

Supabase CLI (only for person 2, or whoever touches the backend):
```powershell
npx supabase login
npx supabase link --project-ref hllehmnrqprhoruwbagp
```

## 2. Git rules for 24 hours

1. **Only touch your own files** (table below). Shared files: ask in chat first.
2. Before every push: `git pull --rebase`, then `git push`. Make small commits, often (about every 30–60 minutes).
3. Never commit `.env`, keys or personal clips.
4. Any part generated or assisted by AI goes into `AI_USAGE.md` (one line per part).

## 3. Who owns what

| Person | Area | Files you own |
|---|---|---|
| **1. App + UI** (captain's laptop) | Plan, Live, Order, Rewards screens, design | `app/src/app/index.tsx`, `live.tsx`, `order.tsx`, `rewards.tsx`, `app/src/components/ui.tsx`, `FestivalMap.tsx`, `app/src/lib/theme.ts` |
| **2. Supabase + AI** | DB, Edge Functions, Claude prompts, algorithm, AI chat | `supabase/**`, `app/src/lib/ai.ts`, `planner.ts`, `crowd.ts`, new `app/src/components/AssistantSheet.tsx` |
| **3. Dashboard + aftermovie + business** | Organizer screen, simulator, Relive and aftermovie, pitch | `app/src/app/organizer.tsx`, `relive.tsx`, `app/src/lib/sim.ts`, `aftermovie/**`, slides |

Shared (announce before changing): `app/src/store/festival.ts`, `app/src/lib/types.ts`, `app/src/app/_layout.tsx`, `supabase/migrations/*` (add a **new** migration file, never edit an old one once it has been pushed).

## 4. What each person does first

### Person 2: Supabase + AI
1. Check that `ANTHROPIC_API_KEY` in Supabase is the **real Anthropic key** (`sk-ant-...`), then test:
   `curl -X POST https://hllehmnrqprhoruwbagp.supabase.co/functions/v1/plan-explain -H "apikey: <publishable key>" -H "Content-Type: application/json" -d "{\"digest\":{}}"` → the reply must contain `"ai": true`.
2. Build **AssistantSheet**: the chat ("where do we eat between 22 and 23?") that calls `askAssistant()` from `lib/ai.ts` and shows the suggested action as a button (order, go to, add or remove a set). Person 1 mounts it in the UI.
3. Tune the prompts in `supabase/functions/*`. Redeploy with `npx supabase functions deploy plan-explain assistant --use-api`.
4. Tune `crowd.ts` (rates, spikes) together with person 3 so the demo numbers look plausible.

### Person 3: dashboard + aftermovie + business
1. Test the **Org** tab on a phone: Play, +15', the scenarios. Watch the map and the plan change on the other phones.
2. **Relive** (`relive.tsx`): upload clips (expo-image-picker) to the `clips` bucket plus a row in the `clips` table, then show the aftermovie (expo-video) with the **"Generated with AI"** label.
3. `aftermovie/` pipeline (Python + ffmpeg + librosa; it runs on the captain's laptop, where they're installed): download the clips → extract frames → Claude scores the clips and writes captions → beat-synced cut, 9:16 → upload to the `aftermovies` bucket plus a table row.
4. In parallel: business model, numbers, pitch, slides. **You present.**

### Person 1: UI (captain)
Plan and Live polish, then Order (menu, cart, pickup time in a gap of the plan, order status), Rewards (points, sponsor rewards), mounting AssistantSheet.

## 5. Milestones (from the guide)

| By | Must work |
|---|---|
| 15:00 | Group plan + map |
| 19:00 | Live map + simulator + Claude explains the plan; **60-second pitch ready** (the evaluation team can come by any time) |
| 23:00 | Order, rewards, clip upload |
| 03:00 | Aftermovie, chat. **No new features after this** |
| 09:30 | **Submission** |
