import React, { useState } from 'react';
import { api } from '../services/api';
import { ClubPc } from '../types';

interface BroadcastModalProps {
  pcs: ClubPc[];
  onClose: () => void;
}

export default function BroadcastModal({ pcs, onClose }: BroadcastModalProps) {
  const [mode, setMode] = useState<'popup' | 'bonus' | 'tv'>('popup');
  const [target, setTarget] = useState<string>('ALL');
  const [title, setTitle] = useState<string>('🚨 CLUB ANNOUNCEMENT');
  const [message, setMessage] = useState<string>('');
  const [bonusZone, setBonusZone] = useState<'ALL' | 'Standard' | 'VIP'>('ALL');
  const [bonusMinutes, setBonusMinutes] = useState<number>(15);
  const [bonusReason, setBonusReason] = useState<string>('Arena Bonus Time Compensation');
  const [tvActive, setTvActive] = useState<boolean>(false);
  const [tvMessage, setTvMessage] = useState<string>('');
  const [tvAccent, setTvAccent] = useState<'cyan' | 'gold' | 'crimson'>('cyan');
  const [isSending, setIsSending] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  React.useEffect(() => {
    api.fetchTvBanner().then((bn) => {
      if (bn) {
        setTvActive(bn.active);
        setTvMessage(bn.message || '');
        setTvAccent(bn.accent || 'cyan');
      }
    }).catch(() => {});
  }, []);

  const presets = [
    { title: '🏆 TOURNAMENT STARTING', text: 'CS2 5v5 Tournament starting in 15 minutes! Players please prepare.' },
    { title: '⏰ NIGHT SHIFT CLOSING', text: 'Attention club members: Night packages conclude at 08:00 AM. Top up if continuing.' },
    { title: '🍕 BAR SPECIAL OFFER', text: 'Energy Drink + Pizza Slice combo now available at the bar with 20% discount!' },
    { title: '⚠️ TECHNICAL MAINTENANCE', text: 'Short 5-minute network optimization in progress. Gameplay will not be interrupted.' },
  ];

  const handleSend = async () => {
    if (!message.trim()) return;
    setIsSending(true);
    setFeedback('Dispatching on-screen broadcast popup...');
    try {
      let ok = false;
      if (target === 'ALL') {
        ok = await api.broadcastToAll(message.trim(), title.trim());
      } else {
        ok = await api.broadcastToPc(target, message.trim(), title.trim());
      }

      if (ok) {
        setFeedback('Broadcast successfully displayed on player screens!');
        setTimeout(() => onClose(), 1200);
      } else {
        setFeedback('Failed to dispatch broadcast. Check server connection.');
      }
    } catch {
      setFeedback('Error sending broadcast.');
    } finally {
      setIsSending(false);
    }
  };

  const handleSendBonus = async () => {
    setIsSending(true);
    setFeedback(`Granting +${bonusMinutes}m bonus time to ${bonusZone} sessions...`);
    try {
      const res = await api.bulkExtendZone(
        bonusZone,
        bonusMinutes,
        bonusReason.trim() || 'Arena Bonus Compensation'
      );
      if (res.ok) {
        setFeedback(res.detail || `Bonus time granted (${res.affected_count ?? 0} PC(s))!`);
        setTimeout(() => onClose(), 1300);
      } else {
        setFeedback(res.detail || 'Failed to dispatch zone bonus time.');
      }
    } catch {
      setFeedback('Error sending zone bonus extension.');
    } finally {
      setIsSending(false);
    }
  };

  const handleSaveTvBanner = async (enable: boolean) => {
    setIsSending(true);
    setFeedback(enable ? 'Publishing live marquee banner to Lobby TV...' : 'Clearing Lobby TV banner...');
    const res = await api.updateTvBanner({
      active: enable,
      message: tvMessage.trim(),
      accent: tvAccent,
    });
    setIsSending(false);
    if (res.ok) {
      setTvActive(Boolean(res.active));
      setFeedback(res.active ? '📺 Lobby /tv display banner is LIVE!' : 'Lobby TV banner cleared.');
    } else {
      setFeedback(res.detail || 'Could not update Lobby TV banner.');
    }
  };

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '24px' }}>{mode === 'popup' ? '📢' : mode === 'bonus' ? '🎁' : '📺'}</span>
            <div>
              <h2 style={{ margin: 0, fontSize: '18px', color: '#00f0ff' }} className="font-orbitron">
                {mode === 'popup'
                  ? 'BROADCAST ON-SCREEN POPUP'
                  : mode === 'bonus'
                    ? 'ZONE BONUS TIME GIFT'
                    : 'LOBBY TV MARQUEE BANNER (65" DISPLAY)'}
              </h2>
              <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                {mode === 'popup'
                  ? 'Instant visual announcement across gaming stations'
                  : mode === 'bonus'
                    ? 'Grant free compensation minutes across active sessions'
                    : 'Control live announcement banner & accent theme on /tv'}
              </span>
            </div>
          </div>
          <button onClick={onClose} style={styles.closeBtn}>✕</button>
        </div>

        {/* Mode Switcher Tabs */}
        <div style={{ display: 'flex', gap: '8px', padding: '12px 24px 0 24px', borderBottom: '1px solid var(--border-subtle)', backgroundColor: '#090d1e' }}>
          <button
            type="button"
            onClick={() => { setMode('popup'); setFeedback(null); }}
            style={{
              padding: '8px 14px',
              background: 'none',
              border: 'none',
              borderBottom: `2px solid ${mode === 'popup' ? '#00f0ff' : 'transparent'}`,
              color: mode === 'popup' ? '#00f0ff' : '#94a3b8',
              fontSize: '11px',
              fontWeight: 900,
              cursor: 'pointer',
            }}
          >
            📢 ON-SCREEN POPUP
          </button>
          <button
            type="button"
            onClick={() => { setMode('bonus'); setFeedback(null); }}
            style={{
              padding: '8px 14px',
              background: 'none',
              border: 'none',
              borderBottom: `2px solid ${mode === 'bonus' ? '#00ff88' : 'transparent'}`,
              color: mode === 'bonus' ? '#00ff88' : '#94a3b8',
              fontSize: '11px',
              fontWeight: 900,
              cursor: 'pointer',
            }}
          >
            🎁 ZONE BONUS TIME
          </button>
          <button
            type="button"
            onClick={() => { setMode('tv'); setFeedback(null); }}
            style={{
              padding: '8px 14px',
              background: 'none',
              border: 'none',
              borderBottom: `2px solid ${mode === 'tv' ? '#fbbf24' : 'transparent'}`,
              color: mode === 'tv' ? '#fbbf24' : '#94a3b8',
              fontSize: '11px',
              fontWeight: 900,
              cursor: 'pointer',
            }}
          >
            📺 LOBBY TV BANNER
          </button>
        </div>

        <div style={styles.body}>
          {feedback && (
            <div style={styles.feedback}>
              {feedback}
            </div>
          )}

          {mode === 'tv' ? (
            <div>
              <div style={{ marginBottom: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={styles.label}>LOBBY TV STATUS (/tv)</span>
                <span style={{ fontSize: '11px', fontWeight: 900, color: tvActive ? '#00ff88' : '#94a3b8' }}>
                  {tvActive ? '● LIVE ON 65" TV' : '○ IDLE (SHOWS HAPPY HOUR / PROMOS)'}
                </span>
              </div>
              <div style={{ marginBottom: '14px' }}>
                <label style={styles.label}>BANNER ACCENT THEME</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', marginTop: '6px' }}>
                  {(['cyan', 'gold', 'crimson'] as const).map((acc) => (
                    <button
                      key={acc}
                      type="button"
                      onClick={() => setTvAccent(acc)}
                      className={`cyber-button ${tvAccent === acc ? '' : 'secondary'}`}
                      style={{ padding: '9px', fontSize: '11px', textTransform: 'uppercase' }}
                    >
                      {acc}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ marginBottom: '18px' }}>
                <label style={styles.label}>SPECTATOR MARQUEE MESSAGE</label>
                <input
                  type="text"
                  className="cyber-input"
                  value={tvMessage}
                  onChange={(e) => setTvMessage(e.target.value)}
                  placeholder="e.g. CS2 5v5 Quarterfinals Starting on VIP 9-12!"
                  style={{ width: '100%', boxSizing: 'border-box', marginTop: '6px' }}
                />
              </div>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  disabled={isSending || !tvMessage.trim()}
                  onClick={() => handleSaveTvBanner(true)}
                  className="cyber-button"
                  style={{ flex: 1, padding: '12px', fontSize: '12px', fontWeight: 900 }}
                >
                  📺 PUBLISH TO /tv
                </button>
                <button
                  type="button"
                  disabled={isSending}
                  onClick={() => handleSaveTvBanner(false)}
                  className="cyber-button danger"
                  style={{ padding: '12px 16px', fontSize: '12px' }}
                >
                  CLEAR
                </button>
              </div>
            </div>
          ) : mode === 'bonus' ? (
            <div>
              <div style={{ marginBottom: '16px' }}>
                <label style={styles.label}>TARGET ARENA ZONE</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginTop: '6px' }}>
                  {(['ALL', 'Standard', 'VIP'] as const).map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setBonusZone(z)}
                      className={`cyber-button ${bonusZone === z ? '' : 'secondary'}`}
                      style={{ padding: '10px', fontSize: '12px' }}
                    >
                      {z === 'ALL' ? '🌐 ALL ZONES' : z === 'VIP' ? '💎 VIP ONLY' : '🎮 STANDARD'}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={styles.label}>COMPENSATION MINUTES</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', marginTop: '6px' }}>
                  {[10, 15, 30, 60].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setBonusMinutes(m)}
                      className={`cyber-button ${bonusMinutes === m ? '' : 'secondary'}`}
                      style={{ padding: '10px', fontSize: '13px', fontWeight: 900 }}
                    >
                      +{m}m
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ marginBottom: '20px' }}>
                <label style={styles.label}>POPUP REASON SHOWN TO PLAYERS</label>
                <input
                  type="text"
                  className="cyber-input"
                  value={bonusReason}
                  onChange={(e) => setBonusReason(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', marginTop: '6px' }}
                />
              </div>

              <button
                type="button"
                onClick={handleSendBonus}
                disabled={isSending}
                className="cyber-button"
                style={{ width: '100%', padding: '14px', fontSize: '14px', fontWeight: 'bold' }}
              >
                🎁 GRANT +{bonusMinutes} MIN TO ACTIVE {bonusZone.toUpperCase()} PCS
              </button>
            </div>
          ) : (
            <>

          {/* Quick Presets */}
          <div style={{ marginBottom: '16px' }}>
            <label style={styles.label}>QUICK ANNOUNCEMENT PRESETS</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px', marginTop: '6px' }}>
              {presets.map((p, idx) => (
                <button
                  key={idx}
                  onClick={() => { setTitle(p.title); setMessage(p.text); }}
                  style={styles.presetBtn}
                >
                  <div style={{ fontWeight: 'bold', color: '#00f0ff', marginBottom: '2px' }}>{p.title}</div>
                  <div style={{ fontSize: '11px', color: '#94a3b8', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                    {p.text}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Target Station */}
          <div style={{ marginBottom: '16px' }}>
            <label style={styles.label}>RECIPIENT TARGET</label>
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="cyber-input"
              style={{ width: '100%', padding: '10px', marginTop: '6px' }}
            >
              <option value="ALL">🌐 ALL STATIONS IN CLUB (BROADCAST)</option>
              {pcs.map((p) => (
                <option key={p.pc_id} value={p.pc_id}>
                  {p.label} ({p.status} - {p.current_user || 'Empty'})
                </option>
              ))}
            </select>
          </div>

          {/* Title */}
          <div style={{ marginBottom: '16px' }}>
            <label style={styles.label}>POPUP HEADER TITLE</label>
            <input
              type="text"
              className="cyber-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. 📢 IMPORTANT CLUB NOTICE"
              style={{ width: '100%', boxSizing: 'border-box', marginTop: '6px' }}
            />
          </div>

          {/* Message Content */}
          <div style={{ marginBottom: '20px' }}>
            <label style={styles.label}>MESSAGE BODY</label>
            <textarea
              className="cyber-input"
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Type your announcement text here..."
              style={{ width: '100%', boxSizing: 'border-box', marginTop: '6px', resize: 'vertical' }}
            />
          </div>

          <button
            onClick={handleSend}
            disabled={isSending || !message.trim()}
            className="cyber-button"
            style={{ width: '100%', padding: '14px', fontSize: '14px', fontWeight: 'bold' }}
          >
            🚀 SEND POPUP TO {target === 'ALL' ? 'ALL STATIONS' : target.toUpperCase()}
          </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  overlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(5, 7, 16, 0.85)',
    backdropFilter: 'blur(8px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
    padding: '20px',
  },
  modal: {
    width: '560px',
    maxWidth: '95vw',
    backgroundColor: '#0d1226',
    border: '1px solid var(--border-neon)',
    borderRadius: '16px',
    boxShadow: '0 0 35px rgba(0, 240, 255, 0.25)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '18px 24px',
    borderBottom: '1px solid var(--border-subtle)',
    backgroundColor: '#090d1e',
  },
  closeBtn: {
    background: 'none',
    border: 'none',
    color: '#8892b0',
    fontSize: '20px',
    cursor: 'pointer',
    padding: '4px 8px',
  },
  body: {
    padding: '24px',
  },
  label: {
    fontSize: '11px',
    fontWeight: 'bold',
    color: '#94a3b8',
    letterSpacing: '1px',
  },
  presetBtn: {
    background: 'rgba(255, 255, 255, 0.04)',
    border: '1px solid rgba(255, 255, 255, 0.1)',
    borderRadius: '8px',
    padding: '8px 12px',
    textAlign: 'left',
    cursor: 'pointer',
  },
  feedback: {
    backgroundColor: 'rgba(0, 240, 255, 0.15)',
    border: '1px solid var(--border-neon)',
    padding: '10px 16px',
    borderRadius: '8px',
    marginBottom: '16px',
    color: '#00f0ff',
    fontSize: '13px',
    fontWeight: 'bold',
  },
};
