import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Play, Sparkles, Flame, Clock, PlusCircle, PauseCircle, CreditCard, Crown } from 'lucide-react';
import { SessionInfo, GameItem, MenuItem, CartItem, SystemStats, StationOrder, LoyaltyProfile } from '../types';
import { socketService } from '../services/socket';
import { getAppConfig } from '../services/config';
import GameCard3D from '../components/GameCard3D';
import KaspiTopUpModal from '../components/KaspiTopUpModal';
import SessionReceiptModal from '../components/SessionReceiptModal';
import TournamentsTab from '../components/TournamentsTab';
import ParallaxBackground from '../components/ParallaxBackground';
import { useLanguage, LangCode } from '../services/i18n';
import { useArenaTheme, THEME_SWATCHES } from '../services/theme';
import { cyberSfx } from '../services/sfx';

interface DashboardProps {
  session: SessionInfo;
  onSessionEnd: () => void;
  onUpdateSession?: (patch: Partial<SessionInfo>) => void;
}

type TabType = 'games' | 'browser' | 'bar' | 'tournaments' | 'admin' | 'system';

const SENET_GAMES: GameItem[] = [
  {
    id: 'steam',
    name: 'Steam',
    category: 'Steam',
    icon: '🎮',
    exePath: 'C:\\Program Files (x86)\\Steam\\steam.exe',
    uriScheme: 'steam://open/main',
    popular: true,
  },
  {
    id: 'cs2',
    name: 'Counter-Strike 2',
    category: 'Shooter',
    icon: '🎯',
    exePath: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe',
    uriScheme: 'steam://rungameid/730',
    popular: true,
  },
  {
    id: 'dota2',
    name: 'Dota 2',
    category: 'MOBA',
    icon: '🛡️',
    exePath: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\bin\\win64\\dota2.exe',
    uriScheme: 'steam://rungameid/570',
    popular: true,
  },
  {
    id: 'valorant',
    name: 'Valorant',
    category: 'Shooter',
    icon: '⚡',
    exePath: 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe',
    popular: true,
  },
  {
    id: 'apex',
    name: 'Apex Legends',
    category: 'Shooter',
    icon: '🔥',
    exePath: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Apex Legends\\r5apex.exe',
    uriScheme: 'steam://rungameid/1172470',
    popular: true,
  },
  {
    id: 'pubg',
    name: 'PUBG: Battlegrounds',
    category: 'Shooter',
    icon: '🪖',
    exePath: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\PUBG\\TslGame\\Binaries\\Win64\\TslGame.exe',
    uriScheme: 'steam://rungameid/578080',
    popular: true,
  },
  {
    id: 'cyberpunk',
    name: 'Cyberpunk 2077',
    category: 'Popular',
    icon: '🤖',
    exePath: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe',
    uriScheme: 'steam://rungameid/1091500',
    popular: false,
  },
  {
    id: 'browser_app',
    name: 'In-Kiosk Web Browser',
    category: 'App',
    icon: '🌐',
    exePath: 'internal_browser',
    isWebEmbed: true,
    embedUrl: 'https://www.google.com',
    popular: true,
  },
  {
    id: 'youtube_app',
    name: 'YouTube Media',
    category: 'App',
    icon: '▶️',
    exePath: 'internal_browser',
    isWebEmbed: true,
    embedUrl: 'https://www.youtube.com',
    popular: true,
  },
  {
    id: 'twitch_app',
    name: 'Twitch TV',
    category: 'App',
    icon: '🟣',
    exePath: 'internal_browser',
    isWebEmbed: true,
    embedUrl: 'https://www.twitch.tv',
    popular: false,
  },
  {
    id: 'speedtest',
    name: 'Network Speed Test',
    category: 'App',
    icon: '⚡',
    exePath: 'internal_browser',
    isWebEmbed: true,
    embedUrl: 'https://fast.com',
    popular: false,
  },
  {
    id: 'discord',
    name: 'Discord Voice',
    category: 'App',
    icon: '🎧',
    exePath: 'C:\\Users\\Admin\\AppData\\Local\\Discord\\Update.exe',
    uriScheme: 'https://discord.com/app',
    isWebEmbed: true,
    embedUrl: 'https://discord.com/app',
    popular: true,
  },
  {
    id: 'telegram',
    name: 'Telegram Web',
    category: 'App',
    icon: '✈️',
    exePath: 'internal_browser',
    isWebEmbed: true,
    embedUrl: 'https://web.telegram.org',
    popular: false,
  },
];

const SENET_MENU: MenuItem[] = [
  {
    id: 'redbull',
    name: 'Red Bull Energy 250ml',
    category: 'Drinks',
    priceKzt: 1200,
    imageEmoji: '🥫',
    description: 'Ice cold original Austrian energy drink',
  },
  {
    id: 'monster_ultra',
    name: 'Monster Energy Ultra White',
    category: 'Drinks',
    priceKzt: 1400,
    imageEmoji: '⚡',
    description: 'Zero calories, crisp refreshing citrus flavor',
  },
  {
    id: 'cola_ice',
    name: 'Coca-Cola Classic (0.5L)',
    category: 'Drinks',
    priceKzt: 600,
    imageEmoji: '🥤',
    description: 'Chilled glass bottle with ice',
  },
  {
    id: 'sandwich',
    name: 'SENET Club Sandwich',
    category: 'Hot Meals',
    priceKzt: 2400,
    imageEmoji: '🥪',
    description: 'Toasted bread, grilled chicken, bacon, cheddar, fries',
  },
  {
    id: 'nuggets',
    name: 'Crispy Chicken Nuggets (9 pcs)',
    category: 'Hot Meals',
    priceKzt: 1900,
    imageEmoji: '🍗',
    description: 'Served with signature garlic cheese sauce',
  },
  {
    id: 'pringles',
    name: 'Pringles Sour Cream & Onion',
    category: 'Snacks',
    priceKzt: 1500,
    imageEmoji: '🥔',
    description: 'Classic stackable crisps (165g)',
  },
  {
    id: 'combo_gamer',
    name: 'PRO GAMER NIGHT COMBO',
    category: 'Combos',
    priceKzt: 3500,
    imageEmoji: '👑',
    description: 'Club Sandwich + Red Bull + Pringles Pack',
  },
];

// Helper to normalize entered URLs and auto-route Telegram
function normalizeBrowserUrl(raw: string): string {
  const url = raw.trim();
  if (!url) return 'https://www.google.com';

  if (/^https?:\/\//i.test(url)) {
    if (/^https?:\/\/web\.telegram\.org\/?$/i.test(url)) {
      return 'https://web.telegram.org/a/';
    }
    return url;
  }

  if (/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+/i.test(url) && !url.includes(' ')) {
    if (/^web\.telegram\.org\/?$/i.test(url)) {
      return 'https://web.telegram.org/a/';
    }
    return `https://${url}`;
  }

  return `https://www.google.com/search?q=${encodeURIComponent(url)}`;
}

const CHROME_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

function KioskWebview({ url }: { url: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const webviewRef = useRef<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    containerRef.current.innerHTML = '';

    const webview = document.createElement('webview') as any;
    webview.setAttribute('src', url);
    webview.setAttribute('partition', 'persist:senet_browser');
    webview.setAttribute('useragent', CHROME_USER_AGENT);
    webview.setAttribute('allowpopups', 'true');
    webview.style.width = '100%';
    webview.style.height = '100%';
    webview.style.flex = '1';
    webview.style.border = 'none';
    webview.style.display = 'flex';
    webview.style.backgroundColor = '#0e1224';

    webview.addEventListener('did-start-loading', () => {
      setIsLoading(true);
      setLoadError(null);
    });
    webview.addEventListener('did-stop-loading', () => {
      setIsLoading(false);
    });
    webview.addEventListener('did-fail-load', (e: any) => {
      setIsLoading(false);
      if (e.errorCode !== -3 && e.errorCode !== 0) {
        setLoadError(`Failed to load page (${e.errorDescription || 'Connection error'}). Try reloading or opening in Chrome.`);
      }
    });

    containerRef.current.appendChild(webview);
    webviewRef.current = webview;

    return () => {
      if (containerRef.current) {
        containerRef.current.innerHTML = '';
      }
      webviewRef.current = null;
    };
  }, [url]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', flex: 1, display: 'flex', flexDirection: 'column' }}>
      {isLoading && (
        <div style={styles.browserLoadingBar}>
          <div style={styles.browserLoadingProgress} />
        </div>
      )}
      {loadError && (
        <div style={styles.browserErrorOverlay}>
          <div style={{ color: '#ff4d88', fontWeight: 'bold', fontSize: '13px' }}>
            ⚠️ {loadError}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={() => webviewRef.current?.reload()}
              className="cyber-button secondary"
              style={{ padding: '6px 12px', fontSize: '11px' }}
            >
              🔄 Retry
            </button>
            <button
              type="button"
              onClick={() => {
                if (window.electronAPI?.openExternal) {
                  window.electronAPI.openExternal(url);
                } else {
                  window.open(url, '_blank');
                }
              }}
              className="cyber-button"
              style={{ padding: '6px 12px', fontSize: '11px' }}
            >
              🌐 Open in Chrome
            </button>
          </div>
        </div>
      )}
      <div ref={containerRef} style={{ width: '100%', height: '100%', flex: 1, display: 'flex' }} />
    </div>
  );
}

function BrowserFallbackView({ url }: { url: string }) {
  return (
    <div style={styles.browserWebFallback}>
      <div className="glass-panel" style={styles.browserNoticeCard}>
        <div style={{ fontSize: '36px', marginBottom: '12px' }}>🌐</div>
        <h3 style={{ color: '#00f0ff', margin: '0 0 10px 0', fontSize: '18px', fontFamily: '"Orbitron", sans-serif' }}>
          WEB BROWSER PREVIEW MODE
        </h3>
        <p style={{ color: '#cbd5e1', fontSize: '13px', maxWidth: '540px', margin: '0 auto 16px auto', lineHeight: 1.6 }}>
          You are currently previewing in a regular web browser (Chrome / Edge).
          Platforms like <strong>Telegram</strong>, <strong>Discord</strong>, and <strong>YouTube</strong> enforce browser security policies (<code>X-Frame-Options: SAMEORIGIN</code>) preventing display inside standard web iframes.
        </p>
        <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', marginBottom: '20px' }}>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="cyber-button"
            style={{ textDecoration: 'none', padding: '12px 24px', fontSize: '13px' }}
          >
            Open in New Browser Tab ↗
          </a>
        </div>
        <div style={{ borderTop: '1px solid #1e243b', paddingTop: '14px', color: '#94a3b8', fontSize: '12px' }}>
          💡 <strong>To test the embedded in-app browser with full bypass:</strong><br />
          Launch the desktop kiosk application: <code style={{ color: '#00ff88', background: '#070913', padding: '2px 6px', borderRadius: '4px' }}>npm run electron:dev</code> or run <code style={{ color: '#00ff88', background: '#070913', padding: '2px 6px', borderRadius: '4px' }}>release\win-unpacked\PC Club Kiosk.exe</code>.
        </div>
      </div>
    </div>
  );
}

export default function Dashboard({ session, onSessionEnd, onUpdateSession }: DashboardProps) {
  const config = getAppConfig();
  const pcLabel = config.pcLabel;
  const pcId = config.pcId;
  const serverUrl = config.serverUrl;

  const { lang, setLang, t } = useLanguage();
  const { theme, setTheme } = useArenaTheme();
  const [muted, setMuted] = useState(cyberSfx.isMuted());
  const [ticketCategory, setTicketCategory] = useState<'Peripherals' | 'Audio' | 'Display' | 'Network' | 'Hardware'>('Peripherals');
  const [ticketPriority, setTicketPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('MEDIUM');
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [receiptExitConfirm, setReceiptExitConfirm] = useState(false);
  const [tickerItems, setTickerItems] = useState<Array<{ tag: string; text: string }>>([]);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('pcclub_fav_games') || '["cs2","dota2"]');
      return Array.isArray(saved) ? saved : ['cs2', 'dota2'];
    } catch {
      return ['cs2', 'dota2'];
    }
  });

  const toggleFavoriteGame = (gameId: string) => {
    cyberSfx.playClick();
    setFavoriteIds((prev) => {
      const next = prev.includes(gameId)
        ? prev.filter((id) => id !== gameId)
        : [...prev, gameId];
      try {
        localStorage.setItem('pcclub_fav_games', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const [secondsLeft, setSecondsLeft] = useState<number>(session.remainingSeconds);
  const [activeTab, setActiveTab] = useState<TabType>('games');
  const [isMiniHud, setIsMiniHud] = useState(false);
  const [launchToast, setLaunchToast] = useState<string | null>(null);
  const [hoveredGame, setHoveredGame] = useState<GameItem | null>(null);
  const [runningGameId, setRunningGameId] = useState<string | null>(null);
  const [gameCategoryFilter, setGameCategoryFilter] = useState<string>('all');
  const [showExtendPopover, setShowExtendPopover] = useState(false);
  const [extending, setExtending] = useState(false);
  const [showKaspiModal, setShowKaspiModal] = useState(false);
  const [loyalty, setLoyalty] = useState<LoyaltyProfile | null>(null);
  const [menuItems, setMenuItems] = useState<MenuItem[]>(SENET_MENU);

  // Embedded in-system browser state
  const [browserUrl, setBrowserUrl] = useState<string>('https://www.youtube.com');
  const [inputUrl, setInputUrl] = useState<string>('https://www.youtube.com');

  // Food bar cart & live order tracker
  const [cart, setCart] = useState<CartItem[]>([]);
  const [barPayFromBalance, setBarPayFromBalance] = useState<boolean>(true);
  const [stationOrders, setStationOrders] = useState<StationOrder[]>([]);
  const [orderFeedback, setOrderFeedback] = useState<string | null>(null);

  // Call admin
  const [adminReason, setAdminReason] = useState<string>('Technical assistance');
  const [adminMessage, setAdminMessage] = useState<string>('');
  const [adminFeedback, setAdminFeedback] = useState<string | null>(null);

  // System stats
  const [systemStats, setSystemStats] = useState<SystemStats | null>(null);

  // Low-time warning notification state
  const [lowTimeAlert, setLowTimeAlert] = useState<string | null>(null);
  const warned300 = useRef(false);
  const warned60 = useRef(false);

  // Live Chat with Admin
  const [chatMessages, setChatMessages] = useState<Array<{ id: string; sender: string; text: string; timestamp: number }>>([
    {
      id: 'welcome',
      sender: 'Club Admin',
      text: `Hello ${session.username}! Need snacks, drinks, or assistance? Send us a message below.`,
      timestamp: Date.now(),
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const chatBottomRef = useRef<HTMLDivElement>(null);

  const playAlertTone = (freq = 750, count = 2) => {
    if (cyberSfx.isMuted()) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      for (let i = 0; i < count; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.22);
        gain.gain.setValueAtTime(0.25, ctx.currentTime + i * 0.22);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + i * 0.22 + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.22);
        osc.stop(ctx.currentTime + i * 0.22 + 0.16);
      }
    } catch {
      // Audio autoplay may be muted
    }
  };

  // Low-time warning checks at 300s (5m) and 60s (1m)
  useEffect(() => {
    if (secondsLeft <= 300 && secondsLeft > 60 && !warned300.current) {
      warned300.current = true;
      playAlertTone(700, 2);
      setLowTimeAlert('⚠️ 5 MINUTES REMAINING — Please top up balance via mobile app or cashier to avoid session termination!');
    } else if (secondsLeft <= 60 && secondsLeft > 0 && !warned60.current) {
      warned60.current = true;
      playAlertTone(950, 3);
      setLowTimeAlert('🚨 1 MINUTE REMAINING — Station locking soon! Active games will close.');
    }
  }, [secondsLeft]);

  // Sync timer when server updates remainingSeconds (e.g. EXTEND / RESUME)
  useEffect(() => {
    setSecondsLeft(session.remainingSeconds);
    window.electronAPI?.updateHudState?.({
      pcLabel,
      remainingSeconds: session.remainingSeconds,
      username: session.username,
    });
  }, [session.remainingSeconds, pcLabel, session.username]);

  // Stable 1-second session countdown (freezes when paused; never recreates interval per tick)
  const sessionEndRef = useRef(onSessionEnd);
  sessionEndRef.current = onSessionEnd;
  const secondsRef = useRef(secondsLeft);
  secondsRef.current = secondsLeft;

  useEffect(() => {
    if (session.isPaused) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          sessionEndRef.current();
          return 0;
        }
        const next = prev - 1;
        // Silently sync remaining seconds into heartbeat telemetry every 5s
        if (next % 5 === 0) {
          socketService.updateSessionTelemetry('ACTIVE', next, undefined, undefined, false);
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [session.isPaused]);

  const loadStationOrders = useCallback(() => {
    fetch(`${serverUrl}/api/pc/${pcId}/orders`)
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => {
        if (Array.isArray(rows)) setStationOrders(rows);
      })
      .catch(() => {});
  }, [serverUrl, pcId]);

  const loadLoyalty = useCallback(() => {
    if (!session.username) return;
    fetch(`${serverUrl}/api/pc/${pcId}/loyalty/${encodeURIComponent(session.username)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && data.tier) {
          setLoyalty(data);
        }
      })
      .catch(() => {});
  }, [serverUrl, pcId, session.username]);

  const loadLiveBarMenu = useCallback(() => {
    fetch(`${serverUrl}/api/bar/menu`)
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => {
        if (Array.isArray(rows) && rows.length > 0) {
          setMenuItems(
            rows.map((p: any) => ({
              id: String(p.id),
              name: p.name,
              category: p.category || 'Snacks',
              priceKzt: Number(p.price_kzt) || 0,
              imageEmoji: p.emoji || '🥤',
              description: p.description || '',
              stockQty: typeof p.stock_qty === 'number' ? p.stock_qty : undefined,
              lowStock: Boolean(p.low_stock),
              inStock: p.in_stock !== undefined ? Boolean(p.in_stock) : true,
            })),
          );
        }
      })
      .catch(() => {});
  }, [serverUrl]);

  useEffect(() => {
    loadStationOrders();
    loadLoyalty();
    loadLiveBarMenu();
    const fetchTicker = () => {
      fetch(`${serverUrl}/api/arena/ticker`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (Array.isArray(data?.items)) setTickerItems(data.items);
        })
        .catch(() => {});
    };
    fetchTicker();
    const tmr = setInterval(fetchTicker, 30000);
    return () => clearInterval(tmr);
  }, [loadStationOrders, loadLoyalty, loadLiveBarMenu, serverUrl]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowKaspiModal(false);
        setShowExtendPopover(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Fetch real system specs via Electron IPC
  useEffect(() => {
    if (window.electronAPI?.getSystemStats) {
      window.electronAPI.getSystemStats().then(setSystemStats).catch(console.error);
    }
  }, []);

  // Fetch station chat history & subscribe to incoming admin messages + order updates
  useEffect(() => {
    fetch(`${serverUrl}/api/pc/${pcId}/chat`)
      .then((r) => r.json())
      .then((msgs) => {
        if (Array.isArray(msgs) && msgs.length > 0) {
          setChatMessages((prev) => {
            const ids = new Set(msgs.map((m: any) => m.id));
            const uniquePrev = prev.filter((p) => !ids.has(p.id));
            return [...uniquePrev, ...msgs];
          });
        }
      })
      .catch(() => {});

    const unsub = socketService.onMessage((msg) => {
      if (msg.action === 'ORDER_UPDATE') {
        loadStationOrders();
      }
      if (msg.action === 'CHAT_MESSAGE' || msg.type === 'chat_ack') {
        const payload = (msg.message || msg) as any;
        if (payload?.text) {
          setChatMessages((prev) => {
            const incomingId = payload.id || `msg-${Date.now()}`;
            // Deduplicate by server ID or matching recent message from same sender
            if (prev.some((m) => m.id === incomingId)) return prev;
            const last = prev[prev.length - 1];
            if (last && last.sender === (payload.sender || 'Club Admin') && last.text === payload.text) {
              return prev;
            }
            return [
              ...prev,
              {
                id: incomingId,
                sender: payload.sender || 'Club Admin',
                text: payload.text,
                timestamp: payload.timestamp || Date.now(),
              },
            ];
          });
          if (payload.sender !== session.username) {
            playAlertTone(850, 1);
          }
        }
      }
    });
    return unsub;
  }, [serverUrl, pcId, session.username, loadStationOrders]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  const handleSendChat = async () => {
    if (!chatInput.trim()) return;
    const text = chatInput.trim();
    setChatInput('');
    try {
      const res = await fetch(`${serverUrl}/api/pc/${pcId}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, sender: session.username }),
      });
      if (res.ok) {
        const json = await res.json();
        const serverMsg = json.data;
        if (serverMsg?.id) {
          setChatMessages((prev) => (prev.some((m) => m.id === serverMsg.id) ? prev : [...prev, serverMsg]));
          return;
        }
      }
    } catch {
      // fallback to WS only if HTTP failed
      socketService.sendChatMessage(text, session.username);
    }
    setChatMessages((prev) => [
      ...prev,
      { id: `client-${Date.now()}`, sender: session.username, text, timestamp: Date.now() },
    ]);
  };

  const handleSelfExtend = async (additionalSeconds: number, costKzt: number) => {
    setExtending(true);
    try {
      const res = await fetch(`${serverUrl}/api/pc/${pcId}/extend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          additional_seconds: additionalSeconds,
          charge_balance: true,
          cost_kzt: costKzt,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.data) {
        const nextRem = Number(json.data.remaining_seconds || secondsLeft + additionalSeconds);
        const nextBal = json.data.balance_kzt;
        setSecondsLeft(nextRem);
        onUpdateSession?.({
          remainingSeconds: nextRem,
          ...(nextBal !== undefined && nextBal !== null ? { balanceKzt: nextBal } : {}),
        });
        setShowExtendPopover(false);
        setLaunchToast(`⏱️ Added +${Math.round(additionalSeconds / 60)} min from wallet! (-${costKzt.toLocaleString()} ₸)`);
      } else {
        const detail = json?.error?.message || json?.detail || 'Insufficient balance to extend session.';
        setLaunchToast(`⚠️ ${detail}`);
      }
    } catch {
      setLaunchToast('⚠️ Could not reach club server to extend session.');
    } finally {
      setExtending(false);
      setTimeout(() => setLaunchToast(null), 4500);
    }
  };

  const formatTime = (totalSeconds: number): string => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleLaunchGame = async (game: GameItem) => {
    setRunningGameId(game.id);
    // If it's an in-system embedded web app:
    if (game.isWebEmbed && game.embedUrl) {
      setBrowserUrl(game.embedUrl);
      setInputUrl(game.embedUrl);
      setActiveTab('browser');
      setLaunchToast(`Opened ${game.name} inside SENET!`);
      setTimeout(() => setLaunchToast(null), 3000);
      return;
    }

    // Launch native game via Electron IPC
    const target = game.uriScheme || game.exePath;
    setLaunchToast(`Starting ${game.name}...`);

    // Report active game process in heartbeat telemetry
    socketService.updateSessionTelemetry('ACTIVE', secondsLeft, game.name, session.username);

    try {
      if (window.electronAPI) {
        const result = await window.electronAPI.launchApp(target);
        if (result.success) {
          setLaunchToast(`Started ${game.name} successfully! Click "Minimize to HUD" to view desktop.`);
        } else {
          setLaunchToast(`Notice: ${result.error || 'Dispatched process'}`);
        }
      } else {
        setLaunchToast(`[Dev Mode] Simulating launch of ${game.name}`);
      }
    } catch (err: unknown) {
      setLaunchToast(`Error launching ${game.name}: ${err instanceof Error ? err.message : String(err)}`);
    }

    setTimeout(() => setLaunchToast(null), 4000);
  };

  const addToCart = (item: MenuItem) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.id === item.id);
      const maxQty = item.stockQty !== undefined ? item.stockQty : 99;
      if (maxQty <= 0) return prev;
      if (existing) {
        if (existing.quantity >= maxQty) return prev;
        return prev.map((i) => (i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i));
      }
      return [...prev, { id: item.id, name: item.name, priceKzt: item.priceKzt, quantity: 1, category: item.category, imageEmoji: item.imageEmoji }];
    });
  };

  const removeFromCart = (id: string) => {
    setCart((prev) => prev.filter((i) => i.id !== id));
  };

  const cartTotal = cart.reduce((sum, item) => sum + item.priceKzt * item.quantity, 0);

  const handlePlaceOrder = async () => {
    if (cart.length === 0) return;
    try {
      const res = await fetch(`${serverUrl}/api/pc/${pcId}/order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: cart.map((c) => ({ name: c.name, quantity: c.quantity, price_kzt: c.priceKzt })),
          total_kzt: cartTotal,
          username: session.username,
          pay_from_balance: barPayFromBalance,
          note: `Order from ${pcLabel} for ${session.username}`,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        if (json?.data?.balance_kzt !== undefined && json?.data?.balance_kzt !== null) {
          onUpdateSession?.({ balanceKzt: json.data.balance_kzt });
        }
        setOrderFeedback(
          `Order placed! Total: ${cartTotal.toLocaleString()} ₸ (${barPayFromBalance ? 'Paid via Wallet' : 'Cash on Delivery'}). Admin will deliver to ${pcLabel}.`,
        );
        setCart([]);
        loadStationOrders();
        loadLiveBarMenu();
      } else {
        const errDetail = json?.error?.message || json?.detail || 'Order could not be placed.';
        setOrderFeedback(`⚠️ ${errDetail}`);
      }
    } catch {
      setOrderFeedback('⚠️ Offline: could not send order to club bar.');
    }
    setTimeout(() => setOrderFeedback(null), 5000);
  };

  const handleSendAdminCall = async () => {
    cyberSfx.playClick();
    const issueDesc = adminMessage.trim() || adminReason;
    try {
      await Promise.allSettled([
        fetch(`${serverUrl}/api/pc/${pcId}/call-admin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reason: `[${ticketCategory} • ${ticketPriority}] ${adminReason}`,
            message: adminMessage || undefined,
          }),
        }),
        fetch(`${serverUrl}/api/pc/${pcId}/report-issue`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reported_by: session.username,
            category: ticketCategory,
            description: issueDesc,
            priority: ticketPriority,
          }),
        }),
      ]);
      cyberSfx.playSuccess();
      setAdminFeedback(`Ticket (${ticketCategory}/${ticketPriority}) & operator alert dispatched for ${pcLabel}!`);
    } catch {
      setAdminFeedback(`Administrator alerted for ${pcLabel}!`);
    }
    setAdminMessage('');
    setTimeout(() => setAdminFeedback(null), 5000);
  };

  const handleConfirmLockExit = async () => {
    try {
      await fetch(`${serverUrl}/api/pc/${pcId}/lock`, { method: 'POST' });
    } catch (err) {
      console.error('Lock error:', err);
    }
    setShowReceiptModal(false);
    onSessionEnd();
  };

  const handleEndSession = () => {
    cyberSfx.playClick();
    setReceiptExitConfirm(true);
    setShowReceiptModal(true);
  };

  const isLowTime = secondsLeft < 300;

  // Mini HUD Floating View (when player wants to see their desktop or game)
  if (isMiniHud) {
    return (
      <div style={styles.miniHudContainer}>
        <div className="glass-panel" style={styles.miniHudCard}>
          <div style={styles.miniHudLeft}>
            <span style={styles.miniHudDot}></span>
            <span style={styles.miniHudStation}>{pcLabel}</span>
            <span style={styles.miniHudUser}>{session.username}</span>
          </div>

          <div style={styles.miniHudCenter}>
            <span style={styles.miniHudTimerLabel}>REMAINING:</span>
            <span
              style={{
                ...styles.miniHudTimerValue,
                color: isLowTime ? '#ef4444' : '#00f0ff',
              }}
            >
              {formatTime(secondsLeft)}
            </span>
          </div>

          <div style={styles.miniHudRight}>
            <button
              onClick={() => setIsMiniHud(false)}
              className="cyber-button"
              style={styles.miniHudBtn}
            >
              OPEN SENET SHELL
            </button>
            <button
              onClick={handleEndSession}
              className="cyber-button danger"
              style={styles.miniHudBtn}
            >
              LOGOUT
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <ParallaxBackground variant="dashboard">
      <div style={styles.dashboardContainer}>
      {/* Top SENET Shell Header */}
      <header className="glass-panel" style={styles.shellHeader}>
        <div style={styles.brandGroup}>
          <div style={styles.senetLogoBadge}>
            <span style={styles.senetLogoText}>SENET</span>
            <span style={styles.senetSubBadge}>OS</span>
          </div>
          <div style={styles.stationPill}>{pcLabel}</div>
        </div>

        {/* Center Live Session Timer with Circular Progress Ring */}
        <div style={styles.centerTimerBox}>
          <div style={{ position: 'relative', width: '48px', height: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="48" height="48" style={{ transform: 'rotate(-90deg)' }}>
              <circle
                cx="24"
                cy="24"
                r="19"
                stroke="rgba(255, 255, 255, 0.1)"
                strokeWidth="4"
                fill="transparent"
              />
              <circle
                cx="24"
                cy="24"
                r="19"
                stroke={secondsLeft < 60 ? '#ff0055' : secondsLeft < 300 ? '#ffaa00' : '#00f0ff'}
                strokeWidth="4"
                strokeDasharray="119.4"
                strokeDashoffset={119.4 - (119.4 * Math.min(100, Math.max(0, (secondsLeft % 3600) / 36))) / 100}
                strokeLinecap="round"
                fill="transparent"
                style={{ transition: 'stroke-dashoffset 1s linear, stroke 0.3s ease' }}
              />
            </svg>
            <Clock size={16} color={secondsLeft < 60 ? '#ff0055' : secondsLeft < 300 ? '#ffaa00' : '#00f0ff'} style={{ position: 'absolute' }} />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={styles.timerSubtitle}>{t('activeTime')}</div>
            <div
              style={{
                ...styles.timerDigits,
                color: secondsLeft < 60 ? '#ff0055' : secondsLeft < 300 ? '#ffaa00' : '#00f0ff',
                textShadow: secondsLeft < 60
                  ? '0 0 20px rgba(255, 0, 85, 0.8)'
                  : secondsLeft < 300
                  ? '0 0 20px rgba(255, 170, 0, 0.8)'
                  : '0 0 20px rgba(0, 240, 255, 0.6)',
              }}
            >
              {formatTime(secondsLeft)}
            </div>
          </div>
        </div>

        {/* Right Player & Shell Controls */}
        <div style={{ ...styles.headerRight, position: 'relative' }}>
          <div
            onClick={() => setShowKaspiModal(true)}
            style={{ ...styles.balanceWidget, cursor: 'pointer' }}
            title="Click to Top-Up via Kaspi QR or Redeem Promo Code"
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={styles.balanceLabel}>@{session.username.toUpperCase()}</span>
              {loyalty && (
                <span
                  style={{
                    fontSize: '9px',
                    fontWeight: 900,
                    padding: '1px 6px',
                    borderRadius: '4px',
                    backgroundColor: `${loyalty.badge_color || '#cd7f32'}28`,
                    color: loyalty.badge_color || '#fdba74',
                    border: `1px solid ${loyalty.badge_color || '#cd7f32'}55`,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                  }}
                >
                  <Crown size={9} /> {loyalty.tier.toUpperCase()}
                  {loyalty.cashback_pct > 0 ? ` +${loyalty.cashback_pct}%` : ''}
                </span>
              )}
            </div>
            <span style={styles.balanceDigits}>
              {session.balanceKzt !== undefined ? `${session.balanceKzt.toLocaleString()} ₸` : '5,000 ₸'}
            </span>
          </div>

          <button
            onClick={() => {
              setShowExtendPopover(false);
              setShowKaspiModal(true);
            }}
            className="cyber-button"
            style={{
              ...styles.headerBtn,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              background: 'linear-gradient(135deg, #ff335f, #a855f7)',
              borderColor: '#ff4d6d',
            }}
            title="Self-Service Kaspi QR Wallet Top-Up & Promo Vouchers"
          >
            <CreditCard size={13} /> KASPI QR
          </button>

          <button
            onClick={() => setShowExtendPopover((v) => !v)}
            className="cyber-button"
            style={{ ...styles.headerBtn, display: 'inline-flex', alignItems: 'center', gap: '5px' }}
            title="Buy extra time directly from your club wallet"
          >
            <PlusCircle size={13} /> + TIME
          </button>

          {showExtendPopover && (
            <div
              className="glass-panel"
              style={{
                position: 'absolute',
                top: '54px',
                right: '140px',
                width: '270px',
                padding: '14px',
                borderRadius: '12px',
                border: '1px solid #00f0ff',
                backgroundColor: 'rgba(8, 14, 30, 0.96)',
                boxShadow: '0 14px 36px rgba(0, 0, 0, 0.75)',
                zIndex: 500,
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#00f0ff', letterSpacing: '1px' }}>
                EXTEND FROM WALLET BALANCE
              </div>
              {[
                { label: '+30 Minutes', sec: 1800, cost: 500 },
                { label: '+1 Hour', sec: 3600, cost: 1000 },
                { label: '+3 Hours Pack', sec: 10800, cost: 2500 },
              ].map((opt) => (
                <button
                  key={opt.sec}
                  disabled={extending}
                  onClick={() => handleSelfExtend(opt.sec, opt.cost)}
                  className="cyber-button secondary"
                  style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', fontSize: '12px' }}
                >
                  <span>{opt.label}</span>
                  <strong style={{ color: '#00ff88' }}>{opt.cost.toLocaleString()} ₸</strong>
                </button>
              ))}
            </div>
          )}

          {/* Compact Language, Theme & SFX Controls */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 7px', borderRadius: '8px', backgroundColor: 'rgba(15, 23, 42, 0.72)', border: '1px solid rgba(255,255,255,0.1)' }}>
            {(['en', 'ru', 'kz'] as LangCode[]).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => {
                  cyberSfx.playClick();
                  setLang(code);
                }}
                style={{
                  padding: '2px 5px',
                  fontSize: '10px',
                  fontWeight: 900,
                  borderRadius: '4px',
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor: lang === code ? 'var(--cyan-neon)' : 'transparent',
                  color: lang === code ? '#070913' : '#94a3b8',
                }}
              >
                {code.toUpperCase()}
              </button>
            ))}
            <div style={{ width: '1px', height: '14px', backgroundColor: 'rgba(255,255,255,0.12)', margin: '0 2px' }} />
            {THEME_SWATCHES.map((sw) => (
              <button
                key={sw.id}
                type="button"
                title={sw.label}
                onClick={() => {
                  cyberSfx.playClick();
                  setTheme(sw.id);
                }}
                style={{
                  width: '11px',
                  height: '11px',
                  borderRadius: '50%',
                  border: theme === sw.id ? '2px solid #fff' : '1px solid rgba(255,255,255,0.3)',
                  backgroundColor: sw.color,
                  boxShadow: theme === sw.id ? `0 0 8px ${sw.color}` : 'none',
                  cursor: 'pointer',
                  padding: 0,
                }}
              />
            ))}
            <button
              type="button"
              title={muted ? 'Unmute UI SFX' : 'Mute UI SFX'}
              onClick={() => {
                const next = !muted;
                cyberSfx.setMuted(next);
                setMuted(next);
                if (!next) cyberSfx.playClick();
              }}
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                fontSize: '12px',
                padding: '0 2px',
                color: muted ? '#64748b' : '#cbd5e1',
              }}
            >
              {muted ? '🔇' : '🔊'}
            </button>
          </div>

          <button
            onClick={() => {
              cyberSfx.playClick();
              setReceiptExitConfirm(false);
              setShowReceiptModal(true);
            }}
            className="cyber-button secondary"
            style={styles.headerBtn}
            title="View Itemized Session Receipt"
          >
            🧾
          </button>

          <button
            onClick={() => {
              setIsMiniHud(true);
              window.electronAPI?.minimizeWindow();
            }}
            className="cyber-button secondary"
            style={styles.headerBtn}
            title="Minimize SENET to desktop with floating mini session timer"
          >
            💻 HUD
          </button>

          <button
            onClick={handleEndSession}
            className="cyber-button danger"
            style={styles.headerBtn}
          >
            {t('lockExit')}
          </button>
        </div>
      </header>

      {/* Paused Session Frosted Overlay */}
      {session.isPaused && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(6, 12, 28, 0.88)',
            backdropFilter: 'blur(18px)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99990,
            textAlign: 'center',
            padding: '24px',
          }}
        >
          <PauseCircle size={64} color="#38bdf8" style={{ marginBottom: '16px' }} />
          <h1 style={{ fontFamily: 'var(--font-cyber)', fontSize: '34px', color: '#38bdf8', margin: '0 0 8px 0', letterSpacing: '3px' }}>
            SESSION PAUSED
          </h1>
          <p style={{ color: '#cbd5e1', fontSize: '15px', maxWidth: '460px', margin: '0 0 18px 0' }}>
            Your countdown timer is safely frozen by the Club Administrator. Ask the cashier to resume whenever you are ready.
          </p>
          <div
            style={{
              padding: '12px 28px',
              borderRadius: '12px',
              border: '1px solid #38bdf8',
              backgroundColor: 'rgba(56, 189, 248, 0.14)',
              fontFamily: 'var(--font-cyber)',
              fontSize: '30px',
              fontWeight: 900,
              color: '#fff',
            }}
          >
            {formatTime(secondsLeft)} FROZEN
          </div>
        </div>
      )}

      {/* Low-Time Warning Notification Banner */}
      {lowTimeAlert && (
        <div
          className="warning-banner-pulse"
          style={{
            margin: '0 24px 12px 24px',
            padding: '12px 20px',
            backgroundColor: 'rgba(255, 0, 85, 0.25)',
            border: '2px solid #ff0055',
            borderRadius: '10px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            color: '#fff',
            fontWeight: 'bold',
            zIndex: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '20px' }}>⚠️</span>
            <span>{lowTimeAlert}</span>
          </div>
          <button
            onClick={() => setLowTimeAlert(null)}
            className="cyber-button secondary"
            style={{ padding: '6px 14px', fontSize: '11px' }}
          >
            DISMISS
          </button>
        </div>
      )}

      {/* SENET Navigation Bar */}
      <nav style={styles.navBar}>
        <button
          onClick={() => {
            cyberSfx.playClick();
            setActiveTab('games');
          }}
          className={`cyber-button ${activeTab === 'games' ? '' : 'secondary'}`}
          style={styles.tabButton}
        >
          {t('gamesTab')}
        </button>
        <button
          onClick={() => {
            cyberSfx.playClick();
            setActiveTab('browser');
          }}
          className={`cyber-button ${activeTab === 'browser' ? '' : 'secondary'}`}
          style={styles.tabButton}
        >
          {t('browserTab')}
        </button>
        <button
          onClick={() => {
            cyberSfx.playClick();
            setActiveTab('bar');
          }}
          className={`cyber-button ${activeTab === 'bar' ? '' : 'secondary'}`}
          style={styles.tabButton}
        >
          {t('barTab')} {cart.length > 0 && `(${cart.length})`}
        </button>
        <button
          onClick={() => {
            cyberSfx.playClick();
            setActiveTab('tournaments');
          }}
          className={`cyber-button ${activeTab === 'tournaments' ? '' : 'secondary'}`}
          style={styles.tabButton}
        >
          {t('tournamentsTab')}
        </button>
        <button
          onClick={() => {
            cyberSfx.playClick();
            setActiveTab('admin');
          }}
          className={`cyber-button ${activeTab === 'admin' ? '' : 'secondary'}`}
          style={styles.tabButton}
        >
          {t('adminTab')}
        </button>
        <button
          onClick={() => {
            cyberSfx.playClick();
            setActiveTab('system');
          }}
          className={`cyber-button ${activeTab === 'system' ? '' : 'secondary'}`}
          style={styles.tabButton}
        >
          {t('specsTab')}
        </button>
      </nav>

      {/* Floating Status Toast */}
      {launchToast && (
        <div style={styles.toastBanner}>
          <span>⚡ {launchToast}</span>
        </div>
      )}

      {/* Live Arena Ticker Strip (Seats, LFG Squads, Cups & Promos) */}
      {tickerItems.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            padding: '6px 12px',
            borderRadius: '8px',
            backgroundColor: 'rgba(10, 15, 32, 0.72)',
            border: '1px solid rgba(0, 240, 255, 0.16)',
            flexShrink: 0,
          }}
        >
          {tickerItems.slice(0, 5).map((item, idx) => {
            const tagColor =
              item.tag === 'LFG'
                ? '#c084fc'
                : item.tag === 'CUP'
                ? '#fbbf24'
                : item.tag === 'PROMO'
                ? '#ff4d88'
                : '#00ff88';
            const clickable = item.tag === 'LFG' || item.tag === 'CUP';
            return (
              <button
                key={`${item.tag}-${idx}`}
                type="button"
                onClick={() => {
                  if (clickable) {
                    cyberSfx.playClick();
                    setActiveTab('tournaments');
                  }
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '3px 9px',
                  borderRadius: '6px',
                  border: `1px solid ${tagColor}44`,
                  backgroundColor: `${tagColor}14`,
                  color: '#e2e8f0',
                  fontSize: '11px',
                  cursor: clickable ? 'pointer' : 'default',
                }}
              >
                <span style={{ fontWeight: 900, color: tagColor, fontSize: '10px' }}>{item.tag}</span>
                <span>{item.text}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* MAIN CONTENT AREA */}
      <main style={styles.mainArea}>
        {/* TAB 1: GAMES & LAUNCHERS (3D TILT CARDS & DYNAMIC HERO BANNER) */}
        {activeTab === 'games' && (
          <div style={styles.tabPane}>
            {/* Dynamic Hero Banner with AnimatePresence Crossfade */}
            {(() => {
              const hero = hoveredGame || SENET_GAMES[1];
              const heroImgs: Record<string, string> = {
                cs2: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=1400&q=80',
                dota2: 'https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=1400&q=80',
                valorant: 'https://images.unsplash.com/photo-1538481199705-c710c4e965fc?auto=format&fit=crop&w=1400&q=80',
                apex: 'https://images.unsplash.com/photo-1552820728-8b83bb6b773f?auto=format&fit=crop&w=1400&q=80',
                cyberpunk: 'https://images.unsplash.com/photo-1605810230434-7631ac76ec81?auto=format&fit=crop&w=1400&q=80',
                pubg: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?auto=format&fit=crop&w=1400&q=80',
                steam: 'https://images.unsplash.com/photo-1593305841991-05c297ba4575?auto=format&fit=crop&w=1400&q=80',
                discord: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=1400&q=80',
                youtube_app: 'https://images.unsplash.com/photo-1611162617213-7d7a39e9b1d7?auto=format&fit=crop&w=1400&q=80',
              };
              const heroBg = heroImgs[hero.id] || 'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=1400&q=80';

              return (
                <div style={styles.heroBanner}>
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={hero.id}
                      initial={{ opacity: 0.2, scale: 1.03 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0.2 }}
                      transition={{ duration: 0.35 }}
                      style={{
                        ...styles.heroBannerBg,
                        backgroundImage: `url(${heroBg})`,
                      }}
                    />
                  </AnimatePresence>
                  <div style={styles.heroBannerOverlay} />

                  <div style={styles.heroBannerContent}>
                    <div style={styles.heroTagRow}>
                      <span style={styles.heroCategoryBadge}>
                        <Sparkles size={11} style={{ marginRight: 4 }} />
                        {hero.category.toUpperCase()} ARENA READY
                      </span>
                      {hero.popular && (
                        <span style={styles.heroHotBadge}>
                          <Flame size={11} style={{ marginRight: 4 }} />
                          TOP PLAYED IN CLUB
                        </span>
                      )}
                    </div>
                    <h1 style={styles.heroTitle}>{hero.name}</h1>
                    <p style={styles.heroDesc}>
                      Ultra-low latency competitive profile enabled. High tick-rate server optimizations active.
                    </p>
                    <div style={{ display: 'flex', gap: '12px', marginTop: '14px' }}>
                      <button
                        onClick={() => handleLaunchGame(hero)}
                        className="shimmer-button"
                        style={styles.heroLaunchBtn}
                      >
                        <Play size={15} style={{ marginRight: 6 }} /> PLAY {hero.name.toUpperCase()}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Category Filter Bar */}
            <div style={styles.categoryFilterBar}>
              {[
                { id: 'all', label: 'ALL TITLES' },
                { id: 'favorites', label: `★ FAVORITES (${favoriteIds.length})` },
                { id: 'esports', label: '🔥 ESPORTS' },
                { id: 'shooter', label: '🎯 SHOOTERS' },
                { id: 'moba', label: '🛡️ MOBA' },
                { id: 'app', label: '⚡ APPS & WEB' },
              ].map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setGameCategoryFilter(cat.id)}
                  className="cyber-button secondary"
                  style={{
                    ...styles.filterChip,
                    borderColor: gameCategoryFilter === cat.id ? '#00f0ff' : 'rgba(255, 255, 255, 0.1)',
                    backgroundColor: gameCategoryFilter === cat.id ? 'rgba(0, 240, 255, 0.15)' : 'rgba(15, 23, 42, 0.6)',
                    color: gameCategoryFilter === cat.id ? '#00f0ff' : '#94a3b8',
                  }}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {/* 3D Perspective Tilt Game Cards Grid */}
            <div style={styles.gameGrid3D}>
              {SENET_GAMES.filter((g) => {
                if (gameCategoryFilter === 'all') return true;
                if (gameCategoryFilter === 'favorites') return favoriteIds.includes(g.id);
                if (gameCategoryFilter === 'esports') return g.popular;
                if (gameCategoryFilter === 'shooter') return g.category.toLowerCase().includes('shooter');
                if (gameCategoryFilter === 'moba') return g.category.toLowerCase().includes('moba');
                if (gameCategoryFilter === 'app') return g.category.toLowerCase().includes('app') || g.isWebEmbed;
                return true;
              }).map((game) => (
                <GameCard3D
                  key={game.id}
                  game={game}
                  isRunning={runningGameId === game.id}
                  isFavorite={favoriteIds.includes(game.id)}
                  onToggleFavorite={toggleFavoriteGame}
                  onLaunch={handleLaunchGame}
                  onKill={async () => {
                    const exeName = game.exePath.split('\\').pop();
                    if (exeName && exeName.endsWith('.exe')) {
                      await window.electronAPI?.killProcess?.({ name: exeName });
                    }
                    setRunningGameId(null);
                    socketService.updateSessionTelemetry('ACTIVE', secondsLeft, null, session.username);
                    setLaunchToast(`⏹ Terminated ${game.name}`);
                    setTimeout(() => setLaunchToast(null), 3000);
                  }}
                  onHover={setHoveredGame}
                />
              ))}
            </div>
          </div>
        )}

        {/* TAB 2: IN-APP BROWSER (RUNS INSIDE SYSTEM) */}
        {activeTab === 'browser' && (
          <div style={styles.browserPane}>
            {/* Browser Navigation Toolbar */}
            <div className="glass-panel" style={styles.browserToolbar}>
              <div style={styles.browserQuickButtons}>
                <button
                  type="button"
                  onClick={() => {
                    setBrowserUrl('https://www.youtube.com');
                    setInputUrl('https://www.youtube.com');
                  }}
                  className="cyber-button secondary"
                  style={styles.browserQuickBtn}
                >
                  YouTube
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBrowserUrl('https://www.twitch.tv');
                    setInputUrl('https://www.twitch.tv');
                  }}
                  className="cyber-button secondary"
                  style={styles.browserQuickBtn}
                >
                  Twitch
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBrowserUrl('https://discord.com/app');
                    setInputUrl('https://discord.com/app');
                  }}
                  className="cyber-button secondary"
                  style={styles.browserQuickBtn}
                >
                  Discord
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const tgUrl = 'https://web.telegram.org/a/';
                    setBrowserUrl(tgUrl);
                    setInputUrl(tgUrl);
                  }}
                  className="cyber-button secondary"
                  style={styles.browserQuickBtn}
                  title="Telegram Web A (Modern responsive web app)"
                >
                  Telegram (Web A)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const tgUrl = 'https://web.telegram.org/k/';
                    setBrowserUrl(tgUrl);
                    setInputUrl(tgUrl);
                  }}
                  className="cyber-button secondary"
                  style={styles.browserQuickBtn}
                  title="Telegram Web K (Classic fast web app)"
                >
                  Telegram (Web K)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBrowserUrl('https://fast.com');
                    setInputUrl('https://fast.com');
                  }}
                  className="cyber-button secondary"
                  style={styles.browserQuickBtn}
                >
                  Speedtest
                </button>
              </div>

              {/* URL Address Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const target = normalizeBrowserUrl(inputUrl);
                  setBrowserUrl(target);
                  setInputUrl(target);
                }}
                style={styles.urlForm}
              >
                <input
                  type="text"
                  className="cyber-input"
                  style={styles.urlInput}
                  value={inputUrl}
                  onChange={(e) => setInputUrl(e.target.value)}
                  placeholder="Enter URL (e.g. web.telegram.org or youtube.com)..."
                />
                <button type="submit" className="cyber-button" style={styles.goBtn}>
                  GO
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const current = browserUrl;
                    setBrowserUrl('');
                    setTimeout(() => setBrowserUrl(current), 50);
                  }}
                  className="cyber-button secondary"
                  style={styles.goBtn}
                  title="Reload web page"
                >
                  🔄
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.electronAPI?.openExternal) {
                      window.electronAPI.openExternal(browserUrl);
                    } else {
                      window.open(browserUrl, '_blank');
                    }
                  }}
                  className="cyber-button secondary"
                  style={styles.browserQuickBtn}
                  title="Open URL in native Chrome/Edge"
                >
                  OPEN IN CHROME
                </button>
              </form>
            </div>

            {/* Embedded Web View Frame */}
            <div style={styles.iframeWrapper}>
              {browserUrl && (
                window.electronAPI ? (
                  <KioskWebview url={browserUrl} />
                ) : (
                  <BrowserFallbackView url={browserUrl} />
                )
              )}
            </div>
          </div>
        )}

        {/* TAB 3: FOOD & BAR */}
        {activeTab === 'bar' && (
          <div style={styles.barPane}>
            <div style={styles.barLeft}>
              <div style={styles.paneHeader}>
                <h2 className="cyber-glitch-text" style={styles.paneTitle}>
                  CLUB SNACK BAR & FOOD
                </h2>
                <span style={styles.paneSub}>ITEMS ARE DELIVERED DIRECTLY TO {pcLabel}</span>
              </div>

              <div style={styles.menuList}>
                {menuItems.map((menuItem) => {
                  const inCartQty = cart.find((c) => c.id === menuItem.id)?.quantity || 0;
                  const outOfStock = menuItem.stockQty !== undefined && menuItem.stockQty <= 0;
                  const atMaxStock = menuItem.stockQty !== undefined && inCartQty >= menuItem.stockQty;
                  return (
                    <div
                      key={menuItem.id}
                      className="glass-panel"
                      style={{ ...styles.menuCard, opacity: outOfStock ? 0.55 : 1 }}
                    >
                      <div style={styles.menuEmoji}>{menuItem.imageEmoji}</div>
                      <div style={styles.menuInfo}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={styles.menuName}>{menuItem.name}</span>
                          {menuItem.stockQty !== undefined && (
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 800,
                                padding: '2px 6px',
                                borderRadius: '4px',
                                backgroundColor: outOfStock
                                  ? 'rgba(255, 0, 85, 0.22)'
                                  : menuItem.lowStock
                                  ? 'rgba(245, 158, 11, 0.22)'
                                  : 'rgba(0, 255, 136, 0.14)',
                                color: outOfStock ? '#ff4d88' : menuItem.lowStock ? '#fbbf24' : '#00ff88',
                              }}
                            >
                              {outOfStock
                                ? 'OUT OF STOCK'
                                : menuItem.lowStock
                                ? `LOW: ${menuItem.stockQty} left`
                                : `${menuItem.stockQty} left`}
                            </span>
                          )}
                        </div>
                        <div style={styles.menuDesc}>{menuItem.description}</div>
                        <div style={styles.menuPrice}>{menuItem.priceKzt.toLocaleString()} ₸</div>
                      </div>
                      <button
                        onClick={() => addToCart(menuItem)}
                        disabled={outOfStock || atMaxStock}
                        className="cyber-button"
                        style={{
                          ...styles.addBtn,
                          opacity: outOfStock || atMaxStock ? 0.45 : 1,
                          cursor: outOfStock || atMaxStock ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {outOfStock ? 'SOLD OUT' : atMaxStock ? 'MAX' : '+ ADD'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Cart & Checkout */}
            <div className="glass-panel" style={styles.cartPanel}>
              <h3 style={styles.cartTitle}>MY ORDER ({cart.length})</h3>
              {orderFeedback && <div style={styles.orderAlert}>{orderFeedback}</div>}

              {cart.length === 0 ? (
                <div style={styles.emptyCart}>Your cart is empty. Add snacks or drinks!</div>
              ) : (
                <div style={styles.cartItemsList}>
                  {cart.map((item) => (
                    <div key={item.id} style={styles.cartRow}>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <span>{item.imageEmoji}</span>
                        <span style={styles.cartItemName}>
                          {item.name} x{item.quantity}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                        <span style={styles.cartItemPrice}>
                          {(item.priceKzt * item.quantity).toLocaleString()} ₸
                        </span>
                        <button
                          onClick={() => removeFromCart(item.id)}
                          style={styles.cartRemoveBtn}
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div style={styles.cartSummary}>
                <div style={{ display: 'flex', gap: '6px', marginBottom: '10px' }}>
                  <button
                    type="button"
                    onClick={() => setBarPayFromBalance(true)}
                    style={{
                      flex: 1,
                      padding: '6px 8px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 700,
                      border: `1px solid ${barPayFromBalance ? '#00ff88' : 'rgba(255,255,255,0.12)'}`,
                      backgroundColor: barPayFromBalance ? 'rgba(0,255,136,0.14)' : 'transparent',
                      color: barPayFromBalance ? '#00ff88' : '#94a3b8',
                      cursor: 'pointer',
                    }}
                  >
                    💳 Club Wallet
                  </button>
                  <button
                    type="button"
                    onClick={() => setBarPayFromBalance(false)}
                    style={{
                      flex: 1,
                      padding: '6px 8px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 700,
                      border: `1px solid ${!barPayFromBalance ? '#00f0ff' : 'rgba(255,255,255,0.12)'}`,
                      backgroundColor: !barPayFromBalance ? 'rgba(0,240,255,0.14)' : 'transparent',
                      color: !barPayFromBalance ? '#00f0ff' : '#94a3b8',
                      cursor: 'pointer',
                    }}
                  >
                    💵 Pay Cash
                  </button>
                </div>

                <div style={styles.totalRow}>
                  <span>TOTAL AMOUNT:</span>
                  <span style={styles.totalSum}>{cartTotal.toLocaleString()} ₸</span>
                </div>
                <button
                  onClick={handlePlaceOrder}
                  disabled={cart.length === 0}
                  className="cyber-button"
                  style={styles.checkoutBtn}
                >
                  ORDER TO {pcLabel}
                </button>
              </div>

              {/* Live Order Status Tracker */}
              {stationOrders.length > 0 && (
                <div style={{ marginTop: '14px', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '12px' }}>
                  <div style={{ fontSize: '10px', fontWeight: 800, color: '#94a3b8', letterSpacing: '1px', marginBottom: '8px' }}>
                    MY RECENT ORDERS ({stationOrders.length})
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '140px', overflowY: 'auto' }}>
                    {stationOrders.slice(0, 4).map((ord) => (
                      <div
                        key={ord.id}
                        style={{
                          padding: '7px 10px',
                          borderRadius: '8px',
                          backgroundColor: 'rgba(5, 7, 18, 0.6)',
                          border: '1px solid rgba(255,255,255,0.08)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '8px',
                          fontSize: '11px',
                        }}
                      >
                        <span style={{ color: '#e2e8f0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {ord.description}
                        </span>
                        <span
                          style={{
                            fontWeight: 800,
                            fontSize: '10px',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            flexShrink: 0,
                            backgroundColor:
                              ord.status === 'DELIVERED'
                                ? 'rgba(0, 255, 136, 0.18)'
                                : ord.status === 'CANCELLED'
                                ? 'rgba(255, 0, 85, 0.18)'
                                : 'rgba(245, 158, 11, 0.2)',
                            color:
                              ord.status === 'DELIVERED'
                                ? '#00ff88'
                                : ord.status === 'CANCELLED'
                                ? '#ff4d88'
                                : '#f59e0b',
                          }}
                        >
                          {ord.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: ESPORTS TOURNAMENTS & BRACKETS */}
        {activeTab === 'tournaments' && (
          <TournamentsTab
            serverUrl={serverUrl}
            username={session.username}
            pcLabel={pcLabel}
            onBalanceUpdated={(newBal, notice) => {
              onUpdateSession?.({ balanceKzt: newBal });
              if (notice) {
                setLaunchToast(notice);
                setTimeout(() => setLaunchToast(null), 4500);
              }
            }}
          />
        )}

        {/* TAB 5: CALL & CHAT WITH ADMIN */}
        {activeTab === 'admin' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', flex: 1, overflow: 'hidden' }}>
            {/* Left: Quick Operator Dispatch */}
            <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column' }}>
              <h2 className="cyber-purple-text" style={{ fontSize: '20px', letterSpacing: '1px', margin: '0 0 8px 0' }}>
                {t('reportHardware')}
              </h2>
              <p style={{ color: '#94a3b8', fontSize: '13px', margin: '0 0 12px 0' }}>
                Select issue category & priority to dispatch a Maintenance Ticket + urgent cashier alert.
              </p>

              {/* Hardware Ticket Category & Priority Selectors */}
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
                {(['Peripherals', 'Audio', 'Display', 'Network', 'Hardware'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      cyberSfx.playClick();
                      setTicketCategory(cat);
                    }}
                    style={{
                      padding: '4px 10px',
                      fontSize: '11px',
                      fontWeight: 700,
                      borderRadius: '6px',
                      cursor: 'pointer',
                      border: `1px solid ${ticketCategory === cat ? '#00f0ff' : 'rgba(255,255,255,0.12)'}`,
                      backgroundColor: ticketCategory === cat ? 'rgba(0, 240, 255, 0.16)' : 'rgba(15, 23, 42, 0.6)',
                      color: ticketCategory === cat ? '#00f0ff' : '#cbd5e1',
                    }}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                <span style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 700 }}>PRIORITY:</span>
                {(['LOW', 'MEDIUM', 'HIGH'] as const).map((prio) => {
                  const pColor = prio === 'HIGH' ? '#ff2e63' : prio === 'MEDIUM' ? '#fbbf24' : '#00ff88';
                  const active = ticketPriority === prio;
                  return (
                    <button
                      key={prio}
                      type="button"
                      onClick={() => {
                        cyberSfx.playClick();
                        setTicketPriority(prio);
                      }}
                      style={{
                        padding: '3px 10px',
                        fontSize: '10px',
                        fontWeight: 900,
                        borderRadius: '5px',
                        cursor: 'pointer',
                        border: `1px solid ${active ? pColor : 'rgba(255,255,255,0.12)'}`,
                        backgroundColor: active ? `${pColor}24` : 'rgba(15, 23, 42, 0.5)',
                        color: active ? pColor : '#94a3b8',
                      }}
                    >
                      {prio}
                    </button>
                  );
                })}
              </div>

              {adminFeedback && (
                <div style={{ background: 'rgba(0, 240, 255, 0.15)', border: '1px solid #00f0ff', color: '#00f0ff', padding: '10px', borderRadius: '8px', marginBottom: '16px', fontSize: '14px' }}>
                  {adminFeedback}
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>
                {[
                  'Hardware / Peripherals Issue',
                  'Game Needs Update / Download',
                  'Headset / Microphone Problem',
                  'Top up Balance / Cash Payment',
                  'Other Question',
                ].map((reason) => (
                  <button
                    key={reason}
                    onClick={() => setAdminReason(reason)}
                    className={`cyber-button ${adminReason === reason ? '' : 'secondary'}`}
                    style={{ textAlign: 'left', padding: '10px 14px', fontSize: '13px' }}
                  >
                    {reason}
                  </button>
                ))}
              </div>

              <div style={{ marginTop: 'auto' }}>
                <input
                  type="text"
                  className="cyber-input"
                  placeholder="Optional details (e.g. mouse right click issue)"
                  value={adminMessage}
                  onChange={(e) => setAdminMessage(e.target.value)}
                  style={{ width: '100%', marginBottom: '12px', boxSizing: 'border-box' }}
                />
                <button
                  onClick={handleSendAdminCall}
                  className="cyber-button secondary"
                  style={{ width: '100%', padding: '12px' }}
                >
                  {t('submitTicket')}
                </button>
              </div>
            </div>

            {/* Right: Live 2-Way Chat with Club Admin */}
            <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <h2 style={{ fontSize: '18px', color: '#00f0ff', margin: 0, fontFamily: 'monospace', letterSpacing: '1px' }}>
                  💬 LIVE CHAT WITH ADMIN
                </h2>
                <span style={{ fontSize: '12px', color: '#10b981', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981' }} />
                  Cashier Online
                </span>
              </div>

              {/* Chat Message List */}
              <div style={{
                flex: 1,
                overflowY: 'auto',
                background: 'rgba(5, 7, 18, 0.6)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '8px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                marginBottom: '12px',
                maxHeight: '400px',
              }}>
                {chatMessages.map((m) => {
                  const isMe = m.sender === session.username;
                  return (
                    <div
                      key={m.id}
                      style={{
                        alignSelf: isMe ? 'flex-end' : 'flex-start',
                        maxWidth: '82%',
                        background: isMe ? 'linear-gradient(135deg, #00f0ff22, #7928ca44)' : 'rgba(255, 255, 255, 0.06)',
                        border: isMe ? '1px solid #00f0ff88' : '1px solid rgba(255, 255, 255, 0.15)',
                        borderRadius: '10px',
                        padding: '8px 12px',
                      }}
                    >
                      <div style={{ fontSize: '11px', color: isMe ? '#00f0ff' : '#a855f7', fontWeight: 'bold', marginBottom: '4px' }}>
                        {isMe ? 'You' : m.sender}
                      </div>
                      <div style={{ fontSize: '14px', color: '#e2e8f0', wordBreak: 'break-word' }}>
                        {m.text}
                      </div>
                    </div>
                  );
                })}
                <div ref={chatBottomRef} />
              </div>

              {/* Chat Input */}
              <div style={{ display: 'flex', gap: '10px' }}>
                <input
                  type="text"
                  className="cyber-input"
                  placeholder="Type a message to the cashier (Enter to send)..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleSendChat(); }}
                  style={{ flex: 1 }}
                />
                <button
                  onClick={handleSendChat}
                  className="cyber-button"
                  style={{ padding: '0 20px' }}
                >
                  SEND
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: SYSTEM SPECS */}
        {activeTab === 'system' && (
          <div style={styles.systemPane}>
            <div className="glass-panel" style={styles.specsCard}>
              <h2 className="cyber-glitch-text" style={styles.specsTitle}>
                TERMINAL HARDWARE SPECIFICATIONS
              </h2>

              <div style={styles.specGrid}>
                <div style={styles.specItem}>
                  <span style={styles.specKey}>STATION IDENTIFIER</span>
                  <span style={styles.specVal}>{pcLabel} ({pcId})</span>
                </div>
                <div style={styles.specItem}>
                  <span style={styles.specKey}>PROCESSOR (CPU)</span>
                  <span style={styles.specVal}>{systemStats?.cpuModel || 'Intel Core i7-14700KF / Ryzen 7'}</span>
                </div>
                <div style={styles.specItem}>
                  <span style={styles.specKey}>GRAPHICS (GPU)</span>
                  <span style={styles.specVal}>NVIDIA GeForce RTX 4070 Ti SUPER</span>
                </div>
                <div style={styles.specItem}>
                  <span style={styles.specKey}>TOTAL MEMORY (RAM)</span>
                  <span style={styles.specVal}>{systemStats?.totalMemoryGb || 32} GB DDR5 6000MHz</span>
                </div>
                <div style={styles.specItem}>
                  <span style={styles.specKey}>OPERATING SYSTEM</span>
                  <span style={styles.specVal}>{systemStats?.osRelease || 'Windows 11 Pro Enterprise'}</span>
                </div>
                <div style={styles.specItem}>
                  <span style={styles.specKey}>HOST COMPUTER</span>
                  <span style={styles.specVal}>{systemStats?.hostname || 'CLUB-PC-NODE-01'}</span>
                </div>
                <div style={styles.specItem}>
                  <span style={styles.specKey}>NETWORK PING (ALMATY NODE)</span>
                  <span style={{ ...styles.specVal, color: '#10b981' }}>2 ms (1 Gbps Fiber)</span>
                </div>
                <div style={styles.specItem}>
                  <span style={styles.specKey}>SECURITY SHELL</span>
                  <span style={{ ...styles.specVal, color: '#00f0ff' }}>SENET Kiosk Lock Active</span>
                </div>
              </div>

              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '14px', marginTop: '4px' }}>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#00f0ff', letterSpacing: '1px', marginBottom: '10px', fontFamily: 'var(--font-cyber)' }}>
                  ARENA CONTROLS &amp; QUICK GUIDE
                </div>
                <div style={styles.specGrid}>
                  <div style={styles.specItem}>
                    <span style={styles.specKey}>SELF SEAT SWITCH</span>
                    <span style={{ fontSize: '12px', color: '#cbd5e1' }}>Move free same-zone seat via Session Invoice</span>
                  </div>
                  <div style={styles.specItem}>
                    <span style={styles.specKey}>KASPI QR TOP-UP</span>
                    <span style={{ fontSize: '12px', color: '#cbd5e1' }}>Instant wallet deposit + Loyalty cashback</span>
                  </div>
                  <div style={styles.specItem}>
                    <span style={styles.specKey}>SQUAD LFG BOARD</span>
                    <span style={{ fontSize: '12px', color: '#cbd5e1' }}>Find teammates in Tournaments -&gt; Squad LFG</span>
                  </div>
                  <div style={styles.specItem}>
                    <span style={styles.specKey}>HARDWARE HELP DESK</span>
                    <span style={{ fontSize: '12px', color: '#cbd5e1' }}>Dispatch station fault tickets in Call Admin</span>
                  </div>
                  <div style={styles.specItem}>
                    <span style={styles.specKey}>AUDIO &amp; THEME</span>
                    <span style={{ fontSize: '12px', color: '#cbd5e1' }}>Switch EN/RU/KZ, Neon Theme, or Mute SFX in top bar</span>
                  </div>
                  <div style={styles.specItem}>
                    <span style={styles.specKey}>KIOSK SHIELD</span>
                    <span style={{ fontSize: '12px', color: '#cbd5e1' }}>Protected gaming shell (session auto-recovers on reboot)</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Self-Service Kaspi QR Top-Up & Promo Voucher Modal */}
      {showKaspiModal && (
        <KaspiTopUpModal
          serverUrl={serverUrl}
          pcId={pcId}
          username={session.username}
          currentBalanceKzt={session.balanceKzt ?? 0}
          loyalty={loyalty}
          onClose={() => setShowKaspiModal(false)}
          onBalanceUpdated={(newBal, notice) => {
            onUpdateSession?.({ balanceKzt: newBal });
            if (notice) {
              setLaunchToast(notice);
              setTimeout(() => setLaunchToast(null), 4500);
            }
          }}
          onTimeExtended={(newRem, notice) => {
            setSecondsLeft(newRem);
            onUpdateSession?.({ remainingSeconds: newRem });
            if (notice) {
              setLaunchToast(notice);
              setTimeout(() => setLaunchToast(null), 4500);
            }
          }}
          onRefreshLoyalty={loadLoyalty}
        />
      )}

      {showReceiptModal && (
        <SessionReceiptModal
          serverUrl={serverUrl}
          pcId={pcId}
          exitConfirmMode={receiptExitConfirm}
          onClose={() => setShowReceiptModal(false)}
          onConfirmExit={handleConfirmLockExit}
          onSeatSwitched={() => {
            setShowReceiptModal(false);
            onSessionEnd();
          }}
        />
      )}
      </div>
    </ParallaxBackground>
  );
}

const styles: Record<string, React.CSSProperties> = {
  dashboardContainer: {
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
    height: '100%',
    padding: '16px 22px',
    gap: '14px',
    overflow: 'hidden',
    zIndex: 1,
  },
  shellHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    padding: '10px 16px',
    gap: '10px',
  },
  brandGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    flexShrink: 0,
  },
  senetLogoBadge: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    background: 'linear-gradient(135deg, rgba(0, 240, 255, 0.2) 0%, rgba(168, 85, 247, 0.3) 100%)',
    border: '1px solid #00f0ff',
    borderRadius: '8px',
    padding: '5px 12px',
    whiteSpace: 'nowrap',
  },
  senetLogoText: {
    fontFamily: 'var(--font-cyber)',
    fontSize: '18px',
    fontWeight: 900,
    letterSpacing: '2.5px',
    color: '#00f0ff',
  },
  senetSubBadge: {
    fontFamily: 'var(--font-cyber)',
    fontSize: '10px',
    fontWeight: 700,
    background: '#a855f7',
    color: '#fff',
    borderRadius: '4px',
    padding: '2px 5px',
  },
  stationPill: {
    background: 'rgba(10, 15, 30, 0.7)',
    border: '1px solid var(--border-neon)',
    borderRadius: '6px',
    padding: '6px 12px',
    fontFamily: 'var(--font-cyber)',
    fontSize: '13px',
    fontWeight: 700,
    color: '#fff',
    whiteSpace: 'nowrap',
    flexShrink: 0,
  },
  centerTimerBox: {
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    gap: '10px',
    flexShrink: 0,
  },
  heroBanner: {
    position: 'relative',
    height: '205px',
    minHeight: '205px',
    flexShrink: 0,
    borderRadius: '16px',
    overflow: 'hidden',
    border: '1px solid rgba(0, 240, 255, 0.25)',
    boxShadow: '0 10px 30px rgba(0, 0, 0, 0.6)',
  },
  heroBannerBg: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundSize: 'cover',
    backgroundPosition: 'center 30%',
    transition: 'background-image 0.4s ease',
  },
  heroBannerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    background: 'linear-gradient(90deg, rgba(7, 9, 19, 0.95) 0%, rgba(7, 9, 19, 0.65) 55%, rgba(7, 9, 19, 0.2) 100%)',
  },
  heroBannerContent: {
    position: 'relative',
    zIndex: 2,
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    padding: '0 32px',
    maxWidth: '650px',
  },
  heroTagRow: {
    display: 'flex',
    gap: '8px',
    marginBottom: '8px',
  },
  heroCategoryBadge: {
    fontSize: '10px',
    fontWeight: 900,
    backgroundColor: 'rgba(0, 240, 255, 0.15)',
    color: '#00f0ff',
    border: '1px solid rgba(0, 240, 255, 0.3)',
    borderRadius: '6px',
    padding: '3px 8px',
    display: 'flex',
    alignItems: 'center',
  },
  heroHotBadge: {
    fontSize: '10px',
    fontWeight: 900,
    backgroundColor: 'rgba(255, 0, 127, 0.2)',
    color: '#ff007f',
    border: '1px solid rgba(255, 0, 127, 0.35)',
    borderRadius: '6px',
    padding: '3px 8px',
    display: 'flex',
    alignItems: 'center',
  },
  heroTitle: {
    fontFamily: 'var(--font-cyber)',
    fontSize: '32px',
    fontWeight: 900,
    color: '#fff',
    margin: 0,
    letterSpacing: '1px',
    textShadow: '0 2px 10px rgba(0,0,0,0.8)',
  },
  heroDesc: {
    fontSize: '12px',
    color: '#94a3b8',
    margin: '6px 0 0 0',
    lineHeight: 1.4,
  },
  heroLaunchBtn: {
    padding: '10px 22px',
    borderRadius: '8px',
    border: 'none',
    color: '#070913',
    fontWeight: 900,
    fontSize: '12px',
    letterSpacing: '1px',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
  },
  categoryFilterBar: {
    display: 'flex',
    gap: '8px',
    flexShrink: 0,
  },
  filterChip: {
    padding: '6px 14px',
    borderRadius: '8px',
    fontSize: '11px',
    fontWeight: 800,
    letterSpacing: '0.8px',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
  },
  gameGrid3D: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
    gap: '20px',
    paddingBottom: '24px',
  },
  timerSubtitle: {
    fontSize: '10px',
    fontFamily: 'var(--font-cyber)',
    letterSpacing: '2px',
    color: 'var(--text-muted)',
  },
  timerDigits: {
    fontFamily: 'var(--font-cyber)',
    fontSize: '28px',
    fontWeight: 900,
    letterSpacing: '1.5px',
    whiteSpace: 'nowrap',
  },
  headerRight: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: '6px',
  },
  balanceWidget: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    background: 'rgba(10, 15, 30, 0.7)',
    border: '1px solid var(--border-subtle)',
    padding: '5px 10px',
    borderRadius: '8px',
    whiteSpace: 'nowrap',
    flexShrink: 0,
  },
  balanceLabel: {
    fontSize: '10px',
    fontFamily: 'var(--font-cyber)',
    color: 'var(--text-muted)',
  },
  balanceDigits: {
    fontSize: '15px',
    fontWeight: 700,
    fontFamily: 'var(--font-cyber)',
    color: '#10b981',
  },
  headerBtn: {
    padding: '7px 10px',
    fontSize: '11px',
    whiteSpace: 'nowrap',
    flexShrink: 0,
  },
  navBar: {
    display: 'flex',
    gap: '10px',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  tabButton: {
    fontSize: '12px',
    padding: '8px 15px',
    whiteSpace: 'nowrap',
  },
  toastBanner: {
    background: 'rgba(0, 240, 255, 0.2)',
    border: '1px solid #00f0ff',
    borderRadius: '8px',
    padding: '8px 18px',
    color: '#00f0ff',
    fontFamily: 'var(--font-cyber)',
    fontSize: '13px',
    textAlign: 'center',
  },
  mainArea: {
    flex: '1',
    display: 'flex',
    overflow: 'hidden',
  },
  tabPane: {
    width: '100%',
    height: '100%',
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  paneHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  paneTitle: {
    fontSize: '20px',
    letterSpacing: '1px',
  },
  paneSub: {
    fontSize: '12px',
    fontFamily: 'var(--font-cyber)',
    color: 'var(--text-muted)',
  },
  gameGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))',
    gap: '16px',
  },
  gameTile: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: '20px 16px',
    textAlign: 'center',
    gap: '12px',
    position: 'relative',
  },
  hotBadge: {
    position: 'absolute',
    top: '10px',
    right: '10px',
    background: '#ff007f',
    color: '#fff',
    fontSize: '10px',
    fontFamily: 'var(--font-cyber)',
    padding: '2px 6px',
    borderRadius: '4px',
    fontWeight: 700,
  },
  gameIconBox: {
    width: '64px',
    height: '64px',
    borderRadius: '14px',
    background: 'rgba(0, 240, 255, 0.1)',
    border: '1px solid rgba(0, 240, 255, 0.3)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gameEmoji: {
    fontSize: '32px',
  },
  gameMeta: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  },
  gameTitle: {
    fontSize: '16px',
    fontWeight: 700,
    fontFamily: 'var(--font-cyber)',
  },
  gameTag: {
    fontSize: '11px',
    color: 'var(--text-muted)',
    textTransform: 'uppercase',
  },
  playBtn: {
    width: '100%',
    padding: '8px 12px',
    fontSize: '12px',
    marginTop: '6px',
  },
  browserPane: {
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  browserToolbar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '10px 16px',
    gap: '16px',
  },
  browserQuickButtons: {
    display: 'flex',
    gap: '8px',
  },
  browserQuickBtn: {
    padding: '6px 12px',
    fontSize: '12px',
  },
  urlForm: {
    flex: 1,
    display: 'flex',
    gap: '8px',
  },
  urlInput: {
    flex: 1,
    padding: '8px 14px',
    fontSize: '14px',
  },
  goBtn: {
    padding: '8px 18px',
    fontSize: '12px',
  },
  iframeWrapper: {
    flex: 1,
    borderRadius: '12px',
    overflow: 'hidden',
    border: '1px solid var(--border-neon)',
    background: '#0e1224',
    display: 'flex',
    flexDirection: 'column',
    minHeight: '540px',
    height: '100%',
  },
  inAppIframe: {
    width: '100%',
    height: '100%',
    flex: 1,
    border: 'none',
    display: 'flex',
  },
  browserWebFallback: {
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '30px',
    backgroundColor: '#070913',
  },
  browserNoticeCard: {
    maxWidth: '620px',
    textAlign: 'center',
    padding: '36px 30px',
    border: '1px solid rgba(0, 240, 255, 0.3)',
    borderRadius: '16px',
    backgroundColor: '#0c1020',
  },
  browserLoadingBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '3px',
    backgroundColor: 'rgba(0, 240, 255, 0.2)',
    overflow: 'hidden',
    zIndex: 10,
  },
  browserLoadingProgress: {
    width: '100%',
    height: '100%',
    backgroundColor: '#00f0ff',
  },
  browserErrorOverlay: {
    position: 'absolute',
    top: '12px',
    right: '12px',
    backgroundColor: 'rgba(26, 8, 20, 0.95)',
    border: '1px solid #ff0055',
    borderRadius: '8px',
    padding: '12px 16px',
    zIndex: 20,
    boxShadow: '0 4px 15px rgba(255, 0, 85, 0.3)',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  barPane: {
    width: '100%',
    height: '100%',
    display: 'flex',
    gap: '24px',
  },
  barLeft: {
    flex: 2,
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
    overflowY: 'auto',
  },
  menuList: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
    gap: '14px',
  },
  menuCard: {
    display: 'flex',
    alignItems: 'center',
    padding: '14px',
    gap: '14px',
  },
  menuEmoji: {
    fontSize: '32px',
  },
  menuInfo: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  menuName: {
    fontSize: '14px',
    fontWeight: 700,
  },
  menuDesc: {
    fontSize: '12px',
    color: 'var(--text-muted)',
  },
  menuPrice: {
    fontSize: '14px',
    fontWeight: 700,
    fontFamily: 'var(--font-cyber)',
    color: '#00f0ff',
  },
  addBtn: {
    padding: '6px 14px',
    fontSize: '12px',
  },
  cartPanel: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    padding: '20px',
    justifyContent: 'space-between',
  },
  cartTitle: {
    fontFamily: 'var(--font-cyber)',
    fontSize: '16px',
    letterSpacing: '1px',
    marginBottom: '12px',
  },
  emptyCart: {
    color: 'var(--text-muted)',
    fontSize: '13px',
    textAlign: 'center',
    margin: 'auto 0',
  },
  cartItemsList: {
    flex: 1,
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  cartRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    background: 'rgba(10, 15, 30, 0.6)',
    padding: '8px 12px',
    borderRadius: '6px',
    fontSize: '13px',
  },
  cartItemName: {
    fontWeight: 600,
  },
  cartItemPrice: {
    fontFamily: 'var(--font-cyber)',
    color: '#00f0ff',
  },
  cartRemoveBtn: {
    background: 'transparent',
    border: 'none',
    color: '#ef4444',
    cursor: 'pointer',
    fontSize: '14px',
  },
  cartSummary: {
    borderTop: '1px solid var(--border-subtle)',
    paddingTop: '14px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  totalRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    fontSize: '14px',
    fontWeight: 700,
  },
  totalSum: {
    fontFamily: 'var(--font-cyber)',
    fontSize: '18px',
    color: '#10b981',
  },
  checkoutBtn: {
    width: '100%',
    padding: '12px',
  },
  orderAlert: {
    background: 'rgba(16, 185, 129, 0.2)',
    border: '1px solid #10b981',
    borderRadius: '6px',
    padding: '8px 12px',
    color: '#6ee7b7',
    fontSize: '12px',
    marginBottom: '10px',
  },
  adminPane: {
    width: '100%',
    height: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  adminCard: {
    width: '600px',
    padding: '36px',
    display: 'flex',
    flexDirection: 'column',
    gap: '18px',
  },
  adminTitle: {
    fontSize: '22px',
  },
  adminSubtitle: {
    color: 'var(--text-muted)',
    fontSize: '13px',
  },
  adminSuccessToast: {
    background: 'rgba(168, 85, 247, 0.2)',
    border: '1px solid #a855f7',
    borderRadius: '6px',
    padding: '10px',
    color: '#d8b4fe',
    fontSize: '13px',
  },
  reasonButtons: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
  },
  reasonBtn: {
    fontSize: '12px',
    padding: '8px 14px',
  },
  fieldLabel: {
    fontFamily: 'var(--font-cyber)',
    fontSize: '11px',
    color: 'var(--cyan-neon)',
  },
  inputGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  sendCallBtn: {
    width: '100%',
    padding: '12px',
  },
  systemPane: {
    width: '100%',
    height: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  specsCard: {
    width: '820px',
    maxWidth: '95vw',
    maxHeight: '100%',
    overflowY: 'auto',
    padding: '30px',
    display: 'flex',
    flexDirection: 'column',
    gap: '18px',
  },
  specsTitle: {
    fontSize: '22px',
  },
  specGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, 1fr)',
    gap: '14px',
  },
  specItem: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    background: 'rgba(10, 15, 30, 0.6)',
    padding: '12px 16px',
    borderRadius: '8px',
    border: '1px solid var(--border-subtle)',
  },
  specKey: {
    fontSize: '11px',
    fontFamily: 'var(--font-cyber)',
    color: 'var(--text-muted)',
  },
  specVal: {
    fontSize: '14px',
    fontWeight: 700,
    color: '#fff',
  },
  miniHudContainer: {
    position: 'fixed',
    top: '12px',
    right: '20px',
    zIndex: 99999,
  },
  miniHudCard: {
    display: 'flex',
    alignItems: 'center',
    gap: '20px',
    padding: '10px 20px',
    borderRadius: '12px',
  },
  miniHudLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  miniHudDot: {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    background: '#10b981',
  },
  miniHudStation: {
    fontFamily: 'var(--font-cyber)',
    fontSize: '13px',
    fontWeight: 700,
    color: '#00f0ff',
  },
  miniHudUser: {
    fontSize: '13px',
    color: 'var(--text-muted)',
  },
  miniHudCenter: {
    display: 'flex',
    alignItems: 'baseline',
    gap: '6px',
  },
  miniHudTimerLabel: {
    fontFamily: 'var(--font-cyber)',
    fontSize: '10px',
    color: 'var(--text-muted)',
  },
  miniHudTimerValue: {
    fontFamily: 'var(--font-cyber)',
    fontSize: '18px',
    fontWeight: 900,
  },
  miniHudRight: {
    display: 'flex',
    gap: '8px',
  },
  miniHudBtn: {
    fontSize: '11px',
    padding: '6px 12px',
  },
};
