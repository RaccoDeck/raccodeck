import { useSyncExternalStore } from 'react';
import {
  formatDate,
  formatNumber,
  getLocaleSnapshot,
  setLocalePreference,
  subscribeToLocale,
  translate,
  translatePlural,
} from './i18n';

export function useLocale() {
  return useSyncExternalStore(
    subscribeToLocale,
    getLocaleSnapshot,
    getLocaleSnapshot,
  );
}

export function useI18n() {
  const locale = useLocale();
  return {
    ...locale,
    formatDate,
    formatNumber,
    setLocalePreference,
    t: translate,
    translatePlural,
  };
}
