import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type Card = {
  id: string
  card_number: number
  slot_position: number
  title: string | null
  effect: string | null
  rules: string | null
  min_bid: number
  status: 'upcoming' | 'bidding_open' | 'bidding_closed' | 'resolved'
  own_bid: number | null
  current_highest_bid: number | null
  bid_count: number
}

type Result = {
  card_number: number
  slot_position: number
  title: string | null
  effect: string | null
  rules: string | null
  winner_team_name: string | null
  winning_bid: number | null
}

const SLOT_LABELS = ['A', 'B', 'C', 'D', 'E']

export default function Round3TeamPanel({
  eventId,
  balance,
  onRefresh,
}: {
  eventId: string
  balance: number
  onRefresh: () => Promise<unknown>
}) {
  const [eventStatus, setEventStatus] = useState('')
  const [cards, setCards] = useState<Card[]>([])
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [results, setResults] = useState<Result[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const { data: event, error: eventError } = await supabase
      .from('events')
      .select('status')
      .eq('id', eventId)
      .maybeSingle()

    if (eventError) {
      setError(eventError.message)
      return
    }

    setEventStatus(event?.status ?? '')

    if (event?.status !== 'round3') {
      setCards([])
      setResults([])
      return
    }

    const { data, error: cardError } = await supabase.rpc(
      'get_round3_cards',
      { p_event_id: eventId },
    )

    if (cardError) {
      setError(cardError.message)
      return
    }

    const list = (Array.isArray(data) ? data : []) as Card[]
    setCards(list)

    setAmounts(old => {
      const next = { ...old }
      for (const card of list) {
        if (next[card.id] === undefined) {
          next[card.id] = card.own_bid == null ? '' : String(card.own_bid)
        }
      }
      return next
    })

    if (
      list.length === 5 &&
      list.every(card => card.status === 'resolved')
    ) {
      const { data: resultData, error: resultError } =
        await supabase.rpc('get_round3_results', { p_event_id: eventId })

      if (resultError) {
        setError(resultError.message)
      } else {
        setResults((Array.isArray(resultData) ? resultData : []) as Result[])
      }
    } else {
      setResults([])
    }

    setError('')
  }, [eventId])

  useEffect(() => {
    void load()

    const channel = supabase
      .channel(`round3-team-${eventId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_cards', filter: `event_id=eq.${eventId}` }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_bids' }, () => void load())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'events', filter: `id=eq.${eventId}` }, () => void load())
      .subscribe()

    return () => { void supabase.removeChannel(channel) }
  }, [load])

  const biddingOpen = cards.some(card => card.status === 'bidding_open')
  const hasSubmitted = cards.some(card => card.own_bid != null)

  const enteredTotal = cards.reduce(
    (sum, card) => sum + (Number(amounts[card.id]) || 0),
    0,
  )
  const overBudget = enteredTotal > balance

  function handleBidChange(cardId: string, value: string) {
    const prospective = cards.reduce(
      (sum, card) =>
        sum + (card.id === cardId ? (Number(value) || 0) : (Number(amounts[card.id]) || 0)),
      0,
    )
    if (Number(value) > 0 && prospective > balance) {
      setError(`Combined bids would reach ${prospective} — over your ${balance}-coin balance.`)
      return
    }
    setError('')
    setAmounts(old => ({ ...old, [cardId]: value }))
  }

  async function submitAll() {
    if (busy || !biddingOpen) return

    const bids = cards
      .filter(card => amounts[card.id]?.trim() !== '')
      .map(card => ({
        card_id: card.id,
        amount: Number(amounts[card.id]),
      }))

    if (bids.length === 0) {
      setError('Enter at least one bid before submitting.')
      return
    }

    for (const bid of bids) {
      const card = cards.find(c => c.id === bid.card_id)
      if (!card) continue
      if (!Number.isSafeInteger(bid.amount) || bid.amount < card.min_bid) {
        setError(
          `Slot ${SLOT_LABELS[card.slot_position - 1]}: enter a whole-number bid of at least ${card.min_bid}.`,
        )
        return
      }
    }

    if (enteredTotal > balance) {
      setError(
        `Your combined bids (${enteredTotal}) cannot exceed your ${balance}-coin balance.`,
      )
      return
    }

    setBusy(true)
    setError('')
    setMessage('')

    try {
      const { error: rpcError } = await supabase.rpc('submit_round3_bids', {
        p_event_id: eventId,
        p_bids: bids,
      })

      if (rpcError) throw rpcError

      setMessage(
        'All bids saved. You can edit and resubmit while bidding remains open.',
      )

      await load()
      await onRefresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not submit bids.')
    } finally {
      setBusy(false)
    }
  }

  if (eventStatus !== 'round3') return null

  return (
    <section className="waiting-betting">
      <p className="waiting-label">ROUND 03</p>

      <h2>The Blind Card Auction</h2>

      <p className="waiting-description">
        Five cards sit in slots A-E. Their effects stay hidden until the
        auction is resolved. Enter a bid on any slot, then submit all bids
        at once. You can edit and resubmit until the host closes bidding.
        Only winning bids are deducted.
      </p>

      <p className="waiting-subtext" style={overBudget ? { color: '#f0a0a0', fontWeight: 700 } : undefined}>
        Available balance: {balance} coins · Bids entered: {enteredTotal} ·
        Remaining if submitted: {Math.max(balance - enteredTotal, 0)}
      </p>

      {biddingOpen && hasSubmitted && (
        <div className="waiting-bet-confirmation" style={{ marginBottom: 8 }}>
          <p className="waiting-label">BIDS LOCKED</p>
          <p>Your bids are submitted. Waiting for the host to close bidding and reveal results.</p>
        </div>
      )}

      {error && (
        <p className="waiting-error" role="alert">
          {error}
        </p>
      )}

      {message && (
        <p className="waiting-bet-message" role="status">
          {message}
        </p>
      )}

      <div className="waiting-difficulty-list">
        {[...cards]
          .sort((a, b) => a.slot_position - b.slot_position)
          .map(card => (
            <article className="waiting-difficulty" key={card.id}>
              <span className="waiting-difficulty-top">
                <span>
                  Slot {SLOT_LABELS[card.slot_position - 1] ?? card.slot_position}
                </span>
                <strong>Min {card.min_bid}</strong>
              </span>

              <p className="waiting-difficulty-challenge">
                {card.effect ?? 'Card details are hidden until the auction is resolved.'}
              </p>

              <p className="waiting-subtext">
                Status: {card.status.replace('_', ' ').toUpperCase()}
                {card.status === 'bidding_open' && card.current_highest_bid != null && (
                  <> · Highest bid so far: {card.current_highest_bid} · Bids: {card.bid_count}</>
                )}
              </p>

              {card.own_bid != null && (
                <p className="waiting-subtext">
                  Your bid: {card.own_bid} coins. Competitors cannot see it.
                </p>
              )}

              {card.status === 'bidding_open' && !hasSubmitted && (
                <div className="waiting-bet-input">
                  <label htmlFor={`round3-bid-${card.id}`}>
                    Your bid (coins)
                  </label>

                  <input
                    id={`round3-bid-${card.id}`}
                    type="number"
                    min={card.min_bid}
                    max={balance}
                    step={1}
                    value={amounts[card.id] ?? ''}
                    onChange={e => handleBidChange(card.id, e.target.value)}
                    placeholder={`Minimum ${card.min_bid}`}
                    disabled={busy}
                  />
                </div>
              )}
            </article>
          ))}
      </div>

      {cards.length === 0 && (
        <p className="waiting-message">
          The host has not created the five auction cards yet.
        </p>
      )}

      {biddingOpen && !hasSubmitted && (
        <button
          type="button"
          className="waiting-submit-bet"
          disabled={busy || overBudget}
          onClick={() => void submitAll()}
        >
          {busy ? 'SUBMITTING…' : 'SUBMIT ALL BIDS'}
        </button>
      )}

      {cards.length > 0 &&
        cards.every(card => card.status === 'resolved') &&
        results.length > 0 && (
          <div className="waiting-bet-confirmation">
            <p className="waiting-label">AUCTION RESULTS REVEALED</p>

            {results.map((r, i) => (
              <p key={`${r.slot_position}-${i}`}>
                <strong>
                  Slot {SLOT_LABELS[r.slot_position - 1] ?? r.slot_position}
                  {r.title ? `: ${r.title}` : ''}
                </strong>{' '}
                —{' '}
                {r.winner_team_name
                  ? `${r.winner_team_name} won for ${r.winning_bid} coins`
                  : 'No bids; no winner'}
                .
                {r.effect ? ` Effect: ${r.effect}` : ''}
              </p>
            ))}
          </div>
        )}

      <button type="button" onClick={() => void load()}>
        REFRESH AUCTION
      </button>
    </section>
  )
}
