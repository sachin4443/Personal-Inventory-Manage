import { UpdateNotice } from './UpdateNotice';
import { StepUpHost } from './StepUp';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AppProvider } from './store';
import { ToastProvider, ConfirmProvider, Spinner } from './ui';
import App from './App';
import './fonts.css';
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-700.css';
import './styles.css';
import './brand.css';
import './glass.css';
import './mobile.css';
import './ui-motion.css';
import './admin-ux.css';
import './editorial.css';
import './footer.css';
import './hero.css';
import './collector.css';
import './luxe.css';
import './assistant.css';
import './type.css';
import { getLang, onLangChange, applyHtml, loadDict } from './lib/i18n';
// the Hindi font only for Hindi: its own small CSS file, fetched the first time the language is Hindi
const hiFont = (l) => { if (l === 'hi') import('./fonts-hi.css'); };
hiFont(getLang());
onLangChange(hiFont);
import OfflineBar from './lib/Offline';
import { FeedbackHost } from './lib/Feedback';
import { installPressHaptics } from './native';

installPressHaptics();

/* the chosen shop language: changing it redraws the app in that language (the address and the cart stay) */
function LangRoot({ children }) {
  const [lang, setLang] = React.useState(getLang);
  React.useEffect(() => { applyHtml(); return onLangChange(setLang); }, []);
  return <React.Fragment key={lang}>{children}</React.Fragment>;
}

const start = () => createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {/* router 7 would change pages inside a React transition (old page kept on screen, no spinner, until the next
        page's code has loaded): off, so a tap changes the page at once like before the upgrade */}
    <BrowserRouter useTransitions={false}>
      <ToastProvider>
        <ConfirmProvider>
          <AppProvider>
            <React.Suspense fallback={<div className="boot"><Spinner /></div>}>
              <LangRoot><App /></LangRoot>
            </React.Suspense>
            <StepUpHost />
            <UpdateNotice />
            <OfflineBar />
            <FeedbackHost />
          </AppProvider>
        </ConfirmProvider>
      </ToastProvider>
    </BrowserRouter>
  </React.StrictMode>
);
// Hindi / Hinglish: their words are a separate small file; the first screen waits for it (never a flash of English)
if (getLang() === 'en') start(); else loadDict().then(start, start);
// AI agents in the browser (WebMCP): read-only shop tools, downloaded only where the browser supports it
if (typeof navigator !== 'undefined' && navigator.modelContext) import('./lib/webmcp').then((m) => m.registerTools(), () => {});

if ('serviceWorker' in navigator && window.location.protocol === 'https:' && !window.SHNative) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
