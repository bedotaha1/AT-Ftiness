# AT Fitness — Context Cheat Sheet (<500 words)

**What:** Coach-run Egyptian fitness/nutrition SPA. React 19 + Vite 7 + Tailwind 4, client-only, Supabase (Postgres/Auth/Storage/Realtime), Capacitor 8, Vercel deploys from GitHub `main`. No router (state-based tabs), no TypeScript, no backend server.

**Monolith layout (all client-side):**
- `src/App.jsx` (6.8k lines) = design system (`S` tokens, `Btn/Field/Tag/Modal`) + auth gate + `DietView/ExerciseView/ChecklistView` + `AdminDietTab/AdminTrainingTab`. Other files import from it.
- `src/AdminDashboard.jsx` (3.5k) = admin shell, 13 tabs, food DB, grocery, inbox, live sessions.
- `src/clientPortal.jsx` (2.2k) = client nav, chat, photo check-ins, grocery, educate, leaderboard.
- `Login/Signup`: Supabase auth; signup hardcodes role `client`, stores `whatsapp='+2'+phone`, sends EmailJS welcome. Admin = `users.role='admin'`.

**Auth/tables:** `users, plans, messages, system, checkins, ingredients, meal_templates, exercise_logs, training_sessions, training_logs`. `public.is_admin()` SECURITY DEFINER fn gates admin ops. `handle_new_user` trigger seeds users/plans/checkins/messages.

**Data shapes:**
- `plans.diet` = weekly object `{everyday,mon..sun:[Meal]}` (legacy flat array OK). Meal = `{id,time,name,calories,protein,carbs,fat,notes,items:[{id,item,grams,ingredient_id,calories,protein,carbs,fat,custom_swaps:[]}]}`. **Fully normalized 2026-08-27:** diet→`nutrition_plans`→`nutrition_days`→`meals`→`meal_items`; training→`workout_plans`→`workout_days`→`workout_exercises`(+`exercise_sets`, empty) + `exercises` library. `plans` holds FKs `nutrition_plan_id`/`workout_plan_id` + deprecated mirrored `diet`/`training`. **All plan I/O via `src/planStore.js`**: `hydratePlans` rebuilds blobs (`planStoreBuilders.js`), `saveDiet`/`saveTraining`/`saveDietForClient` call DB RPCs `save_nutrition_plan_data(uuid,jsonb)` / `save_workout_plan_data(uuid,jsonb,text)` (SECURITY DEFINER, delete+reinsert child rows, `ref_id` cols preserve app blob ids so `exercise_logs` links survive).
- `plans.training` = `[{id,name,isBlock:true,dayOfWeek,days:[{id,sessionType,exercises:[{id,name,sets,reps,rir,restTime,videoUrl,notes,isIndividual}]}]}]`; SESSION_TYPES=`main_session,dynamic_stretches,static_stretches,mobility,flexibility`; dayOfWeek `sat-fri|w1_*|w2_*|dayN`; `active_split_id` links FullSplit.
- `system` key/value ids: `broadcasts, groceryPrices, educate, diet_library, training_library, training_notices, saved_pantries`. Synthetic plan `system_templates_001` holds global libraries.
- `messages` = ONE row per client (`history JSONB` array, whole-array upsert — race-prone).
- Check-in entry: `{date,photos:{front,side,back},weight,measurements:{chest,waist,hips,arms,thighs},habits:{sleep,stress,diet},type:'initial'|'checkin'}`.
- Set logging: `exercise_logs` (per set, `logged_at='YYYY-MM-DD'`) + `training_logs` (tied to `training_sessions`).

**AI:** `deepseekService.js` MISNAMED — calls **OpenAI** `gpt-5.4-mini` (json_object, reasoning_effort medium), key `VITE_OPENAI_API_KEY`. `generateDietPlan({calories,protein,carbs,fat,numberOfMeals,preferences,customPantry,pantryMode})` → full-day plan. Pantry from `ingredients` top-N by `common_score`; modes strict/complement; Egypt breakfast rule (oats/bread only at breakfast).

**Config:** Env: `VITE_SUPABASE_URL, VITE_SUPABASE_KEY, VITE_OPENAI_API_KEY, VITE_DEEPSEEK_KEY(unused)` (+ `SEED_ADMIN_EMAIL/PASSWORD` for `seed.mjs`); see `.env.example`. EmailJS: service `service_391iuws`, key `emIx2vjPvAIjhEeY-`, templates `template_tp1nihi`(welcome)/`template_jn216af`(plan). WhatsApp coach `wa.me/201066278569`. LocalStorage: `at_lang, atf_session_<planId>, atf_checklist_<userId>, atf_retry_queue_<planId>`. Cooldown 12h, session max 4h; test emails (`abdulrahmantaha120@gmail.com`, `test@gamil.com`, any containing "test") bypass cooldown. Week = Sat 00:00→Sat. `PAGE=1000` pagination for ingredients.

**Gating:** `membership_tier` 'free'/'pro' OR valid `subscription_end`; non-pro locked except `educate`; upsell via WhatsApp.

**i18n:** `translations.jsx` + `generatedTranslations.js` (289 EN→AR keys); runtime `dir`/`lang`.

**Known gotchas:** `get_leaderboard` RPC lives in `src/assets/setup_leaderboard_rpc.sql`; `plans.exercise_history` unused; `AiMealGenerator.jsx` orphaned; `VITE_DEEPSEEK_KEY` unused; all `users` columns verified live. Steps use `step_logs` (goal 8000, `is_goal_met` generated, upsert `onConflict:'user_id, log_date'`, RLS own-rows); `users.steps_history` dropped. Plans fully normalized (SQL: `setup_plan_refactor.sql`, `migrate_plans_to_relational.sql`, `setup_normalized_plans.sql`, `migrate_plans_children.sql`); `meal_ingredients` dropped; legacy `plans.diet`/`training` + `.content` kept+mirrored pending validation. `ingredient_id` on `meal_items` is TEXT (orphans exist). Live-only unused: `checkin_responses`(9), `weekly_plans`. Live RLS backdoor confirmed: `training_sessions`/`training_logs` still have `Enable ALL ... USING(true)`. Volumes: 14 users (1 admin, 7 free + 6 pro), plans 9/14 weekly-diet vs 5/14 legacy, 10/14 linked to `split_mxbrb2w`.
