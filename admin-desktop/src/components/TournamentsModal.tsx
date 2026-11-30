import React, { useState, useEffect, useCallback } from 'react';
import { Trophy, Plus, Play, Trash2, UserPlus, Crown, X, Copy } from 'lucide-react';
import { api } from '../services/api';
import { TournamentItem } from '../types';

interface TournamentsModalProps {
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', message: string) => void;
}

export default function TournamentsModal({ onClose, onNotify }: TournamentsModalProps) {
  const [tournaments, setTournaments] = useState<TournamentItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  // Create form
  const [name, setName] = useState('');
  const [game, setGame] = useState('Counter-Strike 2');
  const [format, setFormat] = useState('5v5');
  const [entryFee, setEntryFee] = useState('0');
  const [prizePool, setPrizePool] = useState('100000');
  const [maxTeams, setMaxTeams] = useState('8');

  // Team register form
  const [teamName, setTeamName] = useState('');
  const [captain, setCaptain] = useState('player1');

  const loadAll = useCallback(async () => {
    const list = await api.fetchTournaments();
    setTournaments(list);
    setSelectedId((prev) => (prev && list.some((t) => t.id === prev) ? prev : list[0]?.id || null));
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const selected = tournaments.find((t) => t.id === selectedId) || null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await api.createTournament({
      name: name.trim(),
      game,
      format,
      entry_fee_kzt: Math.max(0, Number(entryFee) || 0),
      prize_pool_kzt: Math.max(0, Number(prizePool) || 0),
      max_teams: Math.max(2, Number(maxTeams) || 8),
    });
    if (ok) {
      onNotify('success', `Tournament "${name.trim()}" created!`);
      setName('');
      setShowCreate(false);
      await loadAll();
    } else {
      onNotify('error', 'Failed to create tournament');
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !teamName.trim()) return;
    const res = await api.registerTournamentTeam(selected.id, teamName.trim(), captain.trim() || 'player1');
    if (res.ok) {
      onNotify('success', res.detail || 'Team registered!');
      setTeamName('');
      loadAll();
    } else {
      onNotify('error', res.detail || 'Registration failed');
    }
  };

  const handleStart = async () => {
    if (!selected) return;
    const res = await api.startTournament(selected.id);
    if (res.ok) {
      onNotify('success', `Bracket generated for "${selected.name}" — LIVE!`);
      loadAll();
    } else {
      onNotify('error', res.detail || 'Could not start tournament');
    }
  };

  const handleAdvance = async (matchId: string, winner: string) => {
    if (!selected) return;
    const res = await api.advanceTournamentMatch(selected.id, matchId, winner);
    if (res.ok) {
      if (res.champion) {
        onNotify('success', `🏆 Champion crowned: ${res.champion}! Club broadcast sent!`);
      } else {
        onNotify('info', `${winner} advanced to the next round!`);
      }
      loadAll();
    } else {
      onNotify('error', res.detail || 'Could not advance match');
    }
  };

  const handleDelete = async (t: TournamentItem) => {
    if (!confirm(`Delete tournament "${t.name}"?`)) return;
    if (await api.deleteTournament(t.id)) {
      onNotify('info', `Deleted "${t.name}"`);
      loadAll();
    }
  };

  const handleClone = async (t: TournamentItem) => {
    const res = await api.cloneTournament(t.id);
    if (res.ok && res.tournament) {
      onNotify('success', `Cloned "${res.tournament.name}"!`);
      await loadAll();
      setSelectedId(res.tournament.id);
    } else {
      onNotify('error', res.detail || 'Could not clone tournament');
    }
  };

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Trophy size={22} color="#fbbf24" />
            <div>
              <h2 style={styles.title} className="font-orbitron">
                ESPORTS TOURNAMENTS & LIVE BRACKETS
              </h2>
              <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                Host LAN cups, collect entry fees from wallets, and advance brackets live to Kiosks
              </span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            <button onClick={() => setShowCreate((v) => !v)} className="cyber-button" style={{ padding: '7px 14px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <Plus size={13} /> {showCreate ? 'VIEW BRACKETS' : 'NEW TOURNAMENT'}
            </button>
            <button onClick={onClose} style={styles.closeBtn}>
              <X size={20} />
            </button>
          </div>
        </div>

        {showCreate ? (
          <form onSubmit={handleCreate} style={styles.createBody}>
            <div style={styles.sectionLabel}>CREATE NEW CLUB TOURNAMENT</div>
            <div style={styles.createGrid}>
              <div>
                <label style={styles.lbl}>TOURNAMENT TITLE *</label>
                <input className="cyber-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Friday Night CS2 5v5" required style={styles.fullIn} />
              </div>
              <div>
                <label style={styles.lbl}>GAME TITLE</label>
                <select className="cyber-input" value={game} onChange={(e) => setGame(e.target.value)} style={styles.fullIn}>
                  <option>Counter-Strike 2</option>
                  <option>Dota 2</option>
                  <option>Valorant</option>
                  <option>Apex Legends</option>
                  <option>PUBG: Battlegrounds</option>
                </select>
              </div>
              <div>
                <label style={styles.lbl}>FORMAT</label>
                <select className="cyber-input" value={format} onChange={(e) => setFormat(e.target.value)} style={styles.fullIn}>
                  <option value="5v5">5v5 Team Cup</option>
                  <option value="2v2">2v2 Wingman</option>
                  <option value="1v1">1v1 Aim Duel</option>
                </select>
              </div>
              <div>
                <label style={styles.lbl}>MAX TEAMS</label>
                <select className="cyber-input" value={maxTeams} onChange={(e) => setMaxTeams(e.target.value)} style={styles.fullIn}>
                  <option value="4">4 Teams</option>
                  <option value="8">8 Teams</option>
                  <option value="16">16 Teams</option>
                </select>
              </div>
              <div>
                <label style={styles.lbl}>ENTRY FEE PER TEAM (₸)</label>
                <input type="number" min={0} step={500} className="cyber-input" value={entryFee} onChange={(e) => setEntryFee(e.target.value)} style={styles.fullIn} />
              </div>
              <div>
                <label style={styles.lbl}>PRIZE POOL (₸)</label>
                <input type="number" min={0} step={5000} className="cyber-input" value={prizePool} onChange={(e) => setPrizePool(e.target.value)} style={styles.fullIn} />
              </div>
            </div>
            <button type="submit" className="cyber-button" style={{ padding: '12px', fontSize: '13px' }}>
              🏆 LAUNCH TOURNAMENT REGISTRATION
            </button>
          </form>
        ) : (
          <div style={styles.split}>
            {/* Left Sidebar List */}
            <div style={styles.sidebar}>
              {tournaments.length === 0 ? (
                <div style={{ padding: '30px', textAlign: 'center', color: '#64748b', fontSize: '12px' }}>No tournaments yet.</div>
              ) : (
                tournaments.map((t) => (
                  <div
                    key={t.id}
                    onClick={() => setSelectedId(t.id)}
                    style={{
                      ...styles.tCard,
                      borderColor: selectedId === t.id ? '#fbbf24' : 'rgba(255,255,255,0.08)',
                      backgroundColor: selectedId === t.id ? 'rgba(251,191,36,0.12)' : 'rgba(7,9,19,0.55)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontWeight: 800, color: '#fff', fontSize: '13px' }}>{t.name}</span>
                      <span
                        style={{
                          fontSize: '9px',
                          fontWeight: 800,
                          padding: '2px 6px',
                          borderRadius: '4px',
                          backgroundColor: t.status === 'LIVE' ? 'rgba(0,255,136,0.2)' : t.status === 'COMPLETED' ? 'rgba(251,191,36,0.2)' : 'rgba(0,240,255,0.15)',
                          color: t.status === 'LIVE' ? '#00ff88' : t.status === 'COMPLETED' ? '#fbbf24' : '#00f0ff',
                        }}
                      >
                        {t.status}
                      </span>
                    </div>
                    <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px' }}>
                      {t.game} ({t.format}) • {t.entries.length}/{t.max_teams} teams
                    </div>
                    <div className="font-orbitron" style={{ fontSize: '12px', color: '#fbbf24', fontWeight: 800, marginTop: '4px' }}>
                      Prize: {t.prize_pool_kzt.toLocaleString()} ₸
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Right Detail & Bracket */}
            <div style={styles.detail}>
              {!selected ? (
                <div style={{ textAlign: 'center', color: '#64748b', padding: '50px' }}>Select or create a tournament</div>
              ) : (
                <>
                  <div style={styles.heroCard}>
                    <div>
                      <div style={{ fontSize: '11px', color: '#fbbf24', fontWeight: 800, letterSpacing: '1px' }}>
                        {selected.game.toUpperCase()} • {selected.format} • {selected.status}
                      </div>
                      <h3 className="font-orbitron" style={{ margin: '4px 0', fontSize: '20px', color: '#fff' }}>
                        {selected.name}
                      </h3>
                      <div style={{ fontSize: '12px', color: '#cbd5e1' }}>
                        Prize Pool: <strong style={{ color: '#fbbf24' }}>{selected.prize_pool_kzt.toLocaleString()} ₸</strong> • Entry Fee:{' '}
                        <strong>{selected.entry_fee_kzt > 0 ? `${selected.entry_fee_kzt.toLocaleString()} ₸` : 'FREE'}</strong>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      {selected.status === 'REGISTRATION' && (
                        <button
                          onClick={handleStart}
                          disabled={selected.entries.length < 2}
                          className="cyber-button"
                          style={{ padding: '9px 14px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                        >
                          <Play size={13} /> START BRACKET
                        </button>
                      )}
                      <button
                        onClick={() => handleClone(selected)}
                        className="cyber-button secondary"
                        style={{ padding: '8px 11px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                        title="Clone Rematch Tournament"
                      >
                        <Copy size={13} /> CLONE
                      </button>
                      <button onClick={() => handleDelete(selected)} className="cyber-button danger" style={{ padding: '8px' }} title="Delete tournament">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  {selected.champion && (
                    <div style={styles.championBanner}>
                      <Crown size={22} color="#fbbf24" />
                      <span className="font-orbitron" style={{ fontSize: '16px', fontWeight: 900, color: '#fbbf24' }}>
                        TOURNAMENT CHAMPION: {selected.champion.toUpperCase()}
                      </span>
                    </div>
                  )}

                  {selected.status === 'REGISTRATION' ? (
                    <>
                      <form onSubmit={handleRegister} style={{ display: 'flex', gap: '8px' }}>
                        <input className="cyber-input" value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="Team name (e.g. Astana Dragons)" required style={{ flex: 2, padding: '8px 10px' }} />
                        <input className="cyber-input" value={captain} onChange={(e) => setCaptain(e.target.value)} placeholder="Captain username" required style={{ flex: 1, padding: '8px 10px' }} />
                        <button type="submit" className="cyber-button secondary" style={{ padding: '8px 14px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                          <UserPlus size={13} /> ADD TEAM
                        </button>
                      </form>

                      <div style={styles.sectionLabel}>REGISTERED TEAMS ({selected.entries.length}/{selected.max_teams})</div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        {selected.entries.map((e) => (
                          <div key={e.id} style={styles.entryChip}>
                            <span className="font-orbitron" style={{ color: '#00f0ff', fontWeight: 900 }}>#{e.seed}</span>
                            <span style={{ fontWeight: 700, color: '#fff', flex: 1 }}>{e.team_name}</span>
                            <span style={{ fontSize: '11px', color: '#94a3b8' }}>@{e.captain_username}</span>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      <div style={styles.sectionLabel}>LIVE SINGLE-ELIMINATION BRACKET (CLICK TEAM TO ADVANCE WINNER)</div>
                      <div style={styles.bracketColumns}>
                        {selected.bracket.map((rnd) => (
                          <div key={rnd.round_index} style={styles.roundCol}>
                            <div style={styles.roundTitle}>{rnd.round_name.toUpperCase()}</div>
                            {rnd.matches.map((m) => (
                              <div key={m.id} style={styles.matchBox}>
                                {[m.team_a, m.team_b].map((team, idx) => {
                                  const isWinner = Boolean(team && m.winner === team);
                                  const canPick = selected.status === 'LIVE' && m.status === 'READY' && Boolean(team);
                                  return (
                                    <button
                                      key={idx}
                                      type="button"
                                      disabled={!canPick}
                                      onClick={() => team && handleAdvance(m.id, team)}
                                      style={{
                                        ...styles.teamSlot,
                                        borderColor: isWinner ? '#00ff88' : canPick ? 'rgba(0,240,255,0.4)' : 'rgba(255,255,255,0.08)',
                                        backgroundColor: isWinner ? 'rgba(0,255,136,0.16)' : 'rgba(7,9,19,0.8)',
                                        color: isWinner ? '#00ff88' : team ? '#fff' : '#475569',
                                        cursor: canPick ? 'pointer' : 'default',
                                      }}
                                    >
                                      <span>{team || 'TBD / BYE'}</span>
                                      {isWinner && <span>✓ WIN</span>}
                                    </button>
                                  );
                                })}
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  overlay: { position: 'fixed', inset: 0, backgroundColor: 'rgba(5, 7, 16, 0.85)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '20px' },
  modal: { width: '980px', maxWidth: '96vw', height: '84vh', backgroundColor: '#0d1226', border: '1px solid #fbbf24', borderRadius: '16px', boxShadow: '0 0 40px rgba(251,191,36,0.2)', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 22px', borderBottom: '1px solid var(--border-subtle)', backgroundColor: '#090d1e' },
  title: { margin: 0, fontSize: '16px', color: '#fbbf24', fontWeight: 900, letterSpacing: '1px' },
  closeBtn: { background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' },
  createBody: { padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto' },
  createGrid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' },
  lbl: { display: 'block', fontSize: '11px', fontWeight: 700, color: '#94a3b8', marginBottom: '6px' },
  fullIn: { width: '100%', boxSizing: 'border-box', padding: '10px 12px' },
  sectionLabel: { fontSize: '11px', fontWeight: 800, color: '#00f0ff', letterSpacing: '1px' },
  split: { flex: 1, display: 'grid', gridTemplateColumns: '290px 1fr', overflow: 'hidden' },
  sidebar: { borderRight: '1px solid var(--border-subtle)', padding: '12px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', backgroundColor: 'rgba(7,9,19,0.4)' },
  tCard: { padding: '12px', borderRadius: '10px', border: '1px solid', cursor: 'pointer' },
  detail: { padding: '18px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' },
  heroCard: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px', borderRadius: '12px', background: 'linear-gradient(135deg, rgba(251,191,36,0.1), rgba(0,240,255,0.06))', border: '1px solid rgba(251,191,36,0.35)' },
  championBanner: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', padding: '14px', borderRadius: '12px', backgroundColor: 'rgba(251,191,36,0.16)', border: '1px solid #fbbf24' },
  entryChip: { display: 'flex', alignItems: 'center', gap: '8px', padding: '9px 12px', borderRadius: '8px', backgroundColor: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', fontSize: '13px' },
  bracketColumns: { display: 'flex', gap: '18px', overflowX: 'auto', paddingBottom: '12px' },
  roundCol: { minWidth: '210px', flex: 1, display: 'flex', flexDirection: 'column', gap: '12px' },
  roundTitle: { fontSize: '11px', fontWeight: 800, color: '#fbbf24', letterSpacing: '1px', textAlign: 'center' },
  matchBox: { padding: '8px', borderRadius: '10px', backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: '6px' },
  teamSlot: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', borderRadius: '6px', border: '1px solid', fontSize: '12px', fontWeight: 700, textAlign: 'left' },
};
