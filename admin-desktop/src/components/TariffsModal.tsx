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

  const loadTariffs = useCallback(async () => {
    setLoading(true);
    const list = await api.fetchTariffs();
    setTariffs(list);
    setLoading(false);
  }, []);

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
