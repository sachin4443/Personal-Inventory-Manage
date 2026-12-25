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

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <ConfirmProvider>
          <AppProvider>
            <React.Suspense fallback={<div className="boot"><Spinner /></div>}>
              <App />
            </React.Suspense>
            <StepUpHost />
            <UpdateNotice />
          </AppProvider>
        </ConfirmProvider>
      </ToastProvider>
    </BrowserRouter>
  </React.StrictMode>
);

if ('serviceWorker' in navigator && window.location.protocol === 'https:' && !window.SHNative) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
