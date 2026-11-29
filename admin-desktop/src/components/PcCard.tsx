import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, Plus, Lock, Settings, Zap, X } from 'lucide-react';
import { ClubPc } from '../types';

interface PcCardProps {
  pc: ClubPc;
  onOpenControl: (pc: ClubPc) => void;
  onQuickUnlock: (pc: ClubPc) => void;
  onQuickExtend: (pc: ClubPc, seconds: number) => void;
  onQuickLock: (pc: ClubPc) => void;
  onQuickPauseToggle: (pc: ClubPc) => void;
  onQuickCancelReserve?: (pc: ClubPc) => void;
  onQuickWake?: (pc: ClubPc) => void;
  onClearAlert: (pc: ClubPc) => void;
}

export default function PcCard({
  pc,
  onOpenControl,
  onQuickUnlock,
  onQuickExtend,
  onQuickLock,
  onQuickPauseToggle,
  onQuickCancelReserve,
  onQuickWake,
  onClearAlert,
}: PcCardProps) {
  const [secondsRemaining, setSecondsRemaining] = useState<number>(pc.remaining_seconds || 0);
  const cardRef = useRef<HTMLDivElement>(null);
  const glareRef = useRef<HTMLDivElement>(null);

  const handleCardMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rx = ((y - rect.height / 2) / (rect.height / 2)) * -4;
    const ry = ((x - rect.width / 2) / (rect.width / 2)) * 4;
    cardRef.current.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-2px)`;
    if (glareRef.current) {
      const px = ((x / Math.max(1, rect.width)) * 100).toFixed(1);
      const py = ((y / Math.max(1, rect.height)) * 100).toFixed(1);
      glareRef.current.style.opacity = '1';
      glareRef.current.style.background = `radial-gradient(circle at ${px}% ${py}%, rgba(0, 240, 255, 0.14) 0%, transparent 58%)`;
    }
  };

  const handleCardMouseLeave = () => {
    if (cardRef.current) {
      cardRef.current.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg) translateY(0px)';
    }
    if (glareRef.current) {
      glareRef.current.style.opacity = '0';
    }
  };

  // Sync with backend updates
  useEffect(() => {
    setSecondsRemaining(pc.remaining_seconds || 0);
  }, [pc.remaining_seconds]);

  const isAlert = pc.status === 'ALERT';
  const isPaused = pc.status === 'PAUSED' || Boolean(pc.is_paused);
  const hasActiveSession = (pc.remaining_seconds || 0) > 0 || pc.status === 'BUSY' || isPaused;
  const isBusy = (pc.status === 'BUSY' || (isAlert && hasActiveSession)) && !isPaused;
  const isReserved = pc.status === 'RESERVED' && !hasActiveSession;
  const isFree = (pc.status === 'FREE' || (isAlert && !hasActiveSession && pc.online)) && !isReserved;
  const isOffline = pc.status === 'OFFLINE' || (isAlert && !hasActiveSession && !pc.online);

  // Smooth 1-second local countdown tick (only re-runs when active busy status changes)
  useEffect(() => {
    if (!isBusy) return;
    const timer = setInterval(() => {
      setSecondsRemaining((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [isBusy]);

  const formatTimer = (sec: number): string => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const statusColor = isAlert
    ? 'var(--status-alert)'
    : isPaused
    ? '#38bdf8'
    : isBusy
    ? 'var(--status-busy)'
    : isReserved
    ? '#ff9f1c'
    : isFree
    ? 'var(--status-free)'
    : 'var(--status-offline)';

  const statusLabel = isAlert
    ? '⚠️ ALERT'
    : isPaused
    ? '⏸ PAUSED'
    : isBusy
    ? 'BUSY'
    : isReserved
    ? '📅 RESERVED'
    : isFree
    ? 'READY'
    : 'OFFLINE';

  const isVip = (pc.zone || '').toLowerCase().includes('vip');
  const sessionProgressPct = Math.min(100, Math.max(4, Math.round((secondsRemaining / 3600) * 100)));

  return (
    <div
      ref={cardRef}
      onMouseMove={handleCardMouseMove}
      onMouseLeave={handleCardMouseLeave}
      className={`glass-panel holo-sheen ${isAlert ? 'alert-pulse' : ''}`}
      style={{
        ...styles.card,
        position: 'relative',
        willChange: 'transform',
        borderColor: isAlert
          ? '#ffea00'
          : isPaused
          ? 'rgba(56, 189, 248, 0.55)'
          : isBusy
          ? 'rgba(255, 0, 85, 0.45)'
          : isReserved
          ? 'rgba(255, 159, 28, 0.5)'
          : isFree
          ? 'rgba(0, 255, 136, 0.32)'
          : 'var(--border-subtle)',
        boxShadow: isPaused
          ? '0 0 18px rgba(56, 189, 248, 0.18)'
          : isBusy
          ? '0 0 16px rgba(255, 0, 85, 0.16)'
          : isFree
          ? '0 0 16px rgba(0, 255, 136, 0.1)'
          : 'none',
      }}
    >
      {/* Dynamic 3D Specular Glare Overlay */}
      <div
        ref={glareRef}
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          opacity: 0,
          transition: 'opacity 0.22s ease',
          zIndex: 0,
        }}
      />
      {/* Neon Top Status Energy Bar */}
      <div
        style={{
          height: '2px',
          width: '100%',
          background: `linear-gradient(90deg, transparent, ${statusColor}, transparent)`,
          boxShadow: `0 0 10px ${statusColor}`,
        }}
      />
      {/* Top Header Row */}
      <div style={styles.cardHeader}>
        <div style={styles.stationTitleGroup}>
          <span style={styles.stationLabel} className="font-orbitron">
            {pc.label}
          </span>
          <span
            style={{
              ...styles.zoneBadge,
              backgroundColor: isVip ? 'rgba(157, 78, 221, 0.25)' : 'rgba(0, 240, 255, 0.15)',
              borderColor: isVip ? 'var(--accent-purple)' : 'var(--border-neon)',
              color: isVip ? '#e0aaff' : '#00f0ff',
            }}
          >
            {isVip ? '💎 VIP' : 'STANDARD'}
          </span>
        </div>

        <div
          style={{
            ...styles.statusBadge,
            backgroundColor: `${statusColor}22`,
            borderColor: statusColor,
            color: statusColor,
          }}
          className="font-orbitron"
        >
          <span style={{ ...styles.statusDot, backgroundColor: statusColor }} />
          {statusLabel}
        </div>
      </div>

      {/* Alert Ribbon if present */}
      {isAlert && pc.alert && (
        <div style={styles.alertRibbon}>
          <div style={styles.alertContent}>
            <span style={{ fontSize: '15px' }}>🚨</span>
            <span style={styles.alertText} title={pc.alert}>{pc.alert}</span>
          </div>
          <button
            onClick={() => onClearAlert(pc)}
            className="cyber-button"
            style={styles.ackBtn}
            title="Acknowledge and dismiss alert"
          >
            ✓ DISMISS
          </button>
        </div>
      )}

      {/* BIOS & Anti-Cheat Security Badges */}
      <div style={styles.securityBadgeRow}>
        <span
          style={{
            ...styles.secBadge,
            backgroundColor:
              pc.security?.secureBoot === 'ENABLED'
                ? 'rgba(0, 255, 136, 0.12)'
                : pc.security?.secureBoot === 'DISABLED'
                ? 'rgba(255, 0, 85, 0.2)'
                : 'rgba(255, 234, 0, 0.12)',
            borderColor:
              pc.security?.secureBoot === 'ENABLED'
                ? '#00ff88'
                : pc.security?.secureBoot === 'DISABLED'
                ? '#ff0055'
                : '#ffea00',
            color:
              pc.security?.secureBoot === 'ENABLED'
                ? '#00ff88'
                : pc.security?.secureBoot === 'DISABLED'
                ? '#ff0055'
                : '#ffea00',
          }}
        >
          {pc.security?.secureBoot === 'ENABLED' ? '🛡️ SB: ON' : pc.security?.secureBoot === 'DISABLED' ? '⚠️ SB: OFF' : '⚙️ BIOS'}
        </span>

        <span
          style={{
            ...styles.secBadge,
            backgroundColor: pc.security?.tpmPresent ? 'rgba(0, 240, 255, 0.12)' : 'rgba(255, 255, 255, 0.05)',
            borderColor: pc.security?.tpmPresent ? '#00f0ff' : 'var(--border-subtle)',
            color: pc.security?.tpmPresent ? '#00f0ff' : 'var(--text-muted)',
          }}
        >
          {pc.security?.tpmPresent ? '🔒 TPM 2.0' : '🔓 NO TPM'}
        </span>

        {(pc.security?.faceitInstalled || pc.security?.vanguardInstalled) && (
          <span
            style={{
              ...styles.secBadge,
              backgroundColor: 'rgba(157, 78, 221, 0.18)',
              borderColor: '#9d4edd',
              color: '#e0aaff',
            }}
          >
            ⚡ {pc.security?.faceitInstalled && pc.security?.vanguardInstalled ? 'VG+FC' : pc.security?.faceitInstalled ? 'FACEIT' : 'VANGUARD'}
          </span>
        )}

        {pc.maintenance_mode && (
          <span
            style={{
              ...styles.secBadge,
              backgroundColor: 'rgba(255, 170, 0, 0.25)',
              borderColor: '#ffaa00',
              color: '#ffaa00',
            }}
          >
            🛠️ MAINT
          </span>
        )}

        {(pc.thermal_alert || (pc.cpu_usage ?? 0) >= 95 || (pc.memory_usage ?? 0) >= 95) && (
          <span
            className="alert-pulse"
            style={{
              ...styles.secBadge,
              backgroundColor: 'rgba(255, 46, 99, 0.25)',
              borderColor: '#ff2e63',
              color: '#ff4d88',
            }}
            title="High CPU/RAM/GPU load alert on station"
          >
            🔥 HIGH LOAD
          </span>
        )}
      </div>

      {/* Main Card Body — always shows underlying state even during an ALERT */}
      <div style={styles.cardBody} onClick={() => onOpenControl(pc)}>
        {(isBusy || isPaused) && (
          <div style={styles.busyStateBox}>
            <div style={styles.gamerRow}>
              <div
                style={{
                  ...styles.gamerAvatar,
                  borderColor: isPaused ? '#38bdf8' : '#ff0055',
                  backgroundColor: isPaused ? 'rgba(56,189,248,0.2)' : 'rgba(255,0,85,0.2)',
                }}
              >
                {isPaused ? '⏸️' : '👤'}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={styles.gamerName}>{pc.current_user || 'Guest Player'}</div>
                <div style={styles.activeGame}>
                  {isPaused ? '⏸ Timer Frozen by Admin' : `🎮 ${pc.current_game || 'SENET Launcher'}`}
                </div>
              </div>
            </div>

            <div
              style={{
                ...styles.timerContainer,
                borderColor: isPaused ? 'rgba(56, 189, 248, 0.45)' : 'rgba(255, 0, 85, 0.3)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                <div style={styles.timerLabel}>{isPaused ? 'FROZEN TIME' : 'REMAINING'}</div>
                <div
                  style={{
                    ...styles.timerValue,
                    color: isPaused ? '#38bdf8' : secondsRemaining < 300 ? '#ffaa00' : '#ff0055',
                  }}
                  className="font-orbitron"
                >
                  {formatTimer(secondsRemaining)}
                </div>
              </div>
              <div style={styles.sessionBarTrack}>
                <div
                  style={{
                    height: '100%',
                    width: `${sessionProgressPct}%`,
                    background: isPaused
                      ? '#38bdf8'
                      : secondsRemaining < 300
                      ? 'linear-gradient(90deg, #ffaa00, #ff0055)'
                      : 'linear-gradient(90deg, #00f0ff, #ff0055)',
                    transition: 'width 1s linear',
                  }}
                />
              </div>
            </div>

            {/* Hardware Telemetry Strip */}
            <div style={styles.telemetryMiniStrip}>
              <div style={styles.telemetryMeter}>
                <span style={styles.telemetryLabel}>CPU {pc.cpu_usage || 18}%</span>
                <div style={styles.meterTrack}>
                  <div
                    style={{
                      ...styles.meterFill,
                      width: `${Math.min(100, pc.cpu_usage || 18)}%`,
                      backgroundColor: (pc.cpu_usage || 18) > 85 ? '#ff0055' : '#00f0ff',
                    }}
                  />
                </div>
              </div>
              <div style={styles.telemetryMeter}>
                <span style={styles.telemetryLabel}>RAM {pc.memory_usage || 42}%</span>
                <div style={styles.meterTrack}>
                  <div
                    style={{
                      ...styles.meterFill,
                      width: `${Math.min(100, pc.memory_usage || 42)}%`,
                      backgroundColor: '#9d4edd',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {isReserved && (
          <div style={styles.reservedStateBox}>
            <div style={styles.reservedCircle}>📅</div>
            <div style={styles.reservedHeading} className="font-orbitron">
              RESERVED HOLD
            </div>
            <div style={styles.reservedUserText}>
              @{pc.reservation?.user || pc.current_user || 'Player'}
            </div>
            <div style={styles.reservedSub}>
              {pc.reservation?.ends_at
                ? `Held until ${new Date(pc.reservation.ends_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : 'Station held for customer'}
            </div>
          </div>
        )}

        {isFree && (
          <div style={styles.freeStateBox}>
            <div style={styles.freeCircle}>✓</div>
            <div style={styles.freeHeading} className="font-orbitron">
              READY FOR PLAYER
            </div>
            <div style={styles.freeSub}>Client Kiosk Online & Guarded</div>
          </div>
        )}

        {isOffline && (
          <div style={styles.offlineStateBox}>
            <div style={styles.offlineCircle}>✕</div>
            <div style={styles.offlineHeading} className="font-orbitron">
              STATION OFFLINE
            </div>
            <div style={styles.offlineSub}>
              {pc.specs?.gpu ? pc.specs.gpu.replace('NVIDIA GeForce ', '') : 'Check PC Power / LAN'}
            </div>
          </div>
        )}
      </div>

      {/* Card Action Footer */}
      <div style={styles.cardFooter}>
        {isBusy || isPaused ? (
          <div style={styles.actionButtonGroup}>
            <button
              onClick={() => onQuickPauseToggle(pc)}
              className="cyber-button secondary"
              style={{
                ...styles.quickActionBtn,
                borderColor: isPaused ? '#00ff88' : '#38bdf8',
                color: isPaused ? '#00ff88' : '#38bdf8',
              }}
              title={isPaused ? 'Resume frozen session' : 'Pause session timer'}
            >
              {isPaused ? <Play size={11} /> : <Pause size={11} />}
            </button>
            <button
              onClick={() => onQuickExtend(pc, 1800)}
              className="cyber-button secondary"
              style={styles.quickActionBtn}
              title="Add 30 minutes to session"
            >
              <Plus size={11} /> 30m
            </button>
            <button
              onClick={() => onQuickExtend(pc, 3600)}
              className="cyber-button secondary"
              style={styles.quickActionBtn}
              title="Add 1 hour to session"
            >
              <Plus size={11} /> 1h
            </button>
            <button
              onClick={() => onQuickLock(pc)}
              className="cyber-button danger"
              style={styles.quickActionBtn}
              title="Terminate session and lock station"
            >
              <Lock size={11} /> Lock
            </button>
            <button
              onClick={() => onOpenControl(pc)}
              className="cyber-button"
              style={{ ...styles.quickActionBtn, maxWidth: '38px' }}
              title="Open full Command Center"
            >
              <Settings size={13} />
            </button>
          </div>
        ) : isReserved ? (
          <div style={styles.actionButtonGroup}>
            <button
              onClick={() => onOpenControl(pc)}
              className="cyber-button"
              style={{ ...styles.quickActionBtn, flex: 2 }}
            >
              <Play size={12} /> CHECK-IN
            </button>
            {onQuickCancelReserve && (
              <button
                onClick={() => onQuickCancelReserve(pc)}
                className="cyber-button danger"
                style={{ ...styles.quickActionBtn, flex: 1 }}
                title="Cancel station reservation"
              >
                <X size={12} /> HOLD
              </button>
            )}
          </div>
        ) : (
          <div style={styles.actionButtonGroup}>
            <button
              onClick={() => onQuickUnlock(pc)}
              className="cyber-button"
              style={{ ...styles.quickActionBtn, flex: 2 }}
              title={isOffline ? 'Remote unlock (station will unlock on connect)' : 'Quick unlock 1 hour'}
            >
              <Play size={12} /> UNLOCK (1H)
            </button>
            {isOffline && pc.mac_address && onQuickWake && (
              <button
                onClick={() => onQuickWake(pc)}
                className="cyber-button secondary"
                style={{ ...styles.quickActionBtn, maxWidth: '42px', color: '#ffaa00', borderColor: '#ffaa00' }}
                title={`Wake-on-LAN (${pc.mac_address})`}
              >
                <Zap size={12} />
              </button>
            )}
            <button
              onClick={() => onOpenControl(pc)}
              className="cyber-button secondary"
              style={{ ...styles.quickActionBtn, flex: 1 }}
            >
              <Settings size={12} /> MANAGE
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  card: {
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: 'var(--bg-card)',
    borderRadius: '12px',
    border: '1px solid var(--border-subtle)',
    overflow: 'hidden',
    transition: 'transform 0.2s, box-shadow 0.2s',
  },
  cardHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '12px 14px',
    borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
    backgroundColor: 'rgba(7, 9, 19, 0.45)',
  },
  stationTitleGroup: { display: 'flex', alignItems: 'center', gap: '8px' },
  stationLabel: { fontSize: '16px', fontWeight: 900, color: '#fff' },
  zoneBadge: {
    fontSize: '10px',
    fontWeight: 'bold',
    padding: '2px 6px',
    borderRadius: '4px',
    border: '1px solid',
    letterSpacing: '0.5px',
  },
  statusBadge: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    fontSize: '10px',
    fontWeight: 'bold',
    padding: '3px 8px',
    borderRadius: '12px',
    border: '1px solid',
    letterSpacing: '0.8px',
  },
  statusDot: { width: '6px', height: '6px', borderRadius: '50%' },
  securityBadgeRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '6px 14px',
    backgroundColor: 'rgba(5, 7, 15, 0.4)',
    borderBottom: '1px solid rgba(255, 255, 255, 0.04)',
    flexWrap: 'wrap',
  },
  secBadge: {
    fontSize: '10px',
    fontWeight: 700,
    letterSpacing: '0.4px',
    padding: '2px 6px',
    borderRadius: '4px',
    border: '1px solid',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '3px',
  },
  alertRibbon: {
    backgroundColor: 'rgba(255, 234, 0, 0.15)',
    borderBottom: '1px solid #ffea00',
    padding: '8px 12px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '8px',
  },
  alertContent: { display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 },
  alertText: {
    fontSize: '12px',
    color: '#ffea00',
    fontWeight: 'bold',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  ackBtn: {
    padding: '3px 8px',
    fontSize: '10px',
    background: '#ffea00',
    color: '#070913',
    borderColor: '#ffea00',
    flexShrink: 0,
  },
  cardBody: {
    padding: '14px',
    flex: 1,
    cursor: 'pointer',
    minHeight: '142px',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
  },
  busyStateBox: { display: 'flex', flexDirection: 'column', gap: '10px' },
  gamerRow: { display: 'flex', alignItems: 'center', gap: '10px' },
  gamerAvatar: {
    width: '32px',
    height: '32px',
    borderRadius: '50%',
    border: '1px solid',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '15px',
    flexShrink: 0,
  },
  gamerName: {
    fontSize: '15px',
    fontWeight: 'bold',
    color: '#fff',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  activeGame: {
    fontSize: '12px',
    color: 'var(--text-muted)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  timerContainer: {
    backgroundColor: 'rgba(7, 9, 19, 0.72)',
    borderRadius: '8px',
    padding: '8px 12px',
    border: '1px solid',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  sessionBarTrack: {
    width: '100%',
    height: '4px',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: '2px',
    overflow: 'hidden',
  },
  timerLabel: { fontSize: '10px', color: '#94a3b8', fontWeight: 'bold', letterSpacing: '1px' },
  timerValue: { fontSize: '19px', fontWeight: 900 },
  telemetryMiniStrip: { display: 'flex', gap: '12px' },
  telemetryMeter: { flex: 1, display: 'flex', flexDirection: 'column', gap: '3px' },
  telemetryLabel: { fontSize: '10px', color: '#94a3b8' },
  meterTrack: { height: '4px', backgroundColor: '#070913', borderRadius: '2px', overflow: 'hidden' },
  meterFill: { height: '100%', borderRadius: '2px', transition: 'width 0.3s' },
  reservedStateBox: { textAlign: 'center', padding: '8px 0' },
  reservedCircle: {
    width: '36px',
    height: '36px',
    margin: '0 auto 6px auto',
    borderRadius: '50%',
    border: '2px solid #ff9f1c',
    color: '#ff9f1c',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '18px',
  },
  reservedHeading: { fontSize: '13px', fontWeight: 'bold', color: '#ff9f1c', letterSpacing: '1px', marginBottom: '2px' },
  reservedUserText: { fontSize: '14px', fontWeight: 800, color: '#ffea00', marginBottom: '2px' },
  reservedSub: { fontSize: '11px', color: 'var(--text-muted)' },
  freeStateBox: { textAlign: 'center', padding: '8px 0' },
  freeCircle: {
    width: '36px',
    height: '36px',
    margin: '0 auto 6px auto',
    borderRadius: '50%',
    border: '2px solid var(--status-free)',
    color: 'var(--status-free)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '18px',
    fontWeight: 'bold',
  },
  freeHeading: { fontSize: '14px', fontWeight: 'bold', color: 'var(--status-free)', letterSpacing: '1px', marginBottom: '2px' },
  freeSub: { fontSize: '11px', color: 'var(--text-muted)' },
  offlineStateBox: { textAlign: 'center', padding: '8px 0' },
  offlineCircle: {
    width: '36px',
    height: '36px',
    margin: '0 auto 6px auto',
    borderRadius: '50%',
    border: '2px solid var(--status-offline)',
    color: 'var(--status-offline)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '16px',
  },
  offlineHeading: { fontSize: '13px', fontWeight: 'bold', color: 'var(--status-offline)', letterSpacing: '1px', marginBottom: '2px' },
  offlineSub: { fontSize: '11px', color: '#64748b' },
  cardFooter: {
    padding: '10px 14px',
    borderTop: '1px solid rgba(255, 255, 255, 0.06)',
    backgroundColor: 'rgba(7, 9, 19, 0.45)',
  },
  actionButtonGroup: { display: 'flex', gap: '6px' },
  quickActionBtn: {
    flex: 1,
    padding: '7px 5px',
    fontSize: '11px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '4px',
  },
};
