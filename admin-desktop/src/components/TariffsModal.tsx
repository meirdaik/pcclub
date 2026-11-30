import React, { useState, useEffect, useCallback } from 'react';
import { Tag, Plus, Trash2, Save, Edit3, X } from 'lucide-react';
import { api } from '../services/api';
import { Tariff } from '../types';

interface TariffsModalProps {
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  onUpdated: () => void;
}

export default function TariffsModal({ onClose, onNotify, onUpdated }: TariffsModalProps) {
  const [tariffs, setTariffs] = useState<Tariff[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPrice, setEditPrice] = useState('');
  const [editDuration, setEditDuration] = useState('');
  const [editName, setEditName] = useState('');

  // Create form
  const [name, setName] = useState('');
  const [zone, setZone] = useState<'Standard' | 'VIP'>('Standard');
  const [durationMinutes, setDurationMinutes] = useState('180');
  const [priceKzt, setPriceKzt] = useState('2500');
  const [saving, setSaving] = useState(false);
  const [hhActive, setHhActive] = useState(false);
  const [hhPct, setHhPct] = useState(20);
  const [hhLabel, setHhLabel] = useState('Cyber Flash Happy Hour');
  const [estZone, setEstZone] = useState<'Standard' | 'VIP'>('Standard');
  const [estMinutes, setEstMinutes] = useState(120);
  const [estResult, setEstResult] = useState<{
    matched_tariff: string;
    final_price_kzt: number;
    happy_hour_discount_pct: number;
  } | null>(null);

  const loadTariffs = useCallback(async () => {
    setLoading(true);
    const [list, hh, est] = await Promise.all([
      api.fetchTariffs(),
      api.fetchHappyHour(),
      api.estimateTariffPrice(estZone, estMinutes),
    ]);
    setTariffs(list);
    if (hh) {
      setHhActive(Boolean(hh.active));
      setHhPct(Number(hh.discount_pct || 20));
      setHhLabel(hh.label || 'Cyber Flash Happy Hour');
    }
    setEstResult(est);
    setLoading(false);
  }, [estZone, estMinutes]);

  const handleToggleHappyHour = async (nextActive: boolean, pct = hhPct) => {
    const res = await api.updateHappyHour(nextActive, pct, hhLabel.trim() || 'Cyber Flash Happy Hour');
    if (res.ok) {
      setHhActive(Boolean(res.active));
      setHhPct(Number(res.discount_pct || pct));
      onNotify(
        res.active ? 'warning' : 'info',
        res.active
          ? `⚡ Happy Hour Flash Sale (-${res.discount_pct}%) activated across club!`
          : 'Happy Hour Flash Sale disabled'
      );
      onUpdated();
    } else {
      onNotify('error', 'Failed to update Happy Hour promotion');
    }
  };

  useEffect(() => {
    loadTariffs();
  }, [loadTariffs]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    const created = await api.createTariff({
      name: name.trim(),
      zone,
      duration_minutes: Math.max(15, Number(durationMinutes) || 60),
      price_kzt: Math.max(100, Number(priceKzt) || 1000),
    });
    setSaving(false);
    if (created) {
      onNotify('success', `Tariff "${created.name}" (${created.price_kzt.toLocaleString()} ₸) created`);
      setName('');
      await loadTariffs();
      onUpdated();
    } else {
      onNotify('error', 'Failed to create tariff');
    }
  };

  const startEdit = (t: Tariff) => {
    setEditingId(t.id);
    setEditName(t.name);
    setEditDuration(String(t.duration_minutes));
    setEditPrice(String(t.price_kzt));
  };

  const handleSaveEdit = async (id: string) => {
    setSaving(true);
    const updated = await api.updateTariff(id, {
      name: editName.trim(),
      duration_minutes: Number(editDuration),
      price_kzt: Number(editPrice),
    });
    setSaving(false);
    if (updated) {
      onNotify('success', `Updated tariff "${updated.name}"`);
      setEditingId(null);
      await loadTariffs();
      onUpdated();
    } else {
      onNotify('error', 'Failed to update tariff');
    }
  };

  const handleDelete = async (t: Tariff) => {
    const ok = await api.deleteTariff(t.id);
    if (ok) {
      onNotify('info', `Removed tariff "${t.name}"`);
      await loadTariffs();
      onUpdated();
    } else {
      onNotify('error', 'Could not delete tariff');
    }
  };

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Tag size={20} color="#00f0ff" />
            <div>
              <h2 style={styles.title} className="font-orbitron">
                TARIFFS & TIME PACKAGES MANAGER
              </h2>
              <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                Changes sync live to Cashier Desk and Gaming Kiosk Lock Screens
              </span>
            </div>
          </div>
          <button onClick={onClose} style={styles.closeBtn}>
            <X size={20} />
          </button>
        </div>

        <div style={styles.body}>
          {/* Live Happy Hour Flash Sale Controller */}
          <div
            style={{
              ...styles.createCard,
              marginBottom: '12px',
              borderColor: hhActive ? '#ff2e63' : 'rgba(255,255,255,0.1)',
              backgroundColor: hhActive ? 'rgba(255,46,99,0.12)' : 'rgba(7,9,19,0.55)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
              <span style={{ ...styles.sectionLabel, color: hhActive ? '#ff4d88' : '#00f0ff', marginBottom: 0 }}>
                ⚡ HAPPY HOUR FLASH SALE {hhActive ? `(ACTIVE -${hhPct}%)` : '(OFF)'}
              </span>
              <div style={{ display: 'flex', gap: '6px' }}>
                {[10, 20, 30].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => {
                      setHhPct(pct);
                      if (hhActive) handleToggleHappyHour(true, pct);
                    }}
                    className={`cyber-button ${hhPct === pct ? '' : 'secondary'}`}
                    style={{ padding: '4px 10px', fontSize: '11px' }}
                  >
                    -{pct}%
                  </button>
                ))}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                className="cyber-input"
                value={hhLabel}
                onChange={(e) => setHhLabel(e.target.value)}
                placeholder="Flash sale headline..."
                style={{ flex: 1, padding: '7px 10px', fontSize: '12px' }}
              />
              <button
                type="button"
                onClick={() => handleToggleHappyHour(!hhActive)}
                className={`cyber-button ${hhActive ? 'danger' : ''}`}
                style={{ padding: '8px 14px', fontSize: '11px', whiteSpace: 'nowrap' }}
              >
                {hhActive ? '⏹ STOP FLASH SALE' : `⚡ ACTIVATE (-${hhPct}%)`}
              </button>
            </div>
          </div>

          {/* Live Zone Price Estimator */}
          <div style={{ ...styles.createCard, marginBottom: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ ...styles.sectionLabel, marginBottom: 0 }}>🧮 QUICK PRICE QUOTE (v4.4):</span>
              {(['Standard', 'VIP'] as const).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setEstZone(z)}
                  className={`cyber-button ${estZone === z ? '' : 'secondary'}`}
                  style={{ padding: '4px 10px', fontSize: '10px' }}
                >
                  {z.toUpperCase()}
                </button>
              ))}
              {[60, 120, 180, 300].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setEstMinutes(m)}
                  className={`cyber-button ${estMinutes === m ? '' : 'secondary'}`}
                  style={{ padding: '4px 9px', fontSize: '10px' }}
                >
                  {m / 60}h
                </button>
              ))}
            </div>
            <div style={{ fontSize: '12px', color: '#cbd5e1' }}>
              {estResult ? (
                <>
                  {estResult.matched_tariff}:{' '}
                  <strong className="font-orbitron" style={{ color: '#00ff88', fontSize: '15px' }}>
                    {estResult.final_price_kzt.toLocaleString()} ₸
                  </strong>
                  {estResult.happy_hour_discount_pct > 0 ? ` (-${estResult.happy_hour_discount_pct}%)` : ''}
                </>
              ) : (
                'Calculating quote...'
              )}
            </div>
          </div>

          {/* Create Form */}
          <form onSubmit={handleCreate} style={styles.createCard}>
            <div style={styles.sectionLabel}>CREATE NEW TARIFF / PACKAGE</div>
            <div style={styles.formRow}>
              <input
                className="cyber-input"
                placeholder="Package name (e.g. Morning Bootcamp 4h)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                style={{ flex: 2.2, padding: '9px 12px' }}
              />
              <select
                className="cyber-input"
                value={zone}
                onChange={(e) => setZone(e.target.value as 'Standard' | 'VIP')}
                style={{ flex: 1, padding: '9px 10px' }}
              >
                <option value="Standard">Standard Zone</option>
                <option value="VIP">VIP Zone</option>
              </select>
              <input
                type="number"
                min={15}
                max={1440}
                className="cyber-input"
                placeholder="Minutes"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                required
                style={{ width: '95px', padding: '9px 10px' }}
                title="Duration in minutes"
              />
              <input
                type="number"
                min={100}
                step={100}
                className="cyber-input"
                placeholder="Price ₸"
                value={priceKzt}
                onChange={(e) => setPriceKzt(e.target.value)}
                required
                style={{ width: '105px', padding: '9px 10px' }}
                title="Price in KZT"
              />
              <button
                type="submit"
                disabled={saving}
                className="cyber-button"
                style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '9px 14px', fontSize: '12px' }}
              >
                <Plus size={14} /> ADD
              </button>
            </div>
          </form>

          {/* Tariffs List */}
          <div style={styles.list}>
            {loading ? (
              <div style={{ textAlign: 'center', padding: '30px', color: '#94a3b8' }}>Loading tariffs...</div>
            ) : (
              tariffs.map((t) => {
                const isVip = (t.zone || t.zone_name || '').toLowerCase().includes('vip');
                const isEditing = editingId === t.id;
                return (
                  <div key={t.id} style={styles.row}>
                    {isEditing ? (
                      <div style={{ display: 'flex', gap: '8px', flex: 1, alignItems: 'center' }}>
                        <input
                          className="cyber-input"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          style={{ flex: 2, padding: '6px 10px' }}
                        />
                        <input
                          type="number"
                          className="cyber-input"
                          value={editDuration}
                          onChange={(e) => setEditDuration(e.target.value)}
                          style={{ width: '80px', padding: '6px 8px' }}
                        />
                        <input
                          type="number"
                          className="cyber-input"
                          value={editPrice}
                          onChange={(e) => setEditPrice(e.target.value)}
                          style={{ width: '95px', padding: '6px 8px' }}
                        />
                        <button
                          onClick={() => handleSaveEdit(t.id)}
                          disabled={saving}
                          className="cyber-button"
                          style={{ padding: '6px 10px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px' }}
                        >
                          <Save size={12} /> SAVE
                        </button>
                        <button
                          onClick={() => setEditingId(null)}
                          className="cyber-button secondary"
                          style={{ padding: '6px 10px', fontSize: '11px' }}
                        >
                          CANCEL
                        </button>
                      </div>
                    ) : (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <span
                            style={{
                              ...styles.zoneBadge,
                              borderColor: isVip ? '#a855f7' : '#00f0ff',
                              color: isVip ? '#e0aaff' : '#00f0ff',
                              backgroundColor: isVip ? 'rgba(168,85,247,0.18)' : 'rgba(0,240,255,0.12)',
                            }}
                          >
                            {isVip ? '💎 VIP' : 'STANDARD'}
                          </span>
                          <div>
                            <div style={{ fontWeight: 700, color: '#fff', fontSize: '14px' }}>{t.name}</div>
                            <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                              {t.duration_minutes} minutes ({(t.duration_minutes / 60).toFixed(1).replace(/\.0$/, '')}h)
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <span className="font-orbitron" style={{ fontSize: '16px', fontWeight: 900, color: '#00ff88' }}>
                            {t.price_kzt.toLocaleString()} ₸
                          </span>
                          <button
                            onClick={() => startEdit(t)}
                            className="cyber-button secondary"
                            style={{ padding: '6px 9px', fontSize: '11px' }}
                            title="Edit tariff"
                          >
                            <Edit3 size={13} />
                          </button>
                          <button
                            onClick={() => handleDelete(t)}
                            className="cyber-button danger"
                            style={{ padding: '6px 9px', fontSize: '11px' }}
                            title="Deactivate tariff"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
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
    width: '780px',
    maxWidth: '95vw',
    maxHeight: '85vh',
    backgroundColor: '#0d1226',
    border: '1px solid var(--border-neon)',
    borderRadius: '16px',
    boxShadow: '0 0 36px rgba(0, 240, 255, 0.22)',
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
  body: {
    padding: '20px 22px',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    overflowY: 'auto',
  },
  createCard: {
    padding: '14px',
    borderRadius: '12px',
    backgroundColor: 'rgba(7, 9, 19, 0.65)',
    border: '1px solid rgba(0, 240, 255, 0.25)',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  sectionLabel: {
    fontSize: '11px',
    fontWeight: 800,
    color: '#00f0ff',
    letterSpacing: '1px',
  },
  formRow: {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap',
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  row: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '12px 14px',
    borderRadius: '10px',
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    border: '1px solid rgba(255, 255, 255, 0.07)',
  },
  zoneBadge: {
    fontSize: '10px',
    fontWeight: 800,
    padding: '3px 8px',
    borderRadius: '6px',
    border: '1px solid',
    minWidth: '72px',
    textAlign: 'center',
  },
};
