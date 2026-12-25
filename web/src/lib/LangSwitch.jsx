import React from 'react';
import { Languages } from 'lucide-react';
import { LANGS, getLang, setLang, t } from './i18n';

/** English / हिंदी / Hinglish. The choice is remembered in this browser. */
export function LangSwitch({ compact, className = '' }) {
  const cur = getLang();
  if (compact) {
    return (
      <label className={'lang-pick ' + className} title={t('Language')}>
        <Languages size={16} aria-hidden="true" />
        <select value={cur} onChange={(e) => setLang(e.target.value)} aria-label={t('Language')}>
          {LANGS.map((l) => <option key={l.id} value={l.id} lang={l.html}>{l.label}</option>)}
        </select>
      </label>
    );
  }
  return (
    <div className={'lang-seg ' + className} role="radiogroup" aria-label={t('Language')}>
      {LANGS.map((l) => (
        <button key={l.id} type="button" role="radio" aria-checked={cur === l.id} lang={l.html} className={cur === l.id ? 'on' : ''} onClick={() => setLang(l.id)}>{l.label}</button>
      ))}
    </div>
  );
}
