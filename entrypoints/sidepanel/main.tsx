import React from 'react';
import { createRoot } from 'react-dom/client';
import { PopupApp } from '../../src/ui/components/PopupApp';
import { initializeLocale } from '../../src/ui/i18n';
import { initializeTheme } from '../../src/ui/theme';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Missing #root element for side panel');
}

function render(): void {
  createRoot(rootElement!).render(
    <React.StrictMode>
      <PopupApp surface="sidepanel" />
    </React.StrictMode>,
  );
}

void Promise.all([
  initializeLocale({ document, surface: 'sidepanel' }),
  initializeTheme({ document, surface: 'sidepanel' }),
]).then(render, render);
