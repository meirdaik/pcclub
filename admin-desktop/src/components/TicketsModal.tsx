import React, { useEffect, useState } from 'react';
import { Wrench, X, RefreshCw, CheckCircle2, Clock, Lock } from 'lucide-react';
import { api } from '../services/api';
import { MaintenanceTicketItem } from '../types';
import { adminSfx } from '../services/sfx';

interface TicketsModalProps {
  onClose: () => void;
  onNotify?: (type: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  onUpdated?: () => void;
}

export default function TicketsModal({ onClose, onNotify, onUpdated }: TicketsModalProps) {
  const [tickets, setTickets] = useState<MaintenanceTicketItem[]>([]);
  const [filter, setFilter] = useState<'OPEN' | 'ALL'>('OPEN');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyRestore, setBusyRestore] = useState(false);

  const loadTickets = async () => {
    setLoading(true);
    const list = await api.fetchTickets();
    setTickets(list);
    setLoading(false);
  };

  useEffect(() => {
    loadTickets();
  }, []);

  const visibleTickets =
    filter === 'OPEN' ? tickets.filter((t) => t.status !== 'RESOLVED') : tickets;

  const handleStatusChange = async (
    ticket: MaintenanceTicketItem,
    nextStatus: 'IN_PROGRESS' | 'RESOLVED',
  ) => {
    adminSfx.playClick();
    setBusyId(ticket.id);
    const note = notes[ticket.id] || ticket.resolution_note || '';
    const res = await api.updateTicket(ticket.id, nextStatus, note);
    setBusyId(null);
    if (res.ok) {
      onNotify?.('success', `${ticket.pc_label} ticket marked ${nextStatus}`);
      await loadTickets();
      onUpdated?.();
    } else {
      onNotify?.('error', res.detail || 'Could not update maintenance ticket');
    }
  };

  const handlePutPcInMaintenance = async (ticket: MaintenanceTicketItem) => {
    adminSfx.playClick();
    setBusyId(ticket.id);
    const ok = await api.setMaintenanceMode(ticket.pc_id, true);
    await api.updateTicket(
      ticket.id,
      'IN_PROGRESS',
      notes[ticket.id] || 'Station placed into Hardware Maintenance Mode',
    );
    setBusyId(null);
    if (ok) {
      onNotify?.('warning', `${ticket.pc_label} entered Maintenance Mode`);
    } else {
      onNotify?.('info', `${ticket.pc_label} ticket moved to IN_PROGRESS`);
    }
    await loadTickets();
    onUpdated?.();
  };

  const handleRestoreAllMaintenance = async () => {
    adminSfx.playClick();
    setBusyRestore(true);
    const res = await api.clearAllMaintenance(false);
    setBusyRestore(false);
    if (res.ok) {
      onNotify?.('success', `Restored ${res.restored_pcs ?? 0} maintenance PC(s) back to active`);
      await loadTickets();
      onUpdated?.();
    } else {
      onNotify?.('error', res.detail || 'Could not restore maintenance PCs');
    }
  };

  const prioColor = (p: string) =>
    p === 'HIGH' ? '#ff2e63' : p === 'MEDIUM' ? '#fbbf24' : '#00ff88';

  const statusColor = (s: string) =>
    s === 'RESOLVED' ? '#00ff88' : s === 'IN_PROGRESS' ? '#38bdf8' : '#fbbf24';

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <Wrench size={22} color="var(--border-neon)" />
            <div>
              <h2 className="font-orbitron" style={styles.title}>
                HARDWARE HELP DESK & TICKETS
              </h2>
              <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                Track player-reported peripheral, audio, display & hardware faults
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {(['OPEN', 'ALL'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  adminSfx.playClick();
                  setFilter(tab);
                }}
                className={`cyber-button ${filter === tab ? '' : 'secondary'}`}
                style={{ padding: '6px 12px', fontSize: '11px' }}
              >
                {tab === 'OPEN'
                  ? `OPEN (${tickets.filter((t) => t.status !== 'RESOLVED').length})`
                  : `ALL (${tickets.length})`}
              </button>
            ))}
            <button
              type="button"
              disabled={busyRestore}
              onClick={handleRestoreAllMaintenance}
              className="cyber-button secondary"
              style={{
                padding: '6px 10px',
                fontSize: '11px',
                color: '#00ff88',
                borderColor: 'rgba(0,255,136,0.4)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <CheckCircle2 size={12} /> {busyRestore ? 'RESTORING...' : 'RESTORE PCs'}
            </button>
            <button
              type="button"
              onClick={() => {
                adminSfx.playClick();
                loadTickets();
              }}
              className="cyber-button secondary"
              style={{ padding: '6px 10px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
            >
              <RefreshCw size={12} /> Sync
            </button>
            <button type="button" onClick={onClose} style={styles.closeBtn}>
              <X size={20} />
            </button>
          </div>
        </div>

        <div style={styles.body}>
          {loading ? (
            <div style={styles.empty}>Loading maintenance tickets...</div>
          ) : visibleTickets.length === 0 ? (
            <div style={styles.empty}>No {filter === 'OPEN' ? 'open ' : ''}hardware tickets right now.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {visibleTickets.map((ticket) => (
                <div key={ticket.id} style={styles.ticketCard}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span className="font-orbitron" style={{ fontWeight: 900, color: '#fff', fontSize: '14px' }}>
                        {ticket.pc_label}
                      </span>
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 900,
                          padding: '2px 8px',
                          borderRadius: '4px',
                          backgroundColor: `${prioColor(ticket.priority)}22`,
                          color: prioColor(ticket.priority),
                          border: `1px solid ${prioColor(ticket.priority)}55`,
                        }}
                      >
                        {ticket.priority}
                      </span>
                      <span style={{ fontSize: '11px', color: 'var(--border-neon)', fontWeight: 700 }}>
                        {ticket.category}
                      </span>
                      <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                        by @{ticket.reported_by}
                      </span>
                    </div>

                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: 900,
                        padding: '3px 9px',
                        borderRadius: '99px',
                        backgroundColor: `${statusColor(ticket.status)}22`,
                        color: statusColor(ticket.status),
                      }}
                    >
                      {ticket.status}
                    </span>
                  </div>

                  <p style={{ margin: '8px 0 10px 0', color: '#e2e8f0', fontSize: '13px', lineHeight: 1.45 }}>
                    {ticket.description}
                  </p>

                  {ticket.status !== 'RESOLVED' ? (
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <input
                        type="text"
                        placeholder="Resolution note (e.g. swapped headset cable)..."
                        value={notes[ticket.id] ?? ticket.resolution_note ?? ''}
                        onChange={(e) =>
                          setNotes((prev) => ({ ...prev, [ticket.id]: e.target.value }))
                        }
                        style={styles.noteInput}
                      />
                      {ticket.status === 'OPEN' && (
                        <button
                          type="button"
                          disabled={busyId === ticket.id}
                          onClick={() => handleStatusChange(ticket, 'IN_PROGRESS')}
                          className="cyber-button secondary"
                          style={{ padding: '7px 12px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                        >
                          <Clock size={12} /> Start Work
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === ticket.id}
                        onClick={() => handlePutPcInMaintenance(ticket)}
                        className="cyber-button secondary"
                        style={{ padding: '7px 12px', fontSize: '11px', borderColor: '#f59e0b', color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                        title="Lock PC and mark ticket IN_PROGRESS"
                      >
                        <Lock size={12} /> Maintenance Mode
                      </button>
                      <button
                        type="button"
                        disabled={busyId === ticket.id}
                        onClick={() => handleStatusChange(ticket, 'RESOLVED')}
                        className="cyber-button"
                        style={{ padding: '7px 14px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                      >
                        <CheckCircle2 size={12} /> Resolve
                      </button>
                    </div>
                  ) : (
                    ticket.resolution_note && (
                      <div style={{ fontSize: '12px', color: '#86efac' }}>
                        ✓ Note: {ticket.resolution_note}
                      </div>
                    )
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  overlay: {
    position: 'fixed',
    inset: 0,
    backgroundColor: 'rgba(4, 6, 16, 0.82)',
    backdropFilter: 'blur(8px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
    padding: '20px',
  },
  modal: {
    width: '100%',
    maxWidth: '860px',
    maxHeight: '86vh',
    backgroundColor: 'rgba(13, 18, 38, 0.96)',
    border: '1px solid var(--border-neon)',
    borderRadius: '14px',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    boxShadow: '0 20px 60px rgba(0, 0, 0, 0.7)',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '18px 22px',
    borderBottom: '1px solid rgba(255,255,255,0.08)',
    gap: '12px',
    flexWrap: 'wrap',
  },
  title: { margin: 0, fontSize: '17px', fontWeight: 900, color: '#fff', letterSpacing: '1px' },
  closeBtn: {
    background: 'transparent',
    border: 'none',
    color: '#94a3b8',
    cursor: 'pointer',
    padding: '4px',
  },
  body: { padding: '20px 22px', overflowY: 'auto', flex: 1 },
  empty: { textAlign: 'center', padding: '48px', color: '#94a3b8', fontSize: '14px' },
  ticketCard: {
    padding: '14px 16px',
    borderRadius: '10px',
    backgroundColor: 'rgba(7, 9, 19, 0.68)',
    border: '1px solid rgba(255,255,255,0.1)',
  },
  noteInput: {
    flex: 1,
    minWidth: '220px',
    padding: '7px 12px',
    borderRadius: '7px',
    border: '1px solid rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(15, 23, 42, 0.8)',
    color: '#fff',
    fontSize: '12px',
    outline: 'none',
  },
};
