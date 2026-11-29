import React, { useState, useEffect, useRef } from 'react';
import {
  Play,
  Pause,
  Send,
  Skull,
  Rocket,
  Cpu,
  Shield,
  Wrench,
  Zap,
  CalendarClock,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { ChatMessage, ClubPc, ClubUser, Tariff } from '../types';

interface PcControlModalProps {
  pc: ClubPc;
  tariffs: Tariff[];
  allPcs?: ClubPc[];
  onClose: () => void;
  onUnlock: (
    pc: ClubPc,
    username: string,
    seconds: number,
    opts?: { tariffId?: string; chargeBalance?: boolean; paymentMethod?: string },
  ) => Promise<void>;
  onLock: (pc: ClubPc) => Promise<void>;
  onExtend: (pc: ClubPc, seconds: number) => Promise<void>;
  onPauseToggle: (pc: ClubPc) => Promise<void>;
  onReboot: (pc: ClubPc) => Promise<void>;
  onShutdown: (pc: ClubPc) => Promise<void>;
  onTransfer?: (fromPc: ClubPc, toPcId: string) => Promise<void>;
  onNotify?: (type: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  onRefresh?: () => void;
}

type ModalTab = 'session' | 'chat' | 'processes' | 'telemetry';

export default function PcControlModal({
  pc,
  tariffs,
  allPcs = [],
  onClose,
  onUnlock,
  onLock,
  onExtend,
  onPauseToggle,
  onReboot,
  onShutdown,
  onTransfer,
  onNotify,
  onRefresh,
}: PcControlModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>('session');
  const [username, setUsername] = useState(pc.reservation?.user || 'player1');
  const [users, setUsers] = useState<ClubUser[]>([]);
  const [selectedTariffId, setSelectedTariffId] = useState<string>('');
  const [selectedDuration, setSelectedDuration] = useState(3600);
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'KASPI' | 'CARD' | 'BALANCE'>('CASH');
  const [reserveMinutes, setReserveMinutes] = useState(30);
  const [targetPcId, setTargetPcId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Live 2-way Chat state
  const [chatMsgs, setChatMsgs] = useState<ChatMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Remote Launch custom path
  const [customAppPath, setCustomAppPath] = useState('');
  const [diagResult, setDiagResult] = useState<any | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);

  const isPaused = pc.status === 'PAUSED' || Boolean(pc.is_paused);
  const isBusy = pc.status === 'BUSY' || isPaused || (pc.status === 'ALERT' && (pc.remaining_seconds || 0) > 0);
  const pcZone = pc.zone || 'Standard';
  const isVip = pcZone.toLowerCase().includes('vip');

  // Filter tariffs by zone or fallback
  const filteredTariffs = (tariffs || []).filter((t) => {
    const tariffZone = (t.zone_name || t.zone || '').toLowerCase();
    return tariffZone.includes(isVip ? 'vip' : 'standard');
  });

  const defaultTariffs: Tariff[] = [
    { id: '', name: '1 Hour', duration_minutes: 60, price_kzt: isVip ? 1500 : 1000, zone_name: pcZone, zone: pcZone, is_package: false },
    { id: '', name: '3 Hours Pack', duration_minutes: 180, price_kzt: isVip ? 4000 : 2500, zone_name: pcZone, zone: pcZone, is_package: true },
    { id: '', name: '5 Hours Pack', duration_minutes: 300, price_kzt: isVip ? 5500 : 3800, zone_name: pcZone, zone: pcZone, is_package: true },
    { id: '', name: 'Night Pass (8h)', duration_minutes: 480, price_kzt: isVip ? 6000 : 4500, zone_name: pcZone, zone: pcZone, is_package: true },
  ];

  const availableTariffs = filteredTariffs.length > 0 ? filteredTariffs : defaultTariffs;

  useEffect(() => {
    api.fetchUsers().then(setUsers);
  }, []);

  useEffect(() => {
    if (availableTariffs.length > 0 && !selectedTariffId) {
      setSelectedTariffId(availableTariffs[0].id);
      setSelectedDuration(availableTariffs[0].duration_minutes * 60);
    }
  }, [availableTariffs.length]);

  // Poll chat messages when chat tab is active
  useEffect(() => {
    let active = true;
    const loadChat = async () => {
      const list = await api.fetchChat(pc.pc_id);
      if (active) setChatMsgs(list);
    };
    loadChat();
    const timer = setInterval(loadChat, 2500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [pc.pc_id]);

  useEffect(() => {
    if (activeTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMsgs, activeTab]);

  const handleStartSession = async (e: React.FormEvent) => {
    e.preventDefault();
    const uname = username.trim() || 'Guest';
    setIsSubmitting(true);
    setFeedback('Sending remote UNLOCK command to kiosk...');
    try {
      await onUnlock(pc, uname, selectedDuration, {
        tariffId: selectedTariffId || undefined,
        chargeBalance: paymentMode === 'BALANCE',
        paymentMethod: paymentMode,
      });
      setFeedback('Station successfully unlocked!');
      setTimeout(() => onClose(), 650);
    } catch (err: any) {
      setFeedback(err?.message || 'Failed to unlock station.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReserve = async () => {
    const uname = username.trim();
    if (!uname) return;
    setIsSubmitting(true);
    const res = await api.reservePc(pc.pc_id, uname, reserveMinutes);
    setIsSubmitting(false);
    if (res.ok) {
      onNotify?.('info', res.detail || `Reserved ${pc.label} for @${uname}`);
      onRefresh?.();
      onClose();
    } else {
      setFeedback(res.detail || 'Reservation failed');
    }
  };

  const handleCancelReserve = async () => {
    setIsSubmitting(true);
    const ok = await api.cancelReservePc(pc.pc_id);
    setIsSubmitting(false);
    if (ok) {
      onNotify?.('info', `Reservation cleared on ${pc.label}`);
      onRefresh?.();
    }
  };

  const handleForceLock = async () => {
    if (!confirm(`FORCE LOCK ${pc.label}? Running games will terminate immediately.`)) return;
    setIsSubmitting(true);
    try {
      await onLock(pc);
      setFeedback('Station locked and processes terminated.');
      setTimeout(() => onClose(), 650);
    } finally {
      setIsSubmitting(false);
    }
  };

  const freePcs = (allPcs || []).filter(
    (p) => p.pc_id !== pc.pc_id && p.id !== pc.id && (p.status === 'FREE' || p.status === 'OFFLINE'),
  );

  const handleTransferSession = async () => {
    if (!targetPcId || !onTransfer) return;
    const targetObj = freePcs.find((p) => p.pc_id === targetPcId || p.id === targetPcId);
    const targetLabel = targetObj ? targetObj.label : targetPcId;
    if (!confirm(`Transfer active session of ${pc.current_user} to ${targetLabel}?`)) return;
    setIsSubmitting(true);
    try {
      await onTransfer(pc, targetPcId);
      setFeedback(`Session transferred to ${targetLabel}!`);
      setTimeout(() => onClose(), 650);
    } catch (err: any) {
      setFeedback(err?.message || 'Transfer failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSendChat = async (textOverride?: string) => {
    const body = (textOverride ?? chatText).trim();
    if (!body) return;
    if (!textOverride) setChatText('');
    const ok = await api.sendChat(pc.pc_id, body, 'Club Admin');
    if (ok) {
      const updated = await api.fetchChat(pc.pc_id);
      setChatMsgs(updated);
    } else {
      onNotify?.('error', 'Failed to send chat message');
    }
  };

  const handleKillProcess = async (proc: { pid?: number; name: string }) => {
    const ok = await api.killProcess(pc.pc_id, { pid: proc.pid, name: proc.name });
    if (ok) {
      setFeedback(`Dispatched KILL for ${proc.name}${proc.pid ? ` (PID ${proc.pid})` : ''}`);
      onNotify?.('warning', `Kill signal sent to ${proc.name} on ${pc.label}`);
    }
  };

  const handleLaunchApp = async (label: string, path: string) => {
    const ok = await api.launchApp(pc.pc_id, path);
    if (ok) {
      setFeedback(`Dispatched remote launch: ${label}`);
      onNotify?.('info', `Launching ${label} on ${pc.label}`);
    }
  };

  const handlePowerPlan = async (plan: 'high_performance' | 'balanced' | 'power_saver') => {
    const ok = await api.setPowerPlan(pc.pc_id, plan);
    if (ok) {
      setFeedback(`Power plan switched to ${plan.replace('_', ' ').toUpperCase()}`);
      onNotify?.('success', `Switched ${pc.label} power plan to ${plan}`);
      onRefresh?.();
    }
  };

  const handleMaintenanceToggle = async () => {
    const next = !pc.maintenance_mode;
    const ok = await api.setMaintenanceMode(pc.pc_id, next);
    if (ok) {
      setFeedback(`Technician Maintenance Mode ${next ? 'ENABLED' : 'DISABLED'}`);
      onNotify?.(next ? 'warning' : 'success', `${pc.label}: Maintenance mode ${next ? 'ON' : 'OFF'}`);
      onRefresh?.();
    }
  };

  const handleWake = async () => {
    if (!pc.mac_address) return;
    const ok = await api.wakeOnLan(pc.pc_id, pc.mac_address);
    if (ok) {
      setFeedback(`Wake-on-LAN magic packet dispatched to ${pc.mac_address}`);
      onNotify?.('info', `Wake-on-LAN sent to ${pc.label}`);
    }
  };

  const quickApps = [
    { label: 'Steam', path: 'steam://open/main' },
    { label: 'CS2', path: 'steam://rungameid/730' },
    { label: 'Dota 2', path: 'steam://rungameid/570' },
    { label: 'Valorant', path: 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe' },
    { label: 'Chrome', path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' },
  ];

  const selectedUserObj = users.find((u) => u.username.toLowerCase() === username.trim().toLowerCase());

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={styles.header}>
          <div style={styles.headerTitleGroup}>
            <span style={styles.modalPcLabel} className="font-orbitron">
              {pc.label}
            </span>
            <span
              style={{
                ...styles.zoneBadge,
                color: isVip ? '#e0aaff' : '#00f0ff',
                borderColor: isVip ? 'var(--accent-purple)' : 'var(--border-neon)',
              }}
            >
              {pc.zone} Zone
            </span>
            <span style={styles.stationSub}>ID: {pc.pc_id}</span>
          </div>
          <button onClick={onClose} style={styles.closeBtn}>
            <X size={20} />
          </button>
        </div>

        {/* 4-Tab Bar */}
        <div style={styles.tabBar}>
          {[
            { id: 'session', label: '🎮 SESSION' },
            { id: 'chat', label: `💬 CHAT ${chatMsgs.length > 0 ? `(${chatMsgs.length})` : ''}` },
            { id: 'processes', label: '⚡ TASKS & APPS' },
            { id: 'telemetry', label: '🛡️ HARDWARE' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id as ModalTab)}
              style={{
                ...styles.tabBtn,
                borderBottomColor: activeTab === t.id ? 'var(--border-neon)' : 'transparent',
                color: activeTab === t.id ? '#00f0ff' : 'var(--text-muted)',
              }}
              className="font-orbitron"
            >
              {t.label}
            </button>
          ))}
        </div>

        {feedback && <div style={styles.feedbackBanner}>ℹ️ {feedback}</div>}

        {/* TAB 1: SESSION MANAGEMENT */}
        {activeTab === 'session' && (
          <div style={styles.tabContent}>
            {isBusy ? (
              <div style={styles.busyControlPanel}>
                <div
                  style={{
                    ...styles.activeSessionBanner,
                    borderColor: isPaused ? '#38bdf8' : '#ff0055',
                  }}
                >
                  <div>
                    <div style={styles.sessionStatusLabel}>
                      {isPaused ? '⏸ SESSION PAUSED (FROZEN)' : '🟢 ACTIVE SESSION'}
                    </div>
                    <div style={styles.activeGamerName}>👤 {pc.current_user || 'Guest'}</div>
                    <div style={styles.activeGameSub}>Game: {pc.current_game || 'SENET Launcher'}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={styles.sessionStatusLabel}>TIME REMAINING</div>
                    <div
                      style={{
                        ...styles.activeTimerVal,
                        color: isPaused ? '#38bdf8' : '#ff0055',
                      }}
                      className="font-orbitron"
                    >
                      {Math.floor((pc.remaining_seconds || 0) / 60)}m {(pc.remaining_seconds || 0) % 60}s
                    </div>
                  </div>
                </div>

                {/* Pause / Resume + Extend Row */}
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <button
                    onClick={() => onPauseToggle(pc)}
                    disabled={isSubmitting}
                    className="cyber-button secondary"
                    style={{
                      flex: 1.2,
                      padding: '11px',
                      fontSize: '12px',
                      borderColor: isPaused ? '#00ff88' : '#38bdf8',
                      color: isPaused ? '#00ff88' : '#38bdf8',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                    }}
                  >
                    {isPaused ? <Play size={14} /> : <Pause size={14} />}
                    {isPaused ? 'RESUME TIMER' : 'PAUSE TIMER'}
                  </button>
                  <button onClick={() => onExtend(pc, 1800)} disabled={isSubmitting} className="cyber-button secondary" style={styles.extendBtn}>
                    +30 Min
                  </button>
                  <button onClick={() => onExtend(pc, 3600)} disabled={isSubmitting} className="cyber-button secondary" style={styles.extendBtn}>
                    +1 Hour
                  </button>
                  <button onClick={() => onExtend(pc, 7200)} disabled={isSubmitting} className="cyber-button secondary" style={styles.extendBtn}>
                    +2 Hours
                  </button>
                </div>

                {/* Transfer PC */}
                <div style={styles.transferZone}>
                  <div style={styles.sectionHeader}>MOVE PLAYER TO ANOTHER PC</div>
                  <div style={styles.transferRow}>
                    <select
                      value={targetPcId}
                      onChange={(e) => setTargetPcId(e.target.value)}
                      className="cyber-input"
                      style={styles.transferSelect}
                    >
                      <option value="">-- Target Free Station ({freePcs.length} available) --</option>
                      {freePcs.map((target) => (
                        <option key={target.pc_id || target.id} value={target.pc_id || target.id}>
                          {target.label} ({target.zone}) - {target.status}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleTransferSession}
                      disabled={!targetPcId || isSubmitting}
                      className="cyber-button"
                      style={styles.transferBtn}
                    >
                      🔄 MOVE PLAYER
                    </button>
                  </div>
                </div>

                <div style={styles.dangerZone}>
                  <div style={styles.dangerTitle}>EMERGENCY TERMINATION</div>
                  <button
                    onClick={handleForceLock}
                    disabled={isSubmitting}
                    className="cyber-button danger"
                    style={styles.forceLockBtn}
                  >
                    🔒 FORCE LOCK STATION & KILL GAMES
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleStartSession} style={styles.startForm}>
                {pc.reservation && (
                  <div style={styles.reservedNotice}>
                    <div>
                      <strong style={{ color: '#ffea00' }}>📅 RESERVED FOR @{pc.reservation.user}</strong>
                      <div style={{ fontSize: '11px', color: '#cbd5e1' }}>
                        Until {new Date(pc.reservation.ends_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                    <button type="button" onClick={handleCancelReserve} className="cyber-button danger" style={{ padding: '6px 12px', fontSize: '11px' }}>
                      CANCEL HOLD
                    </button>
                  </div>
                )}

                <div style={styles.formGroup}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label style={styles.formLabel}>GAMER USERNAME / PHONE</label>
                    {selectedUserObj && (
                      <span style={{ fontSize: '11px', color: '#00ff88', fontWeight: 700 }}>
                        Wallet: {selectedUserObj.balance_kzt.toLocaleString()} ₸
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      className="cyber-input"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Username or phone..."
                      required
                      style={{ flex: 1, padding: '10px 12px' }}
                    />
                    {users.length > 0 && (
                      <select
                        className="cyber-input"
                        value=""
                        onChange={(e) => {
                          if (e.target.value) setUsername(e.target.value);
                        }}
                        style={{ width: '190px', padding: '10px' }}
                      >
                        <option value="">Quick pick player...</option>
                        {users.map((u) => (
                          <option key={u.id} value={u.username}>
                            @{u.username} ({u.balance_kzt.toLocaleString()}₸)
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                {/* Payment Method */}
                <div style={styles.formGroup}>
                  <label style={styles.formLabel}>PAYMENT SOURCE</label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    {(['CASH', 'KASPI', 'CARD', 'BALANCE'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPaymentMode(m)}
                        className="cyber-button secondary"
                        style={{
                          flex: 1,
                          padding: '8px',
                          fontSize: '11px',
                          borderColor: paymentMode === m ? '#00f0ff' : 'var(--border-subtle)',
                          backgroundColor: paymentMode === m ? 'rgba(0,240,255,0.18)' : 'rgba(7,9,19,0.5)',
                          color: paymentMode === m ? '#00f0ff' : '#94a3b8',
                        }}
                      >
                        {m === 'BALANCE' ? '💳 WALLET BALANCE' : m}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={styles.formGroup}>
                  <label style={styles.formLabel}>SELECT TARIFF / PACKAGE</label>
                  <div style={styles.tariffGrid}>
                    {availableTariffs.map((t, idx) => {
                      const sec = t.duration_minutes * 60;
                      const isSel = (t.id && selectedTariffId === t.id) || (!t.id && selectedDuration === sec);
                      return (
                        <div
                          key={t.id || idx}
                          onClick={() => {
                            setSelectedTariffId(t.id);
                            setSelectedDuration(sec);
                          }}
                          style={{
                            ...styles.tariffCard,
                            borderColor: isSel ? 'var(--border-neon)' : 'var(--border-subtle)',
                            backgroundColor: isSel ? 'rgba(0, 240, 255, 0.15)' : 'rgba(7, 9, 19, 0.5)',
                          }}
                        >
                          <div style={styles.tariffName}>{t.name}</div>
                          <div style={styles.tariffPrice} className="font-orbitron">
                            {t.price_kzt.toLocaleString()} ₸
                          </div>
                          <div style={styles.tariffMin}>{t.duration_minutes} minutes</div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                  <button type="submit" disabled={isSubmitting} className="cyber-button" style={{ flex: 2, padding: '13px', fontSize: '13px' }}>
                    🚀 UNLOCK & START ({Math.round(selectedDuration / 60)} MIN • {paymentMode})
                  </button>
                  <select
                    value={reserveMinutes}
                    onChange={(e) => setReserveMinutes(Number(e.target.value))}
                    className="cyber-input"
                    style={{ width: '74px', padding: '12px 6px', fontSize: '11px' }}
                    title="Reservation hold duration"
                  >
                    <option value={15}>15m</option>
                    <option value={30}>30m</option>
                    <option value={60}>60m</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleReserve}
                    disabled={isSubmitting || !username.trim()}
                    className="cyber-button secondary"
                    style={{
                      flex: 0.9,
                      padding: '13px 10px',
                      fontSize: '11px',
                      borderColor: '#ff9f1c',
                      color: '#ff9f1c',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                    }}
                    title="Hold this PC for a phone/walk-in booking"
                  >
                    <CalendarClock size={14} /> HOLD
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* TAB 2: LIVE 2-WAY CHAT */}
        {activeTab === 'chat' && (
          <div style={styles.tabContent}>
            <div style={styles.chatHistoryBox}>
              {chatMsgs.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#64748b', padding: '40px 10px', fontSize: '13px' }}>
                  No messages with {pc.label} yet. Send a quick message below!
                </div>
              ) : (
                chatMsgs.map((m) => {
                  const isAdmin = m.sender.toLowerCase().includes('admin') || m.sender.toLowerCase().includes('cashier');
                  return (
                    <div
                      key={m.id}
                      style={{
                        alignSelf: isAdmin ? 'flex-end' : 'flex-start',
                        maxWidth: '80%',
                        padding: '9px 13px',
                        borderRadius: '10px',
                        backgroundColor: isAdmin ? 'rgba(0, 240, 255, 0.14)' : 'rgba(157, 78, 221, 0.18)',
                        border: `1px solid ${isAdmin ? 'rgba(0, 240, 255, 0.45)' : 'rgba(157, 78, 221, 0.45)'}`,
                      }}
                    >
                      <div style={{ fontSize: '10px', fontWeight: 800, color: isAdmin ? '#00f0ff' : '#e0aaff', marginBottom: '3px' }}>
                        {m.sender}
                      </div>
                      <div style={{ fontSize: '13px', color: '#f1f5f9' }}>{m.text}</div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Quick Reply Chips */}
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {['On my way!', 'Your order is coming 🍔', 'Balance topped up ✅', 'Restarting game now...'].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => handleSendChat(chip)}
                  style={styles.quickChip}
                >
                  {chip}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                className="cyber-input"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSendChat();
                }}
                placeholder={`Message ${pc.label}...`}
                style={{ flex: 1, padding: '10px 12px' }}
              />
              <button onClick={() => handleSendChat()} className="cyber-button" style={{ padding: '0 18px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Send size={14} /> SEND
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: REMOTE TASK MANAGER, APPS & POWER PLAN */}
        {activeTab === 'processes' && (
          <div style={styles.tabContent}>
            {/* Power Plan Control */}
            <div style={styles.subCard}>
              <div style={styles.sectionHeader}>
                <Cpu size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                WINDOWS POWER PLAN (ACTIVE: {(pc.power_plan || 'Balanced').toUpperCase()})
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                {(
                  [
                    { id: 'high_performance', label: '🔥 HIGH PERFORMANCE' },
                    { id: 'balanced', label: '⚖️ BALANCED' },
                    { id: 'power_saver', label: '🍃 POWER SAVER' },
                  ] as const
                ).map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => handlePowerPlan(pl.id)}
                    className="cyber-button secondary"
                    style={{ flex: 1, padding: '9px', fontSize: '11px' }}
                  >
                    {pl.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Remote App Launcher */}
            <div style={styles.subCard}>
              <div style={styles.sectionHeader}>
                <Rocket size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                REMOTE GAME / APP LAUNCHER
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
                {quickApps.map((app) => (
                  <button
                    key={app.label}
                    type="button"
                    onClick={() => handleLaunchApp(app.label, app.path)}
                    className="cyber-button secondary"
                    style={{ padding: '7px 12px', fontSize: '11px' }}
                  >
                    ▶ {app.label}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  className="cyber-input"
                  value={customAppPath}
                  onChange={(e) => setCustomAppPath(e.target.value)}
                  placeholder="Custom path or URI (e.g. C:\Games\app.exe or steam://...)"
                  style={{ flex: 1, padding: '8px 10px', fontSize: '12px' }}
                />
                <button
                  type="button"
                  disabled={!customAppPath.trim()}
                  onClick={() => {
                    handleLaunchApp(customAppPath.trim(), customAppPath.trim());
                    setCustomAppPath('');
                  }}
                  className="cyber-button"
                  style={{ padding: '8px 14px', fontSize: '11px' }}
                >
                  LAUNCH
                </button>
              </div>
            </div>

            {/* Remote Task Manager */}
            <div style={styles.subCard}>
              <div style={styles.sectionHeader}>
                <Skull size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                REMOTE TASK MANAGER ({pc.processes?.length || 0} TRACKED)
              </div>
              <div style={styles.processList}>
                {pc.processes && pc.processes.length > 0 ? (
                  pc.processes.map((p, idx) => {
                    const name = typeof p === 'string' ? p : p?.name || 'Process';
                    const pid = typeof p === 'string' ? undefined : p?.pid;
                    const mem = typeof p === 'string' ? undefined : p?.memoryMb;
                    return (
                      <div key={`${name}-${pid ?? idx}`} style={styles.processItem}>
                        <div>
                          <span style={{ fontWeight: 700, color: '#fff' }}>⚡ {name}</span>
                          {pid !== undefined && (
                            <span style={{ marginLeft: '8px', fontSize: '11px', color: '#64748b' }}>PID: {pid}</span>
                          )}
                          {mem !== undefined && (
                            <span style={{ marginLeft: '8px', fontSize: '11px', color: '#a855f7' }}>{mem} MB</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleKillProcess({ pid, name })}
                          className="cyber-button danger"
                          style={{ padding: '4px 10px', fontSize: '10px' }}
                        >
                          KILL
                        </button>
                      </div>
                    );
                  })
                ) : (
                  <div style={{ color: '#64748b', fontSize: '12px', textAlign: 'center', padding: '14px' }}>
                    {isBusy ? `Active: ${pc.current_game || 'Desktop'}` : 'No user processes reported (Kiosk locked or offline)'}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: HARDWARE, SECURITY, MAINTENANCE & POWER */}
        {activeTab === 'telemetry' && (
          <div style={styles.tabContent}>
            <div style={styles.telemetryGrid}>
              <div style={styles.metricCard}>
                <div style={styles.metricHeader}>
                  <span>CPU LOAD</span>
                  <span className="font-orbitron" style={{ color: (pc.cpu_usage || 18) > 80 ? '#ff0055' : '#00f0ff' }}>
                    {pc.cpu_usage || 18}%
                  </span>
                </div>
                <div style={styles.metricBarTrack}>
                  <div style={{ ...styles.metricBarFill, width: `${Math.min(100, pc.cpu_usage || 18)}%`, backgroundColor: '#00f0ff' }} />
                </div>
                <div style={styles.specSub}>{pc.specs?.cpu || 'Intel Core i7-14700KF'}</div>
              </div>

              <div style={styles.metricCard}>
                <div style={styles.metricHeader}>
                  <span>RAM USAGE</span>
                  <span className="font-orbitron" style={{ color: '#9d4edd' }}>{pc.memory_usage || 42}%</span>
                </div>
                <div style={styles.metricBarTrack}>
                  <div style={{ ...styles.metricBarFill, width: `${Math.min(100, pc.memory_usage || 42)}%`, backgroundColor: '#9d4edd' }} />
                </div>
                <div style={styles.specSub}>{pc.specs?.ram || '32 GB DDR5'}</div>
              </div>

              <div style={styles.metricCard}>
                <div style={styles.metricHeader}>
                  <span>GPU LOAD</span>
                  <span className="font-orbitron" style={{ color: '#00ff88' }}>{pc.gpu_usage || (isBusy ? 65 : 4)}%</span>
                </div>
                <div style={styles.metricBarTrack}>
                  <div style={{ ...styles.metricBarFill, width: `${Math.min(100, pc.gpu_usage || (isBusy ? 65 : 4))}%`, backgroundColor: '#00ff88' }} />
                </div>
                <div style={styles.specSub}>{pc.specs?.gpu || 'RTX 4080 Super'}</div>
              </div>
            </div>

            <div style={styles.subCard}>
              <div style={styles.sectionHeader}>
                <Shield size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                BIOS / UEFI & ANTI-CHEAT STATUS
              </div>
              <div style={styles.secGrid}>
                <div style={styles.secCard}>
                  <div style={styles.secLabel}>SECURE BOOT</div>
                  <div style={{ fontSize: '12px', fontWeight: 800, color: pc.security?.secureBoot === 'ENABLED' ? '#00ff88' : '#ffaa00' }}>
                    {pc.security?.secureBoot || 'ENABLED'}
                  </div>
                </div>
                <div style={styles.secCard}>
                  <div style={styles.secLabel}>TPM 2.0</div>
                  <div style={{ fontSize: '12px', fontWeight: 800, color: pc.security?.tpmPresent ? '#00f0ff' : '#ff0055' }}>
                    {pc.security?.tpmPresent ? 'PRESENT' : 'MISSING'}
                  </div>
                </div>
                <div style={styles.secCard}>
                  <div style={styles.secLabel}>ANTI-CHEAT</div>
                  <div style={{ fontSize: '12px', fontWeight: 800, color: '#00ff88' }}>
                    {pc.security?.antiCheatReady ? 'VANGUARD + FACEIT' : 'CHECK'}
                  </div>
                </div>
                <div style={styles.secCard}>
                  <div style={styles.secLabel}>MAC ADDRESS (WoL)</div>
                  <div style={{ fontSize: '11px', fontFamily: 'monospace', color: '#cbd5e1' }}>
                    {pc.mac_address || 'Not reported'}
                  </div>
                </div>
              </div>
            </div>

            {/* Live Health Diagnostics Runner */}
            <div style={styles.subCard}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: diagResult ? '10px' : '0' }}>
                <div style={styles.sectionHeader}>🩺 STATION DIAGNOSTICS & HEALTH GRADE</div>
                <button
                  type="button"
                  disabled={diagBusy}
                  onClick={async () => {
                    setDiagBusy(true);
                    const res = await api.runDiagnostics(pc.pc_id);
                    setDiagBusy(false);
                    if (res) {
                      setDiagResult(res);
                      onNotify?.('info', `${pc.label} Health Grade: ${res.health_grade}`);
                    }
                  }}
                  className="cyber-button secondary"
                  style={{ padding: '6px 12px', fontSize: '11px', borderColor: '#00f0ff', color: '#00f0ff' }}
                >
                  {diagBusy ? 'CHECKING...' : '🩺 RUN DIAGNOSTICS CHECK'}
                </button>
              </div>
              {diagResult && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderRadius: '8px', backgroundColor: 'rgba(7, 9, 19, 0.72)', border: `1px solid ${diagResult.health_grade === 'OPTIMAL' ? '#00ff88' : diagResult.health_grade === 'WARNING' ? '#fbbf24' : '#ff2e63'}` }}>
                  <div>
                    <strong className="font-orbitron" style={{ fontSize: '13px', color: diagResult.health_grade === 'OPTIMAL' ? '#00ff88' : diagResult.health_grade === 'WARNING' ? '#fbbf24' : '#ff2e63' }}>
                      GRADE: {diagResult.health_grade}
                    </strong>
                    <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>
                      Online: {diagResult.online ? 'YES' : 'NO'} • Anti-Cheat: {diagResult.anti_cheat_ready ? 'OK' : 'CHECK'} • CPU {diagResult.cpu_usage}% / RAM {diagResult.memory_usage}%
                    </div>
                  </div>
                  <span style={{ fontSize: '10px', color: '#64748b' }}>
                    {new Date(diagResult.checked_at).toLocaleTimeString()}
                  </span>
                </div>
              )}
            </div>

            {/* Maintenance & Remote Power */}
            <div style={styles.subCard}>
              <div style={styles.sectionHeader}>TECHNICIAN MAINTENANCE & REMOTE POWER</div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleMaintenanceToggle}
                  className="cyber-button secondary"
                  style={{
                    flex: 1.3,
                    padding: '10px',
                    fontSize: '11px',
                    borderColor: '#ffaa00',
                    color: '#ffaa00',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <Wrench size={13} />
                  {pc.maintenance_mode ? 'EXIT MAINTENANCE' : 'MAINTENANCE MODE'}
                </button>
                {pc.mac_address && (
                  <button
                    type="button"
                    onClick={handleWake}
                    className="cyber-button secondary"
                    style={{ flex: 1, padding: '10px', fontSize: '11px', borderColor: '#00ff88', color: '#00ff88', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
                  >
                    <Zap size={13} /> WAKE (WoL)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (confirm(`Trigger remote REBOOT for ${pc.label}?`)) onReboot(pc);
                  }}
                  disabled={isSubmitting}
                  className="cyber-button secondary"
                  style={{ flex: 1, padding: '10px', fontSize: '11px' }}
                >
                  🔄 REBOOT
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (confirm(`Trigger remote SHUTDOWN for ${pc.label}?`)) onShutdown(pc);
                  }}
                  disabled={isSubmitting}
                  className="cyber-button danger"
                  style={{ flex: 1, padding: '10px', fontSize: '11px' }}
                >
                  ⏻ SHUTDOWN
                </button>
              </div>
            </div>
          </div>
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
    zIndex: 1000,
    padding: '20px',
  },
  modal: {
    width: '740px',
    maxWidth: '96vw',
    maxHeight: '90vh',
    overflowY: 'auto',
    backgroundColor: '#0d1226',
    border: '1px solid var(--border-neon)',
    borderRadius: '16px',
    boxShadow: '0 0 38px rgba(0, 240, 255, 0.25)',
    display: 'flex',
    flexDirection: 'column',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '16px 22px',
    borderBottom: '1px solid var(--border-subtle)',
    backgroundColor: '#090d1e',
  },
  headerTitleGroup: { display: 'flex', alignItems: 'center', gap: '12px' },
  modalPcLabel: { fontSize: '21px', fontWeight: 900, color: '#fff' },
  zoneBadge: { fontSize: '11px', fontWeight: 'bold', padding: '3px 8px', borderRadius: '4px', border: '1px solid' },
  stationSub: { fontSize: '12px', color: 'var(--text-muted)' },
  closeBtn: { background: 'none', border: 'none', color: '#8892b0', cursor: 'pointer', padding: '4px' },
  tabBar: { display: 'flex', borderBottom: '1px solid var(--border-subtle)', backgroundColor: 'rgba(7, 9, 19, 0.55)' },
  tabBtn: {
    flex: 1,
    padding: '13px 8px',
    background: 'none',
    border: 'none',
    borderBottom: '2px solid transparent',
    fontSize: '11px',
    fontWeight: 'bold',
    letterSpacing: '0.8px',
    cursor: 'pointer',
  },
  feedbackBanner: {
    backgroundColor: 'rgba(0, 240, 255, 0.14)',
    borderBottom: '1px solid var(--border-neon)',
    padding: '10px 22px',
    fontSize: '12px',
    color: '#00f0ff',
    fontWeight: 'bold',
  },
  tabContent: { padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: '16px' },
  busyControlPanel: { display: 'flex', flexDirection: 'column', gap: '16px' },
  activeSessionBanner: {
    backgroundColor: 'rgba(7, 9, 19, 0.72)',
    border: '1px solid',
    borderRadius: '10px',
    padding: '14px 18px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sessionStatusLabel: { fontSize: '10px', color: '#94a3b8', fontWeight: 'bold', letterSpacing: '1px', marginBottom: '4px' },
  activeGamerName: { fontSize: '18px', fontWeight: 'bold', color: '#fff' },
  activeGameSub: { fontSize: '12px', color: '#94a3b8' },
  activeTimerVal: { fontSize: '25px', fontWeight: 900 },
  sectionHeader: { fontSize: '11px', color: 'var(--border-neon)', fontWeight: 'bold', letterSpacing: '1px', marginBottom: '8px' },
  extendBtn: { flex: 1, padding: '11px', fontSize: '12px' },
  transferZone: {
    backgroundColor: 'rgba(0, 240, 255, 0.05)',
    border: '1px solid rgba(0, 240, 255, 0.25)',
    borderRadius: '10px',
    padding: '14px',
  },
  transferRow: { display: 'flex', gap: '10px', alignItems: 'center' },
  transferSelect: { flex: 1, padding: '9px 12px', fontSize: '12px', backgroundColor: '#070913', color: '#fff', border: '1px solid var(--border-neon)', borderRadius: '8px' },
  transferBtn: { padding: '9px 16px', fontSize: '12px', whiteSpace: 'nowrap' },
  dangerZone: { backgroundColor: 'rgba(255, 0, 85, 0.08)', border: '1px solid rgba(255, 0, 85, 0.3)', borderRadius: '10px', padding: '14px' },
  dangerTitle: { fontSize: '11px', fontWeight: 'bold', color: '#ff0055', letterSpacing: '1px', marginBottom: '8px' },
  forceLockBtn: { width: '100%', padding: '11px', fontSize: '12px' },
  reservedNotice: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '10px 14px',
    borderRadius: '10px',
    backgroundColor: 'rgba(255, 159, 28, 0.14)',
    border: '1px solid #ff9f1c',
  },
  startForm: { display: 'flex', flexDirection: 'column', gap: '14px' },
  formGroup: { display: 'flex', flexDirection: 'column', gap: '6px' },
  formLabel: { fontSize: '11px', color: 'var(--text-muted)', fontWeight: 'bold', letterSpacing: '1px' },
  tariffGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: '10px' },
  tariffCard: { border: '1px solid', borderRadius: '8px', padding: '11px', textAlign: 'center', cursor: 'pointer', transition: 'all 0.2s' },
  tariffName: { fontSize: '12px', fontWeight: 'bold', color: '#fff', marginBottom: '4px' },
  tariffPrice: { fontSize: '16px', fontWeight: 900, color: '#00f0ff', marginBottom: '2px' },
  tariffMin: { fontSize: '10px', color: 'var(--text-muted)' },
  chatHistoryBox: {
    height: '280px',
    overflowY: 'auto',
    backgroundColor: 'rgba(5, 7, 16, 0.72)',
    border: '1px solid var(--border-subtle)',
    borderRadius: '10px',
    padding: '14px',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  quickChip: {
    padding: '5px 10px',
    fontSize: '11px',
    borderRadius: '14px',
    border: '1px solid rgba(0, 240, 255, 0.3)',
    backgroundColor: 'rgba(0, 240, 255, 0.08)',
    color: '#cbd5e1',
    cursor: 'pointer',
  },
  subCard: {
    padding: '14px',
    borderRadius: '10px',
    backgroundColor: 'rgba(7, 9, 19, 0.65)',
    border: '1px solid var(--border-subtle)',
  },
  processList: { display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '210px', overflowY: 'auto' },
  processItem: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '7px 10px',
    borderRadius: '6px',
    backgroundColor: 'rgba(255,255,255,0.03)',
    border: '1px solid rgba(255,255,255,0.06)',
    fontSize: '12px',
  },
  telemetryGrid: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' },
  metricCard: { backgroundColor: '#070913', border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '12px' },
  metricHeader: { display: 'flex', justifyContent: 'space-between', fontSize: '11px', fontWeight: 'bold', marginBottom: '8px' },
  metricBarTrack: { height: '6px', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: '3px', overflow: 'hidden', marginBottom: '8px' },
  metricBarFill: { height: '100%', borderRadius: '3px' },
  specSub: { fontSize: '10px', color: '#94a3b8' },
  secGrid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' },
  secCard: { padding: '8px 10px', borderRadius: '6px', backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' },
  secLabel: { fontSize: '9px', color: '#94a3b8', fontWeight: 700, marginBottom: '3px', letterSpacing: '0.6px' },
};
