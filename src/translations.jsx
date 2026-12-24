import React, { createContext, useState, useEffect, useContext } from 'react';
import { finalArDict as arDict } from './generatedTranslations.js';

const LanguageContext = createContext();

export function LanguageProvider({ children }) {
  const [lang, setLang] = useState(localStorage.getItem('at_lang') || 'en');

  function changeLanguage(newLang) {
    setLang(newLang);
    localStorage.setItem('at_lang', newLang);
    if (newLang === 'ar') {
      document.documentElement.dir = 'rtl';
      document.documentElement.lang = 'ar';
    } else {
      document.documentElement.dir = 'ltr';
      document.documentElement.lang = 'en';
    }
  }

  useEffect(() => {
    changeLanguage(lang);
  }, []);

  function t(englishStr) {
    if (!englishStr) return '';
    if (typeof englishStr !== 'string') return englishStr;
    if (lang === 'ar') {
      return arDict[englishStr] || englishStr;
    }
    return englishStr;
  }

  // Translate a template key, then substitute {placeholders}.
  // Keeps Arabic word order intact: fmt('Day {n}', { n: 4 })
  function fmt(key, vars) {
    let s = t(key);
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        s = s.split(`{${k}}`).join(String(v));
      }
    }
    return s;
  }

  return (
    <LanguageContext.Provider value={{ lang, changeLanguage, t, fmt }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useTranslation() {
  return useContext(LanguageContext);
}
