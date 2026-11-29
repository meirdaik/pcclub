import React, { useState, useEffect, useCallback } from 'react';
import { Ticket, Plus, Copy, Trash2, X } from 'lucide-react';
import { api } from '../services/api';
import { PromoCodeItem } from '../types';

interface PromosModalProps {
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', message: string) => void;
}

export default function PromosModal({ onClose, onNotify }: PromosModalProps) {
  const [promos, setPromos] = useState<PromoCodeItem[]>([]);
  const [redemptions, setRedemptions] = useState<
    Array<{
      id: string;
      code: string;
      reward_type: string;
      value: number;
      username: string;
      redeemed_at: string | null;
    }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [code, setCode] = useState('');
  const [rewardType, setRewardType] = useState<'BONUS_KZT' | 'BONUS_MINUTES'>('BONUS_KZT');
  const [value, setValue] = useState('1000');
  const [maxUses, setMaxUses] = useState('50');
  const [saving, setSaving] = useState(false);

  const loadPromos = useCallback(async () => {
    setLoading(true);
    const [promoRows, redemptionRows] = await Promise.all([
      api.fetchPromos(),
      api.fetchPromoRedemptions(25),
    ]);
    setPromos(promoRows);
    setRedemptions(redemptionRows);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadPromos();
  }, [loadPromos]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    setSaving(true);
    const res = await api.createPromo({
      code: code.trim().toUpperCase(),
      reward_type: rewardType,
      value: Math.max(1, Number(value) || 500),
      max_uses: Math.max(1, Number(maxUses) || 50),
    });
    setSaving(false);
    if (res.ok) {
      onNotify('success', `Promo code "${code.trim().toUpperCase()}" created!`);
      setCode('');
      loadPromos();
    } else {
      onNotify('error', res.detail || 'Could not create promo code');
    }
  };

  const handleDeactivate = async (p: PromoCodeItem) => {
    const ok = await api.deactivatePromo(p.id);
    if (ok) {
      onNotify('info', `Deactivated promo "${p.code}"`);
      loadPromos();
    }
  };

  const handleCopy = (txt: string) => {
    navigator.clipboard?.writeText(txt).catch(() => {});
    onNotify('info', `Copied code "${txt}" to clipboard`);
  };

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Ticket size={20} color="#00f0ff" />
            <div>
              <h2 style={styles.title} className="font-orbitron">
                PROMO CODES & VOUCHER CAMPAIGNS
              </h2>
              <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                Players redeem codes live on Kiosk Dashboard for instant Wallet Credit or Bonus Time
              </span>
            </div>
          </div>
          <button onClick={onClose} style={styles.closeBtn}>
            <X size={20} />
          </button>
        </div>

        <div style={styles.body}>
          <form onSubmit={handleCreate} style={styles.createCard}>
            <div style={styles.sectionLabel}>CREATE NEW VOUCHER CODE</div>
            <div style={styles.formRow}>
              <input
                className="cyber-input"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="CODE (e.g. CYBER2026)"
                required
                style={{ flex: 1.5, padding: '9px 12px', fontFamily: 'monospace', fontWeight: 800 }}
              />
              <select
                className="cyber-input"
                value={rewardType}
                onChange={(e) => setRewardType(e.target.value as 'BONUS_KZT' | 'BONUS_MINUTES')}
                style={{ flex: 1.2, padding: '9px 10px' }}
              >
                <option value="BONUS_KZT">💰 Wallet Credit (₸)</option>
                <option value="BONUS_MINUTES">⏱️ Bonus Minutes</option>
              </select>
              <input
                type="number"
                min={1}
                className="cyber-input"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="Value"
                required
                style={{ width: '95px', padding: '9px 10px' }}
                title={rewardType === 'BONUS_KZT' ? 'Bonus in KZT' : 'Bonus minutes'}
              />
              <input
                type="number"
                min={1}
                className="cyber-input"
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder="Max uses"
                required
                style={{ width: '85px', padding: '9px 10px' }}
                title="Maximum total redemptions"
              />
              <button type="submit" disabled={saving} className="cyber-button" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '9px 14px', fontSize: '12px' }}>
                <Plus size={14} /> CREATE
              </button>
            </div>
          </form>

          <div style={styles.list}>
            {loading ? (
              <div style={{ textAlign: 'center', padding: '30px', color: '#94a3b8' }}>Loading promo codes...</div>
            ) : (
              promos.map((p) => {
                const pct = p.max_uses > 0 ? Math.min(100, Math.round((p.used_count / p.max_uses) * 100)) : 0;
                return (
                  <div key={p.id} style={{ ...styles.row, opacity: p.is_active ? 1 : 0.45 }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span className="font-orbitron" style={{ fontSize: '15px', fontWeight: 900, color: '#00f0ff', letterSpacing: '1px' }}>
                          {p.code}
                        </span>
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 800,
                            padding: '2px 7px',
                            borderRadius: '5px',
                            backgroundColor: p.reward_type === 'BONUS_KZT' ? 'rgba(0,255,136,0.16)' : 'rgba(168,85,247,0.2)',
                            color: p.reward_type === 'BONUS_KZT' ? '#00ff88' : '#e0aaff',
                          }}
                        >
                          {p.reward_type === 'BONUS_KZT' ? `+${p.value.toLocaleString()} ₸ WALLET` : `+${p.value} MIN TIME`}
                        </span>
                        {!p.is_active && (
                          <span style={{ fontSize: '10px', color: '#ff4d88', fontWeight: 700 }}>INACTIVE</span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '6px' }}>
                        <div style={{ flex: 1, maxWidth: '220px', height: '5px', backgroundColor: '#050712', borderRadius: '3px', overflow: 'hidden' }}>
                          <div style={{ width: `${pct}%`, height: '100%', backgroundColor: '#00f0ff' }} />
                        </div>
                        <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                          Used {p.used_count} / {p.max_uses}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button onClick={() => handleCopy(p.code)} className="cyber-button secondary" style={{ padding: '6px 10px', fontSize: '11px' }} title="Copy code">
                        <Copy size={13} />
                      </button>
                      {p.is_active && (
                        <button onClick={() => handleDeactivate(p)} className="cyber-button danger" style={{ padding: '6px 10px', fontSize: '11px' }} title="Deactivate">
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div style={styles.createCard}>
            <div style={styles.sectionLabel}>RECENT VOUCHER REDEMPTIONS ({redemptions.length})</div>
            {redemptions.length === 0 ? (
              <div style={{ fontSize: '12px', color: '#94a3b8' }}>No voucher redemptions recorded yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '165px', overflowY: 'auto' }}>
                {redemptions.slice(0, 10).map((r) => (
                  <div
                    key={r.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(255,255,255,0.03)',
                      fontSize: '12px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span className="font-orbitron" style={{ color: '#00f0ff', fontWeight: 800 }}>{r.code}</span>
                      <span style={{ color: '#e2e8f0', fontWeight: 600 }}>{r.username}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <span style={{ color: r.reward_type === 'BONUS_KZT' ? '#00ff88' : '#e0aaff', fontWeight: 700 }}>
                        {r.reward_type === 'BONUS_KZT' ? `+${r.value.toLocaleString()} ₸` : `+${r.value} MIN`}
                      </span>
                      <span style={{ color: '#64748b', fontSize: '11px' }}>
                        {r.redeemed_at ? new Date(r.redeemed_at).toLocaleString() : 'Just now'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  overlay: { position: 'fixed', inset: 0, backgroundColor: 'rgba(5, 7, 16, 0.85)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '20px' },
  modal: { width: '760px', maxWidth: '95vw', maxHeight: '84vh', backgroundColor: '#0d1226', border: '1px solid var(--border-neon)', borderRadius: '16px', boxShadow: '0 0 36px rgba(0,240,255,0.22)', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 22px', borderBottom: '1px solid var(--border-subtle)', backgroundColor: '#090d1e' },
  title: { margin: 0, fontSize: '16px', color: '#00f0ff', fontWeight: 900, letterSpacing: '1px' },
  closeBtn: { background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' },
  body: { padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto' },
  createCard: { padding: '14px', borderRadius: '12px', backgroundColor: 'rgba(7,9,19,0.65)', border: '1px solid rgba(0,240,255,0.25)', display: 'flex', flexDirection: 'column', gap: '10px' },
  sectionLabel: { fontSize: '11px', fontWeight: 800, color: '#00f0ff', letterSpacing: '1px' },
  formRow: { display: 'flex', gap: '8px', flexWrap: 'wrap' },
  list: { display: 'flex', flexDirection: 'column', gap: '8px' },
  row: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', borderRadius: '10px', backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' },
};
