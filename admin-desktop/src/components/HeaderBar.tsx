import React, { useEffect, useState } from 'react';
import {
  Megaphone,
  ShoppingBag,
  Receipt,
  RefreshCw,
  Settings,
  Users,
  Tag,
  BarChart3,
  LayoutGrid,
  Map,
  Ticket,
  Package,
  Trophy,
  ShieldAlert,
  ShieldCheck,
  Lock,
  Wrench,
} from 'lucide-react';
import { ClubPc, SecurityStatus } from '../types';
import { getAdminConfig } from '../services/config';
import { useAdminLanguage, LangCode } from '../services/i18n';
import { useAdminTheme, ADMIN_THEME_SWATCHES } from '../services/theme';
import { adminSfx } from '../services/sfx';

interface HeaderBarProps {
  pcs: ClubPc[];
  isConnected: boolean;
  onRefresh: () => void;
  onOpenSettings: () => void;
  onOpenAlerts: () => void;
  onOpenBroadcast: () => void;
  onOpenOrders: () => void;
  onOpenShift: () => void;
  onOpenPlayers: () => void;
  onOpenTariffs: () => void;
  onOpenAnalytics: () => void;
  onOpenPromos: () => void;
  onOpenInventory: () => void;
  onOpenTournaments: () => void;
  onOpenTickets?: () => void;
  onLockDesk: () => void;
  securityStatus?: SecurityStatus | null;
  alertCount: number;
  pendingOrdersCount?: number;
  lowStockCount?: number;
  openTicketsCount?: number;
  curfewActive?: boolean;
  seatedMinorsCount?: number;
  activeShiftRevenue?: number;
  viewMode: 'grid' | 'map';
  setViewMode: (m: 'grid' | 'map') => void;
  filterZone: string;
  setFilterZone: (z: string) => void;
  filterStatus: string;
  setFilterStatus: (s: string) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
}

export default function HeaderBar({
  pcs,
  isConnected,
  onRefresh,
  onOpenSettings,
  onOpenAlerts,
  onOpenBroadcast,
  onOpenOrders,
  onOpenShift,
  onOpenPlayers,
  onOpenTariffs,
  onOpenAnalytics,
  onOpenPromos,
  onOpenInventory,
  onOpenTournaments,
  onOpenTickets,
  onLockDesk,
  securityStatus,
  alertCount,
  pendingOrdersCount = 0,
  lowStockCount = 0,
  openTicketsCount = 0,
  curfewActive = false,
  seatedMinorsCount = 0,
  activeShiftRevenue = 0,
  viewMode,
  setViewMode,
  filterZone,
  setFilterZone,
  filterStatus,
  setFilterStatus,
  searchQuery,
  setSearchQuery,
}: HeaderBarProps) {
  const config = getAdminConfig();
  const { lang, setLang, t } = useAdminLanguage();
  const { theme, setTheme } = useAdminTheme();
  const [muted, setMuted] = useState(adminSfx.isMuted());
  const [clock, setClock] = useState('');
  const [dateStr, setDateStr] = useState('');
  const [detectedLanIp, setDetectedLanIp] = useState<string | null>(null);

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setClock(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      setDateStr(now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }));
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isConnected) return;
    const fetchInfo = async () => {
      try {
        const res = await fetch(`${config.serverUrl}/api/system/info`);
        if (res.ok) {
          const data = await res.json();
          if (data.server_ip) setDetectedLanIp(data.server_ip);
        }
      } catch {}
    };
    fetchInfo();
  }, [isConnected, config.serverUrl]);

  const total = pcs.length;
  const busyCount = pcs.filter((p) => p.status === 'BUSY' || p.status === 'PAUSED' || (p.status === 'ALERT' && (p.remaining_seconds || 0) > 0)).length;
  const freeCount = pcs.filter((p) => p.status === 'FREE').length;
  const reservedCount = pcs.filter((p) => p.status === 'RESERVED').length;
  const offlineCount = pcs.filter((p) => p.status === 'OFFLINE').length;
  const occupancyRate = total > 0 ? Math.round((busyCount / total) * 100) : 0;

  return (
    <header style={styles.header}>
      {/* Top Brand & Command Bar */}
      <div style={styles.topRow}>
        <div style={styles.brandGroup}>
          <div style={styles.logoBadge}>
            <span style={styles.logoIcon}>🛡️</span>
            <div>
              <h1 style={styles.title} className="font-orbitron">
                {config.clubName}
              </h1>
              <span style={styles.subTitle}>ESPORTS ARENA OS • CASHIER COMMAND</span>
            </div>
          </div>

          <div
            style={{ ...styles.serverBadge, cursor: 'pointer' }}
            onClick={onOpenSettings}
            title="Click to configure Server LAN IP and port"
          >
            <span
              style={{
                ...styles.dot,
                backgroundColor: isConnected ? 'var(--status-free)' : 'var(--status-busy)',
                boxShadow: isConnected ? '0 0 8px #00ff88' : '0 0 8px #ff0055',
              }}
            />
            <span style={styles.serverText}>
              {isConnected
                ? `LAN ${detectedLanIp || config.serverIp}:${config.serverPort}`
                : 'Disconnected (Click to setup)'}
            </span>
          </div>

          <button
            onClick={onOpenShift}
            style={styles.revenuePill}
            title="Active Shift Cash Desk Revenue — Click for Z-Report"
          >
            💵 Shift: <strong className="font-orbitron" style={{ color: '#00ff88' }}>{activeShiftRevenue.toLocaleString()} ₸</strong>
          </button>

          <button
            onClick={onOpenAnalytics}
            style={{
              ...styles.revenuePill,
              backgroundColor: 'rgba(0, 240, 255, 0.09)',
              borderColor: 'rgba(0, 240, 255, 0.35)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
            }}
            title={`Arena OS v${securityStatus?.version || '2.0.0'} • Headers + Rate Limiter + Audit (${securityStatus?.audit_events_count ?? 0} events)`}
          >
            <ShieldCheck size={13} color="#00f0ff" />
            <span style={{ fontSize: '11px', fontWeight: 700, color: '#00f0ff' }}>
              SECURED v{securityStatus?.version || '2.0.0'}
            </span>
          </button>

          <button
            onClick={onOpenAnalytics}
            style={{
              ...styles.revenuePill,
              backgroundColor: curfewActive ? 'rgba(255, 0, 85, 0.14)' : 'rgba(245, 158, 11, 0.08)',
              borderColor: curfewActive ? 'rgba(255, 0, 85, 0.45)' : 'rgba(245, 158, 11, 0.3)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
            }}
            title="Kazakhstan 22:00 Minor Curfew Shield & Compliance Audit"
          >
            <ShieldAlert size={13} color={curfewActive ? '#ff4d88' : '#fbbf24'} />
            <span style={{ fontSize: '11px', fontWeight: 700, color: curfewActive ? '#ff4d88' : '#fbbf24' }}>
              {curfewActive ? `CURFEW (${seatedMinorsCount} minors)` : 'KZ 22:00 Shield'}
            </span>
          </button>
        </div>

        {/* Right Utility Group */}
        <div style={styles.rightGroup}>
          {alertCount > 0 && (
            <button onClick={onOpenAlerts} className="cyber-button alert-pulse" style={styles.alertNotificationBtn}>
              🔔 {alertCount} ALERT{alertCount > 1 ? 'S' : ''}
            </button>
          )}

          <button onClick={() => { adminSfx.playClick(); onOpenPlayers(); }} className="cyber-button secondary" style={styles.toolBtn} title="Players CRM & Balance Top-Up">
            <Users size={13} /> {t('players')}
          </button>

          <button onClick={() => { adminSfx.playClick(); onOpenPromos(); }} className="cyber-button secondary" style={styles.toolBtn} title="Promo Codes & Bonus Vouchers">
            <Ticket size={13} /> {t('promos')}
          </button>

          <button onClick={() => { adminSfx.playClick(); onOpenTournaments(); }} className="cyber-button secondary" style={styles.toolBtn} title="Esports Tournaments & Live Brackets">
            <Trophy size={13} /> {t('cups')}
          </button>

          <button
            onClick={() => { adminSfx.playClick(); onOpenInventory(); }}
            className="cyber-button secondary"
            style={{
              ...styles.toolBtn,
              borderColor: lowStockCount > 0 ? '#f59e0b' : undefined,
              color: lowStockCount > 0 ? '#fbbf24' : undefined,
            }}
            title="Bar POS Inventory & Restock"
          >
            <Package size={13} /> {t('stock')} {lowStockCount > 0 ? `(${lowStockCount}!)` : ''}
          </button>

          {onOpenTickets && (
            <button
              onClick={() => { adminSfx.playClick(); onOpenTickets(); }}
              className={`cyber-button ${openTicketsCount > 0 ? 'alert-pulse' : 'secondary'}`}
              style={{
                ...styles.toolBtn,
                borderColor: openTicketsCount > 0 ? '#fb923c' : undefined,
                color: openTicketsCount > 0 ? '#fdba74' : undefined,
                background: openTicketsCount > 0 ? 'rgba(251, 146, 60, 0.16)' : undefined,
              }}
              title="Hardware Maintenance Tickets & Desk Queue"
            >
              <Wrench size={13} /> {t('tickets')} {openTicketsCount > 0 ? `(${openTicketsCount})` : ''}
            </button>
          )}

          <button onClick={() => { adminSfx.playClick(); onOpenTariffs(); }} className="cyber-button secondary" style={styles.toolBtn} title="Manage Tariffs & Time Packages">
            <Tag size={13} /> {t('tariffs')}
          </button>

          <button onClick={() => { adminSfx.playClick(); onOpenAnalytics(); }} className="cyber-button secondary" style={styles.toolBtn} title="Live Analytics, Curfew & Audit Log">
            <BarChart3 size={13} /> {t('analytics')}
          </button>

          <button
            onClick={() => { adminSfx.playClick(); onOpenOrders(); }}
            className={`cyber-button ${pendingOrdersCount > 0 ? 'alert-pulse' : 'secondary'}`}
            style={{
              ...styles.toolBtn,
              background: pendingOrdersCount > 0 ? 'rgba(245, 158, 11, 0.2)' : undefined,
              borderColor: pendingOrdersCount > 0 ? '#f59e0b' : undefined,
              color: pendingOrdersCount > 0 ? '#f59e0b' : undefined,
            }}
            title="Snack Bar Orders"
          >
            <ShoppingBag size={13} /> {t('bar')} {pendingOrdersCount > 0 ? `(${pendingOrdersCount})` : ''}
          </button>

          <button onClick={() => { adminSfx.playClick(); onOpenBroadcast(); }} className="cyber-button secondary" style={styles.toolBtn} title="Broadcast Popup to PCs">
            <Megaphone size={13} /> {t('broadcast')}
          </button>

          <button onClick={() => { adminSfx.playClick(); onOpenShift(); }} className="cyber-button secondary" style={styles.toolBtn} title="Cashier Shift & Z-Report">
            <Receipt size={13} /> {t('shift')}
          </button>

          {/* Compact Language, Theme & SFX Switcher */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 6px', borderRadius: '8px', backgroundColor: 'rgba(7, 9, 19, 0.8)', border: '1px solid var(--border-subtle)' }}>
            {(['en', 'ru', 'kz'] as LangCode[]).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => {
                  adminSfx.playClick();
                  setLang(code);
                }}
                style={{
                  padding: '2px 5px',
                  fontSize: '10px',
                  fontWeight: 900,
                  borderRadius: '4px',
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor: lang === code ? 'var(--border-neon)' : 'transparent',
                  color: lang === code ? '#070913' : '#94a3b8',
                }}
              >
                {code.toUpperCase()}
              </button>
            ))}
            <div style={{ width: '1px', height: '13px', backgroundColor: 'rgba(255,255,255,0.12)', margin: '0 2px' }} />
            {ADMIN_THEME_SWATCHES.map((sw) => (
              <button
                key={sw.id}
                type="button"
                title={sw.label}
                onClick={() => {
                  adminSfx.playClick();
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
              title={muted ? 'Unmute Console SFX' : 'Mute Console SFX'}
              onClick={() => {
                const next = !muted;
                adminSfx.setMuted(next);
                setMuted(next);
                if (!next) adminSfx.playClick();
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

          <button onClick={onRefresh} className="cyber-button secondary" style={styles.iconOnlyBtn} title="Force refresh">
            <RefreshCw size={14} />
          </button>

          <button onClick={onOpenSettings} className="cyber-button secondary" style={styles.iconOnlyBtn} title="Server Settings">
            <Settings size={14} />
          </button>

          <button
            onClick={onLockDesk}
            className="cyber-button danger"
            style={styles.toolBtn}
            title="Lock Cashier Console (Ctrl+L)"
          >
            <Lock size={13} /> {t('lock')}
          </button>

          <div style={styles.clockBox}>
            <div style={styles.clockTime} className="font-orbitron">
              {clock}
            </div>
            <div style={styles.clockDate}>{dateStr}</div>
          </div>
        </div>
      </div>

      {/* KPI Stats Strip */}
      <div style={styles.kpiStrip}>
        <div style={styles.kpiCard}>
          <span style={styles.kpiLabel}>{t('totalStations')}</span>
          <span style={styles.kpiValue} className="font-orbitron">{total}</span>
        </div>
        <div style={styles.kpiCard}>
          <span style={{ ...styles.kpiLabel, color: 'var(--status-free)' }}>{t('readyFree')}</span>
          <span style={{ ...styles.kpiValue, color: 'var(--status-free)' }} className="font-orbitron">{freeCount}</span>
        </div>
        <div style={styles.kpiCard}>
          <span style={{ ...styles.kpiLabel, color: 'var(--status-busy)' }}>{t('activeBusy')}</span>
          <span style={{ ...styles.kpiValue, color: 'var(--status-busy)' }} className="font-orbitron">{busyCount}</span>
        </div>
        <div style={styles.kpiCard}>
          <span style={{ ...styles.kpiLabel, color: '#ff9f1c' }}>{t('reserved')}</span>
          <span style={{ ...styles.kpiValue, color: '#ff9f1c' }} className="font-orbitron">{reservedCount}</span>
        </div>
        <div style={styles.kpiCard}>
          <span style={{ ...styles.kpiLabel, color: 'var(--status-alert)' }}>{t('alerts')}</span>
          <span style={{ ...styles.kpiValue, color: 'var(--status-alert)' }} className="font-orbitron">{alertCount}</span>
        </div>
        <div style={styles.kpiCard}>
          <span style={{ ...styles.kpiLabel, color: 'var(--status-offline)' }}>{t('offline')}</span>
          <span style={{ ...styles.kpiValue, color: 'var(--status-offline)' }} className="font-orbitron">{offlineCount}</span>
        </div>
        <div style={{ ...styles.kpiCard, flex: 1.3 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
            <span style={styles.kpiLabel}>{t('occupancy')}</span>
            <span style={{ fontSize: '13px', fontWeight: 'bold', color: 'var(--border-neon)' }}>{occupancyRate}%</span>
          </div>
          <div style={styles.occupancyTrack}>
            <div
              style={{
                ...styles.occupancyBar,
                width: `${occupancyRate}%`,
                background: occupancyRate > 75 ? 'var(--status-busy)' : 'linear-gradient(90deg, #00f0ff, #9d4edd)',
              }}
            />
          </div>
        </div>
      </div>

      {/* Filter, View Switcher & Search Bar */}
      <div style={styles.filterRow}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* Grid / Floor Map Switcher */}
          <div style={styles.viewToggle}>
            <button
              onClick={() => setViewMode('grid')}
              style={{
                ...styles.viewBtn,
                backgroundColor: viewMode === 'grid' ? 'rgba(0, 240, 255, 0.2)' : 'transparent',
                color: viewMode === 'grid' ? '#00f0ff' : '#94a3b8',
              }}
              title="Card Grid View"
            >
              <LayoutGrid size={13} /> Grid
            </button>
            <button
              onClick={() => setViewMode('map')}
              style={{
                ...styles.viewBtn,
                backgroundColor: viewMode === 'map' ? 'rgba(157, 78, 221, 0.25)' : 'transparent',
                color: viewMode === 'map' ? '#e0aaff' : '#94a3b8',
              }}
              title="Interactive Club Floor Plan"
            >
              <Map size={13} /> Floor Map
            </button>
          </div>

          <div style={styles.zoneTabs}>
            {['ALL', 'STANDARD', 'VIP'].map((z) => (
              <button
                key={z}
                onClick={() => setFilterZone(z)}
                className="cyber-button"
                style={{
                  ...styles.filterPill,
                  backgroundColor: filterZone === z ? 'var(--border-neon)' : 'rgba(30, 38, 72, 0.4)',
                  color: filterZone === z ? '#070913' : 'var(--text-muted)',
                  borderColor: filterZone === z ? 'var(--border-neon)' : '#2a3560',
                }}
              >
                {z === 'ALL' ? 'ALL ZONES' : `${z}`}
              </button>
            ))}
          </div>
        </div>

        <div style={styles.statusTabs}>
          {[
            { id: 'ALL', label: 'All' },
            { id: 'FREE', label: '🟢 Free' },
            { id: 'BUSY', label: '🔴 Busy' },
            { id: 'PAUSED', label: '⏸ Paused' },
            { id: 'RESERVED', label: '📅 Reserved' },
            { id: 'ALERT', label: '⚠️ Alerts' },
            { id: 'OFFLINE', label: '⚪ Offline' },
          ].map((st) => (
            <button
              key={st.id}
              onClick={() => setFilterStatus(st.id)}
              className="cyber-button"
              style={{
                ...styles.statusPill,
                backgroundColor: filterStatus === st.id ? 'rgba(0, 240, 255, 0.2)' : 'transparent',
                borderColor: filterStatus === st.id ? 'var(--border-neon)' : 'transparent',
                color: filterStatus === st.id ? '#fff' : 'var(--text-muted)',
              }}
            >
              {st.label}
            </button>
          ))}
        </div>

        <div style={styles.searchBox}>
          <input
            type="text"
            className="cyber-input"
            placeholder="🔍 Search PC, gamer, game..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={styles.searchInput}
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery('')} style={styles.clearSearchBtn}>
              ✕
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

const styles: Record<string, React.CSSProperties> = {
  header: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    padding: '14px 22px',
    backgroundColor: 'rgba(10, 14, 34, 0.88)',
    backdropFilter: 'blur(16px)',
    borderBottom: '1px solid var(--border-subtle)',
    boxShadow: '0 4px 20px rgba(0, 0, 0, 0.5)',
    position: 'relative',
    zIndex: 2,
  },
  topRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' },
  brandGroup: { display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' },
  logoBadge: { display: 'flex', alignItems: 'center', gap: '10px' },
  logoIcon: { fontSize: '26px' },
  title: { fontSize: '18px', fontWeight: 900, color: '#00f0ff', letterSpacing: '1px', margin: 0 },
  subTitle: { fontSize: '10px', color: 'var(--text-muted)', letterSpacing: '1.2px', fontWeight: 'bold' },
  serverBadge: {
    display: 'flex',
    alignItems: 'center',
    gap: '7px',
    padding: '5px 11px',
    backgroundColor: 'rgba(7, 9, 19, 0.8)',
    borderRadius: '20px',
    border: '1px solid var(--border-subtle)',
  },
  revenuePill: {
    padding: '5px 12px',
    borderRadius: '20px',
    backgroundColor: 'rgba(0, 255, 136, 0.08)',
    border: '1px solid rgba(0, 255, 136, 0.3)',
    color: '#cbd5e1',
    fontSize: '12px',
    cursor: 'pointer',
  },
  dot: { width: '8px', height: '8px', borderRadius: '50%' },
  serverText: { fontSize: '11px', color: '#cbd5e1', fontWeight: 600 },
  rightGroup: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
  alertNotificationBtn: {
    padding: '7px 12px',
    background: 'rgba(255, 234, 0, 0.2)',
    borderColor: '#ffea00',
    color: '#ffea00',
    fontWeight: 'bold',
    fontSize: '11px',
  },
  clockBox: { textAlign: 'right', paddingLeft: '10px', borderLeft: '1px solid var(--border-subtle)' },
  clockTime: { fontSize: '16px', fontWeight: 900, color: '#fff' },
  clockDate: { fontSize: '10px', color: 'var(--text-muted)' },
  toolBtn: { padding: '7px 11px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '5px' },
  iconOnlyBtn: { padding: '7px 9px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
  kpiStrip: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))', gap: '10px' },
  kpiCard: {
    backgroundColor: 'rgba(13, 18, 38, 0.65)',
    border: '1px solid var(--border-subtle)',
    borderRadius: '8px',
    padding: '8px 12px',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
  },
  kpiLabel: { fontSize: '9px', letterSpacing: '1px', color: 'var(--text-muted)', fontWeight: 'bold', marginBottom: '2px' },
  kpiValue: { fontSize: '20px', fontWeight: 900, color: '#fff' },
  occupancyTrack: { width: '100%', height: '7px', backgroundColor: '#070913', borderRadius: '4px', overflow: 'hidden' },
  occupancyBar: { height: '100%', borderRadius: '4px', transition: 'width 0.4s ease-in-out' },
  filterRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' },
  viewToggle: {
    display: 'flex',
    backgroundColor: '#070913',
    borderRadius: '8px',
    border: '1px solid var(--border-subtle)',
    padding: '3px',
    gap: '3px',
  },
  viewBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '5px',
    padding: '5px 10px',
    borderRadius: '6px',
    border: 'none',
    fontSize: '11px',
    fontWeight: 700,
    cursor: 'pointer',
  },
  zoneTabs: { display: 'flex', gap: '6px' },
  filterPill: { padding: '5px 12px', fontSize: '11px' },
  statusTabs: {
    display: 'flex',
    gap: '3px',
    backgroundColor: '#070913',
    padding: '3px',
    borderRadius: '8px',
    border: '1px solid var(--border-subtle)',
    flexWrap: 'wrap',
  },
  statusPill: { padding: '5px 10px', fontSize: '11px', border: '1px solid transparent' },
  searchBox: { position: 'relative', display: 'flex', alignItems: 'center' },
  searchInput: { width: '210px', paddingRight: '26px' },
  clearSearchBtn: { position: 'absolute', right: '8px', background: 'none', border: 'none', color: '#8892b0', cursor: 'pointer', fontSize: '12px' },
};
