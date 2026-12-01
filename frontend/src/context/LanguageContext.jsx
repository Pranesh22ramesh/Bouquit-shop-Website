import React, { createContext, useContext, useEffect, useState } from 'react';

const storageKey = 'petals-language';
const LanguageContext = createContext(null);

function storedLanguage() {
  try {
    return localStorage.getItem(storageKey) === 'ta' ? 'ta' : 'en';
  } catch {
    return 'en';
  }
}

export function LanguageProvider({ children }) {
  const [preference, setLanguage] = useState(storedLanguage);
  const [tamil, setTamil] = useState(null);
  const language = preference === 'ta' && tamil ? 'ta' : 'en';
  useEffect(() => {
    if (preference !== 'ta' || tamil) return;
    let active = true;
    import('./tamil.json')
      .then(({ default: messages }) => { if (active) setTamil(messages); })
      .catch(() => { if (active) setLanguage('en'); });
    return () => { active = false; };
  }, [preference, tamil]);

  useEffect(() => {
    document.documentElement.lang = language;
    try { localStorage.setItem(storageKey, preference); } catch { /* The preference still applies to this visit. */ }
  }, [language, preference]);

  function t(message, values = {}) {
    if (typeof message !== 'string') return message;
    const template = language === 'ta' && Object.hasOwn(tamil, message) ? tamil[message] : message;
    return template.replace(/\{(\w+)\}/gu, (match, key) => Object.hasOwn(values, key) ? values[key] : match);
  }

  return <LanguageContext.Provider value={{ language, setLanguage, t }}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}
