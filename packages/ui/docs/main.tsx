import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '../src/styles/globals.css';
import { ThemeProvider, ToastProvider, TooltipProvider } from '../src';
import { WorkbenchApp } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider defaultTheme="dark">
      <TooltipProvider>
        <ToastProvider>
          <WorkbenchApp />
        </ToastProvider>
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>,
);
