# AT Fitness — Technical Spec

## Data Models & Schemas (Supabase Postgres)
All RLS-enabled; `public.is_admin()` = SECURITY DEFINER fn checking `users.role='admin'` for `auth.uid()`. Setup SQL: `src/assets/supabaseschema.txt`, `setup_training_schema.sql`, `setup_user_activity_schema.sql`.

| Table | Key columns | Notes / shape |
|---|---|---|
| `users` | `id=UUID PK→auth.users`, `name,email,role('client'/'admin'),goal,whatsapp,avatar_url,subscription_start,subscription_end,membership_tier('free'/'pro'),last_sign_in_at,last_workout_date,weekly_workout_goal,weekly_streak,last_streak_eval_date,read_announcements text[],read_notice_ids text[],created_at` | Trigger `handle_new_user` creates row + empty plans/checkins/messages on signup. **All columns verified live** (all weekly_*, subscription_start, read_notice_ids exist; `read_announcements` is `text[]` in live — stale `ARRAY[]::uuid[]` default remains). `steps_history` column **dropped 2026-08-27** (migrated to `step_logs`). |
| `plans` | `id=UUID PK→users.id, diet JSONB **deprecated**, training JSONB **deprecated**, nutrition_plan_id→nutrition_plans, workout_plan_id→workout_plans, active_split_id TEXT, exercise_history JSONB(unused), created_at, updated_at` | `diet` legacy=flat array; modern=weekly object `{everyday,mon..sun: Meal[], planName?}`. `training`=array of Blocks. **Refactored 2026-08-27:** diet/training now live in `nutrition_plans.content` / `workout_plans.content` (linked via FKs); legacy columns are mirrored on admin writes and kept as read fallback until validation. Access via `src/planStore.js`. |
| `ingredients` | `id,name_en,name_ar,brand_name,category,calories,protein,carbs,fat,fiber,sugar,common_score,verified?,created_by` | ~20k seeded rows; macros per 100g; read-all public, write admin-only. |
| `system` | `id TEXT PK, data JSONB` | Key/value store. Known ids: `broadcasts{messages[]}`, `groceryPrices{prices:{name:EGP/kg}}`, `educate{resources[]}`, `diet_library{diet}`, `training_library{training}`, `training_notices{notices[]}`, `saved_pantries{pantries[]}`. |
| `messages` | `client_id UUID UNIQUE→users, history JSONB[], last_updated` | **One row per client**; whole array read-modify-upsert. |
| `checkins` | `id UUID PK→users.id, entries JSONB[], last_updated` | Entry: `{date, photos:{front,side,back}, weight, measurements:{chest,waist,hips,arms,thighs}, habits:{sleep,stress,diet}, type:'initial'\|'checkin'}`. |
| `meal_templates` | `id,name,description,coach_id,is_public,items JSONB,macros,calories` | Reusable single meals. |
| `exercise_logs` | `id,client_id,exercise_id,weight,reps,unit('kg'\|'lb'),logged_at date,created_at` | Set history for charts/PRs. Live `logged_at` is `date` (app writes `'YYYY-MM-DD'`). |
| `training_sessions` | `id,client_id,day_of_week,day_label,started_at,completed_at,duration_seconds,exercises_total,exercises_done,skipped_exercises` | Inserted at workout start; drives live-sessions + weekly completion + 12h cooldown. |
| `training_logs` | `id,session_id→training_sessions(CASCADE),exercise_id,set_index,weight,reps` | Per-set detail tied to a session. |
| `step_logs` | `id,user_id→users(CASCADE),log_date date,step_count int,goal_target int DEFAULT 8000,is_goal_met bool GENERATED ALWAYS AS (step_count >= goal_target) STORED,created_at,updated_at` | Normalized daily steps. **UNIQUE (user_id, log_date)** — upsert `onConflict: 'user_id, log_date'`. Index `idx_step_logs_user_date_desc` (covering `step_count, is_goal_met`). RLS: own rows only. Migration SQL: `src/assets/setup_step_logs_migration.sql`. |
| `nutrition_plans` | `id, client_id→users(CASCADE), coach_id, name, plan_name, content JSONB, daily_calories/protein/carbs/fat_target, is_active, start_date, end_date, created_at, updated_at` | Relational header for **diet**. **UNIQUE (client_id)** — upsert `onConflict: 'client_id'`. `content` is a mirrored cache of the weekly diet blob. RLS: clients own rows, admins ALL. |
| `workout_plans` | `id, client_id→users(CASCADE), name, content JSONB, active_split_id TEXT, created_at, updated_at` | Relational header for **training**. **UNIQUE (client_id)**. `content` mirrored cache. RLS: clients own rows, admins ALL. |

**Fully-normalized child tables (added 2026-08-27, `src/assets/setup_normalized_plans.sql`).** Writes go through SECURITY DEFINER fns `save_nutrition_plan_data(plan_id, diet)` / `save_workout_plan_data(plan_id, training, active_split_id)` (ownership-checked; delete+reinsert from blob). Reads reconstruct the JSONB blobs in `src/planStoreBuilders.js` — round-trip verified 10/10 diet + 11/11 workout plans.
| Table | Key columns | Notes |
|---|---|---|
| `nutrition_days` | `id, nutrition_plan_id→nutrition_plans(CASCADE), day_of_week (everyday\|mon..sun), order_index, notes` | One row per day key present in the weekly blob. |
| `meals` | `id, nutrition_day_id→nutrition_days(CASCADE), ref_id, name, time, notes, macros, calories, protein, carbs, fat, order_index` | `ref_id` = stable app blob meal id. |
| `meal_items` | `id, meal_id→meals(CASCADE), ref_id, ingredient_id TEXT, custom_name, amount_in_grams, calories, protein, carbs, fat, custom_swaps JSONB, order_index` | `ingredient_id` is TEXT (no FK — legacy blobs can reference re-seeded/removed ingredients). |
| `workout_days` | `id, workout_plan_id→workout_plans(CASCADE), ref_id, day_name, day_of_week, split_name, is_block, order_index, notes` | One row per training block. |
| `workout_exercises` | `id, workout_day_id→workout_days(CASCADE), ref_id, exercise_id→exercises, session_type, session_ref_id, custom_exercise_name, sets, reps, rir, rest_seconds, video_url, notes, is_individual, split_id, order_index, session_order_index` | `ref_id` = stable exercise id (referenced by `exercise_logs.exercise_id`). |
| `exercise_sets` | `id, workout_exercise_id→workout_exercises(CASCADE), set_number, target_reps, target_rpe, tempo` | Per-set targets — currently empty (app stores sets/reps/rir on the exercise row); ready for granular set editing. |
| `exercises` | `id, name UNIQUE, target_muscle_group, equipment_needed, video_url, created_at` | Exercise reference library (23 rows seeded from live data); enables muscle-group/equipment querying. |

Child-table RLS: SELECT scoped to owning client (via parent chain) or admin; **no write policies** — all mutations happen inside the SECURITY DEFINER functions. `meal_ingredients` was dropped (empty, unused remnant).

**Key JSONB shapes**
- Meal: `{id,time,name,macros?,calories,protein,carbs,fat,notes,items:[{id,item,grams,ingredient_id,calories,protein,carbs,fat,custom_swaps:[{id,item,grams,ingredient_id}]}]}`
- Diet library: `{whole_day:[{time:'Template',items:Meal[]}], building_blocks:Meal[]}`; synthetic plan id `system_templates_001` merges `system.diet_library`/`training_library`.
- Training Block: `{id,name,isBlock:true,dayOfWeek:'sat'..'fri'|'w1_*'|'w2_*'|'day1..N',days:[{id,sessionType,exercises:[{id,name,sets,reps,rir,restTime,videoUrl,notes,isIndividual,splitId?}]}]}`. SESSION_TYPES: `main_session,dynamic_stretches,static_stretches,mobility,flexibility`. FullSplit: `{id,name,cycleLength,splitMode,blocks}`; client linked via `plans.active_split_id`. Exercises imported from a full split also carry a `splitId` field (verified live).
- Broadcast: `{id:'bc_'+rand,text,date,target,senderName}`; Training notice: `{id,split_id,split_name,message,timestamp,target_client_ids}`.

## Data Flow
1. `App` mount → `getSession` → `Promise.all(users.select, plans.select, system diet/training_library)` → **`hydratePlans()`** merges `nutrition_plans.content`/`workout_plans.content` onto each plan (legacy columns as fallback) → `mergeSystemTemplatePlan` adds synthetic plan → realtime channels on `users` & `system` template rows.
2. Admin edits diet/training → optimistic local `setPlans` → **`saveDiet`/`saveTraining`** upsert `nutrition_plans`/`workout_plans` (onConflict client_id) + link/mirror on `plans` (onConflict id); templates still go to `system.diet_library`/`training_library`; split push sets `active_split_id` + writes `training_notices`.
3. Client starts workout → insert `training_sessions` → per set writes `exercise_logs` + `training_logs` (queued to `localStorage atf_retry_queue_<planId>` on failure) → finish updates session + `users.last_workout_date` + confetti on PR.
4. Diet swaps (`IngredientSwapModal`) → **`saveDietForClient`** (rewrites `nutrition_plans` child tables only — `plans` UPDATE is admin-only under RLS); grocery list aggregates meal items × `groceryPrices` per kg.
5. Steps (ChecklistView): select `step_logs` for 7/30/90-day range → optimistic upsert today (`onConflict: 'user_id, log_date'`) → recharts bar chart w/ goal ReferenceLine, avg/completion/streak metrics.
6. Chat: one `messages` row upserted per message; realtime for both sides. **No AI auto-reply.**

**Plan read/write (normalized):** `hydratePlans` bulk-loads child rows and rebuilds `plan.diet`/`plan.training` via `planStoreBuilders.js`; admin writes (`saveDiet`/`saveTraining`) and client swaps (`saveDietForClient`) call the `save_*_plan_data` RPCs, which delete+reinsert the child rows from the incoming blob and mirror the `content`/legacy columns. `ref_id` columns preserve app blob ids (and `exercise_logs.exercise_id` integrity).

## API / Function Index
Client-side only (no server). Primary exports:
- `App.jsx`: `S` (theme tokens), `Btn`, `Field`, `Tag`, `Modal` (design system); `DietView({plan})`, `ExerciseView({plan,user})`, `ChecklistView({user})` (client screens); `AdminDietTab({clientId,plans,setPlans,isTemplateView,templateMode})`, `AdminTrainingTab(...)`, `TrainingProgressView`, `IngredientSwapModal`, `MacroScaleModal`, `AutoGenerateMealModal`, `ProgressionChartModal`; default `App`.
- `clientPortal.jsx`: `ClientPortal({user,users,plans,onLogout})`, `LeaderboardView`, `getInitials`, `AvatarCircle`.
- `AdminDashboard.jsx`: default `AdminDashboard({user,users,plans,setPlans,onUpdateUser,onLogout})`; internal `SessionsPanel`, `AdminFoodLibraryTab`, `AdminInboxTab`, `TemplateLibraryTab`, `AdminGroceryPricesTab`, `AdminEducateTab`, `AdminPhotoProgressionTab`, `AdminProfileTab`.
- `deepseekService.js`: `generateDietPlan({calories,protein,carbs,fat,numberOfMeals,preferences,customPantry,pantryMode}) → {planName,totalCalories,totalProtein,totalCarbs,totalFat,meals:[{name,time,calories,protein,carbs,fat,notes,items:[{ingredient_id,item,grams,...}]}]}`.
- `authActivity.js`: `syncLastSignInAt(authUser, signedInAt)`, `getAuthLastSignInAt(authUser)`.
- `planStore.js` (relational plan data access): `hydratePlans(plans[])` — rebuilds `diet`/`training` blobs from child tables (legacy fallback); `saveDiet(userId, diet)` / `saveTraining(userId, training, activeSplitId)` — admin writes (RPC + link + mirror); `saveDietForClient(userId, diet)` — client write (RPC only). Builders: `planStoreBuilders.js` (`buildDietBlobFromRows`, `buildWorkoutBlobFromRows` — pure, testable).
- Supabase RPC: `get_leaderboard()` (SECURITY DEFINER; SQL in `src/assets/setup_leaderboard_rpc.sql`), `is_admin()`, `handle_new_user()` trigger, plus **`save_nutrition_plan_data(uuid, jsonb)`** and **`save_workout_plan_data(uuid, jsonb, text)`** (SECURITY DEFINER, ownership-checked, defined in `src/assets/setup_normalized_plans.sql`).
- Storage bucket: `checkin-photos` (public read; auth write). Avatar path `avatars/<userId>.<ext>`.

## Live DB Verification (queried 2026-08-27 via Management API)
- **Volumes:** `users` 14 (1 admin + 13 clients: 7 free / 6 pro), `plans` 14, `messages` 14, `checkins` 14, `ingredients` 20,002, `system` 6, `meal_templates` 1, `exercise_logs` 1,394, `training_sessions` 129, `training_logs` 1,022, `checkin_responses` 9, `step_logs` 9. **After plans refactor:** `nutrition_plans` 9, `workout_plans` 11, **child tables** — `nutrition_days` 80, `meals` 41, `meal_items` 112, `workout_days` 55, `workout_exercises` 451, `exercises` 23, `exercise_sets` 0. `meal_ingredients` dropped. Empty remnant: `weekly_plans`.
- **Plan formats:** 9/14 use weekly-object diet, 5/14 legacy flat array; all training = array of blocks; 10/14 linked to full split `split_mxbrb2w` via `active_split_id`. **Round-trip verified:** reconstructed blobs exactly match stored content for 10/10 diet + 11/11 workout plans (modulo jsonb key order / numeric formatting).
- **RLS (live, key finding):** `training_sessions` & `training_logs` have BOTH the permissive dev policy `Enable ALL ... USING (true)` AND proper per-user policies — the dev backdoor is **live in production**. `exercise_logs` has 4 overlapping INSERT/SELECT policies. All other tables match the documented policies.

## Configuration & Dependencies
- **Env vars** (see `.env.example`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY`, `VITE_OPENAI_API_KEY`, `VITE_DEEPSEEK_KEY` (unused); `seed.mjs` also uses `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`.
- **OpenAI call** (`deepseekService.js`): POST `https://api.openai.com/v1/chat/completions`, model `gpt-5.4-mini`, `reasoning_effort:"medium"`, `response_format:{type:"json_object"}`. System prompt: pantry-only foods, ±5% macro tolerance, "Egyptian breakfast rule" (oats/toast/bread only at breakfast).
- **EmailJS** (hardcoded in bundle): service `service_391iuws`, public key `emIx2vjPvAIjhEeY-`; templates `template_tp1nihi` (signup welcome), `template_jn216af` (plan notification).
- **WhatsApp**: `wa.me/201066278569` (coach, Pro upsell); `wa.me/<client.whatsapp>` for nudges. Signup stores `'+2'+phone`.
- **LocalStorage keys**: `at_lang`, `atf_session_<planId>` (session resume), `atf_checklist_<userId>`, `atf_retry_queue_<planId>`.
- **Constants**: `COOLDOWN_HOURS=12`, `MAX_SESSION_SECONDS=4h`, `SYSTEM_TEMPLATE_PLAN_ID='system_templates_001'`, `PAGE=1000` (ingredient pagination), test emails bypass cooldown: `abdulrahmantaha120@gmail.com`, `test@gamil.com`, `*@...contains 'test'`.
- **Deps**: `@supabase/supabase-js@2`, `react@19`, `@dnd-kit/*`, `canvas-confetti`, `recharts@3`, `@emailjs/browser@4`, `@capacitor/*@8`; dev: `vite@7`, `tailwindcss@4` + `@tailwindcss/vite`, `eslint@9`.
- **Week boundary**: Saturday 00:00 → next Saturday (workout week + daily reset).
