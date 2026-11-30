import React, { useState, useEffect } from 'react';
import { BarChart3, TrendingUp, ShoppingBag, Users, Receipt, RefreshCw, X, ShieldAlert, Zap, Lock, ScrollText } from 'lucide-react';
import { api } from '../services/api';
import { AuditLogItem, CashierShift, ClubAnalytics, MinorCurfewStatus } from '../types';

interface AnalyticsModalProps {
  onClose: () => void;
  onNotify?: (type: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  onRefresh?: () => void;
}

export default function AnalyticsModal({ onClose, onNotify, onRefresh }: AnalyticsModalProps) {
  const [analytics, setAnalytics] = useState<ClubAnalytics | null>(null);
  const [shifts, setShifts] = useState<CashierShift[]>([]);
  const [curfew, setCurfew] = useState<MinorCurfewStatus | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [tab, setTab] = useState<'overview' | 'shifts' | 'ledger' | 'audit'>('overview');
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState(false);
  const [auditFilter, setAuditFilter] = useState('');
  const [digest, setDigest] = useState<any | null>(null);
  const [hourly, setHourly] = useState<{
    peak_hour: string;
    peak_sessions: number;
    total_sessions: number;
    hours: Array<{ hour: number; label: string; sessions: number; revenue_kzt: number }>;
  } | null>(null);
  const [dailyGoal, setDailyGoal] = useState<{
    current_revenue_kzt: number;
    target_revenue_kzt: number;
    revenue_pct: number;
    current_sessions: number;
    target_sessions: number;
    sessions_pct: number;
    remaining_kzt: number;
    status: string;
  } | null>(null);
  const [readiness, setReadiness] = useState<{
    readiness_score_pct: number;
    total_pcs: number;
    ready_pcs: number;
    maintenance_pcs: number;
    open_tickets: number;
    high_priority_tickets: number;
  } | null>(null);
  const [topGames, setTopGames] = useState<{
    total_sessions: number;
    live_gamers: number;
    games: Array<{ game: string; sessions_count: number; share_pct: number; live_now: number }>;
  } | null>(null);
  const [goalRevInput, setGoalRevInput] = useState('150000');

  const loadAll = async () => {
    setLoading(true);
    const [a, s, c, logs, dig, hr, dg, rd, tg] = await Promise.all([
      api.fetchAnalytics(),
      api.fetchShifts(),
      api.fetchCurfewStatus(),
      api.fetchAuditLogs(),
      api.fetchExecutiveDigest(),
      api.fetchHourlyActivity(),
      api.fetchDailyGoal(),
      api.fetchFleetReadiness(),
      api.fetchTopGames(),
    ]);
    setAnalytics(a);
    setShifts(s);
    setCurfew(c);
    setAuditLogs(logs);
    setDigest(dig);
    setHourly(hr);
    setDailyGoal(dg);
    setReadiness(rd);
    setTopGames(tg);
    if (dg) setGoalRevInput(String(dg.target_revenue_kzt));
    setLoading(false);
  };

  const handleSaveGoal = async () => {
    const rev = Math.max(1000, Number(goalRevInput) || 150000);
    setBusyAction(true);
    const updated = await api.updateDailyGoal(rev, dailyGoal?.target_sessions || 40);
    setBusyAction(false);
    if (updated) {
      setDailyGoal(updated);
      onNotify?.('success', `Daily revenue goal updated to ${rev.toLocaleString()} ₸`);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleEnforceCurfew = async () => {
    setBusyAction(true);
    const res = await api.enforceCurfew();
    setBusyAction(false);
    if (res.ok) {
      onNotify?.('warning', res.detail || 'KZ 22:00 curfew check executed');
      loadAll();
      onRefresh?.();
    } else {
      onNotify?.('error', res.detail || 'Failed to enforce curfew');
    }
  };

  const handleBulkWake = async () => {
    setBusyAction(true);
    const res = await api.bulkWakeOffline();
    setBusyAction(false);
    if (res.ok) {
      onNotify?.('info', res.detail || 'Wake-on-LAN dispatched to offline PCs');
      loadAll();
      onRefresh?.();
    } else {
      onNotify?.('error', res.detail || 'Bulk WoL failed');
    }
  };

  const handleBulkLockAll = async () => {
    if (!confirm('EMERGENCY LOCK ALL active PC stations immediately?')) return;
    setBusyAction(true);
    const res = await api.bulkLockAll();
    setBusyAction(false);
    if (res.ok) {
      onNotify?.('warning', res.detail || 'All active stations locked');
      loadAll();
      onRefresh?.();
    } else {
      onNotify?.('error', res.detail || 'Bulk lock failed');
    }
  };

  const totalRev = analytics?.totals.all_time_revenue_kzt || 0;
  const sessionShare =
    totalRev > 0 ? Math.round(((analytics?.totals.session_revenue_kzt || 0) / totalRev) * 100) : 50;
  const orderShare = totalRev > 0 ? 100 - sessionShare : 50;

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <BarChart3 size={22} color="#00f0ff" />
            <div>
              <h2 style={styles.title} className="font-orbitron">
                CLUB ANALYTICS & Z-REPORT ARCHIVE
              </h2>
              <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                Live revenue telemetry, zone performance, snack leaderboard & financial ledger
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={async () => {
                const ok = await api.downloadLedgerCsv();
                if (ok) {
                  onNotify?.('success', 'Financial ledger exported (.csv UTF-8 BOM)');
                } else {
                  onNotify?.('error', 'Failed to export CSV ledger');
                }
              }}
              className="cyber-button secondary"
              style={{ padding: '6px 11px', fontSize: '11px', borderColor: '#00ff88', color: '#00ff88' }}
              title="Download UTF-8 BOM Excel Financial Ledger CSV"
            >
              📥 EXPORT CSV
            </button>
            <button
              type="button"
              onClick={() => window.open(api.getLobbyTvUrl(), '_blank')}
              className="cyber-button secondary"
              style={{ padding: '6px 11px', fontSize: '11px', borderColor: '#c084fc', color: '#e9d5ff' }}
              title="Open 65&quot; Arena Lobby TV Spectator Board"
            >
              📺 LOBBY TV
            </button>
            <button onClick={loadAll} className="cyber-button secondary" style={{ padding: '6px 12px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <RefreshCw size={13} /> REFRESH
            </button>
            <button onClick={onClose} style={styles.closeBtn}>
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div style={styles.tabBar}>
          {[
            { id: 'overview', label: '📊 REVENUE & OCCUPANCY' },
            { id: 'shifts', label: `🧾 Z-REPORT SHIFTS (${shifts.length})` },
            { id: 'ledger', label: `💳 RECENT LEDGER (${analytics?.recent_transactions.length || 0})` },
            { id: 'audit', label: `📜 AUDIT & COMPLIANCE (${auditLogs.length})` },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as 'overview' | 'shifts' | 'ledger' | 'audit')}
              style={{
                ...styles.tabBtn,
                borderBottomColor: tab === t.id ? '#00f0ff' : 'transparent',
                color: tab === t.id ? '#00f0ff' : '#94a3b8',
              }}
              className="font-orbitron"
            >
              {t.label}
            </button>
          ))}
        </div>

        <div style={styles.body}>
          {loading || !analytics ? (
            <div style={{ textAlign: 'center', padding: '50px', color: '#94a3b8' }}>
              Aggregating club analytics...
            </div>
          ) : tab === 'overview' ? (
            <>
              {/* Top KPI Cards */}
              <div style={styles.kpiGrid}>
                <div style={styles.kpiCard}>
                  <div style={styles.kpiLabel}>
                    <TrendingUp size={12} /> ALL-TIME REVENUE
                  </div>
                  <div className="font-orbitron" style={{ ...styles.kpiVal, color: '#00ff88' }}>
                    {analytics.totals.all_time_revenue_kzt.toLocaleString()} ₸
                  </div>
                  <div style={styles.kpiSub}>
                    Active Shift: {(analytics.active_shift?.total_revenue_kzt || 0).toLocaleString()} ₸
                  </div>
                </div>

                <div style={styles.kpiCard}>
                  <div style={styles.kpiLabel}>
                    <Receipt size={12} /> WALLET DEPOSITS
                  </div>
                  <div className="font-orbitron" style={{ ...styles.kpiVal, color: '#00f0ff' }}>
                    {analytics.totals.deposits_total_kzt.toLocaleString()} ₸
                  </div>
                  <div style={styles.kpiSub}>{analytics.totals.total_sessions} gaming sessions</div>
                </div>

                <div style={styles.kpiCard}>
                  <div style={styles.kpiLabel}>
                    <ShoppingBag size={12} /> BAR & SNACK SALES
                  </div>
                  <div className="font-orbitron" style={{ ...styles.kpiVal, color: '#ffaa00' }}>
                    {analytics.totals.order_revenue_kzt.toLocaleString()} ₸
                  </div>
                  <div style={styles.kpiSub}>
                    {analytics.totals.delivered_orders} delivered • {analytics.totals.pending_orders} pending
                  </div>
                </div>

                <div style={styles.kpiCard}>
                  <div style={styles.kpiLabel}>
                    <Users size={12} /> CLUB MEMBERS
                  </div>
                  <div className="font-orbitron" style={{ ...styles.kpiVal, color: '#c084fc' }}>
                    {analytics.totals.total_users}
                  </div>
                  <div style={styles.kpiSub}>
                    Occupancy: {analytics.occupancy.occupancy_pct}% ({analytics.occupancy.active_sessions}/{analytics.occupancy.total_pcs})
                  </div>
                </div>
              </div>

              {/* Revenue Split Bar */}
              <div style={styles.panel}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontSize: '12px' }}>
                  <span style={{ color: '#00f0ff', fontWeight: 700 }}>
                    PC Gaming Sessions: {analytics.totals.session_revenue_kzt.toLocaleString()} ₸ ({sessionShare}%)
                  </span>
                  <span style={{ color: '#ffaa00', fontWeight: 700 }}>
                    Snack Bar: {analytics.totals.order_revenue_kzt.toLocaleString()} ₸ ({orderShare}%)
                  </span>
                </div>
                <div style={styles.splitTrack}>
                  <div style={{ width: `${sessionShare}%`, background: 'linear-gradient(90deg, #00f0ff, #7c3aed)', height: '100%' }} />
                  <div style={{ width: `${orderShare}%`, background: 'linear-gradient(90deg, #f59e0b, #ef4444)', height: '100%' }} />
                </div>
              </div>

              {/* Two-column breakdown */}
              <div style={styles.twoCol}>
                {/* Zone Occupancy */}
                <div style={styles.panel}>
                  <div style={styles.panelTitle}>ZONE UTILIZATION</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' }}>
                    {Object.entries(analytics.occupancy.zones).map(([zone, st]) => {
                      const pct = st.total > 0 ? Math.round((st.busy / st.total) * 100) : 0;
                      return (
                        <div key={zone}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '4px' }}>
                            <span style={{ fontWeight: 700, color: zone === 'VIP' ? '#e0aaff' : '#00f0ff' }}>
                              {zone === 'VIP' ? '💎 VIP Zone' : '🎮 Standard Zone'}
                            </span>
                            <span style={{ color: '#cbd5e1' }}>
                              {st.busy} busy / {st.free} free / {st.total} total ({pct}%)
                            </span>
                          </div>
                          <div style={styles.barTrack}>
                            <div
                              style={{
                                width: `${pct}%`,
                                height: '100%',
                                backgroundColor: zone === 'VIP' ? '#a855f7' : '#00f0ff',
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div style={{ ...styles.panelTitle, marginTop: '18px' }}>TOP WALLET BALANCES</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '8px' }}>
                    {analytics.top_players.map((p) => (
                      <div key={p.id} style={styles.miniRow}>
                        <span style={{ color: '#e2e8f0', fontWeight: 600 }}>@{p.username}</span>
                        <span className="font-orbitron" style={{ color: '#00ff88', fontWeight: 800 }}>
                          {p.balance_kzt.toLocaleString()} ₸
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Top Snacks */}
                <div style={styles.panel}>
                  <div style={styles.panelTitle}>TOP SNACK BAR ITEMS</div>
                  {analytics.top_snacks.length === 0 ? (
                    <div style={{ color: '#64748b', fontSize: '12px', padding: '20px 0' }}>
                      No bar orders placed yet.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
                      {analytics.top_snacks.map((s) => (
                        <div key={s.name} style={styles.miniRow}>
                          <div>
                            <div style={{ color: '#fff', fontSize: '13px', fontWeight: 600 }}>{s.name}</div>
                            <div style={{ color: '#94a3b8', fontSize: '11px' }}>Qty sold: {s.quantity}</div>
                          </div>
                          <span className="font-orbitron" style={{ color: '#ffaa00', fontWeight: 800 }}>
                            {s.revenue_kzt.toLocaleString()} ₸
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* KZ 22:00 Minor Curfew Shield & Bulk Arena Actions */}
              <div style={styles.twoCol}>
                <div style={{ ...styles.panel, borderColor: curfew?.curfew_active ? 'rgba(245, 158, 11, 0.5)' : 'var(--border-subtle)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                    <div style={{ ...styles.panelTitle, display: 'flex', alignItems: 'center', gap: '6px', color: '#fbbf24' }}>
                      <ShieldAlert size={14} /> KZ 22:00 MINOR CURFEW SHIELD
                    </div>
                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: 800,
                        padding: '2px 8px',
                        borderRadius: '4px',
                        backgroundColor: curfew?.curfew_active ? 'rgba(255,0,85,0.22)' : 'rgba(0,255,136,0.18)',
                        color: curfew?.curfew_active ? '#ff4d88' : '#00ff88',
                      }}
                    >
                      {curfew?.curfew_active ? 'CURFEW ACTIVE' : 'DAYTIME — COMPLIANT'}
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: '#cbd5e1', lineHeight: 1.6 }}>
                    <div>
                      Club Local Time ({curfew?.timezone || 'Asia/Almaty'}):{' '}
                      <strong className="font-orbitron" style={{ color: '#fff' }}>{curfew?.club_local_time || '--:--'}</strong>{' '}
                      (Window: {curfew?.curfew_window || '22:00–06:00'})
                    </div>
                    <div style={{ color: '#94a3b8', marginTop: '4px' }}>
                      Registered Minors (&lt;18): <strong style={{ color: '#fff' }}>{curfew?.total_registered_minors ?? 0}</strong> •
                      Currently Seated: <strong style={{ color: (curfew?.seated_minors.length || 0) > 0 ? '#fbbf24' : '#00ff88' }}>
                        {curfew?.seated_minors.length ?? 0}
                      </strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={handleEnforceCurfew}
                    className="cyber-button"
                    style={{ marginTop: '12px', width: '100%', padding: '9px', fontSize: '11px', background: 'linear-gradient(135deg, #f59e0b, #ef4444)' }}
                  >
                    🛡️ ENFORCE 22:00 CURFEW (LOCK SEATED MINORS)
                  </button>
                </div>

                <div style={styles.panel}>
                  <div style={{ ...styles.panelTitle, display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Zap size={14} /> BULK ARENA OPERATIONS
                  </div>
                  <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '8px', marginBottom: '12px' }}>
                    Club-wide power & security commands logged automatically to the immutable cashier audit trail.
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={handleBulkWake}
                      className="cyber-button secondary"
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '9px', fontSize: '11px', color: '#00f0ff', borderColor: 'rgba(0,240,255,0.4)' }}
                    >
                      <Zap size={13} /> WAKE ALL OFFLINE PCs (WAKE-ON-LAN)
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={handleBulkLockAll}
                      className="cyber-button danger"
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '9px', fontSize: '11px' }}
                    >
                      <Lock size={13} /> EMERGENCY LOCK ALL ACTIVE STATIONS
                    </button>
                  </div>
                </div>
              </div>

              {digest && (
                <div style={{ ...styles.panel, marginTop: '14px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                    <span style={styles.panelTitle}>👑 OWNER EXECUTIVE DIGEST (v2.9)</span>
                    <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                      Hall Utilization: <strong style={{ color: '#00ff88' }}>{digest.utilization_pct}%</strong> • Open Tickets:{' '}
                      <strong style={{ color: '#fbbf24' }}>{digest.maintenance_sla?.open ?? 0}</strong> / Resolved:{' '}
                      <strong style={{ color: '#00ff88' }}>{digest.maintenance_sla?.resolved ?? 0}</strong>
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                    {(['Bronze', 'Silver', 'Gold', 'Platinum'] as const).map((tier) => (
                      <div key={tier} style={styles.miniRow}>
                        <span style={{ fontSize: '12px', color: '#cbd5e1', fontWeight: 700 }}>{tier}</span>
                        <span className="font-orbitron" style={{ fontSize: '14px', fontWeight: 900, color: '#00f0ff' }}>
                          {digest.loyalty_tiers?.[tier] ?? 0}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {hourly && (
                <div style={{ ...styles.panel, marginTop: '14px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                    <span style={styles.panelTitle}>🔥 24-HOUR PEAK ACTIVITY HEATMAP (v3.6)</span>
                    <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                      Peak Hour: <strong style={{ color: '#00ff88' }}>{hourly.peak_hour}</strong> ({hourly.peak_sessions} sessions) • Total:{' '}
                      <strong style={{ color: '#00f0ff' }}>{hourly.total_sessions}</strong>
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(24, minmax(0, 1fr))', gap: '4px', alignItems: 'end', height: '74px', paddingTop: '6px' }}>
                    {hourly.hours.map((b) => {
                      const maxSess = Math.max(1, ...hourly.hours.map((x) => x.sessions));
                      const pct = Math.max(8, Math.round((b.sessions / maxSess) * 100));
                      const isPeak = b.label === hourly.peak_hour && b.sessions > 0;
                      return (
                        <div
                          key={b.hour}
                          title={`${b.label}: ${b.sessions} sessions • ${b.revenue_kzt.toLocaleString()} ₸`}
                          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end', gap: '3px' }}
                        >
                          <div
                            style={{
                              width: '100%',
                              height: `${b.sessions === 0 ? 10 : pct}%`,
                              borderRadius: '3px 3px 0 0',
                              background: isPeak
                                ? 'linear-gradient(180deg, #00ff88, #00f0ff)'
                                : b.sessions > 0
                                  ? 'linear-gradient(180deg, #00f0ff, #3b82f6)'
                                  : 'rgba(255,255,255,0.07)',
                            }}
                          />
                          <span style={{ fontSize: '9px', color: isPeak ? '#00ff88' : '#64748b', fontWeight: isPeak ? 800 : 500 }}>
                            {b.hour % 3 === 0 ? String(b.hour).padStart(2, '0') : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {(dailyGoal || readiness) && (
                <div style={{ ...styles.twoCol, marginTop: '14px' }}>
                  {dailyGoal && (
                    <div style={styles.panel}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <span style={styles.panelTitle}>🎯 DAILY ARENA GOAL (v3.9)</span>
                        <span style={{ fontSize: '10px', fontWeight: 800, color: dailyGoal.status === 'ACHIEVED' ? '#00ff88' : '#00f0ff' }}>
                          {dailyGoal.status} • {dailyGoal.revenue_pct}%
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#cbd5e1', marginBottom: '8px' }}>
                        Today: <strong style={{ color: '#00ff88' }}>{dailyGoal.current_revenue_kzt.toLocaleString()} ₸</strong> /{' '}
                        {dailyGoal.target_revenue_kzt.toLocaleString()} ₸ • {dailyGoal.current_sessions} sessions
                      </div>
                      <div style={styles.barTrack}>
                        <div style={{ width: `${dailyGoal.revenue_pct}%`, height: '100%', background: 'linear-gradient(90deg, #00f0ff, #00ff88)' }} />
                      </div>
                      <div style={{ display: 'flex', gap: '8px', marginTop: '10px', alignItems: 'center' }}>
                        <input
                          type="number"
                          min={1000}
                          step={5000}
                          value={goalRevInput}
                          onChange={(e) => setGoalRevInput(e.target.value)}
                          className="cyber-input"
                          style={{ flex: 1, padding: '6px 8px', fontSize: '11px' }}
                        />
                        <button type="button" disabled={busyAction} onClick={handleSaveGoal} className="cyber-button secondary" style={{ padding: '6px 10px', fontSize: '10px' }}>
                          SET GOAL
                        </button>
                      </div>
                    </div>
                  )}
                  {readiness && (
                    <div style={styles.panel}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <span style={styles.panelTitle}>🛠️ FLEET READINESS INDEX (v3.9)</span>
                        <span className="font-orbitron" style={{ fontSize: '16px', fontWeight: 900, color: readiness.readiness_score_pct >= 80 ? '#00ff88' : '#fbbf24' }}>
                          {readiness.readiness_score_pct}%
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#cbd5e1', marginBottom: '8px' }}>
                        Ready PCs: <strong style={{ color: '#00f0ff' }}>{readiness.ready_pcs}/{readiness.total_pcs}</strong> • Open Tickets:{' '}
                        <strong style={{ color: '#fbbf24' }}>{readiness.open_tickets}</strong> (High: {readiness.high_priority_tickets})
                      </div>
                      <div style={styles.barTrack}>
                        <div style={{ width: `${readiness.readiness_score_pct}%`, height: '100%', backgroundColor: readiness.readiness_score_pct >= 80 ? '#00ff88' : '#fbbf24' }} />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {topGames && topGames.games.length > 0 && (
                <div style={{ ...styles.panel, marginTop: '14px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                    <span style={styles.panelTitle}>🎮 TOP PLAYED ARENA GAMES (v4.5)</span>
                    <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                      Live Players Now: <strong style={{ color: '#00ff88' }}>{topGames.live_gamers}</strong> • Sessions Ranked:{' '}
                      <strong style={{ color: '#00f0ff' }}>{topGames.total_sessions}</strong>
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {topGames.games.slice(0, 5).map((g) => (
                      <div key={g.game} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                          <span style={{ color: '#fff', fontWeight: 700 }}>
                            {g.game}{' '}
                            {g.live_now > 0 && (
                              <span style={{ fontSize: '10px', color: '#00ff88', marginLeft: '6px' }}>
                                ({g.live_now} live)
                              </span>
                            )}
                          </span>
                          <span style={{ color: '#00f0ff', fontWeight: 700 }}>
                            {g.sessions_count} sessions ({g.share_pct}%)
                          </span>
                        </div>
                        <div style={styles.barTrack}>
                          <div style={{ width: `${Math.max(4, g.share_pct)}%`, height: '100%', background: 'linear-gradient(90deg, #00f0ff, #a855f7)' }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : tab === 'shifts' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {shifts.map((s) => (
                <div key={s.id} style={styles.shiftRow}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontWeight: 800, color: '#fff', fontSize: '14px' }}>{s.cashier_name}</span>
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 800,
                          padding: '2px 7px',
                          borderRadius: '4px',
                          backgroundColor: s.is_active ? 'rgba(0,255,136,0.2)' : 'rgba(148,163,184,0.15)',
                          color: s.is_active ? '#00ff88' : '#94a3b8',
                        }}
                      >
                        {s.is_active ? 'ACTIVE SHIFT' : 'CLOSED Z-REPORT'}
                      </span>
                    </div>
                    <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '3px' }}>
                      Opened: {s.opened_at ? new Date(s.opened_at).toLocaleString() : '-'}
                      {s.closed_at ? ` • Closed: ${new Date(s.closed_at).toLocaleString()}` : ''}
                    </div>
                    {s.notes && (
                      <div style={{ fontSize: '11px', color: '#cbd5e1', marginTop: '4px', fontStyle: 'italic' }}>
                        Note: {s.notes}
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="font-orbitron" style={{ fontSize: '18px', fontWeight: 900, color: '#00ff88' }}>
                      {s.total_revenue_kzt.toLocaleString()} ₸
                    </div>
                    <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                      {s.total_sessions} sessions ({s.session_revenue_kzt.toLocaleString()}₸) • {s.total_orders} orders ({s.order_revenue_kzt.toLocaleString()}₸)
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : tab === 'ledger' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {analytics.recent_transactions.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#64748b', padding: '40px' }}>No transactions yet.</div>
              ) : (
                analytics.recent_transactions.map((tx) => (
                  <div key={tx.id} style={styles.miniRow}>
                    <div>
                      <div style={{ fontSize: '13px', color: '#fff', fontWeight: 600 }}>
                        <span style={{ color: '#00f0ff' }}>@{tx.username}</span> — {tx.description}
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b' }}>
                        {tx.type} • {tx.created_at ? new Date(tx.created_at).toLocaleString() : ''}
                      </div>
                    </div>
                    <span
                      className="font-orbitron"
                      style={{
                        fontSize: '14px',
                        fontWeight: 800,
                        color: tx.amount_kzt >= 0 ? '#00ff88' : '#ff4d88',
                      }}
                    >
                      {tx.amount_kzt >= 0 ? '+' : ''}
                      {tx.amount_kzt.toLocaleString()} ₸
                    </span>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ ...styles.panel, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#cbd5e1' }}>
                  <ScrollText size={16} color="#00f0ff" />
                  <span>
                    Immutable security & cashier audit log ({auditLogs.length} events) • KZ Curfew ({curfew?.club_local_time || '--:--'})
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    placeholder="Filter action / target / actor..."
                    value={auditFilter}
                    onChange={(e) => setAuditFilter(e.target.value)}
                    className="cyber-input"
                    style={{ padding: '5px 10px', fontSize: '11px', width: '210px' }}
                  />
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={handleEnforceCurfew}
                    className="cyber-button secondary"
                    style={{ padding: '6px 10px', fontSize: '11px', color: '#fbbf24', borderColor: 'rgba(245,158,11,0.4)' }}
                  >
                    🛡️ Enforce Curfew
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={handleBulkWake}
                    className="cyber-button secondary"
                    style={{ padding: '6px 10px', fontSize: '11px' }}
                  >
                    ⚡ Wake Offline
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await api.downloadComplianceReport();
                      onNotify?.(
                        ok ? 'success' : 'error',
                        ok ? 'Exported Arena v4.0 Compliance JSON report!' : 'Failed to export compliance report.',
                      );
                    }}
                    className="cyber-button secondary"
                    style={{ padding: '6px 10px', fontSize: '11px', color: '#00ff88', borderColor: 'rgba(0,255,136,0.4)' }}
                  >
                    📥 EXPORT COMPLIANCE JSON
                  </button>
                </div>
              </div>

              {(() => {
                const q = auditFilter.trim().toLowerCase();
                const visibleLogs = q
                  ? auditLogs.filter((l) =>
                      `${l.action} ${l.target} ${l.actor} ${l.details}`.toLowerCase().includes(q)
                    )
                  : auditLogs;
                if (visibleLogs.length === 0) {
                  return (
                    <div style={{ textAlign: 'center', color: '#64748b', padding: '40px' }}>
                      {auditLogs.length === 0
                        ? 'No audit events logged yet. Actions like deposits, promos, restocks, and curfew enforcement appear here.'
                        : `No audit events match "${auditFilter}".`}
                    </div>
                  );
                }
                return visibleLogs.map((log) => (
                  <div key={log.id} style={styles.miniRow}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 800,
                            padding: '2px 7px',
                            borderRadius: '4px',
                            backgroundColor: 'rgba(0, 240, 255, 0.16)',
                            color: '#00f0ff',
                          }}
                        >
                          {log.action}
                        </span>
                        <span style={{ fontSize: '13px', fontWeight: 700, color: '#fff' }}>{log.target}</span>
                        <span style={{ fontSize: '11px', color: '#94a3b8' }}>by {log.actor}</span>
                      </div>
                      {log.details && (
                        <div style={{ fontSize: '12px', color: '#cbd5e1', marginTop: '3px' }}>{log.details}</div>
                      )}
                    </div>
                    <span style={{ fontSize: '11px', color: '#64748b', flexShrink: 0 }}>
                      {log.created_at ? new Date(log.created_at).toLocaleString() : ''}
                    </span>
                  </div>
                ));
              })()}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  overlay: {
    position: 'fixed',
    inset: 0,
    backgroundColor: 'rgba(5, 7, 16, 0.85)',
    backdropFilter: 'blur(8px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1100,
    padding: '20px',
  },
  modal: {
    width: '940px',
    maxWidth: '96vw',
    height: '84vh',
    backgroundColor: '#0d1226',
    border: '1px solid var(--border-neon)',
    borderRadius: '16px',
    boxShadow: '0 0 40px rgba(0, 240, 255, 0.22)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '16px 22px',
    borderBottom: '1px solid var(--border-subtle)',
    backgroundColor: '#090d1e',
  },
  title: { margin: 0, fontSize: '16px', color: '#00f0ff', fontWeight: 900, letterSpacing: '1px' },
  closeBtn: { background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' },
  tabBar: {
    display: 'flex',
    backgroundColor: 'rgba(7, 9, 19, 0.6)',
    borderBottom: '1px solid var(--border-subtle)',
  },
  tabBtn: {
    flex: 1,
    padding: '12px',
    background: 'none',
    border: 'none',
    borderBottom: '2px solid transparent',
    fontSize: '11px',
    fontWeight: 800,
    cursor: 'pointer',
  },
  body: {
    flex: 1,
    overflowY: 'auto',
    padding: '20px 22px',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  kpiGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, 1fr)',
    gap: '12px',
  },
  kpiCard: {
    padding: '14px 16px',
    borderRadius: '12px',
    backgroundColor: 'rgba(7, 9, 19, 0.65)',
    border: '1px solid var(--border-subtle)',
  },
  kpiLabel: {
    display: 'flex',
    alignItems: 'center',
    gap: '5px',
    fontSize: '10px',
    fontWeight: 800,
    color: '#94a3b8',
    letterSpacing: '0.8px',
    marginBottom: '6px',
  },
  kpiVal: { fontSize: '22px', fontWeight: 900 },
  kpiSub: { fontSize: '11px', color: '#94a3b8', marginTop: '4px' },
  panel: {
    padding: '16px',
    borderRadius: '12px',
    backgroundColor: 'rgba(7, 9, 19, 0.55)',
    border: '1px solid var(--border-subtle)',
  },
  panelTitle: {
    fontSize: '11px',
    fontWeight: 800,
    color: '#00f0ff',
    letterSpacing: '1px',
  },
  splitTrack: {
    display: 'flex',
    height: '12px',
    borderRadius: '6px',
    overflow: 'hidden',
    backgroundColor: '#050712',
  },
  barTrack: {
    height: '8px',
    borderRadius: '4px',
    backgroundColor: '#050712',
    overflow: 'hidden',
  },
  twoCol: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '14px',
  },
  miniRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '8px 12px',
    borderRadius: '8px',
    backgroundColor: 'rgba(255,255,255,0.03)',
    border: '1px solid rgba(255,255,255,0.06)',
  },
  shiftRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '14px 16px',
    borderRadius: '10px',
    backgroundColor: 'rgba(255,255,255,0.03)',
    border: '1px solid rgba(255,255,255,0.08)',
  },
};
