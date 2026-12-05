import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type Card = {
  id: string
  card_number: number
  slot_position: number
  title: string
  effect: string
  rules: string | null
  min_bid: number
  status: 'upcoming' | 'bidding_open' | 'bidding_closed' | 'resolved'
  current_highest_bid: number | null
  bid_count: number
  winner_team_id?: string | null
  winning_bid?: number | null
}

type Bid = {
  card_id: string
  team_id: string
  team_name: string
  amount: number
  submitted_at: string
}

type Result = {
  card_number: number
  slot_position: number
  title: string
  effect: string
  rules: string | null
  winner_team_name: string | null
  winning_bid: number | null
}

export default function Round3HostPanel({
  eventId,
  eventStatus,
  onRefresh,
}: {
  eventId: string
  eventStatus: string
  onRefresh: () => Promise<unknown>
}) {
  const [cards, setCards] = useState<Card[]>([])
  const [bids, setBids] = useState<Bid[]>([])
  const [results, setResults] = useState<Result[]>([])
  const [tieChoices, setTieChoices] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')

    if (eventStatus !== 'round3') {
      setCards([])
      setBids([])
      setResults([])
      return
    }

    const { data, error: rpcError } = await supabase.rpc('get_round3_cards', { p_event_id: eventId })

    if (rpcError) {
      setError(rpcError.message)
      return
    }

    setCards((Array.isArray(data) ? data : []) as Card[])

    const allResolved =
      Array.isArray(data) &&
      data.length === 5 &&
      data.every((c: any) => c.status === 'resolved')

    if (allResolved) {
      const { data: resultData, error: resultError } = await supabase.rpc('get_round3_results', { p_event_id: eventId })
      if (resultError) {
        setError(resultError.message)
      } else {
        setResults((Array.isArray(resultData) ? resultData : []) as Result[])
      }
    } else {
      setResults([])
    }
  }, [eventId, eventStatus])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    const channel = supabase
      .channel(`round3-host-${eventId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_cards', filter: `event_id=eq.${eventId}` }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_bids' }, () => void load())
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [eventId, load])

  async function action(name: string, args: Record<string, unknown>, success: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const { data, error: rpcError } = await supabase.rpc(name as never, args as never)
      if (rpcError) {
        if (name === 'start_round3') {
          const { error: directError } = await supabase.from('events').update({ status: 'round3' }).eq('id', eventId)
          if (directError) throw directError
        } else {
          throw rpcError
        }
      }
      setMessage(success)
      await load()
      await onRefresh()
      return data
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed')
    } finally {
      setBusy(false)
    }
  }

  async function revealBids() {
    const data = await action('get_round3_bids_for_host', { p_event_id: eventId }, 'All bids loaded for host review.')
    if (data) setBids((Array.isArray(data) ? data : []) as Bid[])
  }

  async function resolve() {
    const byCard = new Map<string, Bid[]>()
    for (const b of bids) byCard.set(b.card_id, [...(byCard.get(b.card_id) ?? []), b])

    const missingTie = cards.some(card => {
      const list = byCard.get(card.id) ?? []
      const max = Math.max(0, ...list.map(b => b.amount))
      const top = list.filter(b => b.amount === max && max > 0)
      return top.length > 1 && !tieChoices[card.id]
    })

    if (missingTie) { setError('Choose a winner for every tied card first.'); return }

    const tieMap: Record<string, string> = {}
    for (const [cardId, teamId] of Object.entries(tieChoices)) {
      if (teamId) tieMap[cardId] = teamId
    }

    if (!window.confirm('Resolve all five cards and deduct only winning bids? Results will be revealed together.')) return

    await action('resolve_round3_auction', { p_event_id: eventId, p_tie_winners: tieMap }, 'Round 3 resolved. All results are now revealed.')
    await revealResults()
  }

  async function revealResults() {
    const { data, error: rpcError } = await supabase.rpc('get_round3_results', { p_event_id: eventId })
    if (rpcError) { setError(rpcError.message); return }
    setResults((Array.isArray(data) ? data : []) as Result[])
  }

  const allFive = cards.length === 5
  const status = cards[0]?.status
  const bidsByCard = (id: string) => bids.filter(b => b.card_id === id)
  const topBids = (card: Card) => {
    const list = bidsByCard(card.id)
    const max = Math.max(0, ...list.map(b => b.amount))
    return list.filter(b => b.amount === max && max > 0)
  }

  return (
    <section className="host-section">
      <h2>Round 3 — Blind Card Auction</h2>
      <p>Bids remain hidden from teams until bidding closes. Winning results are revealed together.</p>

      {error && <p role="alert" className="host-alert host-alert-error">{error}</p>}
      {message && <p role="status" className="host-alert host-alert-success">{message}</p>}

      {/* Start Round 3 button */}
      {eventStatus === 'round2' && (
        <div style={{ marginTop: 16 }}>
          <p>Move to Round 3 once all Round 2 matches are settled.</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (window.confirm('Start Round 3? This advances the event and opens the auction.')) {
                void action('start_round3', { p_event_id: eventId }, 'Round 3 is now active.')
              }
            }}
          >
            START ROUND 3
          </button>
        </div>
      )}

      {/* Round 3 active — show cards and bidding controls */}
      {eventStatus === 'round3' && (
        <>
          {!allFive && (
            <p style={{ color: '#f0a0a0', marginTop: 12 }}>
              {cards.length}/5 cards created. Create all 5 cards in the Round 3 Cards section above before opening bidding.
            </p>
          )}

          {allFive && (
            <div className="host-bets-list" style={{ marginTop: 12 }}>
              {[...cards].sort((a, b) => a.slot_position - b.slot_position).map(card => (
                <article className="host-bet-card" key={card.id}>
                  <div className="host-bet-details">
                    <h3>Slot {['A','B','C','D','E'][card.slot_position - 1] ?? card.slot_position}: {card.title}</h3>
                    <p>{card.effect}</p>
                    {card.rules && <p>Rules: {card.rules}</p>}
                    <p>Min bid: {card.min_bid} coins · Status: {card.status.replace('_', ' ').toUpperCase()}</p>
                    {card.status === 'bidding_open' && (
                      <p>
                        {card.current_highest_bid != null
                          ? `Highest bid: ${card.current_highest_bid} coins · ${card.bid_count} bid(s) in`
                          : 'No bids yet'}
                      </p>
                    )}
                  </div>

                  {bids.length > 0 && (
                    <div style={{ width: '100%' }}>
                      <strong>Bids (host only)</strong>
                      {bidsByCard(card.id).map(b => (
                        <p key={`${b.card_id}-${b.team_id}`}>{b.team_name}: {b.amount} coins</p>
                      ))}
                      {topBids(card).length > 1 && (
                        <label>
                          Tie winner
                          <select
                            value={tieChoices[card.id] ?? ''}
                            onChange={e => setTieChoices(old => ({ ...old, [card.id]: e.target.value }))}
                          >
                            <option value="">Choose tied team</option>
                            {topBids(card).map(b => (
                              <option key={b.team_id} value={b.team_id}>{b.team_name} ({b.amount})</option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}

          {/* Bidding action buttons */}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
            {allFive && status === 'upcoming' && (
              <button type="button" disabled={busy} onClick={() => void action('open_round3_auction', { p_event_id: eventId }, 'Bidding is open for all five cards.')}>
                OPEN BIDDING
              </button>
            )}
            {allFive && status === 'bidding_open' && (
              <button type="button" disabled={busy} onClick={() => {
                if (window.confirm('Close bidding? Teams will no longer be able to edit bids.')) {
                  void action('close_round3_bidding', { p_event_id: eventId }, 'Bidding closed.')
                }
              }}>
                CLOSE BIDDING
              </button>
            )}
            {allFive && status === 'bidding_closed' && (
              <button type="button" disabled={busy} onClick={() => void revealBids()}>VIEW ALL BIDS</button>
            )}
            {allFive && status === 'bidding_closed' && bids.length > 0 && (
              <button type="button" disabled={busy} onClick={() => void resolve()}>RESOLVE &amp; REVEAL ALL</button>
            )}
            {allFive && status === 'resolved' && (
              <button type="button" disabled={busy} onClick={() => void revealResults()}>REFRESH RESULTS</button>
            )}
            <button type="button" disabled={busy} onClick={() => void load()}>REFRESH ROUND 3</button>
          </div>
        </>
      )}

      {/* Final results */}
      {results.length > 0 && (
        <div className="host-bets-list" style={{ marginTop: 16 }}>
          <h3>Final results</h3>
          {results.map((r, i) => (
            <article className="host-bet-card" key={`${r.slot_position}-${i}`}>
              <div className="host-bet-details">
                <h3>Slot {['A','B','C','D','E'][r.slot_position - 1] ?? r.slot_position}: {r.title}</h3>
                <p>{r.effect}</p>
                <strong>{r.winner_team_name ? `${r.winner_team_name} won for ${r.winning_bid} coins` : 'No bids — no winner'}</strong>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
