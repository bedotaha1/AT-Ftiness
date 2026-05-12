import React, { useState } from 'react';
import { generateDietPlan } from './deepseekService';
import { Btn, Field } from './App';
import { useTranslation } from './translations';

export function AiMealGenerator({ open, onClose, onApply }) {
  const { t } = useTranslation();
  
  const [calories, setCalories] = useState('2000');
  const [protein, setProtein] = useState('150');
  const [carbs, setCarbs] = useState('200');
  const [fat, setFat] = useState('65');
  const [preferences, setPreferences] = useState('');
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  if (!open) return null;

  async function handleGenerate() {
    setLoading(true);
    setError(null);
    try {
      const plan = await generateDietPlan({
        calories: parseInt(calories),
        protein: parseInt(protein),
        carbs: parseInt(carbs),
        fat: parseInt(fat),
        preferences
      });
      onApply(plan);
      onClose();
    } catch (err) {
      console.error("AI Generation Error", err);
      setError(err.message || "Failed to generate plan.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 overflow-y-auto animate-fade-in"
      style={{ background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(12px)' }}
      onClick={onClose}
    >
      <div
        className="relative rounded-2xl w-full max-w-lg animate-modal-enter overflow-hidden"
        style={{ background: '#111113', border: '1px solid rgba(245,158,11,0.2)', boxShadow: '0 25px 80px rgba(0,0,0,0.8), 0 0 40px rgba(245,158,11,0.1)' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="absolute top-0 left-0 right-0 h-1" style={{ background: 'linear-gradient(90deg, #F59E0B, #10B981)' }} />
        
        <div className="px-6 py-5 border-b border-white/6 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-black text-white flex items-center gap-2">
              <span className="text-amber-500">✨</span> {t("Auto-Gen AI Meal Plan")}
            </h3>
            <p className="text-xs text-zinc-500 mt-1">{t("Powered by ChatGPT")}</p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-white hover:bg-white/5 transition"
          >
            ✕
          </button>
        </div>

        <div className="px-6 py-5 space-y-4">
          {error && (
            <div className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-xl text-sm font-bold">
              {error}
            </div>
          )}
          
          <div className="grid grid-cols-2 gap-4">
            <Field label={t("Target Calories")} type="number" value={calories} onChange={setCalories} />
            <Field label={t("Target Protein (g)")} type="number" value={protein} onChange={setProtein} />
            <Field label={t("Target Carbs (g)")} type="number" value={carbs} onChange={setCarbs} />
            <Field label={t("Target Fat (g)")} type="number" value={fat} onChange={setFat} />
          </div>

          <Field
            label={t("Dietary Preferences & Notes")}
            value={preferences}
            onChange={setPreferences}
            placeholder={t("e.g. High protein, no dairy, prefer chicken over fish...")}
          />

        </div>

        <div className="px-6 py-5 bg-black/40 border-t border-white/6 flex justify-end gap-3">
          <Btn variant="ghost" onClick={onClose} disabled={loading}>{t("Cancel")}</Btn>
          <Btn onClick={handleGenerate} disabled={loading}>
            {loading ? (
              <span className="flex items-center gap-2">
                <span className="w-4 h-4 rounded-full border-2 border-white/20 border-t-white animate-spin" />
                {t("Generating...")}
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <span>✨</span> {t("Generate Plan")}
              </span>
            )}
          </Btn>
        </div>
      </div>
    </div>
  );
}
