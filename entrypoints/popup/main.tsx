import { createRoot } from 'react-dom/client';
import { PopupApp } from '../../src/ui/components/PopupApp';
import { initializeLocale } from '../../src/ui/i18n';
import { initializeTheme } from '../../src/ui/theme';
import './main.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Missing #root element for popup');
}

function render(): void {
  createRoot(rootElement!).render(<PopupApp />);
}

void Promise.all([
  initializeLocale({ document, surface: 'popup' }),
  initializeTheme({ document, surface: 'popup' }),
]).then(render, render);
