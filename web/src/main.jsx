import { UpdateNotice } from './UpdateNotice';
import { StepUpHost } from './StepUp';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AppProvider } from './store';
import { ToastProvider, ConfirmProvider, Spinner } from './ui';
import App from './App';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/inter/latin-800.css';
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
import '@fontsource/noto-sans-devanagari/devanagari-400.css';
import '@fontsource/noto-sans-devanagari/devanagari-700.css';
import { getLang, onLangChange, applyHtml } from './lib/i18n';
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

createRoot(document.getElementById('root')).render(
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

if ('serviceWorker' in navigator && window.location.protocol === 'https:' && !window.SHNative) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
