import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import type { Team } from '../types'
import Round3TeamPanel from '../components/Round3TeamPanel'

type GameRound = {
  id: string
  round_number: number
  status: string
  easy_min_bet: number
  easy_max_bet: number
  medium_min_bet: number
  medium_max_bet: number
  hard_min_bet: number
  hard_max_bet: number
  easy_multiplier: number
  medium_multiplier: number
  hard_multiplier: number
  easy_challenge: string | null
  medium_challenge: string | null
  hard_challenge: string | null
}

type Round2Match = {
  id: string
  event_id: string
  team_a_id: string
  team_b_id: string
  status: 'pending' | 'settled'
  winner_team_id: string | null
}

type Round2Prediction = {
  id: string
  event_id: string
  bettor_team_id: string
  target_team_id: string
  amount: number
  status: 'pending' | 'won' | 'lost'
  payout: number
}

type EventInfo = {
  status: string
  round2_staking_open: boolean
}

type TeamBet = {
  id: string
  round_id: string
  team_id: string
  difficulty: string
  amount: number
  result: string | null
  is_settled: boolean
}

const difficulties = [
  { key: 'easy', label: 'Easy', multiplier: 2 },
  { key: 'medium', label: 'Medium', multiplier: 3 },
  { key: 'hard', label: 'Hard', multiplier: 4 },
] as const

type Difficulty = (typeof difficulties)[number]['key']

export function WaitingRoom() {
  const { team, signOut } = useAuth()

  const [teams, setTeams] = useState<Team[]>([])
  const [eventInfo, setEventInfo] = useState<EventInfo | null>(null)
  const [round, setRound] = useState<GameRound | null>(null)
  const [bet, setBet] = useState<TeamBet | null>(null)
  const [round2Matches, setRound2Matches] = useState<Round2Match[]>([])
  const [round2Predictions, setRound2Predictions] = useState<Round2Prediction[]>([])
  const [stakeTarget, setStakeTarget] = useState('')
  const [stakeAmount, setStakeAmount] = useState('')
  const [stakeLoading, setStakeLoading] = useState(false)
  const [stakeMessage, setStakeMessage] = useState('')
  const [difficulty, setDifficulty] = useState<Difficulty>('easy')
  const [amount, setAmount] = useState('')

  const [loading, setLoading] = useState(true)
  const [betLoading, setBetLoading] = useState(false)
  const [error, setError] = useState('')
  const [betMessage, setBetMessage] = useState('')

  const loadData = useCallback(async () => {
    if (!team?.event_id) {
      setLoading(false)
      return
    }

    const [teamsResult, roundsResult, matchesResult, predictionsResult, eventResult] = await Promise.all([
      supabase
        .from('teams')
        .select(
          'id, event_id, team_name, coin_balance, status, is_eliminated, registered_at, updated_at',
        )
        .eq('event_id', team.event_id)
        .order('registered_at', { ascending: true }),

      supabase
        .from('game_rounds')
        .select(
          'id, round_number, status, easy_min_bet, easy_max_bet, medium_min_bet, medium_max_bet, hard_min_bet, hard_max_bet, easy_multiplier, medium_multiplier, hard_multiplier, easy_challenge, medium_challenge, hard_challenge',
        )
        .eq('event_id', team.event_id)
        .eq('round_number', 1)
        .maybeSingle(),

      supabase
        .from('round2_matches')
        .select('id, event_id, team_a_id, team_b_id, status, winner_team_id')
        .eq('event_id', team.event_id)
        .order('created_at', { ascending: true }),

      supabase
        .from('round2_predictions')
        .select('id, event_id, bettor_team_id, target_team_id, amount, status, payout')
        .eq('event_id', team.event_id)
        .eq('bettor_team_id', team.id)
        .order('created_at', { ascending: true }),

      supabase
        .from('events')
        .select('status, round2_staking_open')
        .eq('id', team.event_id)
        .maybeSingle(),
    ])

    if (teamsResult.error) {
      setError(teamsResult.error.message)
      setLoading(false)
      return
    }

    setTeams((teamsResult.data ?? []) as Team[])
    setError('')

    if (matchesResult.error) {
      setError(matchesResult.error.message)
      setLoading(false)
      return
    }
    setRound2Matches((matchesResult.data ?? []) as Round2Match[])

    if (predictionsResult.error) {
      setError(predictionsResult.error.message)
      setLoading(false)
      return
    }
    setRound2Predictions((predictionsResult.data ?? []) as Round2Prediction[])

    if (eventResult.error) {
      setError(eventResult.error.message)
      setLoading(false)
      return
    }
    setEventInfo(eventResult.data as EventInfo | null)

    if (roundsResult.error) {
      setError(roundsResult.error.message)
      setLoading(false)
      return
    }

    const currentRound = roundsResult.data as GameRound | null
    setRound(currentRound)

    if (currentRound) {
      const betResult = await supabase
        .from('team_bets')
        .select('id, round_id, team_id, difficulty, amount, result, is_settled')
        .eq('round_id', currentRound.id)
        .eq('team_id', team.id)
        .maybeSingle()

      if (betResult.error) {
        setError(betResult.error.message)
      } else {
        setBet(betResult.data as TeamBet | null)
      }
    } else {
      setBet(null)
    }

    setLoading(false)
  }, [team?.event_id, team?.id])

  useEffect(() => {
    if (!team?.event_id) {
      setLoading(false)
      return
    }

    let active = true

    const refresh = async () => {
      if (!active) return
      await loadData()
    }

    void refresh()

    const channel = supabase
      .channel(`waiting-room-${team.event_id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'teams',
          filter: `event_id=eq.${team.event_id}`,
        },
        () => void refresh(),
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'game_rounds',
          filter: `event_id=eq.${team.event_id}`,
        },
        () => void refresh(),
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'team_bets',
        },
        () => void refresh(),
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'round2_matches',
          filter: `event_id=eq.${team.event_id}`,
        },
        () => void refresh(),
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'round2_predictions',
          filter: `event_id=eq.${team.event_id}`,
        },
        () => void refresh(),
      )
      .subscribe()

    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [team?.event_id, loadData])

  if (!team) {
    return (
      <main className="puzzles-page">
        <div className="waiting-shell">
          <p>Your team is loading. The chaos department is on it. Refresh in a moment.</p>
        </div>
      </main>
    )
  }

  const ownTeam = teams.find((item) => item.id === team.id) ?? team
  const currentBalance = ownTeam.coin_balance ?? 0

  const selectedDifficulty = difficulties.find(
    (item) => item.key === difficulty,
  )!

  const minBet = round
    ? round[`${difficulty}_min_bet` as keyof GameRound] as number
    : 1

  const maxBet = round
    ? Number(round[`${difficulty}_max_bet` as keyof GameRound] ?? 0)
    : currentBalance

  const multiplier = round
    ? round[`${difficulty}_multiplier` as keyof GameRound] as number
    : selectedDifficulty.multiplier

  const bettingOpen =
    round?.round_number === 1 && round.status === 'betting_open'

  const canBet =
    bettingOpen &&
    !bet &&
    !ownTeam.is_eliminated &&
    ownTeam.status !== 'eliminated'

  async function submitBet() {
    if (!round || !canBet) return

    const parsedAmount = Number(amount)

    if (
      !Number.isInteger(parsedAmount) ||
      parsedAmount < minBet ||
      parsedAmount > maxBet
    ) {
      setBetMessage(`Enter a whole number between ${minBet} and ${maxBet}.`)
      return
    }

    if (parsedAmount > currentBalance) {
      setBetMessage('Insufficient coins. Your financial advisor has left the chat.')
      return
    }

    const confirmed = window.confirm(
      `You're betting ${parsedAmount} coins on ${difficulty.toUpperCase()}?\n\nYour stake will be deducted immediately. No refunds. No excuses. Only character development.`,
    )

    if (!confirmed) return

    setBetLoading(true)
    setBetMessage('')

    const { error: submitError } = await supabase.rpc(
      'submit_round1_bet',
      {
        p_round_id: round.id,
        p_difficulty: difficulty,
        p_amount: parsedAmount,
      },
    )

    if (submitError) {
      setBetMessage(submitError.message)
    } else {
      setBetMessage('BET LOCKED. Your future self would like a word.')
      setAmount('')
      await loadData()
    }

    setBetLoading(false)
  }

  const myPrediction = round2Predictions[0] ?? null
  const stakingOpen = eventInfo?.round2_staking_open ?? false
  const isRound2 = eventInfo?.status === 'round2'

  async function submitStake() {
    if (!team?.event_id || !stakeTarget || stakeLoading) return

    const amount = Number(stakeAmount)
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      setStakeMessage('Enter a whole number greater than zero.')
      return
    }
    if (amount > currentBalance) {
      setStakeMessage('Insufficient coins.')
      return
    }

    const target = teams.find(t => t.id === stakeTarget)
    if (!window.confirm(
      `Back ${target?.team_name ?? 'this team'} with ${amount} coins?\n\nCorrect prediction returns your stake plus 5 bonus coins.`
    )) return

    setStakeLoading(true)
    setStakeMessage('')
    const { error } = await supabase.rpc('place_round2_prediction', {
      p_event_id: team.event_id,
      p_target_team_id: stakeTarget,
      p_amount: amount,
    })

    if (error) {
      setStakeMessage(error.message)
    } else {
      setStakeMessage('Stake locked in.')
      setStakeAmount('')
      setStakeTarget('')
      await loadData()
    }
    setStakeLoading(false)
  }

  return (
    <main className="puzzles-page waiting-page">
      <div className="waiting-shell">
        {(ownTeam.is_eliminated || ownTeam.status === 'eliminated') && (
          <div role="alert" style={{
            width: '100%',
            padding: '18px 20px',
            marginBottom: '12px',
            borderRadius: '14px',
            border: '1px solid #713a35',
            background: 'linear-gradient(135deg, #2b1717, #1e1010)',
            color: '#f0a0a0',
          }}>
            <p style={{ margin: 0, fontWeight: 800, fontSize: '13px', letterSpacing: '0.08em' }}>
              YOUR TEAM HAS BEEN ELIMINATED
            </p>
            <p style={{ margin: '6px 0 0', fontSize: '13px', color: '#d4a0a0', lineHeight: 1.6 }}>
              You're out of the Round 2 duels — but you still hold your coins and can bid in Round 3.
            </p>
          </div>
        )}

        <header className="waiting-header">
          <div className="waiting-mark">♛</div>
          <p className="waiting-eyebrow">PUZZLES 2026 · THE CHAOS DEPARTMENT</p>
          <h1>
            You're in,
            <br />
            <span>{team.team_name}.</span>
          </h1>
          <p className="waiting-description">
            You're officially in. Your strategy is unverified, your confidence is concerning.
          </p>
          <div className="waiting-status">
            <span className="waiting-status-dot" />
            {bettingOpen
              ? 'ROUND 1 · BETTING OPEN'
              : isRound2
                ? stakingOpen ? 'ROUND 2 · STAKING OPEN' : 'ROUND 2 · MATCHUPS IN PROGRESS'
                : eventInfo?.status === 'round3'
                  ? 'ROUND 3 · BLIND AUCTION'
                  : 'WAITING FOR HOST'}
          </div>
        </header>

        <section className="waiting-balance">
          <div>
            <p className="waiting-label">YOUR FINANCIAL SITUATION</p>
            <p className="waiting-coins">
              <span aria-hidden="true">◈</span> {currentBalance}
              <span className="waiting-coin-word">coins</span>
            </p>
            <p className="waiting-subtext">
              Every coin has a purpose. Yours probably doesn't.
            </p>
          </div>
          <div className="waiting-coin-icon" aria-hidden="true">
            ◈
          </div>
        </section>

        <section className="waiting-betting">
          <p className="waiting-label">ROUND 01</p>
          <h2>Put Your Coins Where Your Mouth Is</h2>
          <p className="waiting-description">
            Pick your difficulty, risk your coins, and pray your confidence was justified. Bets are final.
          </p>

          {loading && (
            <p className="waiting-message">Loading round details…</p>
          )}

          {!loading && !round && (
            <p className="waiting-message">
              The host is still plotting. Please remain dramatically patient.
            </p>
          )}

          {!loading && round && (
            <>
              <div className="waiting-difficulty-list">
                {difficulties.map((item) => {
                  const isSelected = difficulty === item.key
                  const itemChallenge =
                    round[`${item.key}_challenge` as keyof GameRound]

                  return (
                    <button
                      key={item.key}
                      type="button"
                      className={`waiting-difficulty ${
                        isSelected ? 'is-selected' : ''
                      }`}
                      onClick={() => {
                        if (!canBet) return
                        setDifficulty(item.key)
                        setBetMessage('')
                      }}
                      disabled={!canBet || betLoading}
                    >
                      <span className="waiting-difficulty-top">
                        <span>{item.label}</span>
                        <strong>×{round[`${item.key}_multiplier` as keyof GameRound] as number}</strong>
                      </span>
                      <span className="waiting-difficulty-limits">
                        {round[`${item.key}_min_bet` as keyof GameRound] as number}
                        {'–'}
                        {round[`${item.key}_max_bet` as keyof GameRound] as number}
                        {' coins'}
                      </span>
                      <span className="waiting-difficulty-challenge">
                        {typeof itemChallenge === 'string' && itemChallenge
                          ? itemChallenge
                          : 'Mystery challenge. Suspiciously convenient.'}
                      </span>
                    </button>
                  )
                })}
              </div>

              {bet ? (
                <div className="waiting-bet-confirmation">
                  <p className="waiting-label">NO TAKE-BACKSIES</p>
                  <h3>
                    {bet.difficulty.toUpperCase()} · {bet.amount} coins
                  </h3>
                  <p>
                    {bet.is_settled
                      ? bet.result === 'won'
                        ? 'OKAY, EINSTEIN. WE SEE YOU.'
                        : 'The bet is lost. Your financial advisor has left the chat.'
                      : 'The jury is out. Your fate is now someone else’s problem.'}
                  </p>
                  {bet.is_settled && (
                    <p>Result: {bet.result?.toUpperCase()}</p>
                  )}
                </div>
              ) : bettingOpen ? (
                <>
                  <div className="waiting-bet-input">
                    <label htmlFor="bet-amount">Coins you are willing to emotionally lose</label>
                    <input
                      id="bet-amount"
                      type="number"
                      min={minBet}
                      max={Math.min(Number(maxBet), currentBalance)}
                      step={1}
                      value={amount}
                      onChange={(event) => setAmount(event.target.value)}
                      placeholder={`${minBet}–${Math.min(Number(maxBet), currentBalance)} coins`}
                      disabled={!canBet || betLoading}
                    />
                    <p>
                      Allowed: {minBet}–{maxBet} coins · Current balance:{' '}
                      {currentBalance}
                    </p>
                  </div>

                  <div className="waiting-payout">
                    <span>Potential comeback arc</span>
                    <strong>
                      {Number.isInteger(Number(amount)) && Number(amount) > 0
                        ? Number(amount) * multiplier
                        : 0}{' '}
                      coins
                    </strong>
                    <span>If you win · ×{multiplier}</span>
                  </div>

                  <button
                    type="button"
                    className="waiting-submit-bet"
                    onClick={() => void submitBet()}
                    disabled={!canBet || betLoading}
                  >
                    {betLoading ? 'LOCKING BET…' : 'LOCK IT IN. NO DRAMA LATER.'}
                  </button>
                </>
              ) : (
                <p className="waiting-message">
                  {round.status === 'completed'
                    ? 'Round 1 has concluded. Your coins are ready for upcoming rounds.'
                    : 'The betting window is shut. Take it up with management.'}
                </p>
              )}

              {betMessage && (
                <p className="waiting-bet-message" role="status">
                  {betMessage}
                </p>
              )}

              {error && (
                <p className="waiting-error" role="alert">
                  {error}
                </p>
              )}
            </>
          )}
        </section>

        {isRound2 && (
          <section className="waiting-betting">
            <p className="waiting-label">ROUND 02</p>
            <h2>Back a Team</h2>
            <p className="waiting-description">
              Pick one team to back. If they win their match, you get your stake back plus 5 bonus coins.
            </p>

            {myPrediction ? (
              <div className="waiting-bet-confirmation">
                <p className="waiting-label">YOUR STAKE</p>
                <h3>
                  {teams.find(t => t.id === myPrediction.target_team_id)?.team_name ?? 'Unknown team'}
                  {' · '}{myPrediction.amount} coins
                </h3>
                <p>
                  {myPrediction.status === 'pending' && 'Waiting for their match to be settled.'}
                  {myPrediction.status === 'won' && `Won! Payout: ${myPrediction.payout} coins.`}
                  {myPrediction.status === 'lost' && 'Lost. The coins are gone.'}
                </p>
              </div>
            ) : stakingOpen ? (
              <>
                <div className="waiting-difficulty-list">
                  {teams
                    .filter(t => t.id !== team.id)
                    .map(t => {
                      const isEliminated = t.is_eliminated || t.status === 'eliminated'
                      const isSelected = stakeTarget === t.id
                      return (
                        <button
                          key={t.id}
                          type="button"
                          className={`waiting-difficulty${isSelected ? ' is-selected' : ''}`}
                          disabled={isEliminated || stakeLoading}
                          onClick={() => { setStakeTarget(t.id); setStakeMessage('') }}
                        >
                          <span className="waiting-difficulty-top">
                            <span>{t.team_name}</span>
                          </span>
                          <span className="waiting-difficulty-challenge">
                            {isEliminated ? 'ELIMINATED' : 'ACTIVE'}
                          </span>
                        </button>
                      )
                    })}
                </div>

                {stakeTarget && (
                  <div className="waiting-bet-input">
                    <label htmlFor="stake-amount">Coins to stake</label>
                    <input
                      id="stake-amount"
                      type="number"
                      min={1}
                      max={currentBalance}
                      step={1}
                      value={stakeAmount}
                      onChange={e => setStakeAmount(e.target.value)}
                      placeholder={`1–${currentBalance} coins`}
                      disabled={stakeLoading}
                    />
                    <p>Balance: {currentBalance} coins · Correct prediction: stake + 5 bonus coins.</p>
                    <button
                      type="button"
                      className="waiting-submit-bet"
                      disabled={stakeLoading || !stakeAmount}
                      onClick={() => void submitStake()}
                    >
                      {stakeLoading ? 'LOCKING IN…' : 'LOCK IN MY STAKE'}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <p className="waiting-message">
                Staking is closed — the host is setting up matchups.
              </p>
            )}

            {stakeMessage && (
              <p className="waiting-bet-message" role="status">{stakeMessage}</p>
            )}
          </section>
        )}

        <Round3TeamPanel
          eventId={team.event_id}
          balance={currentBalance}
          eliminated={Boolean(
            team.is_eliminated ||
            team.status === 'eliminated'
          )}
          onRefresh={loadData}
        />

        <section className="waiting-teams">
          <div className="waiting-section-heading">
            <div>
              <p className="waiting-label">THE PEOPLE WHO COULD RUIN YOUR DAY</p>
              <h2>Meet Your Potential Downfall</h2>
            </div>
            <span className="waiting-team-count">
              {teams.length} {teams.length === 1 ? 'TEAM' : 'TEAMS'}
            </span>
          </div>

          {loading && (
            <p className="waiting-message">Locating your future enemies…</p>
          )}

          {error && (
            <p className="waiting-error" role="alert">
              Couldn't load teams: {error}
            </p>
          )}

          {!loading && !error && (
            <div className="waiting-team-list">
              {teams.map((item, index) => {
                const isCurrentTeam = item.id === team.id
                const isEliminated =
                  item.is_eliminated || item.status === 'eliminated'

                return (
                  <div
                    key={item.id}
                    className={`waiting-team-row ${
                      isCurrentTeam ? 'waiting-team-current' : ''
                    }`}
                  >
                    <div className="waiting-team-number">
                      {String(index + 1).padStart(2, '0')}
                    </div>

                    <div className="waiting-team-info">
                      <p className="waiting-team-name">{item.team_name}</p>
                      <p className="waiting-team-caption">
                        {isCurrentTeam
                          ? 'YOUR TEAM · MAIN CHARACTERS'
                          : isEliminated
                            ? 'ELIMINATED · OOF'
                            : 'COMPETITOR · PROBABLY CONFIDENT'}
                      </p>
                    </div>

                    <span
                      className={`waiting-team-status ${
                        isEliminated ? 'is-eliminated' : ''
                      }`}
                    >
                      {isEliminated ? 'OUT' : 'READY'}
                    </span>
                  </div>
                )
              })}

              {teams.length === 0 && (
                <p className="waiting-message">
                  It is suspiciously quiet. Rivals will appear when they join.
                </p>
              )}
            </div>
          )}
        </section>

        <footer className="waiting-footer">
          <span>THINK FAST. BLUFF FASTER.</span>
          <button
            type="button"
            onClick={() => void signOut()}
            style={{ background: 'none', border: '1px solid #653333', borderRadius: '8px', color: '#f0a0a0', fontSize: '9px', fontWeight: 700, letterSpacing: '0.12em', padding: '6px 10px', cursor: 'pointer' }}
          >
            SIGN OUT
          </button>
        </footer>
      </div>
    </main>
  )
}
