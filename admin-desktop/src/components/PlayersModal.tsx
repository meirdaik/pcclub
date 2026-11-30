import React, { useState, useEffect, useCallback } from 'react';
import { Users, UserPlus, Wallet, Search, Ban, CheckCircle, History, X, Crown, ShieldAlert } from 'lucide-react';
import { api } from '../services/api';
import { ClubUser, UserTransaction } from '../types';

function getTierBadgeStyle(tier?: string): { bg: string; color: string; icon: string } {
  const t = (tier || 'Bronze').toLowerCase();
  if (t.includes('immortal') || t.includes('vip')) {
    return { bg: 'rgba(236, 72, 153, 0.22)', color: '#f472b6', icon: '👑' };
  }
  if (t.includes('gold')) {
    return { bg: 'rgba(245, 158, 11, 0.22)', color: '#fbbf24', icon: '🥇' };
  }
  if (t.includes('silver')) {
    return { bg: 'rgba(148, 163, 184, 0.25)', color: '#e2e8f0', icon: '🥈' };
  }
  return { bg: 'rgba(180, 83, 9, 0.2)', color: '#fdba74', icon: '🥉' };
}

function isMinorBirthDate(birthDate?: string | null): boolean {
  if (!birthDate) return false;
  const parsed = new Date(birthDate);
  if (Number.isNaN(parsed.getTime())) return false;
  const today = new Date();
  let age = today.getFullYear() - parsed.getFullYear();
  const m = today.getMonth() - parsed.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < parsed.getDate())) {
    age--;
  }
  return age < 18;
}

interface PlayersModalProps {
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  onUpdated?: () => void;
}

export default function PlayersModal({ onClose, onNotify, onUpdated }: PlayersModalProps) {
  const [users, setUsers] = useState<ClubUser[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<ClubUser | null>(null);
  const [transactions, setTransactions] = useState<UserTransaction[]>([]);
  const [sessionHistory, setSessionHistory] = useState<
    Array<{
      id: string;
      pc_label: string;
      start_time?: string | null;
      remaining_seconds: number;
      status: string;
      active_game?: string | null;
    }>
  >([]);
  const [ledgerTab, setLedgerTab] = useState<'wallet' | 'sessions'>('wallet');
  const [loadingTx, setLoadingTx] = useState(false);

  // Top-up controls
  const [topupAmount, setTopupAmount] = useState('2000');
  const [topupMethod, setTopupMethod] = useState<'CASH' | 'KASPI' | 'CARD' | 'BONUS'>('KASPI');
  const [topupNote, setTopupNote] = useState('');
  const [refundAmount, setRefundAmount] = useState('500');
  const [refundReason, setRefundReason] = useState('');
  const [birthdays, setBirthdays] = useState<
    Array<{
      id: string;
      username: string;
      days_until: number;
      is_today: boolean;
      balance_kzt: number;
    }>
  >([]);
  const [submitting, setSubmitting] = useState(false);

  // Quick walk-in registration form
  const [showRegister, setShowRegister] = useState(false);
  const [regUsername, setRegUsername] = useState('');
  const [regPhone, setRegPhone] = useState('+77');
  const [regPassword, setRegPassword] = useState('123456');
  const [regFirstName, setRegFirstName] = useState('');
  const [regBirthDate, setRegBirthDate] = useState('');
  const [regDeposit, setRegDeposit] = useState('2000');
  const [regMethod, setRegMethod] = useState<'CASH' | 'KASPI' | 'CARD'>('KASPI');
  const [editBirthDate, setEditBirthDate] = useState('');

  const loadUsers = useCallback(async (q?: string) => {
    setLoading(true);
    const [list, bdays] = await Promise.all([
      api.fetchUsers(q),
      api.fetchUpcomingBirthdays(30),
    ]);
    setUsers(list);
    setBirthdays(bdays?.upcoming || []);
    setLoading(false);
    setSelected((prev) => {
      if (!prev) return list[0] || null;
      return list.find((u) => u.id === prev.id) || list[0] || null;
    });
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadUsers(search);
    }, 180);
    return () => clearTimeout(timer);
  }, [search, loadUsers]);

  useEffect(() => {
    if (!selected) {
      setTransactions([]);
      setSessionHistory([]);
      setEditBirthDate('');
      return;
    }
    setEditBirthDate(selected.birth_date || '');
    setLoadingTx(true);
    Promise.all([
      api.fetchUserTransactions(selected.id),
      api.fetchPlayerHistory(selected.username),
    ]).then(([txs, hist]) => {
      setTransactions(txs);
      setSessionHistory(hist?.sessions || []);
      setLoadingTx(false);
    });
  }, [selected?.id, selected?.username, selected?.birth_date]);

  const handleSaveBirthDate = async () => {
    if (!selected) return;
    setSubmitting(true);
    const ok = await api.updateUserBirthDate(selected.id, editBirthDate || null);
    setSubmitting(false);
    if (ok) {
      onNotify('success', `Updated DOB for @${selected.username} (KZ 22:00 curfew compliance)`);
      await loadUsers(search);
      onUpdated?.();
    } else {
      onNotify('error', 'Failed to save birth date');
    }
  };

  const handleTopUp = async (amountOverride?: number) => {
    if (!selected) return;
    const amt = amountOverride ?? Number(topupAmount);
    if (!amt || Number.isNaN(amt)) {
      onNotify('warning', 'Enter a valid non-zero amount in KZT.');
      return;
    }
    setSubmitting(true);
    const res = await api.topupUser(selected.id, amt, topupMethod, topupNote);
    setSubmitting(false);
    if (res.ok) {
      onNotify('success', res.detail || `Added ${amt.toLocaleString()} ₸ to @${selected.username}`);
      setTopupNote('');
      await loadUsers(search);
      const txs = await api.fetchUserTransactions(selected.id);
      setTransactions(txs);
      onUpdated?.();
    } else {
      onNotify('error', res.detail || 'Top-up failed');
    }
  };

  const handleWalletAdjust = async (mode: 'DEDUCT_REFUND' | 'COMPENSATION_CREDIT') => {
    if (!selected) return;
    const amt = Math.max(100, Number(refundAmount) || 0);
    setSubmitting(true);
    const res = await api.refundUser(
      selected.id,
      amt,
      mode,
      refundReason.trim() || (mode === 'DEDUCT_REFUND' ? 'Cashier cash refund' : 'Goodwill bonus'),
    );
    setSubmitting(false);
    if (res.ok) {
      onNotify('success', res.detail || 'Wallet updated');
      setRefundReason('');
      await loadUsers(search);
      const txs = await api.fetchUserTransactions(selected.id);
      setTransactions(txs);
      onUpdated?.();
    } else {
      onNotify('error', res.detail || 'Wallet adjustment failed');
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    const res = await api.createUser({
      username: regUsername.trim(),
      phone: regPhone.trim(),
      password: regPassword,
      first_name: regFirstName.trim() || undefined,
      birth_date: regBirthDate || undefined,
      initial_balance_kzt: Math.max(0, Number(regDeposit) || 0),
      payment_method: regMethod,
    });
    setSubmitting(false);
    if (res.ok && res.user) {
      onNotify('success', `Registered gamer @${res.user.username} (${res.user.balance_kzt.toLocaleString()} ₸)`);
      setShowRegister(false);
      setRegUsername('');
      setRegPhone('+77');
      setRegFirstName('');
      setRegBirthDate('');
      await loadUsers('');
      setSelected(res.user);
      onUpdated?.();
    } else {
      onNotify('error', res.detail || 'Could not create player');
    }
  };

  const handleToggleBlock = async () => {
    if (!selected) return;
    const nextState = !selected.is_blocked;
    setSubmitting(true);
    const res = await api.blockUser(selected.id, nextState);
    setSubmitting(false);
    if (res.ok) {
      onNotify(nextState ? 'warning' : 'success', res.detail || 'Account updated');
      await loadUsers(search);
    } else {
      onNotify('error', res.detail || 'Failed to update account status');
    }
  };

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={styles.iconCircle}>
              <Users size={20} color="#00f0ff" />
            </div>
            <div>
              <h2 style={styles.title} className="font-orbitron">
                PLAYERS CRM & CASH DESK TOP-UP
              </h2>
              <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                {users.length} accounts • Instant Cash / Kaspi / Card deposits synced live to PCs • 🎂 {birthdays.length} upcoming bday(s)
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              onClick={async () => {
                const ok = await api.downloadPlayersCsv();
                if (ok) {
                  onNotify('success', 'Members CRM exported (.csv UTF-8 BOM)');
                } else {
                  onNotify('error', 'Failed to export members CRM');
                }
              }}
              className="cyber-button secondary"
              style={{ padding: '8px 12px', fontSize: '11px', borderColor: '#00ff88', color: '#00ff88' }}
              title="Download all club members as Excel CSV"
            >
              📥 EXPORT CSV
            </button>
            <button
              onClick={() => setShowRegister((v) => !v)}
              className="cyber-button"
              style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px', fontSize: '11px' }}
            >
              <UserPlus size={14} /> {showRegister ? 'BACK TO LIST' : 'NEW WALK-IN PLAYER'}
            </button>
            <button onClick={onClose} style={styles.closeBtn}>
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Register Form or Split CRM View */}
        {showRegister ? (
          <form onSubmit={handleRegister} style={styles.registerForm}>
            <div style={styles.sectionLabel}>QUICK WALK-IN PLAYER REGISTRATION</div>
            <div style={styles.regGrid}>
              <div>
                <label style={styles.fieldLabel}>USERNAME *</label>
                <input
                  className="cyber-input"
                  value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value)}
                  placeholder="e.g. shadow_kz"
                  required
                  style={styles.fullInput}
                />
              </div>
              <div>
                <label style={styles.fieldLabel}>PHONE NUMBER *</label>
                <input
                  className="cyber-input"
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  placeholder="+77015554433"
                  required
                  style={styles.fullInput}
                />
              </div>
              <div>
                <label style={styles.fieldLabel}>FIRST NAME</label>
                <input
                  className="cyber-input"
                  value={regFirstName}
                  onChange={(e) => setRegFirstName(e.target.value)}
                  placeholder="Optional"
                  style={styles.fullInput}
                />
              </div>
              <div>
                <label style={styles.fieldLabel}>INITIAL PASSWORD / PIN *</label>
                <input
                  className="cyber-input"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  required
                  style={styles.fullInput}
                />
              </div>
              <div>
                <label style={styles.fieldLabel}>INITIAL DEPOSIT (₸)</label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  className="cyber-input"
                  value={regDeposit}
                  onChange={(e) => setRegDeposit(e.target.value)}
                  style={styles.fullInput}
                />
              </div>
              <div>
                <label style={styles.fieldLabel}>PAYMENT METHOD</label>
                <select
                  className="cyber-input"
                  value={regMethod}
                  onChange={(e) => setRegMethod(e.target.value as 'CASH' | 'KASPI' | 'CARD')}
                  style={styles.fullInput}
                >
                  <option value="KASPI">Kaspi QR / Gold</option>
                  <option value="CASH">Cash Register</option>
                  <option value="CARD">Bank Card POS</option>
                </select>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={styles.fieldLabel}>BIRTH DATE (OPTIONAL — KZ 22:00 MINOR CURFEW COMPLIANCE)</label>
                <input
                  type="date"
                  className="cyber-input"
                  value={regBirthDate}
                  onChange={(e) => setRegBirthDate(e.target.value)}
                  style={styles.fullInput}
                />
              </div>
            </div>
            <button type="submit" disabled={submitting} className="cyber-button" style={{ padding: '12px', fontSize: '13px', marginTop: '8px' }}>
              {submitting ? 'CREATING ACCOUNT...' : '✓ REGISTER PLAYER & DEPOSIT FUNDS'}
            </button>
          </form>
        ) : (
          <>
            {birthdays.length > 0 && (
              <div
                style={{
                  margin: '12px 20px 0 20px',
                  padding: '9px 14px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(168,85,247,0.12)',
                  border: '1px solid rgba(168,85,247,0.4)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                }}
              >
                <span style={{ fontSize: '12px', color: '#e9d5ff', fontWeight: 700 }}>
                  🎂 UPCOMING BIRTHDAYS (v4.6): @{birthdays[0].username} (
                  {birthdays[0].is_today ? 'TODAY!' : `in ${birthdays[0].days_until}d`})
                  {birthdays.length > 1 ? ` +${birthdays.length - 1} more` : ''}
                </span>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={async () => {
                    const target = birthdays[0];
                    setSubmitting(true);
                    const res = await api.refundUser(
                      target.id,
                      1000,
                      'COMPENSATION_CREDIT',
                      'Happy Birthday Arena Gift!',
                    );
                    setSubmitting(false);
                    if (res.ok) {
                      onNotify('success', `🎂 Sent +1,000 ₸ birthday gift to @${target.username}!`);
                      await loadUsers(search);
                      onUpdated?.();
                    }
                  }}
                  className="cyber-button"
                  style={{ padding: '5px 11px', fontSize: '11px' }}
                >
                  🎁 +1,000 ₸ BDAY GIFT
                </button>
              </div>
            )}
          <div style={styles.splitBody}>
            {/* Left List */}
            <div style={styles.leftPane}>
              <div style={styles.searchRow}>
                <Search size={14} color="#64748b" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search username, phone, name..."
                  style={styles.searchInput}
                />
              </div>

              <div style={styles.userList}>
                {loading && users.length === 0 ? (
                  <div style={styles.emptyMsg}>Loading club accounts...</div>
                ) : users.length === 0 ? (
                  <div style={styles.emptyMsg}>No matching players found.</div>
                ) : (
                  users.map((u) => {
                    const isSel = selected?.id === u.id;
                    const tierStyle = getTierBadgeStyle(u.loyalty_tier);
                    const minor = isMinorBirthDate(u.birth_date);
                    return (
                      <div
                        key={u.id}
                        onClick={() => setSelected(u)}
                        style={{
                          ...styles.userRow,
                          borderColor: isSel ? '#00f0ff' : 'rgba(255,255,255,0.06)',
                          backgroundColor: isSel ? 'rgba(0, 240, 255, 0.12)' : 'rgba(7, 9, 19, 0.5)',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 800, color: u.is_blocked ? '#ff4d88' : '#fff', fontSize: '14px' }}>
                              @{u.username}
                            </span>
                            {u.role === 'admin' && <span style={styles.adminPill}>ADMIN</span>}
                            {u.active_pc && <span style={styles.seatedPill}>{u.active_pc}</span>}
                            {u.is_blocked && <span style={styles.blockedPill}>BLOCKED</span>}
                            {minor && (
                              <span style={{ ...styles.blockedPill, backgroundColor: 'rgba(245,158,11,0.22)', color: '#fbbf24' }}>
                                MINOR &lt;18
                              </span>
                            )}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#94a3b8', marginTop: '3px', flexWrap: 'wrap' }}>
                            <span>{u.phone}</span>
                            <span>•</span>
                            <span
                              style={{
                                fontSize: '9px',
                                fontWeight: 800,
                                padding: '1px 5px',
                                borderRadius: '4px',
                                backgroundColor: tierStyle.bg,
                                color: tierStyle.color,
                              }}
                            >
                              {tierStyle.icon} {u.loyalty_tier || 'Bronze'}
                              {(u.cashback_pct || 0) > 0 ? ` +${u.cashback_pct}%` : ''}
                            </span>
                          </div>
                        </div>
                        <div className="font-orbitron" style={{ fontWeight: 900, color: '#00ff88', fontSize: '14px', flexShrink: 0 }}>
                          {u.balance_kzt.toLocaleString()} ₸
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Inspector */}
            <div style={styles.rightPane}>
              {!selected ? (
                <div style={styles.emptyMsg}>Select a player to manage balance and view ledger</div>
              ) : (
                <>
                  <div style={styles.profileCard}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '18px', fontWeight: 900, color: '#fff' }}>@{selected.username}</span>
                        {selected.first_name && (
                          <span style={{ fontSize: '13px', fontWeight: 400, color: '#94a3b8' }}>
                            ({selected.first_name} {selected.last_name || ''})
                          </span>
                        )}
                        {(() => {
                          const ts = getTierBadgeStyle(selected.loyalty_tier);
                          return (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontSize: '10px',
                                fontWeight: 800,
                                padding: '2px 8px',
                                borderRadius: '6px',
                                backgroundColor: ts.bg,
                                color: ts.color,
                                border: `1px solid ${ts.color}44`,
                              }}
                            >
                              <Crown size={11} /> {selected.loyalty_tier || 'Bronze'}
                              {(selected.cashback_pct || 0) > 0 ? ` (${selected.cashback_pct}% Cashback)` : ''}
                            </span>
                          );
                        })()}
                        {isMinorBirthDate(selected.birth_date) && (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '10px',
                              fontWeight: 800,
                              padding: '2px 8px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(245, 158, 11, 0.2)',
                              color: '#fbbf24',
                              border: '1px solid rgba(245, 158, 11, 0.45)',
                            }}
                          >
                            <ShieldAlert size={11} /> MINOR — 22:00 CURFEW
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '4px' }}>
                        {selected.phone} {selected.active_pc ? `• Currently playing at ${selected.active_pc}` : '• Not seated'} • {selected.total_sessions} sessions
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '10px', color: '#94a3b8', letterSpacing: '1px' }}>WALLET BALANCE</div>
                      <div className="font-orbitron" style={{ fontSize: '26px', fontWeight: 900, color: '#00ff88' }}>
                        {selected.balance_kzt.toLocaleString()} ₸
                      </div>
                    </div>
                  </div>

                  {/* KZ Curfew DOB Verification Bar */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '10px 14px', borderRadius: '10px', backgroundColor: 'rgba(7,9,19,0.5)', border: '1px solid var(--border-subtle)', flexWrap: 'wrap' }}>
                    <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 700 }}>
                      🛡️ KZ 22:00 CURFEW BIRTH DATE:
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <input
                        type="date"
                        className="cyber-input"
                        value={editBirthDate}
                        onChange={(e) => setEditBirthDate(e.target.value)}
                        style={{ padding: '5px 8px', fontSize: '12px' }}
                      />
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={handleSaveBirthDate}
                        className="cyber-button secondary"
                        style={{ padding: '6px 12px', fontSize: '11px' }}
                      >
                        SAVE DOB
                      </button>
                    </div>
                  </div>

                  {/* Top-Up Controls */}
                  <div style={styles.topupBox}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                      <span style={styles.sectionLabel}>
                        <Wallet size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                        INSTANT BALANCE TOP-UP
                      </span>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        {(['KASPI', 'CASH', 'CARD', 'BONUS'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setTopupMethod(m)}
                            style={{
                              ...styles.methodChip,
                              borderColor: topupMethod === m ? '#00f0ff' : 'rgba(255,255,255,0.12)',
                              backgroundColor: topupMethod === m ? 'rgba(0,240,255,0.2)' : 'transparent',
                              color: topupMethod === m ? '#00f0ff' : '#94a3b8',
                            }}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={styles.presetRow}>
                      {[1000, 2000, 5000, 10000].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          disabled={submitting}
                          onClick={() => handleTopUp(amt)}
                          className="cyber-button secondary"
                          style={{ flex: 1, padding: '8px 4px', fontSize: '12px', color: '#00ff88', borderColor: 'rgba(0,255,136,0.35)' }}
                        >
                          +{amt.toLocaleString()} ₸
                        </button>
                      ))}
                    </div>

                    <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                      <input
                        type="number"
                        className="cyber-input"
                        value={topupAmount}
                        onChange={(e) => setTopupAmount(e.target.value)}
                        placeholder="Amount KZT"
                        style={{ width: '130px', padding: '8px 10px' }}
                      />
                      <input
                        type="text"
                        className="cyber-input"
                        value={topupNote}
                        onChange={(e) => setTopupNote(e.target.value)}
                        placeholder="Optional receipt note..."
                        style={{ flex: 1, padding: '8px 10px' }}
                      />
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleTopUp()}
                        className="cyber-button"
                        style={{ padding: '8px 16px', fontSize: '12px' }}
                      >
                        DEPOSIT
                      </button>
                    </div>
                  </div>

                  {/* Cashier Refund & Compensation Adjust */}
                  <div style={styles.topupBox}>
                    <div style={{ ...styles.sectionLabel, marginBottom: '8px', color: '#fbbf24' }}>
                      💸 CASHIER REFUND / BONUS ADJUST
                    </div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <input
                        type="number"
                        min={100}
                        step={100}
                        className="cyber-input"
                        value={refundAmount}
                        onChange={(e) => setRefundAmount(e.target.value)}
                        placeholder="KZT"
                        style={{ width: '100px', padding: '7px 10px' }}
                      />
                      <input
                        type="text"
                        className="cyber-input"
                        value={refundReason}
                        onChange={(e) => setRefundReason(e.target.value)}
                        placeholder="Refund or bonus reason..."
                        style={{ flex: 1, minWidth: '140px', padding: '7px 10px' }}
                      />
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleWalletAdjust('DEDUCT_REFUND')}
                        className="cyber-button danger"
                        style={{ padding: '7px 12px', fontSize: '11px' }}
                      >
                        - REFUND
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleWalletAdjust('COMPENSATION_CREDIT')}
                        className="cyber-button secondary"
                        style={{ padding: '7px 12px', fontSize: '11px', color: '#00ff88', borderColor: 'rgba(0,255,136,0.4)' }}
                      >
                        + BONUS
                      </button>
                    </div>
                  </div>

                  {/* Account Moderation */}
                  {selected.role !== 'admin' && (
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        onClick={handleToggleBlock}
                        disabled={submitting}
                        className={`cyber-button ${selected.is_blocked ? 'secondary' : 'danger'}`}
                        style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', fontSize: '11px' }}
                      >
                        {selected.is_blocked ? <CheckCircle size={13} /> : <Ban size={13} />}
                        {selected.is_blocked ? 'UNBLOCK ACCOUNT' : 'BLOCK ACCOUNT'}
                      </button>
                    </div>
                  )}

                  {/* Transaction Ledger & Play History */}
                  <div style={styles.txBox}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ ...styles.sectionLabel, marginBottom: 0 }}>
                        <History size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                        {ledgerTab === 'wallet'
                          ? `RECENT WALLET LEDGER (${transactions.length})`
                          : `PLAY HISTORY (${sessionHistory.length})`}
                      </div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          onClick={() => setLedgerTab('wallet')}
                          className={`cyber-button ${ledgerTab === 'wallet' ? '' : 'secondary'}`}
                          style={{ padding: '4px 10px', fontSize: '10px' }}
                        >
                          💳 WALLET ({transactions.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setLedgerTab('sessions')}
                          className={`cyber-button ${ledgerTab === 'sessions' ? '' : 'secondary'}`}
                          style={{ padding: '4px 10px', fontSize: '10px' }}
                        >
                          🎮 SESSIONS ({sessionHistory.length})
                        </button>
                      </div>
                    </div>
                    <div style={styles.txList}>
                      {loadingTx ? (
                        <div style={styles.emptyMsg}>Loading activity history...</div>
                      ) : ledgerTab === 'sessions' ? (
                        sessionHistory.length === 0 ? (
                          <div style={styles.emptyMsg}>No PC sessions recorded yet.</div>
                        ) : (
                          sessionHistory.map((sess) => (
                            <div key={sess.id} style={styles.txRow}>
                              <div>
                                <div style={{ fontSize: '12px', color: '#e2e8f0', fontWeight: 700 }}>
                                  {sess.pc_label} • {sess.active_game || 'SENET Arena'}
                                </div>
                                <div style={{ fontSize: '10px', color: '#64748b' }}>
                                  {sess.start_time ? new Date(sess.start_time).toLocaleString() : 'Recent'}
                                </div>
                              </div>
                              <span
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 800,
                                  color: sess.status === 'ACTIVE' ? '#00ff88' : '#00f0ff',
                                }}
                              >
                                {sess.status} ({Math.round(sess.remaining_seconds / 60)}m)
                              </span>
                            </div>
                          ))
                        )
                      ) : transactions.length === 0 ? (
                        <div style={styles.emptyMsg}>No transactions recorded yet.</div>
                      ) : (
                        transactions.map((tx) => (
                          <div key={tx.id} style={styles.txRow}>
                            <div>
                              <div style={{ fontSize: '12px', color: '#e2e8f0', fontWeight: 600 }}>{tx.description}</div>
                              <div style={{ fontSize: '10px', color: '#64748b' }}>
                                {tx.type} • {tx.created_at ? new Date(tx.created_at).toLocaleString() : ''}
                              </div>
                            </div>
                            <span
                              className="font-orbitron"
                              style={{
                                fontSize: '13px',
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
                  </div>
                </>
              )}
            </div>
          </div>
          </>
        )}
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
    width: '960px',
    maxWidth: '96vw',
    height: '82vh',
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
  iconCircle: {
    width: '38px',
    height: '38px',
    borderRadius: '10px',
    backgroundColor: 'rgba(0, 240, 255, 0.12)',
    border: '1px solid rgba(0, 240, 255, 0.35)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { margin: 0, fontSize: '16px', color: '#00f0ff', fontWeight: 900, letterSpacing: '1px' },
  closeBtn: {
    background: 'none',
    border: 'none',
    color: '#94a3b8',
    cursor: 'pointer',
    padding: '4px',
  },
  splitBody: {
    flex: 1,
    display: 'grid',
    gridTemplateColumns: '340px 1fr',
    overflow: 'hidden',
  },
  leftPane: {
    borderRight: '1px solid var(--border-subtle)',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: 'rgba(7, 9, 19, 0.4)',
    overflow: 'hidden',
  },
  searchRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '12px 14px',
    borderBottom: '1px solid var(--border-subtle)',
  },
  searchInput: {
    flex: 1,
    background: 'transparent',
    border: 'none',
    outline: 'none',
    color: '#fff',
    fontSize: '13px',
  },
  userList: {
    flex: 1,
    overflowY: 'auto',
    padding: '10px',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  userRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '10px',
    padding: '10px 12px',
    borderRadius: '10px',
    border: '1px solid',
    cursor: 'pointer',
    transition: 'all 0.15s',
  },
  adminPill: {
    fontSize: '9px',
    fontWeight: 800,
    padding: '1px 5px',
    borderRadius: '4px',
    backgroundColor: 'rgba(157, 78, 221, 0.25)',
    color: '#e0aaff',
  },
  seatedPill: {
    fontSize: '9px',
    fontWeight: 800,
    padding: '1px 5px',
    borderRadius: '4px',
    backgroundColor: 'rgba(0, 240, 255, 0.2)',
    color: '#00f0ff',
  },
  blockedPill: {
    fontSize: '9px',
    fontWeight: 800,
    padding: '1px 5px',
    borderRadius: '4px',
    backgroundColor: 'rgba(255, 0, 85, 0.25)',
    color: '#ff4d88',
  },
  rightPane: {
    padding: '18px 22px',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
    overflowY: 'auto',
  },
  profileCard: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '16px 18px',
    borderRadius: '12px',
    background: 'linear-gradient(135deg, rgba(0, 240, 255, 0.08), rgba(157, 78, 221, 0.08))',
    border: '1px solid rgba(0, 240, 255, 0.25)',
  },
  topupBox: {
    padding: '14px 16px',
    borderRadius: '12px',
    backgroundColor: 'rgba(7, 9, 19, 0.65)',
    border: '1px solid var(--border-subtle)',
  },
  sectionLabel: {
    fontSize: '11px',
    fontWeight: 800,
    color: '#00f0ff',
    letterSpacing: '1px',
  },
  methodChip: {
    fontSize: '10px',
    fontWeight: 800,
    padding: '3px 8px',
    borderRadius: '6px',
    border: '1px solid',
    cursor: 'pointer',
  },
  presetRow: {
    display: 'flex',
    gap: '8px',
  },
  txBox: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    minHeight: '160px',
  },
  txList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    maxHeight: '240px',
    overflowY: 'auto',
  },
  txRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '8px 12px',
    borderRadius: '8px',
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    border: '1px solid rgba(255, 255, 255, 0.06)',
  },
  emptyMsg: {
    textAlign: 'center',
    color: '#64748b',
    fontSize: '13px',
    padding: '32px 16px',
  },
  registerForm: {
    padding: '24px',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    overflowY: 'auto',
  },
  regGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '14px',
  },
  fieldLabel: {
    display: 'block',
    fontSize: '11px',
    fontWeight: 700,
    color: '#94a3b8',
    marginBottom: '6px',
  },
  fullInput: {
    width: '100%',
    boxSizing: 'border-box',
    padding: '10px 12px',
  },
};
