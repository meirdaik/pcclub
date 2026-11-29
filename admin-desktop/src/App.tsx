import { useEffect, useState, useCallback, useRef } from 'react';
import { ClubPc, MinorCurfewStatus, SecurityStatus, Tariff } from './types';
import { initAdminConfig, getAdminConfig } from './services/config';
import { api } from './services/api';
import HeaderBar from './components/HeaderBar';
import PcCard from './components/PcCard';
import PcControlModal from './components/PcControlModal';
import AlertsDrawer from './components/AlertsDrawer';
import SettingsModal from './components/SettingsModal';
import ShiftModal from './components/ShiftModal';
import OrdersDrawer from './components/OrdersDrawer';
import BroadcastModal from './components/BroadcastModal';
import PlayersModal from './components/PlayersModal';
import TariffsModal from './components/TariffsModal';
import AnalyticsModal from './components/AnalyticsModal';
import PromosModal from './components/PromosModal';
import InventoryModal from './components/InventoryModal';
import TournamentsModal from './components/TournamentsModal';
import TicketsModal from './components/TicketsModal';
import CyberParallaxBg from './components/CyberParallaxBg';
import CashierLockOverlay from './components/CashierLockOverlay';
import ToastContainer, { ToastItem } from './components/ToastContainer';

export default function App() {
  const [pcs, setPcs] = useState<ClubPc[]>([]);
  const [tariffs, setTariffs] = useState<Tariff[]>([]);
  const [pendingOrdersCount, setPendingOrdersCount] = useState<number>(0);
  const [lowStockCount, setLowStockCount] = useState<number>(0);
  const [openTicketsCount, setOpenTicketsCount] = useState<number>(0);
  const [curfewStatus, setCurfewStatus] = useState<MinorCurfewStatus | null>(null);
  const [securityStatus, setSecurityStatus] = useState<SecurityStatus | null>(null);
  const [activeShiftRevenue, setActiveShiftRevenue] = useState<number>(0);
  const [isDeskLocked, setIsDeskLocked] = useState<boolean>(false);
  const [isConnected, setIsConnected] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // View & Filters
  const [viewMode, setViewMode] = useState<'grid' | 'map'>('grid');
  const [filterZone, setFilterZone] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Modals & Drawers
  const [selectedPc, setSelectedPc] = useState<ClubPc | null>(null);
  const [isAlertsOpen, setIsAlertsOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isShiftOpen, setIsShiftOpen] = useState<boolean>(false);
  const [isOrdersOpen, setIsOrdersOpen] = useState<boolean>(false);
  const [isBroadcastOpen, setIsBroadcastOpen] = useState<boolean>(false);
  const [isPlayersOpen, setIsPlayersOpen] = useState<boolean>(false);
  const [isTariffsOpen, setIsTariffsOpen] = useState<boolean>(false);
  const [isAnalyticsOpen, setIsAnalyticsOpen] = useState<boolean>(false);
  const [isPromosOpen, setIsPromosOpen] = useState<boolean>(false);
  const [isInventoryOpen, setIsInventoryOpen] = useState<boolean>(false);
  const [isTournamentsOpen, setIsTournamentsOpen] = useState<boolean>(false);
  const [isTicketsOpen, setIsTicketsOpen] = useState<boolean>(false);

  const notify = useCallback((type: ToastItem['type'], message: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-4), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Audio tone for alerts
  const lastAlertCount = useRef<number>(0);
  const playAlertChime = () => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.3);
      gain.gain.setValueAtTime(0.25, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.3);
    } catch {}
  };

  const loadData = useCallback(async () => {
    try {
      const [pcList, tariffList, ordersList, shiftData, barList, curfewData, secData, ticketsList] = await Promise.all([
        api.fetchPcs(),
        api.fetchTariffs().catch(() => []),
        api.fetchOrders().catch(() => []),
        api.fetchShiftCurrent().catch(() => null),
        api.fetchBarProducts().catch(() => []),
        api.fetchCurfewStatus().catch(() => null),
        api.fetchSecurityStatus().catch(() => null),
        api.fetchTickets().catch(() => []),
      ]);
      setPcs(pcList);
      if (tariffList.length > 0) setTariffs(tariffList);
      if (Array.isArray(ordersList)) {
        const pending = ordersList.filter((o: any) => o.status === 'PENDING').length;
        setPendingOrdersCount(pending);
      }
      if (Array.isArray(barList)) {
        setLowStockCount(barList.filter((p) => p.low_stock).length);
      }
      if (Array.isArray(ticketsList)) {
        setOpenTicketsCount(ticketsList.filter((t) => t.status !== 'RESOLVED').length);
      }
      if (curfewData) setCurfewStatus(curfewData);
      if (secData) setSecurityStatus(secData);
      if (shiftData && typeof shiftData.total_revenue_kzt === 'number') {
        setActiveShiftRevenue(shiftData.total_revenue_kzt);
      }
      setIsConnected(true);

      const currentAlerts = pcList.filter((p) => p.status === 'ALERT').length;
      if (currentAlerts > lastAlertCount.current) {
        playAlertChime();
      }
      lastAlertCount.current = currentAlerts;

      setSelectedPc((prev) => {
        if (!prev) return null;
        return pcList.find((p) => p.pc_id === prev.pc_id || p.id === prev.id) || prev;
      });
    } catch (err) {
      console.warn('[Admin Dashboard] Sync failed:', err);
      setIsConnected(false);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    initAdminConfig().then(() => {
      loadData();
    });
    const cfg = getAdminConfig();
    const interval = setInterval(loadData, cfg.pollIntervalMs || 2000);
    return () => clearInterval(interval);
  }, [loadData]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setIsDeskLocked(true);
        return;
      }
      if (e.key === 'Escape') {
        setSelectedPc(null);
        setIsAlertsOpen(false);
        setIsSettingsOpen(false);
        setIsShiftOpen(false);
        setIsOrdersOpen(false);
        setIsBroadcastOpen(false);
        setIsPlayersOpen(false);
        setIsTariffsOpen(false);
        setIsAnalyticsOpen(false);
        setIsPromosOpen(false);
        setIsInventoryOpen(false);
        setIsTournamentsOpen(false);
        setIsTicketsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Quick Card Handlers
  const handleQuickUnlock = async (pc: ClubPc) => {
    const isVip = (pc.zone || '').toLowerCase().includes('vip');
    const res = await api.unlockPc(pc.pc_id, 'player1', 3600, isVip);
    if (res.ok) {
      notify('success', `${pc.label} unlocked for @player1 (1h)`);
      loadData();
    } else {
      notify('error', res.detail || `Could not unlock ${pc.label}`);
    }
  };

  const handleQuickExtend = async (pc: ClubPc, seconds: number) => {
    const ok = await api.extendPc(pc.pc_id, seconds);
    if (ok) {
      notify('success', `Extended ${pc.label} by +${seconds / 60} min`);
      loadData();
    } else {
      notify('error', `Could not extend time on ${pc.label}`);
    }
  };

  const handleQuickPauseToggle = async (pc: ClubPc) => {
    const isPaused = pc.status === 'PAUSED' || Boolean(pc.is_paused);
    const res = isPaused ? await api.resumePc(pc.pc_id) : await api.pausePc(pc.pc_id);
    if (res.ok) {
      notify('info', res.detail || `${pc.label} ${isPaused ? 'resumed' : 'paused'}`);
      loadData();
    } else {
      notify('error', res.detail || `Failed to toggle pause on ${pc.label}`);
    }
  };

  const handleQuickLock = async (pc: ClubPc) => {
    if (!confirm(`Force LOCK ${pc.label}? Active games will close.`)) return;
    const ok = await api.lockPc(pc.pc_id);
    if (ok) {
      notify('warning', `${pc.label} force-locked`);
      loadData();
    } else {
      notify('error', `Could not lock ${pc.label}`);
    }
  };

  const handleQuickCancelReserve = async (pc: ClubPc) => {
    const ok = await api.cancelReservePc(pc.pc_id);
    if (ok) {
      notify('info', `Reservation cancelled on ${pc.label}`);
      loadData();
    }
  };

  const handleQuickWake = async (pc: ClubPc) => {
    if (!pc.mac_address) return;
    const ok = await api.wakeOnLan(pc.pc_id, pc.mac_address);
    if (ok) {
      notify('info', `Wake-on-LAN magic packet sent to ${pc.label}`);
    } else {
      notify('error', `Failed to dispatch WoL packet to ${pc.label}`);
    }
  };

  const handleClearAlert = async (pc: ClubPc) => {
    const ok = await api.clearAlert(pc.pc_id);
    if (ok) {
      notify('success', `Alert dismissed on ${pc.label}`);
      loadData();
    }
  };

  // Modal Handlers
  const handleModalUnlock = async (
    pc: ClubPc,
    username: string,
    seconds: number,
    opts?: { tariffId?: string; chargeBalance?: boolean; paymentMethod?: string },
  ) => {
    const isVip = (pc.zone || '').toLowerCase().includes('vip');
    const res = await api.unlockPc(pc.pc_id, username, seconds, isVip, opts);
    if (!res.ok) throw new Error(res.detail || 'Unlock command failed');
    notify('success', `${pc.label} unlocked for @${username} (${Math.round(seconds / 60)}m)`);
    loadData();
  };

  const handleModalLock = async (pc: ClubPc) => {
    const ok = await api.lockPc(pc.pc_id);
    if (!ok) throw new Error('Lock command failed');
    notify('warning', `${pc.label} locked`);
    loadData();
  };

  const handleModalExtend = async (pc: ClubPc, seconds: number) => {
    const ok = await api.extendPc(pc.pc_id, seconds);
    if (!ok) throw new Error('Extend command failed');
    notify('success', `${pc.label} extended +${seconds / 60}m`);
    loadData();
  };

  const handleModalReboot = async (pc: ClubPc) => {
    const ok = await api.rebootPc(pc.pc_id);
    if (!ok) throw new Error('Reboot command failed');
    notify('warning', `Reboot dispatched to ${pc.label}`);
    loadData();
  };

  const handleModalShutdown = async (pc: ClubPc) => {
    const ok = await api.shutdownPc(pc.pc_id);
    if (!ok) throw new Error('Shutdown command failed');
    notify('warning', `Shutdown dispatched to ${pc.label}`);
    loadData();
  };

  const handleModalTransfer = async (fromPc: ClubPc, toPcId: string) => {
    const res = await api.transferPcSession(fromPc.pc_id, toPcId);
    if (!res.ok) throw new Error(res.detail || 'Session transfer failed');
    notify('success', res.detail || `Moved session from ${fromPc.label} to ${toPcId}`);
    loadData();
  };

  // Filter logic
  const filteredPcs = pcs.filter((pc) => {
    if (filterZone !== 'ALL' && !(pc.zone || '').toUpperCase().includes(filterZone)) return false;
    if (filterStatus !== 'ALL' && pc.status !== filterStatus) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchLabel = pc.label.toLowerCase().includes(q);
      const matchUser = pc.current_user?.toLowerCase().includes(q) ?? false;
      const matchGame = pc.current_game?.toLowerCase().includes(q) ?? false;
      if (!matchLabel && !matchUser && !matchGame) return false;
    }
    return true;
  });

  const alertPcs = pcs.filter((p) => p.status === 'ALERT');
  const standardPcs = filteredPcs.filter((p) => !(p.zone || '').toLowerCase().includes('vip'));
  const vipPcs = filteredPcs.filter((p) => (p.zone || '').toLowerCase().includes('vip'));

  const renderFloorSeat = (pc: ClubPc) => {
    const color =
      pc.status === 'ALERT'
        ? '#ffea00'
        : pc.status === 'PAUSED'
        ? '#38bdf8'
        : pc.status === 'BUSY'
        ? '#ff0055'
        : pc.status === 'RESERVED'
        ? '#ff9f1c'
        : pc.status === 'FREE'
        ? '#00ff88'
        : '#475569';
    return (
      <div
        key={pc.id || pc.pc_id}
        onClick={() => setSelectedPc(pc)}
        className={pc.status === 'ALERT' ? 'alert-pulse' : ''}
        style={{
          ...styles.floorSeat,
          borderColor: color,
          boxShadow: pc.status !== 'OFFLINE' ? `0 0 18px ${color}33` : 'none',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="font-orbitron" style={{ fontSize: '14px', fontWeight: 900, color: '#fff' }}>
            {pc.label}
          </span>
          <span style={{ width: '9px', height: '9px', borderRadius: '50%', backgroundColor: color, boxShadow: `0 0 8px ${color}` }} />
        </div>
        <div style={{ fontSize: '11px', color, fontWeight: 800, marginTop: '6px' }}>{pc.status}</div>
        <div style={{ fontSize: '12px', color: pc.status === 'OFFLINE' ? '#64748b' : '#cbd5e1', marginTop: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {pc.current_user
            ? `@${pc.current_user}`
            : pc.reservation?.user
            ? `Hold: @${pc.reservation.user}`
            : pc.status === 'OFFLINE'
            ? 'Offline / Power Off'
            : 'Ready for Player'}
        </div>
        {pc.remaining_seconds > 0 && (
          <div className="font-orbitron" style={{ fontSize: '13px', fontWeight: 800, color: '#fff', marginTop: '6px' }}>
            {Math.floor(pc.remaining_seconds / 60)}m left
          </div>
        )}
      </div>
    );
  };

  return (
    <div style={styles.appContainer}>
      <CyberParallaxBg />
      <HeaderBar
        pcs={pcs}
        isConnected={isConnected}
        onRefresh={loadData}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenAlerts={() => setIsAlertsOpen(true)}
        onOpenBroadcast={() => setIsBroadcastOpen(true)}
        onOpenOrders={() => setIsOrdersOpen(true)}
        onOpenShift={() => setIsShiftOpen(true)}
        onOpenPlayers={() => setIsPlayersOpen(true)}
        onOpenTariffs={() => setIsTariffsOpen(true)}
        onOpenAnalytics={() => setIsAnalyticsOpen(true)}
        onOpenPromos={() => setIsPromosOpen(true)}
        onOpenInventory={() => setIsInventoryOpen(true)}
        onOpenTournaments={() => setIsTournamentsOpen(true)}
        onOpenTickets={() => setIsTicketsOpen(true)}
        onLockDesk={() => setIsDeskLocked(true)}
        securityStatus={securityStatus}
        alertCount={alertPcs.length}
        pendingOrdersCount={pendingOrdersCount}
        lowStockCount={lowStockCount}
        openTicketsCount={openTicketsCount}
        curfewActive={Boolean(curfewStatus?.curfew_active)}
        seatedMinorsCount={curfewStatus?.seated_minors?.length || 0}
        activeShiftRevenue={activeShiftRevenue}
        viewMode={viewMode}
        setViewMode={setViewMode}
        filterZone={filterZone}
        setFilterZone={setFilterZone}
        filterStatus={filterStatus}
        setFilterStatus={setFilterStatus}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
      />

      <main style={styles.mainGridArea}>
        {isLoading && pcs.length === 0 ? (
          <div style={styles.loadingState}>
            <div style={{ fontSize: '36px', marginBottom: '12px' }}>🔄</div>
            <div className="font-orbitron" style={{ color: '#00f0ff', fontSize: '18px' }}>
              CONNECTING TO CLUB ARENA STATIONS...
            </div>
            <div style={{ color: 'var(--text-muted)', fontSize: '13px', marginTop: '6px' }}>
              Polling station telemetry from club server
            </div>
          </div>
        ) : filteredPcs.length === 0 ? (
          <div style={styles.emptyFilterNotice}>
            <div style={{ fontSize: '32px', marginBottom: '8px' }}>🔍</div>
            <div className="font-orbitron" style={{ color: '#fff', fontSize: '16px' }}>
              NO STATIONS MATCH FILTER
            </div>
            <div style={{ color: 'var(--text-muted)', fontSize: '12px', marginTop: '4px' }}>
              Try selecting "ALL ZONES" or clearing the search query.
            </div>
          </div>
        ) : viewMode === 'map' ? (
          <div style={styles.floorPlanWrapper}>
            {/* Cashier Reception Desk */}
            <div style={styles.receptionDesk}>
              <span>🖥️ CASHIER & SNACK BAR RECEPTION DESK</span>
              <span style={{ fontSize: '11px', color: '#94a3b8' }}>Click any station pod to open Command Center</span>
            </div>

            <div style={styles.floorZones}>
              {/* Standard Arena Hall */}
              {standardPcs.length > 0 && (
                <div style={styles.zoneHall}>
                  <div style={styles.zoneHallHeader}>
                    <span className="font-orbitron" style={{ color: '#00f0ff', fontWeight: 900 }}>
                      🎮 MAIN STANDARD HALL ({standardPcs.length} PCs)
                    </span>
                    <span style={{ fontSize: '11px', color: '#94a3b8' }}>RTX 4060 • 240Hz Fast IPS</span>
                  </div>
                  <div style={styles.floorGrid}>{standardPcs.map(renderFloorSeat)}</div>
                </div>
              )}

              {/* VIP Esports Pod */}
              {vipPcs.length > 0 && (
                <div style={{ ...styles.zoneHall, borderColor: 'rgba(168, 85, 247, 0.45)', background: 'rgba(157, 78, 221, 0.06)' }}>
                  <div style={styles.zoneHallHeader}>
                    <span className="font-orbitron" style={{ color: '#e0aaff', fontWeight: 900 }}>
                      💎 VIP BOOTCAMP POD ({vipPcs.length} PCs)
                    </span>
                    <span style={{ fontSize: '11px', color: '#c084fc' }}>RTX 4080 Super • 360Hz OLED</span>
                  </div>
                  <div style={styles.floorGrid}>{vipPcs.map(renderFloorSeat)}</div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div style={styles.grid}>
            {filteredPcs.map((pc) => (
              <PcCard
                key={pc.id || pc.pc_id}
                pc={pc}
                onOpenControl={(p) => setSelectedPc(p)}
                onQuickUnlock={handleQuickUnlock}
                onQuickExtend={handleQuickExtend}
                onQuickLock={handleQuickLock}
                onQuickPauseToggle={handleQuickPauseToggle}
                onQuickCancelReserve={handleQuickCancelReserve}
                onQuickWake={handleQuickWake}
                onClearAlert={handleClearAlert}
              />
            ))}
          </div>
        )}
      </main>

      {/* Modals & Drawers */}
      {selectedPc && (
        <PcControlModal
          pc={selectedPc}
          tariffs={tariffs}
          allPcs={pcs}
          onClose={() => setSelectedPc(null)}
          onUnlock={handleModalUnlock}
          onLock={handleModalLock}
          onExtend={handleModalExtend}
          onPauseToggle={handleQuickPauseToggle}
          onReboot={handleModalReboot}
          onShutdown={handleModalShutdown}
          onTransfer={handleModalTransfer}
          onNotify={notify}
          onRefresh={loadData}
        />
      )}

      {isAlertsOpen && (
        <AlertsDrawer
          pcsWithAlerts={alertPcs}
          onClose={() => setIsAlertsOpen(false)}
          onClearAlert={handleClearAlert}
          onSelectPc={(pc) => {
            setIsAlertsOpen(false);
            setSelectedPc(pc);
          }}
        />
      )}

      {isSettingsOpen && (
        <SettingsModal
          onClose={() => setIsSettingsOpen(false)}
          onSaved={() => {
            notify('success', 'Server configuration updated');
            loadData();
          }}
        />
      )}

      {isShiftOpen && (
        <ShiftModal onClose={() => setIsShiftOpen(false)} onShiftUpdated={loadData} />
      )}

      {isOrdersOpen && (
        <OrdersDrawer onClose={() => setIsOrdersOpen(false)} onOrderUpdated={loadData} />
      )}

      {isBroadcastOpen && (
        <BroadcastModal pcs={pcs} onClose={() => setIsBroadcastOpen(false)} />
      )}

      {isPlayersOpen && (
        <PlayersModal onClose={() => setIsPlayersOpen(false)} onNotify={notify} onUpdated={loadData} />
      )}

      {isTariffsOpen && (
        <TariffsModal onClose={() => setIsTariffsOpen(false)} onNotify={notify} onUpdated={loadData} />
      )}

      {isAnalyticsOpen && (
        <AnalyticsModal onClose={() => setIsAnalyticsOpen(false)} onNotify={notify} onRefresh={loadData} />
      )}

      {isPromosOpen && <PromosModal onClose={() => setIsPromosOpen(false)} onNotify={notify} />}

      {isInventoryOpen && (
        <InventoryModal onClose={() => setIsInventoryOpen(false)} onNotify={notify} onUpdated={loadData} />
      )}

      {isTournamentsOpen && <TournamentsModal onClose={() => setIsTournamentsOpen(false)} onNotify={notify} />}

      {isTicketsOpen && (
        <TicketsModal
          onClose={() => setIsTicketsOpen(false)}
          onNotify={notify}
          onUpdated={loadData}
        />
      )}

      {isDeskLocked && (
        <CashierLockOverlay
          onUnlock={() => {
            setIsDeskLocked(false);
            notify('success', 'Cashier Desk Console unlocked');
          }}
        />
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  appContainer: {
    display: 'flex',
    flexDirection: 'column',
    height: '100vh',
    backgroundColor: 'var(--bg-dark)',
    position: 'relative',
  },
  mainGridArea: { flex: 1, overflowY: 'auto', padding: '22px', position: 'relative', zIndex: 1 },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '18px' },
  loadingState: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '60vh' },
  emptyFilterNotice: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    height: '40vh',
    backgroundColor: 'rgba(13, 18, 38, 0.4)',
    borderRadius: '12px',
    border: '1px solid var(--border-subtle)',
    padding: '40px',
  },
  floorPlanWrapper: { display: 'flex', flexDirection: 'column', gap: '18px' },
  receptionDesk: {
    padding: '12px 20px',
    borderRadius: '12px',
    background: 'linear-gradient(90deg, rgba(0,240,255,0.12), rgba(157,78,221,0.12))',
    border: '1px dashed rgba(0,240,255,0.45)',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    fontWeight: 800,
    fontSize: '12px',
    color: '#00f0ff',
    letterSpacing: '1px',
  },
  floorZones: { display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '18px' },
  zoneHall: {
    padding: '18px',
    borderRadius: '14px',
    backgroundColor: 'rgba(13, 18, 38, 0.6)',
    border: '1px solid rgba(0, 240, 255, 0.25)',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
  },
  zoneHallHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px' },
  floorGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '12px' },
  floorSeat: {
    padding: '12px',
    borderRadius: '10px',
    backgroundColor: 'rgba(7, 9, 19, 0.85)',
    border: '2px solid',
    cursor: 'pointer',
    minHeight: '94px',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    transition: 'transform 0.15s',
  },
};
