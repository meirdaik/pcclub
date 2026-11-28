import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { api } from '../services/api';
import { getAdminConfig } from '../services/config';

interface CashierLockOverlayProps {
  onUnlock: () => void;
}

export default function CashierLockOverlay({ onUnlock }: CashierLockOverlayProps) {
  const config = getAdminConfig();
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failedCount, setFailedCount] = useState(0);
  const [lockedSeconds, setLockedSeconds] = useState(0);
  const [clock, setClock] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const updateClock = () => {
      setClock(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    setTimeout(() => inputRef.current?.focus(), 80);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (lockedSeconds <= 0) return;
    const t = setInterval(() => {
      setLockedSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [lockedSeconds]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockedSeconds > 0) return;
    const clean = pin.trim();
    if (!clean) {
      setError('Enter Cashier / Admin PIN to unlock Console.');
      return;
    }
    setLoading(true);
    setError(null);
    const res = await api.verifyCashierPin(clean);
    setLoading(false);

    if (res.ok) {
      setPin('');
      setFailedCount(0);
      onUnlock();
      return;
    }

    const nextFails = failedCount + 1;
    setFailedCount(nextFails);
    setPin('');
    if (nextFails >= 5) {
      setLockedSeconds(60);
      setFailedCount(0);
      setError('Too many failed PIN attempts. Desk Console locked for 60s.');
    } else {
      setError(res.detail || `Invalid Cashier PIN (${5 - nextFails} attempts remaining).`);
    }
  };

  return (
    <div style={styles.overlay}>
      <div className="glass-panel holo-sheen" style={styles.card}>
        <div style={styles.shieldCircle}>
          <Lock size={28} color="#00f0ff" />
        </div>
        <div style={styles.badge}>
          <ShieldCheck size={13} /> CASHIER DESK LOCKED
        </div>
        <h2 className="font-orbitron" style={styles.title}>
          {config.clubName}
        </h2>
        <div className="font-orbitron" style={styles.clock}>
          {clock}
        </div>
        <p style={styles.subtitle}>
          Reception Console secured by <strong>{config.cashierName || 'Operator'}</strong>. Enter Cashier PIN or Admin Password to resume operations.
        </p>

        {(error || lockedSeconds > 0) && (
          <div style={styles.errorBox}>
            ⚠️ {lockedSeconds > 0 ? `Security cooldown active (${lockedSeconds}s)` : error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={styles.form}>
          <div style={{ position: 'relative', width: '100%' }}>
            <input
              ref={inputRef}
              type={showPin ? 'text' : 'password'}
              autoFocus
              autoComplete="off"
              className="cyber-input"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Enter Cashier PIN..."
              style={{ width: '100%', padding: '12px 42px 12px 14px', fontSize: '16px', letterSpacing: '1px' }}
              disabled={loading || lockedSeconds > 0}
            />
            <button
              type="button"
              onClick={() => setShowPin((v) => !v)}
              style={styles.eyeBtn}
              title={showPin ? 'Hide PIN' : 'Show PIN'}
            >
              {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <button
            type="submit"
            disabled={loading || lockedSeconds > 0}
            className="cyber-button"
            style={{ width: '100%', padding: '12px', fontSize: '12px' }}
          >
            {loading ? 'VERIFYING...' : '🔓 UNLOCK CASHIER CONSOLE'}
          </button>
        </form>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  overlay: {
    position: 'fixed',
    inset: 0,
    backgroundColor: 'rgba(5, 7, 17, 0.9)',
    backdropFilter: 'blur(20px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 9999,
    padding: '24px',
  },
  card: {
    width: '420px',
    maxWidth: '94vw',
    padding: '32px 28px',
    borderRadius: '18px',
    border: '1px solid rgba(0, 240, 255, 0.45)',
    background: 'linear-gradient(160deg, rgba(13, 18, 38, 0.95), rgba(7, 9, 19, 0.96))',
    boxShadow: '0 0 60px rgba(0, 240, 255, 0.25)',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    textAlign: 'center',
    gap: '12px',
  },
  shieldCircle: {
    width: '60px',
    height: '60px',
    borderRadius: '16px',
    backgroundColor: 'rgba(0, 240, 255, 0.14)',
    border: '1px solid rgba(0, 240, 255, 0.45)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 0 24px rgba(0, 240, 255, 0.28)',
  },
  badge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    fontSize: '10px',
    fontWeight: 800,
    letterSpacing: '1.2px',
    padding: '4px 10px',
    borderRadius: '14px',
    backgroundColor: 'rgba(0, 240, 255, 0.12)',
    color: '#00f0ff',
    border: '1px solid rgba(0, 240, 255, 0.3)',
  },
  title: { margin: 0, fontSize: '18px', fontWeight: 900, color: '#fff', letterSpacing: '1px' },
  clock: { fontSize: '28px', fontWeight: 900, color: '#00f0ff', textShadow: '0 0 18px rgba(0, 240, 255, 0.4)' },
  subtitle: { fontSize: '12px', color: '#94a3b8', lineHeight: 1.5, margin: 0 },
  errorBox: {
    width: '100%',
    padding: '9px 12px',
    borderRadius: '8px',
    backgroundColor: 'rgba(255, 0, 85, 0.16)',
    border: '1px solid #ff0055',
    color: '#ff4d88',
    fontSize: '12px',
    fontWeight: 700,
  },
  form: {
    width: '100%',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    marginTop: '6px',
  },
  eyeBtn: {
    position: 'absolute',
    right: '12px',
    top: '50%',
    transform: 'translateY(-50%)',
    background: 'none',
    border: 'none',
    color: '#94a3b8',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
  },
};
