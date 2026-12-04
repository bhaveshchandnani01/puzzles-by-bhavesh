import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import type { Event, Team } from '../types';
import Round3HostPanel from '../components/Round3HostPanel';

type ManagedCard = { id: string; card_number: number; title: string; effect: string; rules: string | null; min_bid: number; status: string; slot_position: number }
type EditDraft = { title: string; effect: string; rules: string; min_bid: string }

const SLOT_LETTERS = ['A', 'B', 'C', 'D', 'E']

const HARDCODED_CARDS = [
  { card_number: 1, title: 'Hint', effect: 'Reveals one fact about the puzzle of your choice.' },
  { card_number: 2, title: 'Memory Curse (poison)', effect: 'For the first 45 seconds, the affected player may not use their slip or pen. At the next bell, normal station rules apply.' },
  { card_number: 3, title: 'Head Start', effect: 'Your team enters the rotation 45 seconds early.' },
  { card_number: 4, title: 'Freeze Card', effect: 'Freeze a rival team for the first 45 seconds of Round 4. A frozen player may not flip, read, write on, or solve the station sheet during the Freeze period.' },
  { card_number: 5, title: 'Shield Card', effect: 'Cancels a Freeze against you.' },
]

function CardManager({ eventId }: { eventId: string }) {
  const [cards, setCards] = useState<ManagedCard[]>([])
  // pendingSlots: card_number -> chosen slot (1-5) for cards not yet created
  const [pendingSlots, setPendingSlots] = useState<Record<number, number>>(() =>
    Object.fromEntries(HARDCODED_CARDS.map((c, i) => [c.card_number, i + 1]))
  )
  const [editId, setEditId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState<EditDraft>({ title: '', effect: '', rules: '', min_bid: '1' })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const biddingLocked = cards.some(c => ['bidding_open', 'bidding_closed', 'resolved'].includes(c.status))

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('auction_cards')
      .select('id, card_number, title, effect, rules, min_bid, status, slot_position')
      .eq('event_id', eventId)
      .order('slot_position')
    if (error) { setErr(error.message); return }
    setCards((data ?? []) as ManagedCard[])
  }, [eventId])

  useEffect(() => { void load() }, [load])

  async function saveAllHardcoded() {
    const missing = HARDCODED_CARDS.filter(
      hc => !cards.some(c => c.card_number === hc.card_number),
    )
    if (missing.length === 0) { setMsg('All five cards already exist.'); return }

    // Check no two pending cards picked the same slot.
    const chosenSlots = missing.map(hc => pendingSlots[hc.card_number])
    if (new Set(chosenSlots).size !== chosenSlots.length) {
      setErr('Two cards share the same slot. Each card must go in a different slot.')
      return
    }

    setBusy(true); setErr(''); setMsg('')
    try {
      for (const hc of missing) {
        const { data: cardId, error: createErr } = await supabase.rpc('create_round3_card', {
          p_event_id: eventId,
          p_card_number: hc.card_number,
          p_title: hc.title,
          p_effect: hc.effect,
          p_rules: null,
          p_min_bid: 1,
        })
        if (createErr) throw createErr
        // Assign the chosen slot if it differs from the default.
        const wantedSlot = pendingSlots[hc.card_number]
        if (wantedSlot && wantedSlot !== hc.card_number) {
          const { error: slotErr } = await supabase.rpc('assign_round3_slot', {
            p_event_id: eventId,
            p_card_id: cardId as string,
            p_slot_position: wantedSlot,
          })
          if (slotErr) throw slotErr
        }
      }
      setMsg(`${missing.length} card(s) saved.`)
      await load()
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed to save cards.') }
    finally { setBusy(false) }
  }

  async function saveEdit() {
    if (!editId) return
    if (!editDraft.title.trim() || !editDraft.effect.trim()) { setErr('Title and effect are required.'); return }
    const minBid = Number(editDraft.min_bid)
    if (!Number.isInteger(minBid) || minBid < 1) { setErr('Minimum bid must be a positive whole number.'); return }
    setBusy(true); setErr(''); setMsg('')
    try {
      const { error } = await supabase.rpc('update_round3_card', {
        p_card_id: editId,
        p_title: editDraft.title.trim(),
        p_effect: editDraft.effect.trim(),
        p_rules: editDraft.rules.trim() || null,
        p_min_bid: minBid,
      })
      if (error) throw error
      setMsg('Card updated.')
      setEditId(null)
      await load()
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed to update card.') }
    finally { setBusy(false) }
  }

  async function deleteCard(id: string) {
    if (!window.confirm('Delete this card?')) return
    setBusy(true); setErr(''); setMsg('')
    try {
      const { error } = await supabase.rpc('delete_round3_card', { p_card_id: id })
      if (error) throw error
      setMsg('Card deleted.')
      await load()
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed to delete card.') }
    finally { setBusy(false) }
  }

  async function assignSlot(cardId: string, slot: number) {
    setBusy(true); setErr(''); setMsg('')
    try {
      const { error } = await supabase.rpc('assign_round3_slot', {
        p_event_id: eventId,
        p_card_id: cardId,
        p_slot_position: slot,
      })
      if (error) throw error
      setMsg('Slots updated.')
      await load()
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed to assign slot.') }
    finally { setBusy(false) }
  }

  return (
    <section className="host-section">
      <h2>ROUND 3 CARDS</h2>
      <p>Create all five cards before Round 3 starts. Cards stay hidden from teams until the auction is resolved.</p>

      {err && <p role="alert" className="host-alert host-alert-error">{err}</p>}
      {msg && <p role="status" className="host-alert host-alert-success">{msg}</p>}

      {/* Existing cards */}
      {cards.length > 0 && (
        <div className="host-bets-list" style={{ marginBottom: 20 }}>
          {cards.map(card => (
            <article className="host-bet-card" key={card.id}>
              <div className="host-bet-details" style={{ flex: 1 }}>
                {editId === card.id ? (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <input value={editDraft.title} placeholder="Title" onChange={e => setEditDraft(d => ({ ...d, title: e.target.value }))} />
                    <textarea value={editDraft.effect} placeholder="Effect" onChange={e => setEditDraft(d => ({ ...d, effect: e.target.value }))} />
                    <textarea value={editDraft.rules} placeholder="Rules (optional)" onChange={e => setEditDraft(d => ({ ...d, rules: e.target.value }))} />
                    <input type="number" min="1" value={editDraft.min_bid} placeholder="Min bid" onChange={e => setEditDraft(d => ({ ...d, min_bid: e.target.value }))} />
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" disabled={busy} onClick={() => void saveEdit()}>SAVE</button>
                      <button type="button" onClick={() => setEditId(null)}>CANCEL</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <h3>Slot {SLOT_LETTERS[card.slot_position - 1] ?? '?'} · Card {card.card_number}: {card.title}</h3>
                    <p>{card.effect}</p>
                    {card.rules && <p>Rules: {card.rules}</p>}
                    <p>Min bid: {card.min_bid} · Status: {card.status}</p>
                    {!biddingLocked && (
                      <label style={{ marginTop: 6, display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                        Slot
                        <select
                          value={card.slot_position}
                          disabled={busy}
                          onChange={(e) => void assignSlot(card.id, Number(e.target.value))}
                        >
                          {SLOT_LETTERS.map((letter, idx) => (
                            <option key={letter} value={idx + 1}>{letter}</option>
                          ))}
                        </select>
                      </label>
                    )}
                  </>
                )}
              </div>
              {!biddingLocked && editId !== card.id && (
                <div className="host-bet-actions">
                  <button type="button" disabled={busy} onClick={() => {
                    setEditId(card.id)
                    setEditDraft({ title: card.title, effect: card.effect, rules: card.rules ?? '', min_bid: String(card.min_bid) })
                    setErr('')
                  }}>EDIT</button>
                  <button type="button" disabled={busy} onClick={() => void deleteCard(card.id)}>DELETE</button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {/* Hardcoded cards — show all five with slot pickers; created ones show their saved slot */}
      {!biddingLocked && (
        <div style={{ display: 'grid', gap: 12 }}>
          <p className="host-eyebrow">{cards.length}/5 CARDS CREATED</p>
          {HARDCODED_CARDS.map(hc => {
            const saved = cards.find(c => c.card_number === hc.card_number)
            return (
              <article className="host-bet-card" key={hc.card_number} style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                <div style={{ flex: 1 }}>
                  <strong>{hc.title}</strong>
                  <p style={{ margin: '4px 0 0', fontSize: '0.875rem', color: '#a5a8b0' }}>{hc.effect}</p>
                  {saved && <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: '#86efac' }}>✓ Created · min bid {saved.min_bid}</p>}
                </div>
                <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                  Slot
                  {saved ? (
                    <select
                      value={saved.slot_position}
                      disabled={busy}
                      onChange={e => void assignSlot(saved.id, Number(e.target.value))}
                    >
                      {SLOT_LETTERS.map((letter, idx) => (
                        <option key={letter} value={idx + 1}>{letter}</option>
                      ))}
                    </select>
                  ) : (
                    <select
                      value={pendingSlots[hc.card_number] ?? hc.card_number}
                      disabled={busy}
                      onChange={e => setPendingSlots(old => ({ ...old, [hc.card_number]: Number(e.target.value) }))}
                    >
                      {SLOT_LETTERS.map((letter, idx) => (
                        <option key={letter} value={idx + 1}>{letter}</option>
                      ))}
                    </select>
                  )}
                </label>
              </article>
            )
          })}
          {cards.length < 5 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void saveAllHardcoded()}
              style={{ backgroundColor: '#d4af37', color: '#1a1d24', fontWeight: 700, padding: '12px 24px', fontSize: '16px', justifySelf: 'start' }}
            >
              {busy ? 'SAVING…' : `SAVE ${5 - cards.length} REMAINING CARD${5 - cards.length !== 1 ? 'S' : ''}`}
            </button>
          )}
        </div>
      )}

      {cards.length === 5 && !biddingLocked && (
        <p style={{ color: '#86efac', fontWeight: 700, marginTop: 8 }}>✓ All 5 cards ready for Round 3.</p>
      )}

      {biddingLocked && (
        <p className="waiting-subtext">Cards are locked — bidding has opened.</p>
      )}
    </section>
  )
}


type GameRound = {
  id: string;
  event_id: string;
  round_number: number;
  status: string;
  easy_multiplier: number;
  medium_multiplier: number;
  hard_multiplier: number;
  easy_min_bet: number;
  easy_max_bet: number;
  medium_min_bet: number;
  medium_max_bet: number;
  hard_min_bet: number;
  hard_max_bet: number;
};

type TeamBet = {
  id: string;
  round_id: string;
  team_id: string;
  difficulty: string;
  amount: number;
  result: string | null;
  is_locked: boolean;
  is_settled: boolean;
  settled_at: string | null;
};

type Round2Match = {
  id: string;
  event_id: string;
  team_a_id: string;
  team_b_id: string;
  status: 'pending' | 'settled';
  winner_team_id: string | null;
  created_at?: string;
};

type Round2Prediction = {
  id: string;
  event_id: string;
  bettor_team_id: string;
  target_team_id: string;
  amount: number;
  status: 'pending' | 'won' | 'lost';
  payout: number;
  settled_at: string | null;
};

export default function HostDashboard() {
  const { user, signOut } = useAuth();

  const [event, setEvent] = useState<Event | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [, setRound] = useState<GameRound | null>(null);
  const [bets, setBets] = useState<TeamBet[]>([]);
  const [matches, setMatches] = useState<Round2Match[]>([]);
  const [predictions, setPredictions] = useState<Round2Prediction[]>([]);
  const [teamA, setTeamA] = useState('');
  const [teamB, setTeamB] = useState('');
  const [loading, setLoading] = useState(true);
  const [settlingBetId, setSettlingBetId] = useState<string | null>(null);
  const [processingMatchId, setProcessingMatchId] = useState<string | null>(null);
  const [round2Loading, setRound2Loading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const [adminBusy, setAdminBusy] = useState(false);
  const [adminTeamId, setAdminTeamId] = useState('');
  const [adminCoinMode, setAdminCoinMode] = useState<'set' | 'add' | 'subtract'>('set');
  const [adminCoinAmount, setAdminCoinAmount] = useState('');
  const [adminReason, setAdminReason] = useState('');
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamPhone, setNewTeamPhone] = useState('');
  const [newTeamPassword, setNewTeamPassword] = useState('');
  const [editTeamName, setEditTeamName] = useState('');
  const [editTeamId, setEditTeamId] = useState('');

  const loadDashboard = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }

    try {
      setErrorMessage('');

      const { data: eventData, error: eventError } = await supabase
        .from('events')
        .select('*')
        .eq('host_user_id', user.id)
        .maybeSingle();

      if (eventError) throw eventError;

      if (!eventData) {
        setEvent(null);
        setTeams([]);
        setRound(null);
        setBets([]);
        setMatches([]);
        setPredictions([]);
        return;
      }

      setEvent(eventData as Event);

      const [
        { data: teamData, error: teamError },
        { data: roundData, error: roundError },
        { data: matchData, error: matchError },
        { data: predictionData, error: predictionError },
      ] = await Promise.all([
        supabase
          .from('teams')
          .select('*')
          .eq('event_id', eventData.id)
          .order('registered_at', { ascending: true }),
        supabase
          .from('game_rounds')
          .select('*')
          .eq('event_id', eventData.id)
          .eq('round_number', 1)
          .maybeSingle(),
        supabase
          .from('round2_matches')
          .select('*')
          .eq('event_id', eventData.id)
          .order('created_at', { ascending: true }),
        supabase
          .from('round2_predictions')
          .select('*')
          .eq('event_id', eventData.id)
          .order('created_at', { ascending: true }),
      ]);

      if (teamError) throw teamError;
      if (roundError) throw roundError;
      if (matchError) throw matchError;
      if (predictionError) throw predictionError;

      setTeams((teamData ?? []) as Team[]);
      setRound((roundData ?? null) as GameRound | null);
      setMatches((matchData ?? []) as Round2Match[]);
      setPredictions((predictionData ?? []) as Round2Prediction[]);

      if (roundData) {
        const { data: betData, error: betError } = await supabase
          .from('team_bets')
          .select('*')
          .eq('round_id', roundData.id)
          .order('created_at', { ascending: true });

        if (betError) throw betError;
        setBets((betData ?? []) as TeamBet[]);
      } else {
        setBets([]);
      }
    } catch (error) {
      console.error('Dashboard loading error:', error);
      setErrorMessage(
        error instanceof Error ? error.message : 'Could not load dashboard data.',
      );
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (!event?.id) return;

    const channel = supabase
      .channel(`host-dashboard-${event.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'teams',
        filter: `event_id=eq.${event.id}`,
      }, () => void loadDashboard())
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'game_rounds',
        filter: `event_id=eq.${event.id}`,
      }, () => void loadDashboard())
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'team_bets',
      }, () => void loadDashboard())
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'round2_matches',
        filter: `event_id=eq.${event.id}`,
      }, () => void loadDashboard())
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'round2_predictions',
        filter: `event_id=eq.${event.id}`,
      }, () => void loadDashboard())
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'events',
        filter: `id=eq.${event.id}`,
      }, () => void loadDashboard())
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [event?.id, loadDashboard]);

  const toggleRegistration = async (open: boolean) => {
    if (!event || adminBusy) return;

    setAdminBusy(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const { error } = await supabase
        .from('events')
        .update({ registration_open: open })
        .eq('id', event.id);

      if (error) throw error;

      setSuccessMessage(`Registration is now ${open ? 'OPEN' : 'CLOSED'}.`);
      await loadDashboard();
    } catch (error) {
      console.error('Could not toggle registration:', error);
      setErrorMessage(error instanceof Error ? error.message : 'Could not update registration.');
    } finally {
      setAdminBusy(false);
    }
  };

  const distributeStartingCoinsAll = async () => {
    if (!event || adminBusy) return;

    const startingCoins = event.starting_coins ?? 20;

    if (!window.confirm(
      `Distribute starting coins (${startingCoins} coins) to all teams?\n\nThis will update all teams that have 0 coins.`,
    )) return;

    setAdminBusy(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      // 1. Update teams with 0 balance
      const { error: updateError } = await supabase
        .from('teams')
        .update({ coin_balance: startingCoins })
        .eq('event_id', event.id)
        .eq('coin_balance', 0);

      if (updateError) throw updateError;

      // Check if host wants to ensure all teams (even if non-zero) are credited
      const zeroCount = teams.filter((t) => (t.coin_balance ?? 0) === 0).length;
      if (zeroCount === 0 && teams.length > 0) {
        const resetAll = window.confirm(
          `All teams already have non-zero coin balances. Would you like to reset ALL teams to ${startingCoins} coins?`,
        );
        if (resetAll) {
          const { error: resetError } = await supabase
            .from('teams')
            .update({ coin_balance: startingCoins })
            .eq('event_id', event.id);
          if (resetError) throw resetError;
        }
      }

      setSuccessMessage(`Starting coins (${startingCoins} coins) distributed to teams!`);
      await loadDashboard();
    } catch (error) {
      console.error('Could not distribute starting coins:', error);
      setErrorMessage(error instanceof Error ? error.message : 'Could not distribute coins.');
    } finally {
      setAdminBusy(false);
    }
  };

  const startRound1 = async () => {
    if (!event || adminBusy) return;

    if (!window.confirm(
      'Start Round 1 (Trust Your Gut)?\n\nThis will:\n- Open Round 1 betting for all teams\n- Distribute 20 starting coins to any teams with 0 coins\n- Set the event status to Round 1\n\nRegistration will remain open unless you choose to close it.',
    )) return;

    setAdminBusy(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      // 1. Try start_round1 RPC if exists in DB
      const { error: rpcError } = await supabase.rpc('start_puzzles_game', {
        p_event_id: event.id,
      });

      if (rpcError) {
        console.warn('RPC start_round1 not found or failed, using direct table update:', rpcError);

        // Ensure Round 1 exists in game_rounds
        const { data: existingRound } = await supabase
          .from('game_rounds')
          .select('id')
          .eq('event_id', event.id)
          .eq('round_number', 1)
          .maybeSingle();

        if (existingRound) {
          const { error: updateRoundError } = await supabase
            .from('game_rounds')
            .update({ status: 'betting_open' })
            .eq('id', existingRound.id);
          if (updateRoundError) throw updateRoundError;
        } else {
          const { error: insertRoundError } = await supabase
            .from('game_rounds')
            .insert({
              event_id: event.id,
              round_number: 1,
              status: 'betting_open',
              easy_min_bet: 1,
              easy_max_bet: 20,
              medium_min_bet: 1,
              medium_max_bet: 20,
              hard_min_bet: 1,
              hard_max_bet: 20,
              easy_multiplier: 2,
              medium_multiplier: 3,
              hard_multiplier: 4,
              easy_challenge: 'Trust your gut — Easy tier',
              medium_challenge: 'Double down — Medium tier',
              hard_challenge: 'High risk, high glory — Hard tier',
            });
          if (insertRoundError) throw insertRoundError;
        }

        // Update event status to round1
        const { error: updateEventError } = await supabase
          .from('events')
          .update({ status: 'round1' })
          .eq('id', event.id);
        if (updateEventError) throw updateEventError;
      }

      // 2. Ensure any teams with 0 coins receive starting balance
      const startingCoins = event.starting_coins ?? 20;
      await supabase
        .from('teams')
        .update({ coin_balance: startingCoins })
        .eq('event_id', event.id)
        .eq('coin_balance', 0);

      setSuccessMessage('Round 1 is now LIVE! Teams can place bets.');
      await loadDashboard();
    } catch (error) {
      console.error('Could not start Round 1:', error);
      setErrorMessage(error instanceof Error ? error.message : 'Could not start Round 1.');
    } finally {
      setAdminBusy(false);
    }
  };

  const settleBet = async (bet: TeamBet, result: 'won' | 'lost') => {
    if (!event || settlingBetId || bet.is_settled) return;

    const team = teams.find((item) => item.id === bet.team_id);
    const teamName = team?.team_name ?? 'this team';

    if (!window.confirm(
      `Confirm ${teamName} as ${result.toUpperCase()}?\n\nDifficulty: ${bet.difficulty}\nBet: ${bet.amount} coins\n\nThis updates the result and coin balance.`,
    )) return;

    setSettlingBetId(bet.id);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const { data, error } = await supabase.rpc('settle_round1_bet', {
        p_bet_id: bet.id,
        p_result: result,
      });

      if (error) throw error;

      const newBalance = Number(data);
      if (!Number.isFinite(newBalance)) {
        throw new Error('Unexpected settlement response. Refresh and check the database.');
      }

      setSuccessMessage(
        `${teamName} marked ${result.toUpperCase()}. New balance: ${newBalance} coins.`,
      );
      await loadDashboard();
    } catch (error) {
      console.error('Could not settle Round 1 bet:', error);
      setErrorMessage(
        `Settlement failed: ${error instanceof Error ? error.message : 'Unknown error.'}`,
      );
    } finally {
      setSettlingBetId(null);
    }
  };

  const startRound2 = async () => {
    if (!event || round2Loading) return;

    if (!window.confirm('Start Round 2? All Round 1 bets must be settled first.')) return;

    setRound2Loading(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const { error } = await supabase.rpc('start_round2', {
        p_event_id: event.id,
      });

      if (error) {
        console.warn('RPC start_round2 failed, trying direct table update:', error);
        // Complete Round 1 in game_rounds
        await supabase
          .from('game_rounds')
          .update({ status: 'completed' })
          .eq('event_id', event.id)
          .eq('round_number', 1);

        // Update event status to round2
        const { error: eventError } = await supabase
          .from('events')
          .update({ status: 'round2' })
          .eq('id', event.id);
        if (eventError) throw eventError;
      }

      setSuccessMessage('Round 2 is now active!');
      await loadDashboard();
    } catch (error) {
      console.error('Could not start Round 2:', error);
      setErrorMessage(error instanceof Error ? error.message : 'Could not start Round 2.');
    } finally {
      setRound2Loading(false);
    }
  };

  const createMatch = async () => {
    if (!event || round2Loading) return;

    if (!teamA || !teamB || teamA === teamB) {
      setErrorMessage('Choose two different teams for the matchup.');
      return;
    }

    const firstTeam = teams.find((team) => team.id === teamA);
    const secondTeam = teams.find((team) => team.id === teamB);

    if (
      !firstTeam ||
      !secondTeam ||
      firstTeam.is_eliminated ||
      secondTeam.is_eliminated ||
      firstTeam.status === 'eliminated' ||
      secondTeam.status === 'eliminated'
    ) {
      setErrorMessage('Choose two active teams for the matchup.');
      return;
    }

    setRound2Loading(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const { error } = await supabase.rpc('create_round2_match', {
        p_event_id: event.id,
        p_team_a_id: teamA,
        p_team_b_id: teamB,
      });

      if (error) throw error;

      setTeamA('');
      setTeamB('');
      setSuccessMessage('Match created. Let the rivalry begin.');
      await loadDashboard();
    } catch (error) {
      console.error('Could not create match:', error);
      setErrorMessage(error instanceof Error ? error.message : 'Could not create match.');
    } finally {
      setRound2Loading(false);
    }
  };

  const settleMatch = async (match: Round2Match, winnerId: string) => {
    if (!event || processingMatchId || match.status === 'settled') return;

    const winner = teams.find((team) => team.id === winnerId);
    const loserId = winnerId === match.team_a_id ? match.team_b_id : match.team_a_id;
    const loser = teams.find((team) => team.id === loserId);

    if (!window.confirm(
      `Declare ${winner?.team_name ?? 'selected team'} the winner?\n${loser?.team_name ?? 'Other team'} will be eliminated.`,
    )) return;

    setProcessingMatchId(match.id);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const { error } = await supabase.rpc('settle_round2_match', {
        p_match_id: match.id,
        p_winner_team_id: winnerId,
      });

      if (error) throw error;

      setSuccessMessage(`${winner?.team_name ?? 'Team'} wins the matchup!`);
      await loadDashboard();
    } catch (error) {
      console.error('Could not settle match:', error);
      setErrorMessage(error instanceof Error ? error.message : 'Could not settle match.');
    } finally {
      setProcessingMatchId(null);
    }
  };

  const adjustCoins = async () => {
    if (!event || !adminTeamId || !adminCoinAmount) return;

    const amount = Number(adminCoinAmount);
    if (!Number.isInteger(amount) || amount < 0) {
      setErrorMessage('Enter a valid non-negative whole number of coins.');
      return;
    }

    const reason = adminReason.trim() || 'Host coin adjustment';

    if (!window.confirm(
      `Apply coin adjustment?\nOperation: ${adminCoinMode}\nAmount: ${amount}\nReason: ${reason}`,
    )) return;

    setAdminBusy(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      // 1. Try RPC first
      const { error: rpcError } = await supabase.rpc('admin_adjust_team_coins', {
        p_event_id: event.id,
        p_team_id: adminTeamId,
        p_mode: adminCoinMode,
        p_amount: amount,
        p_reason: reason,
      });

      if (rpcError) {
        console.warn('RPC host_adjust_team_coins failed, falling back to direct table update:', rpcError);
        const targetTeam = teams.find((item) => item.id === adminTeamId);
        const currentBalance = targetTeam?.coin_balance ?? 0;
        let newBalance = amount;
        if (adminCoinMode === 'add') newBalance = currentBalance + amount;
        if (adminCoinMode === 'subtract') newBalance = Math.max(0, currentBalance - amount);

        const { error: updateError } = await supabase
          .from('teams')
          .update({ coin_balance: newBalance })
          .eq('id', adminTeamId);

        if (updateError) throw updateError;
      }

      setAdminCoinAmount('');
      setAdminReason('');
      setSuccessMessage('Coin balance updated.');
      await loadDashboard();
    } catch (error) {
      console.error('Could not adjust coins:', error);
      setErrorMessage(error instanceof Error ? error.message : 'Could not adjust coins.');
    } finally {
      setAdminBusy(false);
    }
  };

  const addTeam = async () => {
    if (!event || !newTeamName.trim() || !newTeamPhone.trim() || !newTeamPassword) return;

    if (newTeamPassword.length < 6) {
      setErrorMessage('Password must be at least 6 characters.');
      return;
    }

    setAdminBusy(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const { data, error } = await supabase.functions.invoke('puzzles-auth', {
        body: {
          action: 'register',
          teamName: newTeamName.trim(),
          phone: newTeamPhone.trim(),
          password: newTeamPassword,
        },
      });

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      setNewTeamName('');
      setNewTeamPhone('');
      setNewTeamPassword('');
      setSuccessMessage('Team login created.');
      await loadDashboard();
    } catch (error) {
      console.error('Could not create team login:', error);
      setErrorMessage(error instanceof Error ? error.message : 'Could not create team login.');
    } finally {
      setAdminBusy(false);
    }
  };

  const saveTeamEdit = async () => {
    if (!event || !editTeamId || !editTeamName.trim()) return;

    setAdminBusy(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const { error } = await supabase.rpc('admin_edit_team', {
        p_event_id: event.id,
        p_team_id: editTeamId,
        p_team_name: editTeamName.trim(),
      });

      if (error) {
        // Direct table update fallback
        const { error: directError } = await supabase
          .from('teams')
          .update({ team_name: editTeamName.trim() })
          .eq('id', editTeamId);
        if (directError) throw directError;
      }

      setSuccessMessage('Team name updated.');
      await loadDashboard();
    } catch (error) {
      console.error('Could not rename team:', error);
      setErrorMessage(error instanceof Error ? error.message : 'Could not rename team.');
    } finally {
      setAdminBusy(false);
    }
  };

  const restoreTeam = async (team: Team) => {
    if (!event) return;
    if (!window.confirm(`Restore ${team.team_name}?`)) return;

    setAdminBusy(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const { error } = await supabase.rpc('admin_edit_team', {
        p_event_id: event.id,
        p_team_id: team.id,
        p_team_name: team.team_name,
        p_restore: true,
      });

      if (error) {
        // Direct table update fallback
        const { error: directError } = await supabase
          .from('teams')
          .update({ is_eliminated: false, status: 'active' })
          .eq('id', team.id);
        if (directError) throw directError;
      }

      setSuccessMessage(`${team.team_name} restored.`);
      await loadDashboard();
    } catch (error) {
      console.error('Could not restore team:', error);
      setErrorMessage(error instanceof Error ? error.message : 'Could not restore team.');
    } finally {
      setAdminBusy(false);
    }
  };

  const removeTeam = async (team: Team) => {
    if (!event) return;
    if (!window.confirm(
      `Remove ${team.team_name}?\n\nThis cannot be undone if the team has no game history.`,
    )) return;

    setAdminBusy(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const { error } = await supabase.rpc('admin_remove_team', {
        p_event_id: event.id,
        p_team_id: team.id,
      });

      if (error) {
        // Direct table delete fallback
        const { error: directError } = await supabase
          .from('teams')
          .delete()
          .eq('id', team.id);
        if (directError) throw directError;
      }

      setEditTeamId('');
      setEditTeamName('');
      setSuccessMessage(`${team.team_name} removed.`);
      await loadDashboard();
    } catch (error) {
      console.error('Could not remove team:', error);
      setErrorMessage(error instanceof Error ? error.message : 'Could not remove team.');
    } finally {
      setAdminBusy(false);
    }
  };

  const undoMatch = async (match: Round2Match) => {
    if (!event) return;
    if (!window.confirm('Undo this settled match and restore the teams?')) return;

    setAdminBusy(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const { error } = await supabase.rpc('admin_undo_round2_match', {
        p_match_id: match.id,
      });

      if (error) throw error;

      setSuccessMessage('Match undone.');
      await loadDashboard();
    } catch (error) {
      console.error('Could not undo match:', error);
      setErrorMessage(error instanceof Error ? error.message : 'Could not undo match.');
    } finally {
      setAdminBusy(false);
    }
  };

  const resetRegistrations = async () => {
    if (!event || adminBusy) return;

    const confirmed = window.confirm(
      `RESET ALL REGISTRATIONS?\n\n` +
      `This will permanently remove all ${teams.length} registered team(s) ` +
      `and their game data for this event.\n\n` +
      `The event and join code will be preserved, and registration will reopen.\n\n` +
      `This cannot be undone. Continue?`,
    );

    if (!confirmed) return;

    setAdminBusy(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const { data, error } = await supabase.rpc('host_reset_registrations', {
        p_event_id: event.id,
      });

      if (error) throw error;

      const result = data as { teams_removed?: number } | null;
      setEditTeamId('');
      setEditTeamName('');
      setAdminTeamId('');
      setTeamA('');
      setTeamB('');

      setSuccessMessage(
        `Reset complete! ${result?.teams_removed ?? teams.length} team(s) removed. Registration is open.`,
      );

      await loadDashboard();
    } catch (error) {
      console.error('Could not reset registrations:', error);
      setErrorMessage(
        error instanceof Error ? error.message : 'Could not reset registrations.',
      );
    } finally {
      setAdminBusy(false);
    }
  };

  const resetRound = async (roundNumber: 1 | 2) => {
    if (!event) return;
    if (!window.confirm(
      `Reset Round ${roundNumber}?\n\nThis is destructive. Continue only if you have checked the game state.`,
    )) return;

    setAdminBusy(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const rpcName = roundNumber === 1 ? 'admin_reset_round1' : 'admin_reset_round2';
      const { error } = await supabase.rpc(rpcName, {
        p_event_id: event.id,
      });

      if (error) {
        // Fallback: reset event status
        if (roundNumber === 1) {
          await supabase.from('events').update({ status: 'registration_open' }).eq('id', event.id);
          await supabase.from('team_bets').delete().eq('round_id', roundNumber);
        } else if (roundNumber === 2) {
          await supabase.from('events').update({ status: 'round1' }).eq('id', event.id);
          await supabase.from('round2_matches').delete().eq('event_id', event.id);
          await supabase.from('round2_predictions').delete().eq('event_id', event.id);
        }
      }

      setSuccessMessage(`Round ${roundNumber} reset.`);
      await loadDashboard();
    } catch (error) {
      console.error('Could not reset round:', error);
      setErrorMessage(error instanceof Error ? error.message : 'Could not reset round.');
    } finally {
      setAdminBusy(false);
    }
  };

  const getTeamName = (teamId: string) =>
    teams.find((team) => team.id === teamId)?.team_name ?? 'Unknown Team';

  const activeTeams = teams.filter(
    (team) => !team.is_eliminated && team.status !== 'eliminated',
  );

  const pendingBets = bets.filter((bet) => !bet.is_settled);
  const settledBets = bets.filter((bet) => bet.is_settled);
  const pendingMatches = matches.filter((match) => match.status === 'pending');
  const settledMatches = matches.filter((match) => match.status === 'settled');
  const pendingPredictions = predictions.filter((prediction) => prediction.status === 'pending');

  if (loading) {
    return (
      <main className="host-dashboard puzzles-page">
        <div className="host-section">
          <p>Consulting the council of questionable decisions…</p>
        </div>
      </main>
    );
  }

  if (!event) {
    return (
      <main className="host-dashboard puzzles-page">
        <section className="host-section">
          <h1>PUZZLES 2026</h1>
          <p>No event is linked to this host account yet.</p>
          {errorMessage && <p className="host-alert-error">{errorMessage}</p>}
          <button type="button" onClick={() => void loadDashboard()}>REFRESH DASHBOARD</button>
        </section>
      </main>
    );
  }

  return (
    <main className="host-dashboard puzzles-page">
      <header className="host-dashboard-header host-header">
        <div>
          <p className="host-eyebrow">THE CONTROL ROOM</p>
          <h1>PUZZLES <span>2026</span></h1>
          <p>God mode. Use responsibly.</p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" onClick={() => void loadDashboard()}>REFRESH CHAOS</button>
          <button
            type="button"
            disabled={adminBusy}
            onClick={async () => {
              if (!event || adminBusy) return
              if (!window.confirm(
                'Reset ALL rounds?\n\nThis clears all bets, matches, predictions, and auction cards.\nTeams stay registered. Everyone gets their starting coins back.'
              )) return
              setAdminBusy(true)
              setErrorMessage('')
              setSuccessMessage('')
              try {
                const { error } = await supabase.rpc('dev_reset_all_rounds', { p_event_id: event.id })
                if (error) throw error
                setSuccessMessage('All rounds reset. Back to Round 1.')
                await loadDashboard()
              } catch (err) {
                setErrorMessage(err instanceof Error ? err.message : 'Reset failed.')
              } finally {
                setAdminBusy(false)
              }
            }}
            style={{ borderColor: '#7c3aed', color: '#c4b5fd' }}
          >
            {adminBusy ? 'RESETTING…' : 'RESET ALL ROUNDS'}
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            style={{ borderColor: '#713a35', color: '#f0a0a0' }}
          >
            SIGN OUT
          </button>
        </div>
      </header>

      {errorMessage && (
        <div className="host-alert-error" role="alert">
          <strong>Well, that wasn’t part of the game plan.</strong>
          <p>{errorMessage}</p>
        </div>
      )}

      {successMessage && (
        <div className="host-alert-success" role="status">
          <strong>Operation questionable decision: successful.</strong>
          <p>{successMessage}</p>
        </div>
      )}

      <section className="host-section">
        <h2>THE CURRENT SITUATION</h2>
        <div className="host-stats-grid">
          <article className="host-stat-card">
            <span>REGISTERED TEAMS</span>
            <strong>{teams.length}</strong>
          </article>
          <article className="host-stat-card">
            <span>ACTIVE TEAMS</span>
            <strong>{activeTeams.length}</strong>
          </article>
          <article className="host-stat-card">
            <span>ROUND 1 BETS TO SETTLE</span>
            <strong>{pendingBets.length}</strong>
          </article>
          <article className="host-stat-card">
            <span>ROUND 2 MATCHES LEFT</span>
            <strong>{pendingMatches.length}</strong>
          </article>
        </div>
        <div className="host-round-card">
          <p><strong>Join code:</strong> {event.join_code ?? 'Not available'}</p>
          <p><strong>Game status:</strong> {event.status}</p>
          <p><strong>Starting coins:</strong> {event.starting_coins ?? 20}</p>
        </div>
      </section>

      {/* PRIMARY HOST GAME & REGISTRATION CONTROLS */}
      <section className="host-section">
        <h2>GAME CONTROLS &amp; REGISTRATION</h2>
        <div className="host-round-card" style={{ display: 'grid', gap: '16px' }}>
          
          {/* 1. Registration Switch */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <p className="host-eyebrow">REGISTRATION SWITCH</p>
              <h3 style={{ margin: '4px 0' }}>
                Registration is{' '}
                <span style={{ color: event.registration_open ? '#86efac' : '#f87171' }}>
                  {event.registration_open ? 'OPEN' : 'CLOSED'}
                </span>
              </h3>
              <p className="waiting-subtext">
                {event.registration_open
                  ? 'New teams can self-register using their team name and mobile number.'
                  : 'Registration is closed. New teams cannot self-register, but existing teams can log in.'}
              </p>
            </div>
            <button
              type="button"
              disabled={adminBusy}
              onClick={() => void toggleRegistration(!event.registration_open)}
              style={{
                backgroundColor: event.registration_open ? '#27272a' : '#d4af37',
                color: event.registration_open ? '#f5f0e6' : '#101010',
                border: event.registration_open ? '1px solid #52525b' : 'none',
                fontWeight: 700,
                padding: '12px 20px',
                borderRadius: '10px',
                cursor: adminBusy ? 'not-allowed' : 'pointer',
              }}
            >
              {adminBusy ? 'SAVING…' : event.registration_open ? 'CLOSE REGISTRATION' : 'REOPEN REGISTRATION'}
            </button>
          </div>

          <hr style={{ borderColor: '#30343b', margin: '4px 0' }} />

          {/* 2. Bulk Starting Coin Distribution */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <p className="host-eyebrow">COIN DISTRIBUTION</p>
              <h3 style={{ margin: '4px 0' }}>Distribute Starting Coins ({event.starting_coins ?? 20} coins)</h3>
              <p className="waiting-subtext">
                Ensure every registered team receives their starting balance of {event.starting_coins ?? 20} coins.
              </p>
            </div>
            <button
              type="button"
              disabled={adminBusy || teams.length === 0}
              onClick={() => void distributeStartingCoinsAll()}
              className="puzzles-button"
            >
              {adminBusy ? 'DISTRIBUTING…' : `DISTRIBUTE ${event.starting_coins ?? 20} COINS TO ALL TEAMS`}
            </button>
          </div>

          {/* 3. Start Round 1 / Begin Competition */}
          {event.status !== 'round1' && event.status !== 'round2' && event.status !== 'round3' && (
            <>
              <hr style={{ borderColor: '#30343b', margin: '4px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <p className="host-eyebrow">START COMPETITION</p>
                  <h3 style={{ margin: '4px 0' }}>Ready to Begin Round 1?</h3>
                  <p className="waiting-subtext">
                    Launches Round 1 (Trust Your Gut), opens betting for all teams, and distributes starting coins.
                    Registration will remain {event.registration_open ? 'OPEN' : 'CLOSED'}.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={adminBusy}
                  onClick={() => void startRound1()}
                  className="host-start-button"
                  style={{ minWidth: '180px' }}
                >
                  {adminBusy ? 'STARTING…' : 'START ROUND 1'}
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      {/* ROUND 3 CARD MANAGEMENT — available at all times */}
      <CardManager eventId={event.id} />

      <section className="host-section">
        <h2>THE ROAD AHEAD</h2>
        <div className="host-round-grid">
          <article className="host-round-card">
            <span className="host-round-number">01</span>
            <h3>TRUST YOUR GUT</h3>
            <p>Easy, medium, or hard. Put those coins where your confidence is.</p>
            <strong>{event.status === 'round1' ? 'CURRENT ROUND' : 'ROUND 1'}</strong>
            {event.status !== 'round1' && event.status !== 'round2' && event.status !== 'round3' && (
              <button
                type="button"
                className="puzzles-button"
                style={{ marginTop: '8px' }}
                disabled={adminBusy}
                onClick={() => void startRound1()}
              >
                START ROUND 1
              </button>
            )}
          </article>
          <article className="host-round-card">
            <span className="host-round-number">02</span>
            <h3>FRIENDSHIP ENDS HERE</h3>
            <p>Matchups, predictions, and questionable loyalty.</p>
            <strong>{event.status === 'round2' ? 'CURRENT ROUND' : 'ROUND 2'}</strong>
            {event.status === 'round1' && (
              <button
                type="button"
                className="puzzles-button"
                style={{ marginTop: '8px' }}
                disabled={round2Loading || pendingBets.length > 0}
                onClick={() => void startRound2()}
              >
                {round2Loading ? 'STARTING…' : 'ADVANCE TO ROUND 2'}
              </button>
            )}
          </article>
          <article className="host-round-card">
            <span className="host-round-number">03</span>
            <h3>THE BLIND AUCTION</h3>
            <p>Five power-ups. One wallet. Absolutely no financial literacy.</p>
            <strong>{event.status === 'round3' ? 'CURRENT ROUND' : 'ROUND 3'}</strong>
          </article>
          <article className="host-round-card host-round4-card">
            <span className="host-round-number">04</span>
            <h3>THE FINAL BOSS</h3>
            <p>One last chance to justify all that confidence.</p>
            <p>Round 4 gameplay is still being built. This button is a preview only and will not change the live event status.</p>
            <button
              type="button"
              className="host-round4-button"
              disabled
              title="Round 4 gameplay is not implemented yet"
            >
              START ROUND 4 · COMING SOON
            </button>
          </article>
        </div>
      </section>

      {event.status === 'round1' && (
        <section className="host-section">
          <h2>ROUND 01 · SETTLE THE BETS</h2>
          <p>Mark each team’s bet as won or lost. Check the details before confirming.</p>
          {!pendingBets.length && (
            <p>
              {bets.length === 0
                ? 'No bets placed yet. Teams wager from their waiting room.'
                : 'All caught up — every Round 1 bet is settled.'}
            </p>
          )}
          <div className="host-bets-list">
            {pendingBets.map((bet) => (
              <article className="host-bet-card" key={bet.id}>
                <div className="host-bet-details">
                  <h3>{getTeamName(bet.team_id)}</h3>
                  <p>{bet.difficulty.toUpperCase()} · {bet.amount} COINS</p>
                  <p>{bet.is_locked ? 'Bet locked' : 'Bet not locked'}</p>
                </div>
                <div className="host-bet-actions">
                  <button
                    type="button"
                    disabled={settlingBetId !== null}
                    onClick={() => void settleBet(bet, 'won')}
                  >
                    {settlingBetId === bet.id ? 'PROCESSING…' : 'MARK WON'}
                  </button>
                  <button
                    type="button"
                    disabled={settlingBetId !== null}
                    onClick={() => void settleBet(bet, 'lost')}
                  >
                    {settlingBetId === bet.id ? 'PROCESSING…' : 'MARK LOST'}
                  </button>
                </div>
              </article>
            ))}
          </div>
          <button
            type="button"
            className="host-start-button"
            disabled={round2Loading || pendingBets.length > 0}
            onClick={() => void startRound2()}
          >
            {round2Loading ? 'PROCESSING…' : 'START ROUND 2'}
          </button>
          {pendingBets.length > 0 && <p>Settle all Round 1 bets before starting Round 2.</p>}
        </section>
      )}

      {event.status === 'round2' && (
        <>
          {event.round2_staking_open ? (
            <section className="host-section">
              <h2>ROUND 02 · STAKING</h2>
              <p>Staking is open. Teams are backing their picks.</p>
              <button
                type="button"
                disabled={round2Loading}
                onClick={async () => {
                  if (!window.confirm('Close staking and start matchups? Teams will no longer be able to back a team.')) return
                  setRound2Loading(true)
                  setErrorMessage('')
                  setSuccessMessage('')
                  try {
                    const { error } = await supabase.rpc('close_round2_staking', { p_event_id: event.id })
                    if (error) throw error
                    setSuccessMessage('Staking closed. Create matchups below.')
                    await loadDashboard()
                  } catch (err) {
                    setErrorMessage(err instanceof Error ? err.message : 'Could not close staking.')
                  } finally {
                    setRound2Loading(false)
                  }
                }}
                className="host-start-button"
              >
                {round2Loading ? 'CLOSING…' : 'START MATCHUPS'}
              </button>
            </section>
          ) : (
            <section className="host-section">
              <h2>ROUND 02 · STAKING CLOSED</h2>
              <p>Staking is closed. Create matchups and declare winners below.</p>
            </section>
          )}
          <section className="host-section">
            <h2>ROUND 02 · CREATE A MATCHUP</h2>
            <p>Choose two active teams. Someone’s confidence is about to become a cautionary tale.</p>
            <div className="host-match-controls">
              <label>
                Team A
                <select value={teamA} onChange={(e) => setTeamA(e.target.value)}>
                  <option value="">Choose team</option>
                  {activeTeams.map((team) => (
                    <option key={team.id} value={team.id}>{team.team_name}</option>
                  ))}
                </select>
              </label>
              <label>
                Team B
                <select value={teamB} onChange={(e) => setTeamB(e.target.value)}>
                  <option value="">Choose team</option>
                  {activeTeams.map((team) => (
                    <option key={team.id} value={team.id}>{team.team_name}</option>
                  ))}
                </select>
              </label>
              <button type="button" disabled={round2Loading} onClick={() => void createMatch()}>
                {round2Loading ? 'CREATING…' : 'CREATE MATCH'}
              </button>
            </div>
          </section>

          <section className="host-section">
            <h2>ROUND 02 · MATCHES</h2>
            {!matches.length && <p>No matches yet. The drama is still loading.</p>}
            <div className="host-bets-list">
              {matches.map((match) => {
                const isProcessing = processingMatchId === match.id;
                return (
                  <article className="host-bet-card" key={match.id}>
                    <div className="host-bet-details">
                      <h3>{getTeamName(match.team_a_id)} VS {getTeamName(match.team_b_id)}</h3>
                      <p>Status: {match.status.toUpperCase()}</p>
                      {match.winner_team_id && <p>Winner: {getTeamName(match.winner_team_id)}</p>}
                    </div>
                    {match.status === 'pending' && (
                      <div className="host-bet-actions">
                        <button
                          type="button"
                          disabled={processingMatchId !== null}
                          onClick={() => void settleMatch(match, match.team_a_id)}
                        >
                          {isProcessing ? 'PROCESSING…' : `${getTeamName(match.team_a_id)} WINS`}
                        </button>
                        <button
                          type="button"
                          disabled={processingMatchId !== null}
                          onClick={() => void settleMatch(match, match.team_b_id)}
                        >
                          {isProcessing ? 'PROCESSING…' : `${getTeamName(match.team_b_id)} WINS`}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>

          <section className="host-section">
            <h2>ROUND 02 · PREDICTIONS &amp; REGRETS</h2>
            <p>Correct prediction payout: original stake plus 5 bonus coins.</p>
            {!predictions.length && <p>No predictions yet. The crystal balls are apparently offline.</p>}
            <div className="host-bets-list">
              {predictions.map((prediction) => (
                <article className="host-bet-card" key={prediction.id}>
                  <div className="host-bet-details">
                    <h3>{getTeamName(prediction.bettor_team_id)}</h3>
                    <p>Predicted winner: {getTeamName(prediction.target_team_id)}</p>
                    <p>Stake: {prediction.amount} coins</p>
                    <p>Payout: {prediction.payout} coins</p>
                  </div>
                  <strong>{prediction.status === 'pending' ? 'PENDING' : prediction.status.toUpperCase()}</strong>
                </article>
              ))}
            </div>
            <p>{pendingPredictions.length} prediction(s) still pending.</p>
          </section>
        </>
      )}

      <Round3HostPanel
        eventId={event.id}
        eventStatus={event.status}
        onRefresh={loadDashboard}
      />

      <section className="host-section">
        <h2>TEAMS &amp; COIN BALANCES</h2>
        {!teams.length && (
          <p>
            No teams registered yet. Share the join code{' '}
            <strong>{event.join_code ?? '—'}</strong> with your teams, or create
            logins for them under Emergency Powers below.
          </p>
        )}
        <div className="host-teams-list">
          {teams.map((team) => (
            <article className="host-team-card" key={team.id}>
              <div>
                <strong>{team.team_name}</strong>
                <p>{team.is_eliminated || team.status === 'eliminated' ? 'Eliminated' : 'Active'}</p>
              </div>
              <strong>{team.coin_balance} coins</strong>
            </article>
          ))}
        </div>
      </section>

      <section className="host-section">
        <h2>ROUND 1 · SETTLED BETS</h2>
        {bets.length === 0 ? (
          <p>No Round 1 bets yet. Teams place them once Round 1 is running.</p>
        ) : !settledBets.length ? (
          <p>Bets are in, but none are settled yet. Settle them in the Round 01 section above.</p>
        ) : null}
        <div className="host-bets-list">
          {settledBets.map((bet) => {
            const team = teams.find((item) => item.id === bet.team_id);
            return (
              <article className="host-bet-card" key={bet.id}>
                <div className="host-bet-details">
                  <h3>{team?.team_name ?? 'Unknown Team'}</h3>
                  <p>{bet.difficulty.toUpperCase()} · {bet.amount} COINS</p>
                </div>
                <strong>{bet.result?.toUpperCase() ?? 'SETTLED'}</strong>
              </article>
            );
          })}
        </div>
      </section>

      {event.status === 'round2' && settledMatches.length > 0 && (
        <section className="host-section">
          <h2>COMPLETED ROUND 2 MATCHES</h2>
          <p>{settledMatches.length} match(es) settled.</p>
        </section>
      )}

      <section className="host-section">
        <h2>EMERGENCY POWERS · HANDLE WITH DRAMA</h2>
        <p>These controls can change live game data. Double-check before confirming.</p>
        
        <div className="host-round-card" style={{ display: 'grid', gap: '12px', marginBottom: '18px' }}>
          <h3>Reset Registrations</h3>
          <p>
            Clear all registered teams and game progress for a fresh session.
            Your event and join code will remain unchanged.
          </p>
          <button
            type="button"
            disabled={adminBusy}
            onClick={() => void resetRegistrations()}
            style={{
              backgroundColor: '#b91c1c',
              color: '#ffffff',
              border: 'none',
              padding: '12px 18px',
              borderRadius: '8px',
              fontWeight: 700,
              cursor: adminBusy ? 'not-allowed' : 'pointer',
              opacity: adminBusy ? 0.6 : 1,
            }}
          >
            {adminBusy ? 'RESETTING…' : 'RESET ALL REGISTRATIONS'}
          </button>
        </div>

        <div className="host-round-card" style={{ display: 'grid', gap: '18px' }}>
          <div>
            <h3>Undo / Reset Rounds</h3>
            <p>Undo a settled Round 2 match, or reset a round if your database supports it.</p>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '10px' }}>
              {settledMatches.map((match) => (
                <button key={match.id} type="button" disabled={adminBusy} onClick={() => void undoMatch(match)}>
                  UNDO: {getTeamName(match.team_a_id)} VS {getTeamName(match.team_b_id)}
                </button>
              ))}
              <button type="button" disabled={adminBusy} onClick={() => void resetRound(1)}>RESET ROUND 1</button>
              <button type="button" disabled={adminBusy} onClick={() => void resetRound(2)}>RESET ROUND 2</button>
            </div>
          </div>

          <div>
            <h3>Manage Coins</h3>
            <div className="host-admin-grid">
              <label>
                Team
                <select value={adminTeamId} onChange={(e) => setAdminTeamId(e.target.value)}>
                  <option value="">Choose team</option>
                  {teams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.team_name} ({team.coin_balance})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Operation
                <select value={adminCoinMode} onChange={(e) => setAdminCoinMode(e.target.value as 'set' | 'add' | 'subtract')}>
                  <option value="set">Set exact balance</option>
                  <option value="add">Add coins</option>
                  <option value="subtract">Subtract coins</option>
                </select>
              </label>
              <label>
                {adminCoinMode === 'set' ? 'New balance' : adminCoinMode === 'add' ? 'Coins to add' : 'Coins to subtract'}
                <input type="number" min="0" step="1" value={adminCoinAmount} onChange={(e) => setAdminCoinAmount(e.target.value)} />
              </label>
              <label>
                Reason (optional)
                <input value={adminReason} onChange={(e) => setAdminReason(e.target.value)} placeholder="e.g. Correcting test balance (optional)" />
              </label>
            </div>
            <button
              type="button"
              disabled={adminBusy || !adminTeamId || !adminCoinAmount}
              onClick={() => void adjustCoins()}
            >
              {adminBusy ? 'PROCESSING…' : 'APPLY COIN CHANGE'}
            </button>
            <p>Coin subtraction should not make a team’s balance negative.</p>
          </div>

          <div>
            <h3>Add Team Login</h3>
            <p>Create a team account and share the credentials with that team.</p>
            <div className="host-admin-grid">
              <label>
                Team name / username
                <input value={newTeamName} onChange={(e) => setNewTeamName(e.target.value)} autoComplete="off" />
              </label>
              <label>
                Player phone number
                <input value={newTeamPhone} onChange={(e) => setNewTeamPhone(e.target.value)} placeholder="Phone number" autoComplete="tel" />
              </label>
              <label>
                Password
                <input type="password" value={newTeamPassword} onChange={(e) => setNewTeamPassword(e.target.value)} placeholder="At least 6 characters" autoComplete="new-password" />
              </label>
            </div>
            <button
              type="button"
              disabled={adminBusy || !newTeamName.trim() || !newTeamPhone.trim() || !newTeamPassword}
              onClick={() => void addTeam()}
            >
              {adminBusy ? 'CREATING LOGIN…' : 'CREATE TEAM LOGIN'}
            </button>
          </div>

          <div>
            <h3>Edit / Restore / Remove Teams</h3>
            <div className="host-admin-grid">
              <label>
                Team
                <select
                  value={editTeamId}
                  onChange={(e) => {
                    setEditTeamId(e.target.value);
                    setEditTeamName(teams.find((team) => team.id === e.target.value)?.team_name ?? '');
                  }}
                >
                  <option value="">Choose team</option>
                  {teams.map((team) => (
                    <option key={team.id} value={team.id}>{team.team_name}</option>
                  ))}
                </select>
              </label>
              <label>
                New team name
                <input value={editTeamName} onChange={(e) => setEditTeamName(e.target.value)} />
              </label>
            </div>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '12px' }}>
              <button type="button" disabled={adminBusy || !editTeamId || !editTeamName.trim()} onClick={() => void saveTeamEdit()}>
                SAVE TEAM NAME
              </button>
              {teams.filter((team) => team.is_eliminated || team.status === 'eliminated').map((team) => (
                <button key={team.id} type="button" disabled={adminBusy} onClick={() => void restoreTeam(team)}>
                  RESTORE {team.team_name}
                </button>
              ))}
              {editTeamId && (() => {
                const team = teams.find((item) => item.id === editTeamId);
                return team ? (
                  <button type="button" disabled={adminBusy} onClick={() => void removeTeam(team)}>
                    REMOVE SELECTED TEAM
                  </button>
                ) : null;
              })()}
            </div>
            <p>Removing a team may be blocked if it has Round 1 or Round 2 history.</p>
          </div>
        </div>
      </section>
    </main>
  );
}
