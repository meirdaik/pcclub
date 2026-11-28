import React, { useState, useEffect } from 'react';
import { BarChart3, TrendingUp, ShoppingBag, Users, Receipt, RefreshCw, X } from 'lucide-react';
import { api } from '../services/api';
import { CashierShift, ClubAnalytics } from '../types';

interface AnalyticsModalProps {
  onClose: () => void;
}

export default function AnalyticsModal({ onClose }: AnalyticsModalProps) {
  const [analytics, setAnalytics] = useState<ClubAnalytics | null>(null);
  const [shifts, setShifts] = useState<CashierShift[]>([]);
  const [tab, setTab] = useState<'overview' | 'shifts' | 'ledger'>('overview');
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    const [a, s] = await Promise.all([api.fetchAnalytics(), api.fetchShifts()]);
    setAnalytics(a);
    setShifts(s);
    setLoading(false);
  };

  useEffect(() => {
    loadAll();
  }, []);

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

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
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
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as 'overview' | 'shifts' | 'ledger')}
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
          ) : (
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
