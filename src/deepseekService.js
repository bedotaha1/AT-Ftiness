import { supabase } from './supabaseClient';

const OPENAI_API_KEY = import.meta.env.VITE_OPENAI_API_KEY;
const OPENAI_API_URL = 'https://api.openai.com/v1/chat/completions';

/**
 * Fetch top common ingredients from Supabase.
 * Returns a compact array of { id, n (name), cat, cal, p, c, f }.
 */
async function fetchCommonPantry(limit = 15) {
  const categories = ['Protein', 'Carb', 'Fat', 'Dairy', 'Vegetable', 'Dish', 'Condiment'];
  let pantry = [];
  
  // Fire all category queries in parallel for speed
  const queries = categories.map(cat =>
    supabase
      .from('ingredients')
      .select('id, name_en, category, calories, protein, carbs, fat')
      .eq('category', cat)
      .order('common_score', { ascending: false })
      .limit(limit)
  );
  
  const results = await Promise.all(queries);
  for (const { data, error } of results) {
    if (!error && data) pantry = pantry.concat(data);
  }
  
  if (pantry.length === 0) {
    const { data } = await supabase
      .from('ingredients')
      .select('id, name_en, category, calories, protein, carbs, fat')
      .order('common_score', { ascending: false })
      .limit(100);
    pantry = data || [];
  }
  
  return pantry;
}

/**
 * Build the final pantry list based on mode.
 * - No custom pantry → top 15 per category
 * - Custom + strict → only custom items
 * - Custom + complement → custom items + top 10 common items per category (deduped)
 */
async function buildPantry(customPantry, pantryMode) {
  if (!customPantry || customPantry.length === 0) {
    return await fetchCommonPantry(15);
  }

  if (pantryMode === 'strict') {
    return customPantry;
  }

  // Complement mode: merge custom with common foods
  const common = await fetchCommonPantry(10);
  const customIds = new Set(customPantry.map(i => i.id));
  const extras = common.filter(i => !customIds.has(i.id));
  return [...customPantry, ...extras];
}

/** Compact pantry for the prompt to reduce token count */
function compactPantry(pantry) {
  return pantry.map(i => ({
    id: i.id,
    n: i.name_en,
    cat: i.category,
    cal: i.calories,
    p: i.protein,
    c: i.carbs,
    f: i.fat
  }));
}

/**
 * Generates a full-day meal plan using OpenAI.
 * @param {Object} targets - { calories, protein, carbs, fat, preferences, customPantry, pantryMode, numberOfMeals }
 * @returns {Object} JSON structured multi-meal plan
 */
export async function generateDietPlan(targets) {
  if (!OPENAI_API_KEY) {
    throw new Error("OpenAI API Key is missing in .env (VITE_OPENAI_API_KEY)");
  }

  const rawPantry = await buildPantry(targets.customPantry, targets.pantryMode);
  
  if (rawPantry.length === 0) {
    throw new Error("No ingredients found in the database.");
  }

  const pantry = compactPantry(rawPantry);
  const numMeals = targets.numberOfMeals || 4;

  const systemPrompt = `You are an expert sports nutritionist. Generate a FULL-DAY meal plan with exactly ${numMeals} meals.

RULES:
1. ONLY use foods from the Pantry below. Never invent foods.
2. Total macros across ALL meals must be within ±5% of daily targets.
3. Distribute macros intelligently across meals.
4. Each meal needs a realistic time and descriptive name.
5. Pantry values are per 100g. Calculate grams needed.
6. EGYPTIAN BREAKFAST RULE: If oats, toast, or bread items exist in the pantry, place them ONLY in the Breakfast meal. Do NOT use them in any other meal.
7. Return ONLY valid JSON, no markdown.

Pantry format: {id, n=name, cat=category, cal=calories, p=protein, c=carbs, f=fat} (all per 100g)

JSON format:
{"planName":"...","totalCalories":"...","totalProtein":"...","totalCarbs":"...","totalFat":"...","meals":[{"name":"Breakfast","time":"07:00","calories":"...","protein":"...","carbs":"...","fat":"...","notes":"...","items":[{"ingredient_id":"uuid","item":"name","grams":"...","protein":"...","carbs":"...","fat":"...","calories":"..."}]}]}

PANTRY:
${JSON.stringify(pantry)}`;

  const userPrompt = `Targets: ${targets.calories}kcal, ${targets.protein}gP, ${targets.carbs}gC, ${targets.fat}gF, ${numMeals} meals.
${targets.preferences ? 'Preferences: ' + targets.preferences : ''}
Generate.`;

  const response = await fetch(OPENAI_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${OPENAI_API_KEY}`
    },
    body: JSON.stringify({
      model: "gpt-5.4-mini",
      reasoning_effort: "medium",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      response_format: { type: "json_object" }
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`OpenAI API Error: ${response.status} - ${errText}`);
  }

  const result = await response.json();
  const content = result.choices[0].message.content;
  
  try {
    const cleanContent = content.replace(/```json/g, '').replace(/```/g, '').trim();
    return JSON.parse(cleanContent);
  } catch (e) {
    console.error("Failed to parse OpenAI JSON response", content);
    throw new Error("AI returned invalid JSON format.");
  }
}
