# AT Fitness — Project Overview

## Purpose & Stack
**What it is:** A mobile-first, coach-driven fitness/nutrition platform for an Egyptian personal-training business ("AT Fitness"). Coaches manage clients' diet & training plans; clients view plans, log workouts, do photo check-ins, chat with the coach, and see grocery lists priced in EGP.

**Core features**
- Supabase Auth login/signup; roles `admin` (coach) vs `client`.
- Admin dashboard: client roster, subscription/membership (`free`/`pro`) management, weekly diet builder (per-day meals, ingredient-linked macro math), training split builder (drag & drop, 7-day/14-day/day-based), live workout sessions panel, food DB CRUD, template library, broadcasts, grocery prices (EGP/kg), photo progression, direct chat, OpenAI diet generator.
- Client portal: weekly diet view w/ macro ring + ingredient swaps, workout player (per-set logging, video embeds, rest timers, PR confetti, session resume, offline retry queue), daily checklist (steps/water/supps), educate library, leaderboard, weekly photo check-ins, grocery list, coach chat, Pro paywall.
- AI: OpenAI `gpt-5.4-mini` generates full-day meal plans from an ingredient pantry (strict/complement modes, Egypt-specific "breakfast rule").
- i18n: English ↔ Arabic, runtime `dir`/`lang` switching (flat 289-key dict).
- PWA manifest + Capacitor 8 (iOS/Android), deployed via Vercel from GitHub `main`.

**Framework:** React 19 (JSX, no TypeScript) + Vite 7 + Tailwind CSS 4. **Database/Backend:** Supabase (Postgres + Auth + Storage + Realtime), accessed directly from the client (`@supabase/supabase-js`) — there is **no backend server**.

## Architecture Diagram (Mermaid)
```mermaid
flowchart TB
  subgraph Client["Browser / Capacitor (Vite SPA)"]
    A[main.jsx] --> P[LanguageProvider]
    P --> AP[App.jsx — root monolith 6.8k lines:<br/>auth session, splash, routing,<br/>design system S/Btn/Field/Tag/Modal,<br/>DietView/ExerciseView/ChecklistView,<br/>AdminDietTab/AdminTrainingTab]
    AP --> LG[Login.jsx / Signup.jsx]
    AP -->|role=admin| AD[AdminDashboard.jsx<br/>13 tabs + SessionsPanel]
    AP -->|role=client| CP[ClientPortal.jsx<br/>6 tabs, chat, checkins,<br/>grocery, educate]
    AD -. imports .-> AP
    CP -. imports .-> AP
  end

  subgraph Services["External Services"]
    SU[(Supabase:<br/>Postgres, Auth, Storage, Realtime)]
    OAI{{OpenAI chat.completions<br/>gpt-5.4-mini}}
    EJ{{EmailJS: welcome + plan emails}}
    WA[WhatsApp wa.me deep links]
  end

  AP -->|deepseekService.js| OAI
  AD -->|AdminAITab → deepseekService.js| OAI
  AP & AD & CP -->|supabaseClient.js| SU
  LG & AD --> EJ
  CP & AD --> WA

  subgraph DB["Supabase Tables"]
    T1[users] ; T2[plans] ; T3[ingredients] ; T4[system]
    T5[messages] ; T6[checkins] ; T7[meal_templates]
    T8[exercise_logs] ; T9[training_sessions] ; T10[training_logs]
  end
  SU --- DB
```

## Directory Structure Map
```
AT-Ftiness-main/
├─ .env                      # VITE_SUPABASE_URL/KEY, VITE_OPENAI_API_KEY, VITE_DEEPSEEK_KEY (gitignored)
├─ .env.example              # Template for .env (incl. SEED_ADMIN_* for seed.mjs)
├─ .agents/workflows/push_to_git.md   # git push → Vercel auto-deploy instructions (auth as bedotaha1)
├─ index.html                # PWA meta, black theme, /src/main.jsx entry
├─ package.json              # scripts: dev/build/preview/lint; deps below
├─ vite.config.js            # react+tailwind plugins; manualChunks (vendor/recharts/supabase)
├─ capacitor.config.json     # appId com.atfitness.at, webDir dist
├─ eslint.config.js          # flat ESLint 9 config
├─ android/ ios/             # Capacitor native shells
├─ public/
│  ├─ manifest.json          # PWA manifest (both icons = favicon.png)
│  └─ favicon.png
├─ src/
│  ├─ main.jsx               # entry; wraps <App/> in LanguageProvider
│  ├─ App.jsx                # ROOT MONOLITH (6.8k lines): design system + auth + admin plan editors + client views
│  ├─ AdminDashboard.jsx     # admin shell, 13 tabs, clients table, food DB, grocery, inbox, sessions (3.5k lines)
│  ├─ clientPortal.jsx       # client shell: nav, chat, photo check-ins, grocery, educate, leaderboard, profile (2.2k lines)
│  ├─ Login.jsx / Signup.jsx # Supabase auth forms; signup hardcodes role='client' + EmailJS welcome + +2 WhatsApp
│  ├─ supabaseClient.js      # createClient() singleton; throws if env missing
│  ├─ planStore.js           # relational plan I/O: hydratePlans / saveDiet / saveTraining / saveDietForClient
│  ├─ planStoreBuilders.js   # pure blob↔rows builders (round-trip reconstruction, testable)
│  ├─ authActivity.js        # sync users.last_sign_in_at
│  ├─ deepseekService.js     # MISNAMED → calls OpenAI API (gpt-5.4-mini); buildPantry + generateDietPlan
│  ├─ AdminAITab.jsx         # coach AI hub: macro targets, custom pantry, export to diet_library
│  ├─ AiMealGenerator.jsx    # ORPHANED (exported, never imported) simple client AI modal
│  ├─ translations.jsx       # LanguageProvider + useTranslation(); 'ar' dict lookup
│  ├─ generatedTranslations.js # finalArDict: 289 EN→AR pairs
│  ├─ App.css / index.css    # global styles (index.css empty)
│  └─ assets/                # logos, pose refs (front/side/back), ingredients.csv/.txt, supabaseschema.txt, SQL setup files
├─ scripts/
│  ├─ expand_ingredients.js  # 108 base Egyptian foods × brands/modifiers → up to 20k rows CSV
│  └─ generate_seed.js       # emits seed_ingredients.sql + part1..5 (4k-row chunks)
├─ seed_ingredients.sql      # 20k ingredient INSERTs + table DDL + RLS + grants
├─ seed_ingredients_part1-5.sql # same data chunked
├─ seed.mjs                  # JS-seeder into Supabase (creds read from env) — legacy
├─ dist/  (built, gitignored)
```
