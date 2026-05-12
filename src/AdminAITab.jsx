import React, { useState, useEffect } from 'react';
import { supabase } from './supabaseClient';
import { useTranslation } from './translations';
import { generateDietPlan } from './deepseekService';
import { Btn, Field, Tag } from './App';

const SYSTEM_TEMPLATE_PLAN_ID = 'system_templates_001';
function normalizeDietLibrary(rawDiet) {
  if (!rawDiet) return { whole_day: [], building_blocks: [] };
  return { whole_day: Array.isArray(rawDiet.whole_day) ? rawDiet.whole_day : [], building_blocks: Array.isArray(rawDiet.building_blocks) ? rawDiet.building_blocks : [], ...(rawDiet.planName ? { planName: rawDiet.planName } : {}) };
}

export function AdminAITab({ clients, plans, setPlans }) {
  const { t } = useTranslation();
  const [subTab, setSubTab] = useState('diet');
  return (
    <div className="space-y-6">
      <div className="flex gap-4 border-b border-white/10 pb-4">
        <button onClick={() => setSubTab('diet')} className={`flex items-center gap-2 text-sm font-black uppercase tracking-widest pb-4 -mb-[17px] border-b-2 transition-colors ${subTab === 'diet' ? 'border-amber-500 text-amber-500' : 'border-transparent text-zinc-500 hover:text-white'}`}>
          <span>🤖</span> {t("Diet AI")}
        </button>
        <button onClick={() => setSubTab('training')} className={`flex items-center gap-2 text-sm font-black uppercase tracking-widest pb-4 -mb-[17px] border-b-2 transition-colors ${subTab === 'training' ? 'border-amber-500 text-amber-500' : 'border-transparent text-zinc-500 hover:text-white'}`}>
          <span>🏋️</span> {t("Training AI")} <Tag color="slate">{t("Soon")}</Tag>
        </button>
      </div>
      {subTab === 'diet' && <DietAIGenerator clients={clients} plans={plans} setPlans={setPlans} />}
      {subTab === 'training' && (
        <div className="flex flex-col items-center justify-center p-12 bg-zinc-900 rounded-2xl border border-white/6 text-center">
          <span className="text-4xl mb-4 grayscale opacity-50">🏋️</span>
          <h3 className="text-xl font-black text-white mb-2">{t("AI Workout Generator")}</h3>
          <p className="text-zinc-500 text-sm max-w-sm">{t("Coming soon.")}</p>
        </div>
      )}
    </div>
  );
}

function DietAIGenerator({ clients, plans, setPlans }) {
  const { t } = useTranslation();
  const [targetCals, setTargetCals] = useState('');
  const [targetP, setTargetP] = useState('');
  const [targetC, setTargetC] = useState('');
  const [targetF, setTargetF] = useState('');
  const [numberOfMeals, setNumberOfMeals] = useState('4');
  const [preferences, setPreferences] = useState('');

  // Custom Pantry State
  const [customPantryEnabled, setCustomPantryEnabled] = useState(false);
  const [pantryMode, setPantryMode] = useState('complement'); // 'strict' | 'complement'
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [customPantry, setCustomPantry] = useState([]);
  const [isSearching, setIsSearching] = useState(false);

  // Saved Pantries
  const [savedPantries, setSavedPantries] = useState([]);
  const [savePantryName, setSavePantryName] = useState('');
  const [showSavePantry, setShowSavePantry] = useState(false);

  // Generation
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [generatedPlan, setGeneratedPlan] = useState(null);

  // Export
  const [exporting, setExporting] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportName, setExportName] = useState('');

  // Load saved pantries on mount
  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('system').select('data').eq('id', 'saved_pantries').maybeSingle();
      if (data?.data?.pantries) setSavedPantries(data.data.pantries);
    })();
  }, []);

  // Search
  useEffect(() => {
    if (!customPantryEnabled || !searchQuery) { setSearchResults([]); return; }
    const timer = setTimeout(async () => {
      setIsSearching(true);
      const { data } = await supabase.from('ingredients').select('id, name_en, brand_name, category, calories, protein, carbs, fat').ilike('name_en', `%${searchQuery}%`).order('common_score', { ascending: false }).limit(20);
      setSearchResults(data || []);
      setIsSearching(false);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery, customPantryEnabled]);

  const togglePantryItem = (item) => {
    setCustomPantry(prev => prev.find(i => i.id === item.id) ? prev.filter(i => i.id !== item.id) : [...prev, item]);
  };

  // Save pantry to Supabase
  const handleSavePantry = async () => {
    if (!savePantryName.trim() || customPantry.length === 0) return;
    const newPantry = { id: Math.random().toString(36).substring(2, 9), name: savePantryName.trim(), items: customPantry };
    const updated = [...savedPantries, newPantry];
    setSavedPantries(updated);
    await supabase.from('system').upsert({ id: 'saved_pantries', data: { pantries: updated } }, { onConflict: 'id' });
    setSavePantryName('');
    setShowSavePantry(false);
  };

  const handleDeletePantry = async (id) => {
    const updated = savedPantries.filter(p => p.id !== id);
    setSavedPantries(updated);
    await supabase.from('system').upsert({ id: 'saved_pantries', data: { pantries: updated } }, { onConflict: 'id' });
  };

  const handleLoadPantry = (pantry) => {
    setCustomPantry(pantry.items);
    setCustomPantryEnabled(true);
  };

  const handleGenerate = async () => {
    const Cals = parseFloat(targetCals) || 0, P = parseFloat(targetP) || 0, C = parseFloat(targetC) || 0, F = parseFloat(targetF) || 0;
    if (Cals <= 0 && P <= 0 && C <= 0 && F <= 0) return setErrorMsg(t("Please enter at least one target macro."));
    if (customPantryEnabled && customPantry.length === 0) return setErrorMsg(t("Custom Pantry is enabled but empty."));
    setLoading(true); setErrorMsg(''); setGeneratedPlan(null);
    try {
      const plan = await generateDietPlan({ calories: Cals, protein: P, carbs: C, fat: F, numberOfMeals: parseInt(numberOfMeals) || 4, preferences, customPantry: customPantryEnabled ? customPantry : null, pantryMode });
      const did = () => Math.random().toString(36).substring(2, 9);
      plan.meals = (plan.meals || []).map(meal => ({ ...meal, id: did(), items: (meal.items || []).map(it => ({ ...it, id: did() })) }));
      setGeneratedPlan(plan);
    } catch (err) { console.error(err); setErrorMsg(err.message || t("Failed to generate plan.")); }
    finally { setLoading(false); }
  };

  const handleExportToLibrary = async () => {
    if (!generatedPlan || !exportName.trim()) return;
    setExporting(true);
    try {
      const did = () => Math.random().toString(36).substring(2, 9);
      const newTemplate = { id: did(), name: exportName.trim(), time: 'Template', items: generatedPlan.meals.map(m => ({ ...m, id: did(), items: (m.items || []).map(it => ({ ...it, id: did() })) })), calories: generatedPlan.totalCalories?.toString() || '0' };
      const systemPlan = plans.find(p => p.id === SYSTEM_TEMPLATE_PLAN_ID) || { id: SYSTEM_TEMPLATE_PLAN_ID, diet: { whole_day: [], building_blocks: [] }, training: [] };
      const currentDietLibrary = normalizeDietLibrary(systemPlan.diet);
      const updatedDietLibrary = { ...currentDietLibrary, whole_day: [...currentDietLibrary.whole_day, newTemplate] };
      setPlans(prev => { const ex = prev.find(p => p.id === SYSTEM_TEMPLATE_PLAN_ID); if (ex) return prev.map(p => p.id === SYSTEM_TEMPLATE_PLAN_ID ? { ...p, diet: updatedDietLibrary } : p); return [...prev, { id: SYSTEM_TEMPLATE_PLAN_ID, diet: updatedDietLibrary, training: [] }]; });
      const { error } = await supabase.from('system').upsert({ id: 'diet_library', data: { diet: updatedDietLibrary } }, { onConflict: 'id' });
      if (error) throw error;
      alert(t(`✅ Plan "${exportName.trim()}" saved to Library!`));
      setShowExportModal(false); setExportName('');
    } catch (err) { console.error(err); alert(t("❌ Failed to export.")); }
    finally { setExporting(false); }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-fade-in">
      {/* Left Column */}
      <div className="space-y-6">
        {/* Macro Targets */}
        <div className="bg-zinc-900 rounded-2xl border border-white/6 p-6 shadow-xl">
          <h3 className="text-lg font-black text-white mb-4 flex items-center gap-2"><span className="text-amber-500">✨</span> {t("Daily Macro Targets")}</h3>
          <div className="grid grid-cols-2 gap-4 mb-4">
            <Field label={t("Calories")} type="number" value={targetCals} onChange={setTargetCals} placeholder="2000" />
            <Field label={t("Protein (g)")} type="number" value={targetP} onChange={setTargetP} placeholder="150" />
            <Field label={t("Carbs (g)")} type="number" value={targetC} onChange={setTargetC} placeholder="200" />
            <Field label={t("Fat (g)")} type="number" value={targetF} onChange={setTargetF} placeholder="65" />
          </div>
          <div className="mb-4">
            <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest mb-2 block">{t("Number of Meals")}</label>
            <div className="flex gap-2">
              {['3','4','5','6'].map(n => (
                <button key={n} onClick={() => setNumberOfMeals(n)} className={`flex-1 py-2.5 rounded-xl text-sm font-black transition-all border ${numberOfMeals === n ? 'bg-amber-500 text-slate-900 border-amber-500 shadow-lg shadow-amber-500/20' : 'bg-zinc-800 text-zinc-400 border-white/10 hover:border-amber-500/40'}`}>{n}</button>
              ))}
            </div>
          </div>
          <Field label={t("Preferences (Optional)")} value={preferences} onChange={setPreferences} placeholder={t("e.g. High protein, no dairy...")} />
        </div>

        {/* Custom Pantry */}
        <div className="bg-zinc-900 rounded-2xl border border-white/6 p-6 shadow-xl">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-lg font-black text-white flex items-center gap-2"><span>🛒</span> {t("Custom Pantry")}</h3>
              <p className="text-xs text-zinc-500 mt-1 max-w-[280px]">{customPantryEnabled ? t("Select which ingredients the AI can use.") : t("Disabled — AI uses the 15 most popular foods per category.")}</p>
            </div>
            <button onClick={() => setCustomPantryEnabled(!customPantryEnabled)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${customPantryEnabled ? 'bg-amber-500' : 'bg-zinc-700'}`}>
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${customPantryEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
            </button>
          </div>

          {customPantryEnabled && (
            <div className="space-y-4 animate-slide-up">
              {/* Pantry Mode Toggle */}
              <div className="flex gap-2">
                <button onClick={() => setPantryMode('strict')} className={`flex-1 py-2 rounded-lg text-xs font-bold border transition-all ${pantryMode === 'strict' ? 'bg-red-500/20 border-red-500/40 text-red-400' : 'bg-zinc-800 border-white/10 text-zinc-500 hover:text-white'}`}>
                  🔒 {t("Strict — Only these items")}
                </button>
                <button onClick={() => setPantryMode('complement')} className={`flex-1 py-2 rounded-lg text-xs font-bold border transition-all ${pantryMode === 'complement' ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400' : 'bg-zinc-800 border-white/10 text-zinc-500 hover:text-white'}`}>
                  ✨ {t("Complement with common foods")}
                </button>
              </div>
              <p className="text-[10px] text-zinc-600">
                {pantryMode === 'strict' ? t("The AI will ONLY use the items you select. Best for large pantries.") : t("The AI will prioritize your items but can also pick from common staples. Best for small pantries.")}
              </p>

              {/* Saved Pantries */}
              {savedPantries.length > 0 && (
                <div>
                  <p className="text-[10px] font-black uppercase tracking-widest text-zinc-500 mb-2">{t("Saved Pantries")}</p>
                  <div className="flex flex-wrap gap-2">
                    {savedPantries.map(sp => (
                      <div key={sp.id} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-800 border border-white/10 text-xs">
                        <button onClick={() => handleLoadPantry(sp)} className="text-amber-400 hover:text-amber-300 font-bold">{sp.name} ({sp.items.length})</button>
                        <button onClick={() => handleDeletePantry(sp.id)} className="text-zinc-600 hover:text-red-400 ml-1">✕</button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Search */}
              <div className="relative">
                <input type="text" placeholder={t("Search food database...")} className="w-full bg-black/40 border border-white/10 rounded-xl pl-10 pr-4 py-3 text-sm text-white focus:outline-none focus:border-amber-400" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500">🔍</span>
                {isSearching && <span className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 border-white/20 border-t-white animate-spin" />}
              </div>
              {searchQuery && searchResults.length > 0 && (
                <div className="bg-black border border-white/10 rounded-xl overflow-hidden shadow-2xl max-h-48 overflow-y-auto">
                  {searchResults.map(item => {
                    const isSel = customPantry.some(i => i.id === item.id);
                    return (<div key={item.id} onClick={() => togglePantryItem(item)} className={`px-4 py-2 text-sm cursor-pointer transition-colors flex items-center justify-between ${isSel ? 'bg-amber-500/10 text-amber-400' : 'hover:bg-white/5 text-zinc-300'}`}>
                      <div><span>{item.name_en}</span>{item.brand_name && <span className="text-xs text-zinc-500 ml-2">({item.brand_name})</span>}</div>
                      {isSel && <span>✓</span>}
                    </div>);
                  })}
                </div>
              )}

              {/* Selected Items */}
              {customPantry.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-zinc-500">{t("Active Pantry")} ({customPantry.length})</p>
                    <button onClick={() => setShowSavePantry(true)} className="text-[10px] font-bold text-amber-500 hover:text-amber-400 uppercase tracking-widest">💾 {t("Save Pantry")}</button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {customPantry.map(item => (
                      <span key={item.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-800 border border-white/10 text-xs text-white">
                        {item.name_en}
                        <button onClick={() => togglePantryItem(item)} className="text-zinc-500 hover:text-red-400">✕</button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Save Pantry Modal */}
              {showSavePantry && (
                <div className="bg-black/60 border border-amber-500/30 rounded-xl p-4 space-y-3">
                  <p className="text-sm font-bold text-white">{t("Name this pantry")}</p>
                  <input type="text" value={savePantryName} onChange={e => setSavePantryName(e.target.value)} placeholder={t("e.g. Cutting Phase, Ahmed's Pantry...")} className="w-full bg-zinc-900 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-400" autoFocus />
                  <div className="flex gap-2">
                    <Btn variant="ghost" onClick={() => setShowSavePantry(false)}>{t("Cancel")}</Btn>
                    <Btn onClick={handleSavePantry} disabled={!savePantryName.trim()}>{t("Save")}</Btn>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {errorMsg && <div className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-xl text-sm font-bold">{errorMsg}</div>}

        <Btn onClick={handleGenerate} disabled={loading || (!targetP && !targetC && !targetF && !targetCals)} className="w-full neon-border-green bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 py-4 text-base">
          {loading ? <span className="flex items-center justify-center gap-2"><span className="w-5 h-5 rounded-full border-2 border-emerald-500/20 border-t-emerald-400 animate-spin" />{t("Generating...")}</span> : <span className="flex items-center justify-center gap-2"><span>🚀</span> {t("Generate Full-Day Plan")}</span>}
        </Btn>
      </div>

      {/* Right Column: Results */}
      <div className="bg-zinc-900 rounded-2xl border border-white/6 p-6 shadow-xl flex flex-col">
        <h3 className="text-lg font-black text-white mb-4">{t("Generated Plan")}</h3>
        {loading ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center opacity-50 animate-pulse">
            <span className="text-4xl mb-3">🧠</span>
            <p className="text-sm font-bold text-amber-500">{t("ChatGPT is building your plan...")}</p>
            <p className="text-xs text-zinc-500 mt-1">{t("~10-15 seconds")}</p>
          </div>
        ) : generatedPlan ? (
          <div className="flex-1 space-y-4 overflow-y-auto" style={{ maxHeight: '70vh' }}>
            <div className="bg-black/40 rounded-xl border border-amber-500/30 p-4">
              <div className="flex items-start justify-between mb-3">
                <h4 className="text-lg font-black text-white">{generatedPlan.planName || 'AI Plan'}</h4>
                <div className="text-right"><span className="text-2xl font-black text-amber-500">{generatedPlan.totalCalories}</span><span className="text-xs text-zinc-500 ml-1">kcal</span></div>
              </div>
              <div className="flex gap-2 flex-wrap">
                <Tag color="blue">{generatedPlan.totalProtein}g P</Tag>
                <Tag color="green">{generatedPlan.totalCarbs}g C</Tag>
                <Tag color="pink">{generatedPlan.totalFat}g F</Tag>
                <Tag color="slate">{generatedPlan.meals?.length} meals</Tag>
              </div>
            </div>

            {generatedPlan.meals?.map((meal, mi) => (
              <div key={mi} className="bg-black/20 rounded-xl border border-white/8 overflow-hidden">
                <div className="px-4 py-3 border-b border-white/6 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-lg bg-amber-500/15 flex items-center justify-center text-xs font-black text-amber-500">{meal.time}</span>
                    <div><p className="text-sm font-black text-white">{meal.name}</p>{meal.notes && <p className="text-[10px] text-zinc-500">{meal.notes}</p>}</div>
                  </div>
                  <div className="text-right"><span className="text-sm font-black text-amber-400">{meal.calories}</span><span className="text-[10px] text-zinc-500 ml-1">kcal</span></div>
                </div>
                <div className="px-4 py-2 flex gap-2 border-b border-white/4">
                  <span className="text-[10px] font-bold text-blue-400">{meal.protein}g P</span><span className="text-[10px] text-zinc-600">•</span>
                  <span className="text-[10px] font-bold text-green-400">{meal.carbs}g C</span><span className="text-[10px] text-zinc-600">•</span>
                  <span className="text-[10px] font-bold text-pink-400">{meal.fat}g F</span>
                </div>
                <div className="px-4 py-2 space-y-1.5">
                  {meal.items?.map((it, ii) => (
                    <div key={ii} className="flex items-center justify-between py-1.5">
                      <div><span className="text-xs font-bold text-zinc-200">{it.item}</span><br/><span className="text-[10px] text-zinc-600">{it.protein}P • {it.carbs}C • {it.fat}F</span></div>
                      <span className="text-xs font-black text-amber-400">{it.grams}g</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}

            <div className="pt-4 flex gap-3 sticky bottom-0 bg-zinc-900 py-3">
              <Btn onClick={() => { setExportName(generatedPlan.planName || ''); setShowExportModal(true); }} className="flex-1">
                <span className="flex items-center justify-center gap-2"><span>📚</span> {t("Export to Library")}</span>
              </Btn>
              <Btn variant="outline" onClick={() => { navigator.clipboard.writeText(JSON.stringify(generatedPlan, null, 2)); alert(t("Copied!")); }}>{t("Copy JSON")}</Btn>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center opacity-30">
            <span className="text-4xl mb-3">🍽️</span>
            <p className="text-sm font-bold text-white">{t("No plan generated yet.")}</p>
            <p className="text-xs text-zinc-500">{t("Set your daily targets and hit generate.")}</p>
          </div>
        )}
      </div>

      {/* Export Name Modal */}
      {showExportModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in" onClick={() => setShowExportModal(false)}>
          <div className="bg-zinc-900 border border-white/10 rounded-2xl p-6 w-full max-w-sm shadow-2xl" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-black text-white mb-4">{t("Save to Library")}</h3>
            <Field label={t("Plan Name")} value={exportName} onChange={setExportName} placeholder={t("e.g. Ahmed's Cutting Plan")} />
            <div className="flex gap-2 mt-4">
              <Btn variant="ghost" onClick={() => setShowExportModal(false)}>{t("Cancel")}</Btn>
              <Btn onClick={handleExportToLibrary} disabled={exporting || !exportName.trim()}>{exporting ? t("Saving...") : t("Save to Library")}</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
