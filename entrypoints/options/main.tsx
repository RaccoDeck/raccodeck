import React from 'react';
import { createRoot } from 'react-dom/client';
import { OptionsApp } from '../../src/ui/components/OptionsApp';
import { initializeLocale } from '../../src/ui/i18n';
import { initializeTheme } from '../../src/ui/theme';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Missing #root element for options');
}

function render(): void {
  createRoot(rootElement!).render(
    <React.StrictMode>
      <OptionsApp />
    </React.StrictMode>,
  );
}

void Promise.all([
  initializeLocale({ document, surface: 'options' }),
  initializeTheme({ document, surface: 'options' }),
]).then(render, render);
