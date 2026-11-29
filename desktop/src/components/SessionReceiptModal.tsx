import React, { useEffect, useState } from 'react';
import { Receipt, X, Printer, LogOut, RefreshCw, Crown } from 'lucide-react';
import { cyberSfx } from '../services/sfx';

interface BarReceiptItem {
  id: string;
  description: string;
  amount_kzt: number;
  status: string;
  created_at?: string | null;
}

interface ActiveReceiptData {
  pc_id: string;
  pc_label: string;
  username: string;
  session_id?: string | null;
  started_at?: string | null;
  remaining_seconds: number;
  status: string;
  loyalty_tier: string;
  cashback_pct: number;
  balance_kzt: number;
  session_cost_kzt: number;
  bar_orders: BarReceiptItem[];
  bar_total_kzt: number;
  total_spent_kzt: number;
  generated_at: string;
}

interface SessionReceiptModalProps {
  serverUrl: string;
  pcId: string;
  exitConfirmMode?: boolean;
  onClose: () => void;
  onConfirmExit?: () => void;
}

export default function SessionReceiptModal({
  serverUrl,
  pcId,
  exitConfirmMode = false,
  onClose,
  onConfirmExit,
}: SessionReceiptModalProps) {
  const [receipt, setReceipt] = useState<ActiveReceiptData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReceipt = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${serverUrl}/api/pc/${encodeURIComponent(pcId)}/active-receipt`);
      if (!res.ok) {
        setError('Unable to load session receipt from server.');
      } else {
        setReceipt(await res.json());
      }
    } catch {
      setError('Server offline — receipt summary unavailable.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReceipt();
  }, [serverUrl, pcId]);

  const fmtTime = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s
      .toString()
      .padStart(2, '0')}`;
  };

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div className="holo-card-edge" style={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Receipt size={20} color="var(--cyan-neon)" />
            <div>
              <h2 style={styles.title}>
                {exitConfirmMode ? 'END SESSION • FINAL INVOICE' : 'LIVE SESSION INVOICE'}
              </h2>
              <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                Itemized station time, snack bar orders & wallet ledger
              </span>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={() => {
                cyberSfx.playClick();
                loadReceipt();
              }}
              className="cyber-button secondary"
              style={{ padding: '5px 9px', fontSize: '11px' }}
              title="Refresh Receipt"
            >
              <RefreshCw size={12} />
            </button>
            <button type="button" onClick={onClose} style={styles.closeBtn}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div style={styles.body}>
          {loading ? (
            <div style={{ textAlign: 'center', padding: '36px', color: '#94a3b8' }}>
              Generating station invoice...
            </div>
          ) : error || !receipt ? (
            <div style={{ textAlign: 'center', padding: '24px', color: '#fbbf24' }}>
              {error || 'No receipt details available.'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={styles.summaryGrid}>
                <div style={styles.metaBox}>
                  <span style={styles.metaLabel}>STATION / PLAYER</span>
                  <div style={{ fontWeight: 800, color: '#fff', fontSize: '14px' }}>
                    {receipt.pc_label} • @{receipt.username}
                  </div>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#fbbf24', marginTop: '3px' }}>
                    <Crown size={11} /> {receipt.loyalty_tier}
                    {receipt.cashback_pct > 0 ? ` (+${receipt.cashback_pct}% cashback)` : ''}
                  </div>
                </div>
                <div style={styles.metaBox}>
                  <span style={styles.metaLabel}>TIME LEFT / WALLET</span>
                  <div style={{ fontFamily: 'var(--font-cyber)', fontWeight: 900, color: 'var(--cyan-neon)', fontSize: '15px' }}>
                    {fmtTime(receipt.remaining_seconds)}
                  </div>
                  <div style={{ fontSize: '11px', color: '#00ff88', fontWeight: 700, marginTop: '3px' }}>
                    Balance: {receipt.balance_kzt.toLocaleString()} ₸
                  </div>
                </div>
              </div>

              <div style={styles.lineItems}>
                <div style={styles.itemRow}>
                  <span>Session Package / PC Time Charge</span>
                  <strong>{receipt.session_cost_kzt.toLocaleString()} ₸</strong>
                </div>

                {receipt.bar_orders.length === 0 ? (
                  <div style={{ fontSize: '12px', color: '#64748b', padding: '4px 0' }}>
                    No snack bar orders placed during this session.
                  </div>
                ) : (
                  receipt.bar_orders.map((ord) => (
                    <div key={ord.id} style={styles.itemRow}>
                      <span style={{ color: '#cbd5e1' }}>
                        🍔 {ord.description}{' '}
                        <span style={{ fontSize: '10px', color: '#94a3b8' }}>({ord.status})</span>
                      </span>
                      <strong style={{ color: '#fbbf24' }}>{ord.amount_kzt.toLocaleString()} ₸</strong>
                    </div>
                  ))
                )}

                <div style={styles.totalRow}>
                  <span>TOTAL BILLED</span>
                  <span style={{ fontFamily: 'var(--font-cyber)', fontSize: '18px', color: '#00ff88' }}>
                    {receipt.total_spent_kzt.toLocaleString()} ₸
                  </span>
                </div>
              </div>
            </div>
          )}

          <div style={styles.footerActions}>
            <button
              type="button"
              onClick={() => {
                cyberSfx.playClick();
                window.print();
              }}
              className="cyber-button secondary"
              style={{ flex: 1, padding: '10px 14px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
            >
              <Printer size={14} /> PRINT RECEIPT
            </button>
            {exitConfirmMode && onConfirmExit ? (
              <button
                type="button"
                onClick={() => {
                  cyberSfx.playClick();
                  onConfirmExit();
                }}
                className="cyber-button danger"
                style={{ flex: 1.4, padding: '10px 14px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
              >
                <LogOut size={14} /> CONFIRM LOCK & EXIT
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="cyber-button"
                style={{ flex: 1, padding: '10px 14px', fontSize: '12px' }}
              >
                CONTINUE PLAYING
              </button>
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
    backgroundColor: 'rgba(4, 6, 16, 0.84)',
    backdropFilter: 'blur(10px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1200,
    padding: '20px',
  },
  modal: {
    width: '100%',
    maxWidth: '520px',
    backgroundColor: 'rgba(13, 18, 38, 0.96)',
    border: '1px solid var(--border-neon)',
    borderRadius: '14px',
    overflow: 'hidden',
    boxShadow: '0 20px 60px rgba(0, 0, 0, 0.7)',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '16px 20px',
    borderBottom: '1px solid rgba(255,255,255,0.08)',
  },
  title: {
    margin: 0,
    fontFamily: 'var(--font-cyber)',
    fontSize: '15px',
    fontWeight: 900,
    color: '#fff',
    letterSpacing: '1px',
  },
  closeBtn: {
    background: 'transparent',
    border: 'none',
    color: '#94a3b8',
    cursor: 'pointer',
    padding: '4px',
  },
  body: {
    padding: '18px 20px',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  summaryGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '10px',
  },
  metaBox: {
    padding: '10px 12px',
    borderRadius: '8px',
    backgroundColor: 'rgba(7, 9, 19, 0.68)',
    border: '1px solid rgba(255,255,255,0.08)',
  },
  metaLabel: {
    display: 'block',
    fontSize: '9px',
    fontWeight: 800,
    color: '#94a3b8',
    letterSpacing: '1px',
    marginBottom: '4px',
  },
  lineItems: {
    padding: '12px 14px',
    borderRadius: '10px',
    backgroundColor: 'rgba(7, 9, 19, 0.55)',
    border: '1px dashed rgba(255,255,255,0.16)',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  itemRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    fontSize: '13px',
    color: '#e2e8f0',
    gap: '8px',
  },
  totalRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: '6px',
    paddingTop: '10px',
    borderTop: '1px solid rgba(255,255,255,0.12)',
    fontWeight: 900,
    color: '#fff',
    fontSize: '13px',
  },
  footerActions: {
    display: 'flex',
    gap: '10px',
    marginTop: '4px',
  },
};
