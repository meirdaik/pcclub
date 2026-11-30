import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CreditCard, Ticket, Crown, CheckCircle2, Sparkles, X } from 'lucide-react';
import { LoyaltyProfile } from '../types';

interface KaspiInvoice {
  invoice_id: string;
  qr_payload: string;
  amount_kzt: number;
  cashback_preview_kzt: number;
  tier: string;
  cashback_pct: number;
  total_credit_kzt: number;
}

interface KaspiTopUpModalProps {
  serverUrl: string;
  pcId: string;
  username: string;
  currentBalanceKzt: number;
  loyalty: LoyaltyProfile | null;
  onClose: () => void;
  onBalanceUpdated: (newBalance: number, notice?: string) => void;
  onTimeExtended: (newRemainingSeconds: number, notice?: string) => void;
  onRefreshLoyalty: () => void;
}

export default function KaspiTopUpModal({
  serverUrl,
  pcId,
  username,
  currentBalanceKzt,
  loyalty,
  onClose,
  onBalanceUpdated,
  onTimeExtended,
  onRefreshLoyalty,
}: KaspiTopUpModalProps) {
  // Kaspi QR Top-Up state
  const [amount, setAmount] = useState<number>(2000);
  const [invoice, setInvoice] = useState<KaspiInvoice | null>(null);
  const [kaspiLoading, setKaspiLoading] = useState(false);
  const [kaspiFeedback, setKaspiFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Promo code state
  const [promoCode, setPromoCode] = useState('');
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoFeedback, setPromoFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // P2P gift transfer state
  const [giftRecipient, setGiftRecipient] = useState('');
  const [giftAmount, setGiftAmount] = useState('500');
  const [giftLoading, setGiftLoading] = useState(false);
  const [giftFeedback, setGiftFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const handleGiftTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = giftRecipient.trim();
    const amt = Math.max(100, Number(giftAmount) || 0);
    if (!target) return;
    setGiftLoading(true);
    setGiftFeedback(null);
    try {
      const res = await fetch(`${serverUrl}/api/players/gift-balance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender_username: username,
          recipient_username: target,
          amount_kzt: amt,
          note: 'Arena Kiosk gift',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) {
        setGiftFeedback({ ok: true, msg: json.detail || `Sent ${amt} ₸ to ${target}` });
        onBalanceUpdated(Number(json.sender_balance_kzt), `🎁 ${json.detail}`);
        setGiftRecipient('');
      } else {
        setGiftFeedback({ ok: false, msg: json?.detail || json?.error?.message || 'Gift transfer failed.' });
      }
    } catch {
      setGiftFeedback({ ok: false, msg: 'Server offline — gift transfer unavailable.' });
    } finally {
      setGiftLoading(false);
    }
  };

  const handleInitKaspi = async (overrideAmount?: number) => {
    const targetAmt = overrideAmount ?? amount;
    if (targetAmt < 500) {
      setKaspiFeedback({ ok: false, msg: 'Minimum Kaspi QR top-up is 500 ₸.' });
      return;
    }
    setAmount(targetAmt);
    setKaspiLoading(true);
    setKaspiFeedback(null);
    try {
      const res = await fetch(`${serverUrl}/api/pc/${encodeURIComponent(pcId)}/kaspi-topup/init`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, amount_kzt: targetAmt }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.invoice_id) {
        setInvoice(json);
      } else {
        setKaspiFeedback({ ok: false, msg: json?.detail || json?.error?.message || 'Could not generate Kaspi QR.' });
      }
    } catch {
      setKaspiFeedback({ ok: false, msg: 'Server offline — could not generate Kaspi QR invoice.' });
    } finally {
      setKaspiLoading(false);
    }
  };

  const handleConfirmKaspi = async () => {
    if (!invoice) return;
    setKaspiLoading(true);
    setKaspiFeedback(null);
    try {
      const res = await fetch(
        `${serverUrl}/api/pc/${encodeURIComponent(pcId)}/kaspi-topup/${encodeURIComponent(invoice.invoice_id)}/confirm`,
        { method: 'POST' },
      );
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.data) {
        const msg = json.detail || `Kaspi QR paid! +${invoice.total_credit_kzt.toLocaleString()} ₸`;
        setKaspiFeedback({ ok: true, msg });
        onBalanceUpdated(Number(json.data.balance_kzt), `💳 ${msg}`);
        onRefreshLoyalty();
        setInvoice(null);
      } else {
        setKaspiFeedback({ ok: false, msg: json?.detail || json?.error?.message || 'Payment confirmation failed.' });
      }
    } catch {
      setKaspiFeedback({ ok: false, msg: 'Network error confirming Kaspi QR payment.' });
    } finally {
      setKaspiLoading(false);
    }
  };

  const handleRedeemPromo = async (e?: React.FormEvent, codeOverride?: string) => {
    if (e) e.preventDefault();
    const target = (codeOverride ?? promoCode).trim().toUpperCase();
    if (!target) return;
    setPromoCode(target);
    setPromoLoading(true);
    setPromoFeedback(null);
    try {
      const res = await fetch(`${serverUrl}/api/pc/${encodeURIComponent(pcId)}/redeem-promo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: target, username }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.data) {
        const msg = json.detail || `Promo '${target}' redeemed!`;
        setPromoFeedback({ ok: true, msg });
        setPromoCode('');
        if (json.data.reward_type === 'BONUS_KZT' && json.data.balance_kzt !== undefined) {
          onBalanceUpdated(Number(json.data.balance_kzt), `🎟️ ${msg}`);
          onRefreshLoyalty();
        } else if (json.data.remaining_seconds !== undefined) {
          onTimeExtended(Number(json.data.remaining_seconds), `⏱️ ${msg}`);
        }
      } else {
        setPromoFeedback({ ok: false, msg: json?.detail || json?.error?.message || 'Invalid or already used promo code.' });
      }
    } catch {
      setPromoFeedback({ ok: false, msg: 'Network error redeeming promo code.' });
    } finally {
      setPromoLoading(false);
    }
  };

  const tierColor = loyalty?.badge_color || '#cd7f32';

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div className="glass-panel" style={styles.modal} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={styles.iconCircle}>
              <CreditCard size={20} color="#00f0ff" />
            </div>
            <div>
              <h2 style={styles.title}>WALLET TOP-UP, KASPI QR & PROMO VOUCHERS</h2>
              <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                @{username} • Balance:{' '}
                <strong style={{ color: '#00ff88' }}>{currentBalanceKzt.toLocaleString()} ₸</strong>
              </div>
            </div>
          </div>
          <button type="button" onClick={onClose} style={styles.closeBtn} title="Close (Esc)">
            <X size={20} />
          </button>
        </div>

        {/* Loyalty Banner */}
        {loyalty && (
          <div style={{ ...styles.loyaltyBanner, borderColor: `${tierColor}55` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Crown size={20} color={tierColor} />
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontFamily: 'var(--font-cyber)', fontSize: '14px', fontWeight: 900, color: tierColor }}>
                    {loyalty.tier.toUpperCase()} MEMBER
                  </span>
                  <span style={styles.cashbackPill}>
                    {loyalty.cashback_pct > 0 ? `+${loyalty.cashback_pct}% DEPOSIT CASHBACK` : '0% BASE TIER'}
                  </span>
                </div>
                <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>
                  Lifetime Deposits: {loyalty.lifetime_spend_kzt.toLocaleString()} ₸ • {loyalty.total_sessions} sessions played
                </div>
              </div>
            </div>
            <div style={{ minWidth: '200px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#cbd5e1', marginBottom: '4px' }}>
                <span>{loyalty.next_tier ? `Next: ${loyalty.next_tier}` : 'MAX TIER UNLOCKED'}</span>
                <span>{loyalty.progress_pct}%</span>
              </div>
              <div style={styles.progressTrack}>
                <div style={{ width: `${loyalty.progress_pct}%`, height: '100%', backgroundColor: tierColor, borderRadius: '4px' }} />
              </div>
            </div>
          </div>
        )}

        {/* Two-Column Body */}
        <div style={styles.grid}>
          {/* Left: Self-Service Kaspi QR Top-Up */}
          <div style={styles.panel}>
            <div style={styles.panelHeader}>
              <span style={styles.sectionTitle}>💳 SELF-SERVICE KASPI QR TOP-UP</span>
              <span style={{ fontSize: '10px', color: '#ff4d6d', fontWeight: 800 }}>KASPI.KZ INSTANT</span>
            </div>

            <div style={styles.presetRow}>
              {[1000, 2000, 5000, 10000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={kaspiLoading}
                  onClick={() => handleInitKaspi(preset)}
                  className={`cyber-button ${amount === preset && invoice ? '' : 'secondary'}`}
                  style={{ flex: 1, padding: '9px 4px', fontSize: '12px' }}
                >
                  {preset.toLocaleString()} ₸
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
              <input
                type="number"
                min={500}
                step={500}
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value) || 0)}
                className="cyber-input"
                style={{ flex: 1, padding: '9px 12px', fontSize: '14px' }}
                placeholder="Custom amount (₸)"
              />
              <button
                type="button"
                disabled={kaspiLoading}
                onClick={() => handleInitKaspi()}
                className="cyber-button"
                style={{ padding: '9px 16px', fontSize: '12px' }}
              >
                {kaspiLoading ? 'GENERATING...' : 'GENERATE QR'}
              </button>
            </div>

            {kaspiFeedback && (
              <div
                style={{
                  ...styles.feedbackBox,
                  borderColor: kaspiFeedback.ok ? '#00ff88' : '#ff0055',
                  backgroundColor: kaspiFeedback.ok ? 'rgba(0, 255, 136, 0.14)' : 'rgba(255, 0, 85, 0.14)',
                  color: kaspiFeedback.ok ? '#6ee7b7' : '#fda4af',
                }}
              >
                {kaspiFeedback.msg}
              </div>
            )}

            {invoice ? (
              <div style={styles.qrCard}>
                <div style={styles.qrFrame}>
                  <QRCodeSVG value={invoice.qr_payload} size={146} bgColor="#ffffff" fgColor="#090d1e" />
                </div>
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ fontSize: '11px', color: '#94a3b8' }}>INVOICE {invoice.invoice_id}</div>
                  <div style={{ fontFamily: 'var(--font-cyber)', fontSize: '20px', fontWeight: 900, color: '#fff' }}>
                    {invoice.amount_kzt.toLocaleString()} ₸
                  </div>
                  {invoice.cashback_preview_kzt > 0 ? (
                    <div style={{ fontSize: '12px', color: '#00ff88', fontWeight: 700 }}>
                      <Sparkles size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                      +{invoice.cashback_preview_kzt.toLocaleString()} ₸ {invoice.tier} Cashback → Total{' '}
                      {invoice.total_credit_kzt.toLocaleString()} ₸
                    </div>
                  ) : (
                    <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                      Scan with Kaspi.kz mobile app to credit wallet immediately.
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={kaspiLoading}
                    onClick={handleConfirmKaspi}
                    className="cyber-button"
                    style={{
                      marginTop: '6px',
                      padding: '10px 12px',
                      fontSize: '11px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      background: 'linear-gradient(135deg, #00ff88, #00c4ff)',
                      color: '#060913',
                      fontWeight: 900,
                    }}
                  >
                    <CheckCircle2 size={14} /> SIMULATE KASPI PAY CONFIRMATION
                  </button>
                </div>
              </div>
            ) : (
              <div style={styles.qrPlaceholder}>
                Select an amount above to generate a dynamic Kaspi QR payment invoice with instant loyalty cashback.
              </div>
            )}
          </div>

          {/* Right: Promo Voucher Redeemer */}
          <div style={styles.panel}>
            <div style={styles.panelHeader}>
              <span style={{ ...styles.sectionTitle, color: '#e0aaff' }}>
                <Ticket size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                REDEEM PROMO CODE
              </span>
            </div>
            <p style={{ fontSize: '12px', color: '#94a3b8', margin: '0 0 12px 0', lineHeight: 1.5 }}>
              Have a club voucher or tournament giveaway code? Enter it below for instant bonus Tenge or free gaming minutes!
            </p>

            <form onSubmit={handleRedeemPromo} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <input
                type="text"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                className="cyber-input"
                placeholder="Enter code (e.g. WELCOME500)"
                style={{ padding: '11px 12px', fontSize: '13px', fontFamily: 'var(--font-cyber)', letterSpacing: '0.8px', textTransform: 'uppercase' }}
              />
              <button
                type="submit"
                disabled={promoLoading || !promoCode.trim()}
                className="cyber-button"
                style={{ padding: '11px', fontSize: '12px' }}
              >
                {promoLoading ? 'VALIDATING CODE...' : '🎟️ REDEEM VOUCHER NOW'}
              </button>
            </form>

            {promoFeedback && (
              <div
                style={{
                  ...styles.feedbackBox,
                  borderColor: promoFeedback.ok ? '#00ff88' : '#ff0055',
                  backgroundColor: promoFeedback.ok ? 'rgba(0, 255, 136, 0.14)' : 'rgba(255, 0, 85, 0.14)',
                  color: promoFeedback.ok ? '#6ee7b7' : '#fda4af',
                }}
              >
                {promoFeedback.msg}
              </div>
            )}

            <div style={{ marginTop: 'auto', paddingTop: '14px', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
              <div style={{ fontSize: '10px', color: '#94a3b8', letterSpacing: '1px', marginBottom: '8px', fontWeight: 800 }}>
                ACTIVE CLUB WELCOME CODES (CLICK TO FILL)
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {['WELCOME500', 'FREE30MIN', 'ARENA1000'].map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setPromoCode(code)}
                    style={styles.codeChip}
                  >
                    {code}
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={handleGiftTransfer}
              style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: '8px' }}
            >
              <div style={{ fontSize: '10px', color: '#00f0ff', letterSpacing: '1px', fontWeight: 800 }}>
                🎁 GIFT KZT TO FRIEND
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  type="text"
                  value={giftRecipient}
                  onChange={(e) => setGiftRecipient(e.target.value)}
                  className="cyber-input"
                  placeholder="Friend username"
                  style={{ flex: 1, padding: '8px 10px', fontSize: '12px' }}
                />
                <input
                  type="number"
                  min={100}
                  max={50000}
                  step={100}
                  value={giftAmount}
                  onChange={(e) => setGiftAmount(e.target.value)}
                  className="cyber-input"
                  style={{ width: '88px', padding: '8px 10px', fontSize: '12px' }}
                />
                <button
                  type="submit"
                  disabled={giftLoading || !giftRecipient.trim()}
                  className="cyber-button secondary"
                  style={{ padding: '8px 12px', fontSize: '11px', color: '#00ff88', borderColor: 'rgba(0,255,136,0.4)' }}
                >
                  {giftLoading ? '...' : 'SEND'}
                </button>
              </div>
              {giftFeedback && (
                <div style={{ fontSize: '11px', color: giftFeedback.ok ? '#6ee7b7' : '#fda4af', fontWeight: 600 }}>
                  {giftFeedback.msg}
                </div>
              )}
            </form>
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
    backdropFilter: 'blur(10px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 99900,
    padding: '20px',
  },
  modal: {
    width: '900px',
    maxWidth: '96vw',
    backgroundColor: '#0c1124',
    border: '1px solid rgba(0, 240, 255, 0.45)',
    borderRadius: '16px',
    boxShadow: '0 0 50px rgba(0, 240, 255, 0.25)',
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '16px 22px',
    borderBottom: '1px solid rgba(255,255,255,0.08)',
    backgroundColor: 'rgba(6, 9, 20, 0.85)',
  },
  iconCircle: {
    width: '38px',
    height: '38px',
    borderRadius: '10px',
    backgroundColor: 'rgba(0, 240, 255, 0.14)',
    border: '1px solid rgba(0, 240, 255, 0.4)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    margin: 0,
    fontFamily: 'var(--font-cyber)',
    fontSize: '15px',
    fontWeight: 900,
    color: '#00f0ff',
    letterSpacing: '1px',
  },
  closeBtn: {
    background: 'none',
    border: 'none',
    color: '#94a3b8',
    cursor: 'pointer',
    padding: '4px',
  },
  loyaltyBanner: {
    margin: '14px 20px 0 20px',
    padding: '12px 16px',
    borderRadius: '12px',
    background: 'linear-gradient(135deg, rgba(0, 240, 255, 0.08), rgba(168, 85, 247, 0.1))',
    border: '1px solid',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '16px',
    flexWrap: 'wrap',
  },
  cashbackPill: {
    fontSize: '10px',
    fontWeight: 800,
    padding: '2px 8px',
    borderRadius: '5px',
    backgroundColor: 'rgba(0, 255, 136, 0.16)',
    color: '#00ff88',
  },
  progressTrack: {
    height: '7px',
    backgroundColor: 'rgba(5, 7, 18, 0.85)',
    borderRadius: '4px',
    overflow: 'hidden',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: '1.25fr 1fr',
    gap: '16px',
    padding: '18px 20px 22px 20px',
  },
  panel: {
    padding: '16px',
    borderRadius: '12px',
    backgroundColor: 'rgba(6, 10, 22, 0.72)',
    border: '1px solid rgba(255,255,255,0.08)',
    display: 'flex',
    flexDirection: 'column',
  },
  panelHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '12px',
  },
  sectionTitle: {
    fontFamily: 'var(--font-cyber)',
    fontSize: '12px',
    fontWeight: 900,
    color: '#00f0ff',
    letterSpacing: '0.8px',
  },
  presetRow: {
    display: 'flex',
    gap: '8px',
  },
  feedbackBox: {
    marginTop: '10px',
    padding: '9px 12px',
    borderRadius: '8px',
    border: '1px solid',
    fontSize: '12px',
    fontWeight: 600,
  },
  qrCard: {
    marginTop: '14px',
    padding: '14px',
    borderRadius: '12px',
    backgroundColor: 'rgba(13, 18, 38, 0.85)',
    border: '1px solid rgba(0, 240, 255, 0.35)',
    display: 'flex',
    gap: '14px',
    alignItems: 'center',
  },
  qrFrame: {
    padding: '8px',
    borderRadius: '10px',
    backgroundColor: '#ffffff',
    flexShrink: 0,
  },
  qrPlaceholder: {
    marginTop: '16px',
    padding: '28px 16px',
    borderRadius: '10px',
    border: '1px dashed rgba(255,255,255,0.14)',
    color: '#64748b',
    fontSize: '12px',
    textAlign: 'center',
    lineHeight: 1.5,
  },
  codeChip: {
    padding: '5px 10px',
    borderRadius: '6px',
    border: '1px solid rgba(168, 85, 247, 0.45)',
    backgroundColor: 'rgba(168, 85, 247, 0.14)',
    color: '#e0aaff',
    fontFamily: 'var(--font-cyber)',
    fontSize: '11px',
    fontWeight: 800,
    cursor: 'pointer',
  },
};
