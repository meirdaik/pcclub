import React, { useState, useEffect, useCallback } from 'react';
import { Trophy, Crown, Users, RefreshCw, Swords, Medal } from 'lucide-react';
import { TournamentItem, LeaderboardEntry } from '../types';
import { useLanguage } from '../services/i18n';
import { cyberSfx } from '../services/sfx';

interface SquadPostItem {
  id: string;
  creator_username: string;
  pc_label: string;
  game: string;
  slots_needed: number;
  rank_note: string;
  members: string[];
  status: 'OPEN' | 'FULL' | 'CLOSED' | string;
}

interface PlayerHistoryRow {
  id: string;
  pc_label: string;
  start_time?: string | null;
  remaining_seconds: number;
  status: string;
  active_game?: string | null;
}

interface TournamentsTabProps {
  serverUrl: string;
  username: string;
  pcLabel?: string;
  onBalanceUpdated: (newBalance: number, notice?: string) => void;
}

export default function TournamentsTab({ serverUrl, username, pcLabel = 'PC Station', onBalanceUpdated }: TournamentsTabProps) {
  const { t } = useLanguage();
  const [viewMode, setViewMode] = useState<'cups' | 'hof' | 'lfg' | 'history'>('cups');
  const [tournaments, setTournaments] = useState<TournamentItem[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [lfgPosts, setLfgPosts] = useState<SquadPostItem[]>([]);
  const [playHistory, setPlayHistory] = useState<PlayerHistoryRow[]>([]);
  const [totalPlayedSessions, setTotalPlayedSessions] = useState(0);
  const [rankCard, setRankCard] = useState<{
    rank_title: string;
    next_rank: string | null;
    progress_pct: number;
    lifetime_spend_kzt: number;
    favorite_game: string;
    loyalty_tier: string;
    cashback_pct: number;
  } | null>(null);
  const [lfgGame, setLfgGame] = useState('Counter-Strike 2');
  const [lfgSlots, setLfgSlots] = useState(5);
  const [lfgNote, setLfgNote] = useState('Chill Premier / Faceit Queue');
  const [lfgBusy, setLfgBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [teamName, setTeamName] = useState('');
  const [joining, setJoining] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const loadTournaments = useCallback(async () => {
    setLoading(true);
    try {
      const [cupRes, hofRes, lfgRes, histRes, rankRes] = await Promise.all([
        fetch(`${serverUrl}/api/tournaments`),
        fetch(`${serverUrl}/api/leaderboard`),
        fetch(`${serverUrl}/api/lfg`),
        fetch(`${serverUrl}/api/players/${encodeURIComponent(username)}/history`),
        fetch(`${serverUrl}/api/players/${encodeURIComponent(username)}/rank-card`),
      ]);
      if (cupRes.ok) {
        const list: TournamentItem[] = await cupRes.json();
        setTournaments(list);
        setSelectedId((prev) => (prev && list.some((t) => t.id === prev) ? prev : list[0]?.id || null));
      }
      if (hofRes.ok) {
        const hofData = await hofRes.json();
        setLeaderboard(Array.isArray(hofData?.players) ? hofData.players : []);
      }
      if (lfgRes.ok) {
        const posts = await lfgRes.json();
        setLfgPosts(Array.isArray(posts) ? posts : []);
      }
      if (histRes.ok) {
        const hData = await histRes.json();
        setPlayHistory(Array.isArray(hData?.sessions) ? hData.sessions : []);
        setTotalPlayedSessions(Number(hData?.total_sessions || 0));
      }
      if (rankRes.ok) {
        setRankCard(await rankRes.json());
      }
    } catch {
      // ignore offline error
    } finally {
      setLoading(false);
    }
  }, [serverUrl, username]);

  useEffect(() => {
    loadTournaments();
  }, [loadTournaments]);

  const selected = tournaments.find((t) => t.id === selectedId) || tournaments[0] || null;

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !teamName.trim()) return;
    setJoining(true);
    setFeedback(null);
    try {
      const res = await fetch(`${serverUrl}/api/tournaments/${encodeURIComponent(selected.id)}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          team_name: teamName.trim(),
          captain_username: username,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        const msg = json.detail || `Registered team '${teamName.trim()}'!`;
        setFeedback({ ok: true, msg });
        setTeamName('');
        if (json?.data?.balance_kzt !== undefined && json?.data?.balance_kzt !== null) {
          onBalanceUpdated(Number(json.data.balance_kzt), `🏆 ${msg}`);
        }
        await loadTournaments();
      } else {
        setFeedback({ ok: false, msg: json?.detail || json?.error?.message || 'Registration failed.' });
      }
    } catch {
      setFeedback({ ok: false, msg: 'Could not connect to club server.' });
    } finally {
      setJoining(false);
    }
  };

  const handleCreateLfg = async (e: React.FormEvent) => {
    e.preventDefault();
    setLfgBusy(true);
    cyberSfx.playClick();
    try {
      const res = await fetch(`${serverUrl}/api/lfg`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          creator_username: username,
          pc_label: pcLabel,
          game: lfgGame,
          slots_needed: lfgSlots,
          rank_note: lfgNote.trim() || 'Open Queue',
        }),
      });
      if (res.ok) {
        cyberSfx.playSuccess();
        await loadTournaments();
      }
    } catch {
      // ignore
    } finally {
      setLfgBusy(false);
    }
  };

  const handleJoinLfg = async (postId: string) => {
    cyberSfx.playClick();
    try {
      const res = await fetch(`${serverUrl}/api/lfg/${encodeURIComponent(postId)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username }),
      });
      if (res.ok) {
        cyberSfx.playSuccess();
        await loadTournaments();
      }
    } catch {
      // ignore
    }
  };

  const handleCloseLfg = async (postId: string) => {
    cyberSfx.playClick();
    await fetch(`${serverUrl}/api/lfg/${encodeURIComponent(postId)}`, { method: 'DELETE' }).catch(() => {});
    await loadTournaments();
  };

  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', gap: '14px', overflow: 'hidden' }}>
      {/* Top View Mode Switcher */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => {
              cyberSfx.playClick();
              setViewMode('cups');
            }}
            className={`cyber-button ${viewMode === 'cups' ? '' : 'secondary'}`}
            style={{ padding: '8px 16px', fontSize: '12px' }}
          >
            {t('clubCups')} ({tournaments.length})
          </button>
          <button
            type="button"
            onClick={() => {
              cyberSfx.playClick();
              setViewMode('hof');
            }}
            className={`cyber-button ${viewMode === 'hof' ? '' : 'secondary'}`}
            style={{ padding: '8px 16px', fontSize: '12px' }}
          >
            {t('hallOfFame')} ({leaderboard.length})
          </button>
          <button
            type="button"
            onClick={() => {
              cyberSfx.playClick();
              setViewMode('lfg');
            }}
            className={`cyber-button ${viewMode === 'lfg' ? '' : 'secondary'}`}
            style={{ padding: '8px 16px', fontSize: '12px' }}
          >
            🎮 SQUAD LFG ({lfgPosts.length})
          </button>
          <button
            type="button"
            onClick={() => {
              cyberSfx.playClick();
              setViewMode('history');
            }}
            className={`cyber-button ${viewMode === 'history' ? '' : 'secondary'}`}
            style={{ padding: '8px 16px', fontSize: '12px' }}
          >
            📜 PLAY HISTORY ({totalPlayedSessions})
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            cyberSfx.playClick();
            loadTournaments();
          }}
          className="cyber-button secondary"
          style={{ padding: '6px 12px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
        >
          <RefreshCw size={12} /> Sync
        </button>
      </div>

      {viewMode === 'history' ? (
        <div className="glass-panel" style={{ flex: 1, padding: '22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontFamily: 'var(--font-cyber)', fontSize: '16px', fontWeight: 900, color: '#fff' }}>
              📜 MY ARENA PLAY HISTORY — @{username.toUpperCase()}
            </span>
            <span style={{ fontSize: '12px', color: '#00ff88', fontWeight: 700 }}>
              Total Sessions: {totalPlayedSessions}
            </span>
          </div>
          {rankCard && (
            <div
              style={{
                padding: '14px 16px',
                borderRadius: '10px',
                background: 'linear-gradient(90deg, rgba(0,240,255,0.12), rgba(168,85,247,0.14))',
                border: '1px solid rgba(0,240,255,0.35)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <span style={{ fontFamily: 'var(--font-cyber)', fontSize: '13px', fontWeight: 900, color: '#00f0ff' }}>
                  ⚡ CYBER RANK: {rankCard.rank_title.toUpperCase()} ({rankCard.loyalty_tier} +{rankCard.cashback_pct}%)
                </span>
                <span style={{ fontSize: '12px', color: '#e2e8f0' }}>
                  Main Game: <strong style={{ color: '#00ff88' }}>{rankCard.favorite_game}</strong> •{' '}
                  {rankCard.next_rank ? `Next: ${rankCard.next_rank} (${rankCard.progress_pct}%)` : 'MAX RANK (100%)'}
                </span>
              </div>
              <div style={{ height: '6px', backgroundColor: '#050712', borderRadius: '4px', overflow: 'hidden' }}>
                <div style={{ width: `${rankCard.progress_pct}%`, height: '100%', background: 'linear-gradient(90deg, #00f0ff, #00ff88)' }} />
              </div>
            </div>
          )}
          {playHistory.length === 0 ? (
            <div style={styles.emptyMsg}>No previous PC sessions recorded yet for @{username}.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {playHistory.map((sess) => (
                <div
                  key={sess.id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '110px 1fr 140px 180px',
                    alignItems: 'center',
                    padding: '10px 14px',
                    borderRadius: '9px',
                    backgroundColor: 'rgba(7, 9, 19, 0.58)',
                    border: '1px solid rgba(255,255,255,0.08)',
                  }}
                >
                  <strong style={{ color: '#00f0ff', fontSize: '13px' }}>{sess.pc_label}</strong>
                  <span style={{ color: '#fff', fontWeight: 700, fontSize: '13px' }}>
                    {sess.active_game || 'SENET Launcher'}
                  </span>
                  <span style={{ color: sess.status === 'ACTIVE' ? '#00ff88' : '#94a3b8', fontSize: '11px', fontWeight: 800 }}>
                    {sess.status} ({Math.round(sess.remaining_seconds / 60)}m)
                  </span>
                  <span style={{ textAlign: 'right', fontSize: '11px', color: '#64748b' }}>
                    {sess.start_time ? new Date(sess.start_time).toLocaleString() : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : viewMode === 'lfg' ? (
        <div className="glass-panel" style={{ flex: 1, padding: '20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h2 style={{ margin: 0, fontFamily: 'var(--font-cyber)', fontSize: '16px', color: '#fff' }}>
                🎮 ARENA LAN SQUAD FINDER (LFG)
              </h2>
              <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                Find teammates inside the club for CS2, Dota 2, Valorant or Apex queues
              </span>
            </div>
          </div>

          <form onSubmit={handleCreateLfg} style={{ display: 'grid', gridTemplateColumns: '170px 95px 1fr 160px', gap: '8px', alignItems: 'center' }}>
            <select
              value={lfgGame}
              onChange={(e) => setLfgGame(e.target.value)}
              className="cyber-input"
              style={{ padding: '8px', fontSize: '12px' }}
            >
              <option value="Counter-Strike 2">Counter-Strike 2</option>
              <option value="Dota 2">Dota 2</option>
              <option value="Valorant">Valorant</option>
              <option value="Apex Legends">Apex Legends</option>
              <option value="PUBG">PUBG</option>
            </select>
            <select
              value={lfgSlots}
              onChange={(e) => setLfgSlots(Number(e.target.value))}
              className="cyber-input"
              style={{ padding: '8px', fontSize: '12px' }}
            >
              {[2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>{n} Players</option>
              ))}
            </select>
            <input
              type="text"
              className="cyber-input"
              placeholder="Rank / mode note (e.g. Need 2 rifles • 15k Premier)"
              value={lfgNote}
              onChange={(e) => setLfgNote(e.target.value)}
              style={{ padding: '8px 12px', fontSize: '12px' }}
            />
            <button type="submit" disabled={lfgBusy} className="cyber-button" style={{ padding: '8px 12px', fontSize: '11px' }}>
              + POST SQUAD
            </button>
          </form>

          {lfgPosts.length === 0 ? (
            <div style={styles.emptyMsg}>No open LAN squads right now — create one above to recruit teammates!</div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '12px' }}>
              {lfgPosts.map((post) => {
                const alreadyIn = post.members.some((m) => m.toLowerCase() === username.toLowerCase());
                const isCreator = post.creator_username.toLowerCase() === username.toLowerCase();
                return (
                  <div key={post.id} style={{ padding: '14px', borderRadius: '10px', backgroundColor: 'rgba(7,9,19,0.65)', border: `1px solid ${post.status === 'FULL' ? '#00ff88' : 'rgba(0,240,255,0.22)'}`, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ color: '#fff', fontSize: '14px' }}>{post.game}</strong>
                      <span style={{ fontSize: '10px', fontWeight: 900, padding: '2px 7px', borderRadius: '4px', backgroundColor: post.status === 'FULL' ? 'rgba(0,255,136,0.18)' : 'rgba(0,240,255,0.18)', color: post.status === 'FULL' ? '#00ff88' : '#00f0ff' }}>
                        {post.members.length}/{post.slots_needed} {post.status}
                      </span>
                    </div>
                    <div style={{ fontSize: '12px', color: '#cbd5e1' }}>
                      Captain: <b>@{post.creator_username}</b> ({post.pc_label})
                    </div>
                    <div style={{ fontSize: '11px', color: '#94a3b8' }}>{post.rank_note}</div>
                    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                      {post.members.map((m) => (
                        <span key={m} style={{ fontSize: '10px', padding: '2px 6px', borderRadius: '4px', backgroundColor: 'rgba(168,85,247,0.2)', color: '#e9d5ff' }}>
                          @{m}
                        </span>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: '6px', marginTop: 'auto', paddingTop: '4px' }}>
                      {!alreadyIn && post.status === 'OPEN' && (
                        <button type="button" onClick={() => handleJoinLfg(post.id)} className="cyber-button" style={{ flex: 1, padding: '6px 10px', fontSize: '11px' }}>
                          JOIN SQUAD
                        </button>
                      )}
                      {alreadyIn && (
                        <span style={{ flex: 1, fontSize: '11px', color: '#00ff88', fontWeight: 700, alignSelf: 'center' }}>
                          ✓ In Squad
                        </span>
                      )}
                      {isCreator && (
                        <button type="button" onClick={() => handleCloseLfg(post.id)} className="cyber-button secondary" style={{ padding: '6px 10px', fontSize: '11px' }}>
                          CLOSE
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : viewMode === 'hof' ? (
        <div className="glass-panel" style={{ flex: 1, padding: '22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Medal size={22} color="#fbbf24" />
              <span style={{ fontFamily: 'var(--font-cyber)', fontSize: '17px', fontWeight: 900, color: '#fff', letterSpacing: '1.5px' }}>
                {t('hallOfFame')}
              </span>
            </div>
            <span style={{ fontSize: '12px', color: '#94a3b8' }}>Top Arena Legends by Lifetime Spend</span>
          </div>

          {leaderboard.length === 0 ? (
            <div style={styles.emptyMsg}>No arena player stats recorded yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {leaderboard.map((entry) => {
                const isSelf = entry.username.toLowerCase() === username.toLowerCase();
                const medal = entry.rank === 1 ? '🥇' : entry.rank === 2 ? '🥈' : entry.rank === 3 ? '🥉' : `#${entry.rank}`;
                return (
                  <div
                    key={entry.username}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '64px 1.4fr 140px 110px 150px',
                      alignItems: 'center',
                      padding: '12px 16px',
                      borderRadius: '10px',
                      border: `1px solid ${isSelf ? '#00f0ff' : 'rgba(255,255,255,0.08)'}`,
                      backgroundColor: isSelf ? 'rgba(0, 240, 255, 0.12)' : 'rgba(7, 9, 19, 0.58)',
                    }}
                  >
                    <span style={{ fontFamily: 'var(--font-cyber)', fontWeight: 900, fontSize: entry.rank <= 3 ? '20px' : '14px', color: '#fbbf24' }}>
                      {medal}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontWeight: 800, color: '#fff', fontSize: '14px' }}>@{entry.username}</span>
                      {isSelf && (
                        <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '4px', backgroundColor: 'rgba(0,240,255,0.2)', color: '#00f0ff', fontWeight: 800 }}>
                          YOU
                        </span>
                      )}
                    </div>
                    <span
                      style={{
                        justifySelf: 'start',
                        fontSize: '11px',
                        fontWeight: 900,
                        padding: '3px 9px',
                        borderRadius: '99px',
                        backgroundColor: `${entry.badge_color || '#cd7f32'}24`,
                        color: entry.badge_color || '#fdba74',
                        border: `1px solid ${entry.badge_color || '#cd7f32'}66`,
                      }}
                    >
                      {entry.tier} {entry.cashback_pct > 0 ? `+${entry.cashback_pct}%` : ''}
                    </span>
                    <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                      {entry.total_sessions} sessions
                    </span>
                    <span style={{ textAlign: 'right', fontFamily: 'var(--font-cyber)', fontWeight: 900, fontSize: '14px', color: '#00ff88' }}>
                      {Number(entry.lifetime_spend_kzt).toLocaleString()} ₸
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div style={{ ...styles.container, flex: 1, minHeight: 0 }}>
          {/* Left Cup Selector List */}
          <div className="glass-panel" style={styles.leftCol}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Trophy size={18} color="#fbbf24" />
                <span style={styles.colTitle}>{t('clubCups')} ({tournaments.length})</span>
              </div>
            </div>

        <div style={styles.cupList}>
          {loading && tournaments.length === 0 ? (
            <div style={styles.emptyMsg}>Loading arena tournaments...</div>
          ) : tournaments.length === 0 ? (
            <div style={styles.emptyMsg}>No tournaments scheduled right now.</div>
          ) : (
            tournaments.map((t) => {
              const isSel = selected?.id === t.id;
              const statusColor =
                t.status === 'LIVE' ? '#00ff88' : t.status === 'COMPLETED' ? '#fbbf24' : '#00f0ff';
              return (
                <div
                  key={t.id}
                  onClick={() => {
                    setSelectedId(t.id);
                    setFeedback(null);
                  }}
                  style={{
                    ...styles.cupCard,
                    borderColor: isSel ? '#00f0ff' : 'rgba(255,255,255,0.08)',
                    backgroundColor: isSel ? 'rgba(0, 240, 255, 0.12)' : 'rgba(7, 9, 19, 0.55)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontWeight: 800, color: '#fff', fontSize: '14px' }}>{t.name}</span>
                    <span
                      style={{
                        fontSize: '9px',
                        fontWeight: 900,
                        padding: '2px 7px',
                        borderRadius: '4px',
                        backgroundColor: `${statusColor}22`,
                        color: statusColor,
                      }}
                    >
                      {t.status}
                    </span>
                  </div>
                  <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px' }}>
                    {t.game} • {t.format} • {t.entries.length}/{t.max_teams} teams
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', fontSize: '12px' }}>
                    <span style={{ fontFamily: 'var(--font-cyber)', color: '#fbbf24', fontWeight: 800 }}>
                      🏆 {t.prize_pool_kzt.toLocaleString()} ₸
                    </span>
                    <span style={{ color: t.entry_fee_kzt > 0 ? '#cbd5e1' : '#00ff88', fontSize: '11px', fontWeight: 700 }}>
                      {t.entry_fee_kzt > 0 ? `Entry: ${t.entry_fee_kzt.toLocaleString()} ₸` : 'FREE ENTRY'}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Right Tournament Details & Live Bracket */}
      <div className="glass-panel" style={styles.rightCol}>
        {!selected ? (
          <div style={styles.emptyMsg}>Select an arena tournament to view teams and bracket.</div>
        ) : (
          <>
            <div style={styles.heroHeader}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <h2 style={styles.heroTitle}>{selected.name}</h2>
                  <span style={styles.formatPill}>
                    {selected.game} • {selected.format}
                  </span>
                </div>
                <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '4px' }}>
                  Single-Elimination LAN Bracket • {selected.entries.length} of {selected.max_teams} slots filled
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '10px', color: '#94a3b8', letterSpacing: '1px' }}>PRIZE POOL</div>
                <div style={{ fontFamily: 'var(--font-cyber)', fontSize: '24px', fontWeight: 900, color: '#fbbf24' }}>
                  {selected.prize_pool_kzt.toLocaleString()} ₸
                </div>
              </div>
            </div>

            {selected.champion && (
              <div style={styles.championBanner}>
                <Crown size={22} color="#fbbf24" />
                <div>
                  <div style={{ fontSize: '10px', color: '#fde68a', fontWeight: 800, letterSpacing: '1.5px' }}>
                    TOURNAMENT CHAMPION
                  </div>
                  <div style={{ fontFamily: 'var(--font-cyber)', fontSize: '18px', fontWeight: 900, color: '#fff' }}>
                    🏆 {selected.champion}
                  </div>
                </div>
              </div>
            )}

            {feedback && (
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: '8px',
                  border: `1px solid ${feedback.ok ? '#00ff88' : '#ff0055'}`,
                  backgroundColor: feedback.ok ? 'rgba(0,255,136,0.14)' : 'rgba(255,0,85,0.14)',
                  color: feedback.ok ? '#6ee7b7' : '#fda4af',
                  fontSize: '13px',
                  fontWeight: 600,
                }}
              >
                {feedback.msg}
              </div>
            )}

            {/* Join Form during Registration */}
            {selected.status === 'REGISTRATION' && (
              <form onSubmit={handleJoin} style={styles.joinBox}>
                <div style={{ fontSize: '11px', fontFamily: 'var(--font-cyber)', color: '#00f0ff', fontWeight: 800, marginBottom: '8px' }}>
                  <Swords size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                  REGISTER YOUR TEAM (CAPTAIN: @{username.toUpperCase()})
                </div>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <input
                    type="text"
                    className="cyber-input"
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    placeholder="Enter squad / team name (e.g. Almaty Falcons)..."
                    style={{ flex: 1, padding: '10px 14px', fontSize: '13px' }}
                    required
                  />
                  <button
                    type="submit"
                    disabled={joining || !teamName.trim()}
                    className="cyber-button"
                    style={{ padding: '10px 20px', fontSize: '12px' }}
                  >
                    {joining
                      ? 'JOINING...'
                      : selected.entry_fee_kzt > 0
                      ? `🏆 JOIN (${selected.entry_fee_kzt.toLocaleString()} ₸)`
                      : '🏆 JOIN TOURNAMENT'}
                  </button>
                </div>
              </form>
            )}

            {/* Registered Teams Roster */}
            <div>
              <div style={styles.subLabel}>
                <Users size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                REGISTERED TEAMS ({selected.entries.length}/{selected.max_teams})
              </div>
              {selected.entries.length === 0 ? (
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '8px' }}>
                  Be the first squad to register for this cup!
                </div>
              ) : (
                <div style={styles.teamChips}>
                  {selected.entries.map((entry) => (
                    <div key={entry.id} style={styles.teamChip}>
                      <span style={{ color: '#00f0ff', fontWeight: 900 }}>#{entry.seed}</span>
                      <span style={{ color: '#fff', fontWeight: 700 }}>{entry.team_name}</span>
                      <span style={{ color: '#94a3b8', fontSize: '11px' }}>@{entry.captain_username}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Live Single-Elimination Bracket */}
            {selected.bracket && selected.bracket.length > 0 && (
              <div style={{ marginTop: '6px' }}>
                <div style={styles.subLabel}>⚔️ LIVE ELIMINATION BRACKET</div>
                <div style={styles.bracketColumns}>
                  {selected.bracket.map((round) => (
                    <div key={round.round_index} style={styles.bracketRound}>
                      <div style={styles.roundHeader}>{round.round_name}</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {round.matches.map((m) => (
                          <div key={m.id} style={styles.matchBox}>
                            <div
                              style={{
                                ...styles.matchTeam,
                                color: m.winner && m.winner === m.team_a ? '#00ff88' : '#e2e8f0',
                                fontWeight: m.winner && m.winner === m.team_a ? 800 : 500,
                              }}
                            >
                              <span>{m.team_a || 'TBD'}</span>
                              {m.winner && m.winner === m.team_a && <span>✓</span>}
                            </div>
                            <div style={{ height: '1px', backgroundColor: 'rgba(255,255,255,0.08)' }} />
                            <div
                              style={{
                                ...styles.matchTeam,
                                color: m.winner && m.winner === m.team_b ? '#00ff88' : '#e2e8f0',
                                fontWeight: m.winner && m.winner === m.team_b ? 800 : 500,
                              }}
                            >
                              <span>{m.team_b || (m.status === 'BYE' ? 'BYE' : 'TBD')}</span>
                              {m.winner && m.winner === m.team_b && <span>✓</span>}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
        </div>
      )}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    width: '100%',
    height: '100%',
    display: 'grid',
    gridTemplateColumns: '340px 1fr',
    gap: '20px',
    overflow: 'hidden',
  },
  leftCol: {
    padding: '18px',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  colTitle: {
    fontFamily: 'var(--font-cyber)',
    fontSize: '13px',
    fontWeight: 900,
    color: '#fbbf24',
    letterSpacing: '1px',
  },
  cupList: {
    flex: 1,
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  cupCard: {
    padding: '12px 14px',
    borderRadius: '10px',
    border: '1px solid',
    cursor: 'pointer',
    transition: 'all 0.15s',
  },
  rightCol: {
    padding: '22px',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    overflowY: 'auto',
  },
  heroHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: '14px',
    borderBottom: '1px solid rgba(255,255,255,0.08)',
    gap: '12px',
  },
  heroTitle: {
    margin: 0,
    fontFamily: 'var(--font-cyber)',
    fontSize: '20px',
    fontWeight: 900,
    color: '#fff',
  },
  formatPill: {
    fontSize: '11px',
    fontWeight: 800,
    padding: '3px 9px',
    borderRadius: '6px',
    backgroundColor: 'rgba(168, 85, 247, 0.22)',
    color: '#e0aaff',
  },
  championBanner: {
    padding: '14px 18px',
    borderRadius: '12px',
    background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.22), rgba(234, 179, 8, 0.08))',
    border: '1px solid rgba(251, 191, 36, 0.6)',
    display: 'flex',
    alignItems: 'center',
    gap: '14px',
  },
  joinBox: {
    padding: '14px 16px',
    borderRadius: '12px',
    backgroundColor: 'rgba(0, 240, 255, 0.06)',
    border: '1px solid rgba(0, 240, 255, 0.3)',
  },
  subLabel: {
    fontFamily: 'var(--font-cyber)',
    fontSize: '11px',
    fontWeight: 800,
    color: '#94a3b8',
    letterSpacing: '1px',
  },
  teamChips: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
    marginTop: '10px',
  },
  teamChip: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '7px',
    padding: '6px 12px',
    borderRadius: '8px',
    backgroundColor: 'rgba(7, 9, 19, 0.7)',
    border: '1px solid rgba(255,255,255,0.1)',
    fontSize: '12px',
  },
  bracketColumns: {
    display: 'flex',
    gap: '16px',
    overflowX: 'auto',
    marginTop: '10px',
    paddingBottom: '6px',
  },
  bracketRound: {
    minWidth: '210px',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  roundHeader: {
    fontFamily: 'var(--font-cyber)',
    fontSize: '11px',
    fontWeight: 800,
    color: '#00f0ff',
    textAlign: 'center',
    padding: '6px',
    borderRadius: '6px',
    backgroundColor: 'rgba(0, 240, 255, 0.1)',
    border: '1px solid rgba(0, 240, 255, 0.25)',
  },
  matchBox: {
    borderRadius: '8px',
    backgroundColor: 'rgba(7, 9, 19, 0.8)',
    border: '1px solid rgba(255,255,255,0.12)',
    overflow: 'hidden',
  },
  matchTeam: {
    display: 'flex',
    justifyContent: 'space-between',
    padding: '8px 12px',
    fontSize: '12px',
  },
  emptyMsg: {
    textAlign: 'center',
    color: '#64748b',
    fontSize: '13px',
    padding: '36px 16px',
  },
};
