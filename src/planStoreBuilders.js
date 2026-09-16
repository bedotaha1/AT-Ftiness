// Pure functions that reconstruct the app's JSONB blob shapes from the
// normalized child rows. No Supabase dependency — importable in tests/Node.

/** Rebuild the weekly diet object `{ everyday:[Meal], mon:[Meal], ... }` for
 *  every nutrition plan header passed in. */
export function buildDietBlobFromRows(headers, days, meals, items) {
  const itemsByMeal = {}
  ;(items || []).forEach(it => {
    ;(itemsByMeal[it.meal_id] = itemsByMeal[it.meal_id] || []).push(it)
  })
  const mealsByDay = {}
  ;(meals || []).forEach(m => {
    ;(mealsByDay[m.nutrition_day_id] = mealsByDay[m.nutrition_day_id] || []).push(m)
  })
  const daysByPlan = {}
  ;(days || []).forEach(d => {
    ;(daysByPlan[d.nutrition_plan_id] = daysByPlan[d.nutrition_plan_id] || []).push(d)
  })

  const out = {}
  ;(headers || []).forEach(h => {
    const weekly = {}
    ;(daysByPlan[h.id] || []).forEach(d => {
      weekly[d.day_of_week] = (mealsByDay[d.id] || []).map(m => ({
        id: m.ref_id,
        time: m.time || undefined,
        name: m.name,
        macros: m.macros || undefined,
        calories: m.calories != null ? String(m.calories) : undefined,
        protein: m.protein != null ? String(m.protein) : undefined,
        carbs: m.carbs != null ? String(m.carbs) : undefined,
        fat: m.fat != null ? String(m.fat) : undefined,
        notes: m.notes || undefined,
        items: (itemsByMeal[m.id] || []).map(it => ({
          id: it.ref_id,
          item: it.custom_name,
          grams: it.amount_in_grams !== 0 ? String(it.amount_in_grams) : undefined,
          ingredient_id: it.ingredient_id || null,
          calories: it.calories != null ? Number(it.calories) : undefined,
          protein: it.protein != null ? Number(it.protein) : undefined,
          carbs: it.carbs != null ? Number(it.carbs) : undefined,
          fat: it.fat != null ? Number(it.fat) : undefined,
          custom_swaps: it.custom_swaps != null ? it.custom_swaps : undefined,
        })),
      }))
    })
    if (h.plan_name) weekly.planName = h.plan_name
    out[h.id] = weekly
  })
  return out
}

/** Rebuild the training block array `[{ id, name, isBlock, dayOfWeek, days }]`
 *  for every workout plan header passed in. */
export function buildWorkoutBlobFromRows(headers, days, exercises) {
  const exByDay = {}
  ;(exercises || []).forEach(x => {
    ;(exByDay[x.workout_day_id] = exByDay[x.workout_day_id] || []).push(x)
  })
  const daysByPlan = {}
  ;(days || []).forEach(d => {
    ;(daysByPlan[d.workout_plan_id] = daysByPlan[d.workout_plan_id] || []).push(d)
  })

  const out = {}
  ;(headers || []).forEach(h => {
    const blocks = (daysByPlan[h.id] || []).map(d => {
      const sessions = []
      const bySession = {}
      ;(exByDay[d.id] || []).forEach(x => {
        const key = x.session_ref_id || x.session_type
        if (!bySession[key]) {
          bySession[key] = { id: x.session_ref_id, sessionType: x.session_type, exercises: [] }
          sessions.push(bySession[key])
        }
        bySession[key].exercises.push({
          id: x.ref_id,
          name: x.custom_exercise_name,
          sets: x.sets,
          reps: x.reps,
          rir: x.rir,
          restTime: x.rest_seconds != null ? String(x.rest_seconds) : '',
          videoUrl: x.video_url,
          notes: x.notes,
          ...(x.is_individual ? { isIndividual: true } : {}),
          ...(x.split_id ? { splitId: x.split_id } : {}),
        })
      })
      return {
        id: d.ref_id,
        name: d.day_name,
        isBlock: d.is_block !== false,
        dayOfWeek: d.day_of_week,
        ...(d.split_name ? { splitName: d.split_name } : {}),
        days: sessions,
      }
    })
    out[h.id] = blocks
  })
  return out
}
