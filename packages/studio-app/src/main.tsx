import { ThemeProvider, ToastProvider, TooltipProvider } from '@orbisloom/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import './styles/app.css';
import { App } from './App';
import { I18nProvider } from './i18n';

createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <I18nProvider defaultLocale="zh-CN">
      <ThemeProvider defaultTheme="dark">
        <TooltipProvider delayDuration={320}>
          <ToastProvider>
            <App />
          </ToastProvider>
        </TooltipProvider>
      </ThemeProvider>
    </I18nProvider>
  </StrictMode>,
);
