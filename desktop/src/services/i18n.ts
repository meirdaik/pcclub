import { useState, useEffect } from 'react';

export type LangCode = 'en' | 'ru' | 'kz';

const STORAGE_KEY = 'pcclub_lang';

const TRANSLATIONS: Record<LangCode, Record<string, string>> = {
  en: {
    terminalLocked: 'TERMINAL LOCKED • READY TO PLAY',
    playerAuth: 'PLAYER AUTHENTICATION',
    selectPackage: 'Select a session package and enter your credentials',
    startSession: 'START SESSION',
    callReception: 'CALL RECEPTION',
    adminUnlock: 'ADMIN UNLOCK',
    setup: 'SETUP',
    cashierMap: 'CASHIER MAP',
    gamesTab: '🎮 GAMES & LAUNCHERS',
    browserTab: '🌐 IN-APP BROWSER',
    barTab: '🍔 FOOD & BAR',
    tournamentsTab: '🏆 TOURNAMENTS',
    adminTab: '🔔 CALL ADMIN',
    specsTab: '⚙️ PC SPECS',
    lockExit: 'LOCK & EXIT',
    activeTime: 'ACTIVE SESSION TIME',
    payWallet: '💳 Pay from Club Wallet',
    payCashier: '🧾 Pay at Cashier / Post-Pay',
    clubCups: '🏆 CLUB CUPS',
    hallOfFame: '🏅 HALL OF FAME',
    reportHardware: '🚨 REPORT ISSUE / CALL ADMIN',
    submitTicket: 'DISPATCH TICKET & ALERT',
  },
  ru: {
    terminalLocked: 'ТЕРМИНАЛ ЗАБЛОКИРОВАН • ГОТОВ',
    playerAuth: 'АВТОРИЗАЦИЯ ИГРОКА',
    selectPackage: 'Выберите тариф и введите данные аккаунта',
    startSession: 'НАЧАТЬ СЕССИЮ',
    callReception: 'ВЫЗВАТЬ АДМИНА',
    adminUnlock: 'АДМИН ВХОД',
    setup: 'НАСТРОЙКИ',
    cashierMap: 'КАРТА ЗАЛА',
    gamesTab: '🎮 ИГРЫ И ЛАУНЧЕРЫ',
    browserTab: '🌐 БРАУЗЕР',
    barTab: '🍔 БАР И ЕДА',
    tournamentsTab: '🏆 ТУРНИРЫ',
    adminTab: '🔔 ПОМОЩЬ / ТИКЕТ',
    specsTab: '⚙️ ХАРАКТЕРИСТИКИ',
    lockExit: 'ВЫЙТИ И ЗАБЛОКИРОВАТЬ',
    activeTime: 'ОСТАВШЕЕСЯ ВРЕМЯ',
    payWallet: '💳 Оплата с кошелька',
    payCashier: '🧾 На кассе / Постоплата',
    clubCups: '🏆 ТУРНИРЫ КЛУБА',
    hallOfFame: '🏅 ЗАЛ СЛАВЫ',
    reportHardware: '🚨 СООБЩИТЬ О ПРОБЛЕМЕ / ТИКЕТ',
    submitTicket: 'ОТПРАВИТЬ ТИКЕТ АДМИНУ',
  },
  kz: {
    terminalLocked: 'ТЕРМИНАЛ БҰҒАТТАЛҒАН • ДАЙЫН',
    playerAuth: 'ОЙЫНШЫ АВТОРИЗАЦИЯСЫ',
    selectPackage: 'Тарифті таңдап, аккаунт деректерін енгізіңіз',
    startSession: 'СЕССИЯНЫ БАСТАУ',
    callReception: 'ӘКІМШІНІ ШАҚЫРУ',
    adminUnlock: 'ТЕХНИК КІРУІ',
    setup: 'БАПТАУ',
    cashierMap: 'ЗАЛ КАРТАСЫ',
    gamesTab: '🎮 ОЙЫНДАР',
    browserTab: '🌐 БРАУЗЕР',
    barTab: '🍔 БАР ЖӘНЕ ТАҒАМ',
    tournamentsTab: '🏆 ТУРНИРЛЕР',
    adminTab: '🔔 КӨМЕК / ТИКЕТ',
    specsTab: '⚙️ КОМПЬЮТЕР СИПАТЫ',
    lockExit: 'ШЫҒУ ЖӘНЕ БҰҒАТТАУ',
    activeTime: 'ҚАЛҒАН УАҚЫТ',
    payWallet: '💳 Әмияннан төлеу',
    payCashier: '🧾 Кассада төлеу',
    clubCups: '🏆 КЛУБ КУБОКТАРЫ',
    hallOfFame: '🏅 ДАҢҚ ЗАЛЫ',
    reportHardware: '🚨 АҚАУ ТУРАЛЫ ХАБАРЛАУ',
    submitTicket: 'ТИКЕТТІ ЖІБЕРУ',
  },
};

export function getSavedLang(): LangCode {
  try {
    const val = localStorage.getItem(STORAGE_KEY) as LangCode | null;
    if (val === 'en' || val === 'ru' || val === 'kz') return val;
  } catch {}
  return 'en';
}

export function setSavedLang(lang: LangCode): void {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
    window.dispatchEvent(new CustomEvent('pcclub:lang-change', { detail: lang }));
  } catch {}
}

export function useLanguage() {
  const [lang, setLangState] = useState<LangCode>(getSavedLang);

  useEffect(() => {
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<LangCode>).detail;
      if (detail) setLangState(detail);
    };
    window.addEventListener('pcclub:lang-change', onChange);
    return () => window.removeEventListener('pcclub:lang-change', onChange);
  }, []);

  const setLang = (next: LangCode) => {
    setLangState(next);
    setSavedLang(next);
  };

  const t = (key: string): string => TRANSLATIONS[lang]?.[key] || TRANSLATIONS.en[key] || key;

  return { lang, setLang, t };
}
