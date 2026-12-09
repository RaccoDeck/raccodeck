import React from 'react';
import { createRoot } from 'react-dom/client';
import { ShowcasePage } from '../../src/ui/components/ShowcasePage';
import { initializeLocale } from '../../src/ui/i18n';
import { initializeTheme } from '../../src/ui/theme';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Missing #root element for showcase');
}

function render(): void {
  createRoot(rootElement!).render(
    <React.StrictMode>
      <ShowcasePage />
    </React.StrictMode>,
  );
}

void Promise.all([
  initializeLocale({ document, surface: 'showcase' }),
  initializeTheme({ document, surface: 'showcase' }),
]).then(render, render);
