import React, { useState, useEffect, useRef } from 'react';
import { Eye, EyeOff, Shield, Delete } from 'lucide-react';
import { getAppConfig } from '../services/config';

interface AdminPinModalProps {
  onClose: () => void;
}

export default function AdminPinModal({ onClose }: AdminPinModalProps) {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [lockedSec, setLockedSec] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 100);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    if (lockedSec <= 0) return;
    const t = setInterval(() => {
      setLockedSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [lockedSec]);

  const handleUnlockWithPin = async (inputPin: string) => {
    if (lockedSec > 0) return;
    const cleanPin = inputPin.trim();
    if (!cleanPin) {
      setError('Enter Technician Maintenance PIN');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      if (window.electronAPI?.adminUnlockToWindows) {
        const res = await window.electronAPI.adminUnlockToWindows(cleanPin);
        if (res.success) {
          onClose();
        } else {
          if (res.lockedSeconds && res.lockedSeconds > 0) {
            setLockedSec(res.lockedSeconds);
          }
          setError(res.error || 'Access denied: invalid Technician PIN.');
          setPin('');
        }
      } else {
        // In browser mode, verify against backend PIN endpoint cleanly (no client-side secrets)
        const cfg = getAppConfig();
        const resp = await fetch(`${cfg.serverUrl}/api/admin/verify-pin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: cleanPin }),
        });
        if (resp.ok) {
          onClose();
        } else {
          const data = await resp.json().catch(() => ({}));
          setError(data?.detail || data?.error?.message || 'Access denied: invalid Technician PIN.');
          setPin('');
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Verification service unreachable.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleUnlockWithPin(pin);
  };

  const handleKeypadClick = (val: string) => {
    if (lockedSec > 0) return;
    if (val === 'backspace') {
      setPin((prev) => prev.slice(0, -1));
    } else if (val === 'clear') {
      setPin('');
    } else {
      setPin((prev) => prev + val);
    }
    inputRef.current?.focus();
  };

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div style={styles.header}>
          <div style={styles.titleGroup}>
            <div style={styles.shieldIcon}>
              <Shield size={20} color="#00f0ff" />
            </div>
            <div>
              <h2 className="font-orbitron" style={styles.title}>
                TECHNICIAN MAINTENANCE
              </h2>
              <div style={styles.subtitle}>Authenticated Windows Shell Restore</div>
            </div>
          </div>
          <button type="button" onClick={onClose} style={styles.closeBtn}>✕</button>
        </div>

        <form onSubmit={handleSubmit} style={styles.form}>
          <p style={styles.description}>
            Enter authorized Technician / Cashier PIN to exit Kiosk Lockdown and restore Windows Explorer.
          </p>

          {(error || lockedSec > 0) && (
            <div style={styles.errorBox}>
              ⚠️ {lockedSec > 0 ? `Security lockout active (${lockedSec}s remaining)` : error}
            </div>
          )}

          <div style={styles.inputGroup}>
            <label style={styles.label}>TECHNICIAN SECURITY PIN</label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                ref={inputRef}
                type={showPin ? 'text' : 'password'}
                autoFocus
                autoComplete="off"
                className="cyber-input"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Enter PIN..."
                style={{ ...styles.input, paddingRight: '42px' }}
                disabled={loading || lockedSec > 0}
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
          </div>

          {/* On-Screen Touch / Click Keypad (No Hardcoded PIN Shortcuts) */}
          <div style={styles.keypadGrid}>
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLR', '0', '⌫'].map((key) => (
              <button
                key={key}
                type="button"
                disabled={lockedSec > 0}
                onClick={() => {
                  if (key === '⌫') handleKeypadClick('backspace');
                  else if (key === 'CLR') handleKeypadClick('clear');
                  else handleKeypadClick(key);
                }}
                style={key === 'CLR' ? styles.keypadClearBtn : styles.keypadBtn}
              >
                {key === '⌫' ? <Delete size={16} style={{ margin: '0 auto' }} /> : key}
              </button>
            ))}
          </div>

          <div style={styles.btnRow}>
            <button
              type="submit"
              disabled={loading || lockedSec > 0}
              className="cyber-button"
              style={styles.submitBtn}
            >
              {loading ? 'VERIFYING...' : '🔓 UNLOCK WINDOWS DESKTOP'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="cyber-button secondary"
              style={styles.cancelBtn}
            >
              CANCEL
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  overlay: {
    position: 'fixed',
    inset: 0,
    backgroundColor: 'rgba(5, 7, 16, 0.92)',
    backdropFilter: 'blur(16px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 99999,
    padding: '20px',
  },
  modal: {
    width: '440px',
    maxWidth: '94vw',
    backgroundColor: '#0c1124',
    border: '1px solid #00f0ff',
    borderRadius: '16px',
    boxShadow: '0 0 40px rgba(0, 240, 255, 0.35)',
    overflow: 'hidden',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '16px 22px',
    borderBottom: '1px solid rgba(0, 240, 255, 0.2)',
    backgroundColor: '#080d1d',
  },
  titleGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
  shieldIcon: {
    width: '36px',
    height: '36px',
    borderRadius: '10px',
    backgroundColor: 'rgba(0, 240, 255, 0.14)',
    border: '1px solid rgba(0, 240, 255, 0.4)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: '15px',
    fontWeight: 900,
    color: '#00f0ff',
    margin: 0,
    letterSpacing: '1px',
  },
  subtitle: {
    fontSize: '11px',
    color: '#94a3b8',
    marginTop: '2px',
  },
  closeBtn: {
    background: 'none',
    border: 'none',
    color: '#64748b',
    fontSize: '18px',
    cursor: 'pointer',
  },
  form: {
    padding: '20px 24px',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
  },
  description: {
    fontSize: '12px',
    color: '#cbd5e1',
    lineHeight: '1.5',
    margin: 0,
  },
  errorBox: {
    backgroundColor: 'rgba(255, 0, 85, 0.15)',
    border: '1px solid #ff0055',
    borderRadius: '8px',
    padding: '10px 14px',
    color: '#ff4d88',
    fontSize: '12px',
    fontWeight: 'bold',
  },
  inputGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  label: {
    fontSize: '10px',
    color: '#94a3b8',
    fontWeight: 'bold',
    letterSpacing: '1px',
  },
  input: {
    width: '100%',
    padding: '12px 16px',
    backgroundColor: '#070913',
    border: '1px solid #2a3560',
    borderRadius: '8px',
    color: '#fff',
    fontSize: '16px',
    fontFamily: 'monospace',
    outline: 'none',
  },
  eyeBtn: {
    position: 'absolute',
    right: '10px',
    background: 'none',
    border: 'none',
    color: '#94a3b8',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
  },
  keypadGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: '8px',
  },
  keypadBtn: {
    padding: '11px',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    border: '1px solid rgba(255, 255, 255, 0.1)',
    borderRadius: '8px',
    color: '#fff',
    fontSize: '16px',
    fontWeight: 'bold',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  keypadClearBtn: {
    padding: '11px',
    backgroundColor: 'rgba(255, 0, 85, 0.12)',
    border: '1px solid rgba(255, 0, 85, 0.35)',
    borderRadius: '8px',
    color: '#ff4d88',
    fontSize: '12px',
    fontWeight: 900,
    letterSpacing: '0.8px',
    cursor: 'pointer',
  },
  btnRow: {
    display: 'flex',
    gap: '12px',
    marginTop: '4px',
  },
  submitBtn: {
    flex: 2,
    padding: '12px',
    fontSize: '12px',
    fontWeight: 'bold',
    backgroundColor: '#00f0ff',
    color: '#050710',
    border: 'none',
    borderRadius: '8px',
    cursor: 'pointer',
    letterSpacing: '1px',
  },
  cancelBtn: {
    flex: 1,
    padding: '12px',
    fontSize: '12px',
    backgroundColor: 'transparent',
    color: '#94a3b8',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: '8px',
    cursor: 'pointer',
  },
};
