import { supabase } from './supabaseClient'
import { buildDietBlobFromRows, buildWorkoutBlobFromRows } from './planStoreBuilders'

// ────────────────────────────────────────────────────────────────────────────
// Relational plan data access. Storage is normalized into child tables
// (nutrition_days/meals/meal_items and workout_days/workout_exercises), but
// the app keeps consuming the same JSONB blob shapes (`plan.diet` /
// `plan.training`) — this module reconstructs blobs on read and rewrites the
// child rows on write via SECURITY DEFINER functions in the DB.
//
// The deprecated plans.diet / plans.training columns and nutrition/workout
// .content columns are still mirrored for safety/fallback.
// ────────────────────────────────────────────────────────────────────────────

// ────────────────────────────────────────────────────────────────
// READ: reconstruct JSONB blobs from child rows
// (builders live in planStoreBuilders.js)
// ────────────────────────────────────────────────────────────────
/** Hydrate plan rows so the rest of the app can keep reading `plan.diet` /
 *  `plan.training`. Falls back to the legacy columns when nothing is linked. */
export async function hydratePlans(plans = []) {
  if (!plans || plans.length === 0) return plans

  const nids = [...new Set(plans.filter(p => p.nutrition_plan_id).map(p => p.nutrition_plan_id))]
  const wids = [...new Set(plans.filter(p => p.workout_plan_id).map(p => p.workout_plan_id))]

  const dietByPlan = {}
  const trainingByPlan = {}

  if (nids.length) {
    const { data: headers } = await supabase.from('nutrition_plans').select('id, client_id, content, plan_name').in('id', nids)
    const { data: days } = await supabase.from('nutrition_days').select('*').in('nutrition_plan_id', nids).order('order_index')
    const dayIds = (days || []).map(d => d.id)
    const { data: meals } = dayIds.length
      ? await supabase.from('meals').select('*').in('nutrition_day_id', dayIds).order('order_index')
      : { data: [] }
    const mealIds = (meals || []).map(m => m.id)
    const { data: items } = mealIds.length
      ? await supabase.from('meal_items').select('*').in('meal_id', mealIds).order('order_index')
      : { data: [] }
    Object.assign(dietByPlan, buildDietBlobFromRows(headers, days, meals, items))
  }

  if (wids.length) {
    const { data: headers } = await supabase.from('workout_plans').select('id, client_id, content').in('id', wids)
    const { data: days } = await supabase.from('workout_days').select('*').in('workout_plan_id', wids).order('order_index')
    const dayIds = (days || []).map(d => d.id)
    const { data: exs } = dayIds.length
      ? await supabase.from('workout_exercises').select('*').in('workout_day_id', dayIds).order('session_order_index').order('order_index')
      : { data: [] }
    Object.assign(trainingByPlan, buildWorkoutBlobFromRows(headers, days, exs))
  }

  return plans.map(p => {
    const hasDiet = Object.prototype.hasOwnProperty.call(dietByPlan, p.nutrition_plan_id)
    const hasTraining = Object.prototype.hasOwnProperty.call(trainingByPlan, p.workout_plan_id)
    return {
      ...p,
      diet: hasDiet ? dietByPlan[p.nutrition_plan_id] : p.diet,
      training: hasTraining ? trainingByPlan[p.workout_plan_id] : p.training,
    }
  })
}

// ────────────────────────────────────────────────────────────────
// WRITE: rewrite child rows from a blob via SECURITY DEFINER RPCs
// ────────────────────────────────────────────────────────────────
async function ensureNutritionPlan(userId) {
  const { data } = await supabase.from('nutrition_plans').select('id').eq('client_id', userId).maybeSingle()
  if (data) return data.id
  const { data: ins, error } = await supabase.from('nutrition_plans').insert({ client_id: userId, name: 'Diet Plan' }).select('id').single()
  if (error) throw error
  return ins.id
}

async function ensureWorkoutPlan(userId) {
  const { data } = await supabase.from('workout_plans').select('id').eq('client_id', userId).maybeSingle()
  if (data) return data.id
  const { data: ins, error } = await supabase.from('workout_plans').insert({ client_id: userId, name: 'Workout Plan' }).select('id').single()
  if (error) throw error
  return ins.id
}

/** Admin write: persist a client's weekly diet, link it on plans, mirror legacy. */
export async function saveDiet(userId, diet) {
  const planId = await ensureNutritionPlan(userId)
  const { error } = await supabase.rpc('save_nutrition_plan_data', { p_plan_id: planId, p_diet: diet })
  if (error) throw error
  const { error: e2 } = await supabase.from('plans').upsert({
    id: userId,
    nutrition_plan_id: planId,
    diet,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'id' })
  if (e2) throw e2
  return planId
}

/** Admin write: persist a client's training, link it on plans, mirror legacy. */
export async function saveTraining(userId, training, activeSplitId = null) {
  const planId = await ensureWorkoutPlan(userId)
  const { error } = await supabase.rpc('save_workout_plan_data', { p_plan_id: planId, p_training: training, p_active_split_id: activeSplitId })
  if (error) throw error
  const { error: e2 } = await supabase.from('plans').upsert({
    id: userId,
    workout_plan_id: planId,
    training,
    active_split_id: activeSplitId,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'id' })
  if (e2) throw e2
  return planId
}

/** Client write (e.g. ingredient swaps): child tables only — plans UPDATE is
 *  admin-only under RLS. Reads already prefer the relational tables. */
export async function saveDietForClient(userId, diet) {
  const planId = await ensureNutritionPlan(userId)
  const { error } = await supabase.rpc('save_nutrition_plan_data', { p_plan_id: planId, p_diet: diet })
  if (error) throw error
  return planId
}
