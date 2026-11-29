import { useEffect, useState } from 'react';

export type LangCode = 'en' | 'ru' | 'kz';

const STORAGE_KEY = 'pcclub_admin_lang';

const TRANSLATIONS: Record<LangCode, Record<string, string>> = {
  en: {
    players: 'Players',
    promos: 'Promos',
    cups: 'Cups',
    stock: 'Stock',
    tickets: 'Tickets',
    tariffs: 'Tariffs',
    analytics: 'Analytics',
    bar: 'Bar',
    broadcast: 'Broadcast',
    shift: 'Shift',
    lock: 'Lock',
    totalStations: 'TOTAL STATIONS',
    readyFree: 'READY (FREE)',
    activeBusy: 'ACTIVE / BUSY',
    reserved: 'RESERVED',
    alerts: 'ALERTS',
    offline: 'OFFLINE',
    occupancy: 'ARENA OCCUPANCY',
  },
  ru: {
    players: 'Игроки',
    promos: 'Промо',
    cups: 'Турниры',
    stock: 'Склад',
    tickets: 'Тикеты',
    tariffs: 'Тарифы',
    analytics: 'Аналитика',
    bar: 'Бар',
    broadcast: 'Оповещ.',
    shift: 'Смена',
    lock: 'Блок.',
    totalStations: 'ВСЕГО ПК',
    readyFree: 'СВОБОДНЫ',
    activeBusy: 'ЗАНЯТЫ',
    reserved: 'БРОНЬ',
    alerts: 'ВЫЗОВЫ',
    offline: 'ОФФЛАЙН',
    occupancy: 'ЗАГРУЗКА ЗАЛА',
  },
  kz: {
    players: 'Ойыншылар',
    promos: 'Промо',
    cups: 'Турнир',
    stock: 'Қойма',
    tickets: 'Тикеттер',
    tariffs: 'Тарифтер',
    analytics: 'Аналитика',
    bar: 'Бар',
    broadcast: 'Хабарлау',
    shift: 'Ауысым',
    lock: 'Құлып',
    totalStations: 'БАРЛЫҚ ДК',
    readyFree: 'БОС ОРЫН',
    activeBusy: 'БЕЛСЕНДІ',
    reserved: 'БРОНЬ',
    alerts: 'ДАБЫЛДАР',
    offline: 'ЖЕЛІДЕН ТЫС',
    occupancy: 'ЗАЛ ЖҮКТЕМЕСІ',
  },
};

export function getSavedAdminLang(): LangCode {
  try {
    const val = localStorage.getItem(STORAGE_KEY) as LangCode | null;
    if (val === 'en' || val === 'ru' || val === 'kz') return val;
  } catch {}
  return 'en';
}

export function useAdminLanguage() {
  const [lang, setLangState] = useState<LangCode>(getSavedAdminLang);

  useEffect(() => {
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<LangCode>).detail;
      if (detail) setLangState(detail);
    };
    window.addEventListener('pcclub:admin-lang', onChange);
    return () => window.removeEventListener('pcclub:admin-lang', onChange);
  }, []);

  const setLang = (next: LangCode) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
      window.dispatchEvent(new CustomEvent('pcclub:admin-lang', { detail: next }));
    } catch {}
  };

  const t = (key: string): string => TRANSLATIONS[lang]?.[key] || TRANSLATIONS.en[key] || key;

  return { lang, setLang, t };
}
