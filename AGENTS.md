# Festival Buddy: instructions for AI coding agents

Read this before changing anything. It's how this codebase has been built so far, and the hackathon rules we have to respect.
For team setup and who owns which files, also read `TEAM.md`.

## What this is

HACKSTAGE hackathon, Live & Festivals challenge. Sat 12 Dec 2026 10:00 → Sun 13 Dec 10:00, **submit by 09:30**.
Judging: Impact 30 · Functionality 25 · Originality 20 · Applicability 15 · Presentation 10.

**Festival Buddy** is an AI festival copilot for a squad of friends, built as a white-label module any festival can drop in:
group set planner, live crowd map, order ahead, rewards, squad chat that survives bad signal, live GPS, organizer control room, AI briefing, aftermovie.

## Hard rules (never break these)

1. **No real brands, logos, artist names or photos.** Beach, Please!, NIBIRU, UNTOLD etc. are mood inspiration only. All festival data (stages, line-up, people, map) is **fictional**. Only use real brand or artist data if the organizers explicitly provide it.
2. **No secrets in code or git.** The Anthropic key lives only in Supabase secrets and is used from Edge Functions. Never commit `.env`. The app only gets `EXPO_PUBLIC_SUPABASE_URL` and the publishable key `EXPO_PUBLIC_SUPABASE_KEY`. Never put a service_role / `sb_secret` key in the app. Don't write test passwords into committed files.
3. **No "Generated with AI" labels in the UI** (team decision, 13 Dec). AI parts stay recorded in `AI_USAGE.md` (rule 4).
4. **Every AI-assisted part gets one row in `AI_USAGE.md`** (what, which files, how). Add the row in the same commit.
5. **Claude calls cost credits:** AI features run only when the user presses a button (see `components/AiBriefing.tsx`). Never call Claude automatically on render or on a timer.
6. **Don't touch teammates' areas** unless the user says so: `app/src/lib/planner.ts`, `crowd.ts`, `hooks.ts`, `sim.ts` (squad planner and queue approximation), `relive.tsx`, `aftermovie/**`. If you need different behaviour, use mock data or a database-side solution, and tell the user.
7. No filming or tracking real people without consent. Real users are in the database now: never write test rows under their accounts.

## Stack

- `app/`: Expo SDK 58, Expo Router (routes in `app/src/app`), TypeScript, React Native, runs in **Expo Go**. React Compiler is on. Path alias `@/*` → `app/src/*`.
- State: one zustand store `app/src/store/festival.ts` (loads everything once, then live via Supabase Realtime `postgres_changes`). Smaller separate stores are fine (`store/location.ts`).
- Backend: Supabase (project ref `hllehmnrqprhoruwbagp`): Postgres, Auth (email/password, email confirmation off), Realtime, Edge Functions (`supabase/functions/*`, Claude model `claude-opus-5-5`). RLS is permissive for the demo (`demo_all_*` policies); say "production: scope to the squad" in comments.
- Map taps open a bubble right at the spot (`components/MapPopup.tsx`: bar/stall, food court, brand booth, stage, friend); open the map on something with `/map?poi=`, `?activation=` or `?person=`.
- Maps: `components/FestivalMap.tsx`, SVG via react-native-svg, units 1000 × 1400 ≈ metres, north up, y grows south.
- 3D map: an AI-painted picture (`assets/map/festival-3d.jpg`, 1280 × 720) with the live layer on top in `components/FestivalMapArt.tsx`; `artPt(x, y, z)` puts a map point on the picture. If you move stages or spots, the picture no longer matches: re-render `FestivalMap3D layer="guide"`, regenerate the art and refit `ART_M` from landmarks.
- Money: festival credits (1 credit = 1 lei, the bracelet balance) in `store/wallet.ts`, separate from reward points. Every money move is a database function (`order_place`, `drink_buy`, `wallet_topup`, …), never a direct write. Food = pickup slots (`lib/ordering.ts`, statuses follow the clock, staff only type the pickup code in `vendor.tsx`); bars = prepaid drink codes, no pickup line.
- Time: festival minutes after 18:00 (`lib/time.ts`, `fmt(min)`). Festival clock in table `festival_clock`.
- Identity: real accounts only (`users.id = auth uid`). The old fictional demo squad (Ana, Mihai, Ioana, Radu, ids `00000000-0000-0000-0000-…`, code `BUDDY1`) is still in the database for the organizer simulator, but the store hides it (`isDemo` in `store/festival.ts`) and there is no demo login. Don't seed new fake people; bars, food and the line-up stay as they are.

## How we write code here

- **Design system:** use `app/src/lib/theme.ts` tokens (`C`, `F`, `R`, `S`) and components from `app/src/components/ui.tsx` (`Header`, `Title`, `Display`, `Label`, `Body`, `Card`, `Pill`, `Button`, `Field`, `Row`, `RowGroup`, `Avatar`, `Shard`, `LiveBadge`). Never hard-code new colours or fonts.
  - Mood: pure black `#050505`, one neon green accent `#39FF88`, magenta `#E24CF8` = anything AI, lilac `#C1A5FC` = squad, gold `#FFC94D` = rewards/points.
  - Headings: Anton, uppercase (`Title`/`Display`); body: Inter. Keep Title line heights as they are (text used to get cut off).
  - Liquid glass: `components/Glass.tsx` (`Glass`): real iOS 26 glass, frosted fallback elsewhere. Used for the floating tab bar, map categories and controls, friend chips, chat alerts and the order pay bar. Map bubbles stay solid so they read clearly. The tab bar floats over content: end scrolling screens with `paddingBottom: useTabSpace()`.
  - Brand: `components/Brand.tsx` (`PinMark`, `Wordmark`, `LogoHorizontal`), assets in `app/assets/brand/`.
- **Screens:** `SafeAreaView` + `ScrollView` with `padding: S.lg, gap: S.lg`, a `Header` at the top (`back` for stack screens). Every screen lives in `app/src/app/(tabs)/` so the bottom bar never disappears: the 5 tabs, plus hidden ones you push to (order, wallet, rewards, booth, sponsors, vendor, organizer, profile, squad-manage, user/[id] = anyone's profile), listed in `HIDDEN` in `(tabs)/_layout.tsx`; add new screens there too. Only `relive.tsx` (teammate's) is still a stack screen. People UI (search, tappable rows, friend pill) lives in `components/People.tsx`: use `PersonRow` / `openProfile` wherever a person is shown in `app/src/app/`.
- **UI copy:** short, plain English, second person, sentence case ("Join or create a squad first"). Say what happens, no jargon.
- **Data writes:** optimistic local update, then Supabase; Realtime confirms. Client-generated ids where a resend could duplicate (see chat outbox).
- **Bad signal is a feature:** anything social should still work when the network drops (save on the phone first, retry with backoff, show ⏳ / "waiting for signal").
- **Database changes:** always a **new** migration in `supabase/migrations/` named `YYYYMMDDHHMMSS_name.sql`, with a version **after the latest one on the remote** (check `npx supabase migration list --remote`; versions must be unique: numbers have collided twice, `20261212220000` and `20261213010000`). **Push it right after writing it**, so nobody else takes the number. If the remote has a migration your branch lacks, copy that file unchanged from its branch (`git checkout origin/<branch> -- supabase/migrations/<file>`) before pushing. Never edit a migration that has been pushed. Seed demo rows in the same migration. Add new tables to `supabase_realtime` if the app listens to them. Apply with `npx supabase db push --remote --yes`.
- Keep files focused; comment the *why* at the top of each file in one or two lines, like the existing files.
- Haptics on meaningful taps (`expo-haptics`), springy but short animations (RN `Animated`, `useNativeDriver: true`).

## Before you say "done"

1. `cd app && npx tsc --noEmit` must pass. If it fails inside `app/.expo/types/router.d.ts`, that file is generated and got corrupted by two dev servers: delete it and re-run.
2. Look at the change in the app: `npx expo start` (phone via Expo Go) or `npx expo start --web` and check at phone width (375 × 812).
3. Add the `AI_USAGE.md` row, commit with a clear message, push the branch.
4. Tell the user what you checked and what you didn't (e.g. "not tested on a real phone").

## Git and branches

- Feature branches, merged into `main` when they work; teammates pull `main`. Before merging, `git fetch` and check whether `main` moved (teammates push to it).
- `main` has everything so far: UI + logo + tab transitions, squad chat with offline outbox, meet-up pins, seen receipts, organizer alerts, live GPS (chat is the Squad tab `app/src/app/(tabs)/squad.tsx`; members and friends in `squad-manage.tsx` + `components/SquadManage.tsx`; anyone's profile `user/[id].tsx`; `components/LiveLocation.tsx`, `store/location.ts`), plus teammates' planner engine and camera queue counter, with a timetable-based 15-minute forecast, synthetic camera traces + replay (`queue/`) and a "Live camera" tag, and brand drops (sponsor-paid rewards: booth check-in with a rotating code, x2 at quiet booths, squad bonus, vouchers; `app/src/app/rewards.tsx`, `booth.tsx`, `sponsors.tsx`, `lib/brands.ts`, `store/brands.ts`; claims are database functions, so never write `brand_events`/`vouchers`/points for brands from the app). All migration files on `main` match the database up to `20261213030000`, so `db push` from `main` works.
- **Current focus: test squad chat and live GPS on real phones before adding new features.** Prefer fixing what testing finds over building new things.

## Ideas not built yet

- 60-second pitch and demo script (demo the "Simulate no signal" switch in the chat).
- "You're now friends" message when adding a demo person (it still says "Request sent").
- Back arrow on Relive (person 3's screen: coordinate first).
- Accuracy circle around your own dot on the map.
