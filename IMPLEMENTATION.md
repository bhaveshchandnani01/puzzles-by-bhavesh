# COINSPIRACY 2026 - Implementation Checklist

> Status: IN PROGRESS

---

## Decisions

| # | Question | Answer |
|---|---|---|
| Q1 | Round 2 staking | One stake per team - back exactly one other team. No schema change needed. |
| Q2 | Staking window | Opens automatically when Round 2 starts. Closes when host clicks "Start matchups". |
| Q3 | Staking-closed flag | On `events` table as `round2_staking_open boolean`. |
| Q4 | Eliminated teams in Round 3 | Yes - they can bid with whatever coins they hold. |
| Q5 | Slot assignment | Host picks slot (A-E) via dropdown per card when creating. Locks when bidding opens. |
| Q6 | Round 3 bid submission | Single "Submit all bids" button - all 5 slots in one atomic call, all or nothing. |

---

## What Does NOT Change

- Round 1 logic, DB, and UI
- Auth flow
- Host dashboard structure - extended not replaced
- `settle_round2_match`, `admin_undo_round2_match` RPCs
- `resolve_round3_auction` RPC - extended only where card count changes

---

## Round 2 - DB

- [x] **1A** Add `round2_staking_open boolean DEFAULT false` column to `events` table
- [x] **1B** Update `start_round2` RPC to also set `round2_staking_open = true`
- [x] **1C** New RPC `close_round2_staking(p_event_id)` - host-only, sets flag to false, rejects if not round2
- [x] **1D** Update `place_round2_prediction` RPC - reject if `round2_staking_open = false`

## Round 2 - Frontend

- [x] **1E** Elimination banner in `WaitingRoom.tsx` - full width, shown when team is eliminated, disappears on undo
- [x] **1F** Replace old Round 2 prediction UI in `WaitingRoom.tsx` with staking grid - team boxes, pick one, enter amount, lock in
- [x] **1G** `WaitingRoom.tsx` - grid read-only when `round2_staking_open = false`, show staking-closed message
- [x] **1H** `HostDashboard.tsx` - "Start matchups" button while `round2_staking_open = true`, calls `close_round2_staking`
- [x] **1I** `HostDashboard.tsx` - staking status indicator (open/closed) in Round 2 section

---

## Round 3 - DB

- [x] **2A** Update `create_round3_card` - card_number range 1-4 → 1-5; set `is_revealed = false` on insert; remove round3 status guard; allow edit anytime before bidding; add `update_round3_card` and `delete_round3_card` RPCs
- [x] **2B** Update `open_round3_auction` - count check 4 → 5; validate all 5 cards have a slot_position set (count check done, slot validation pending) — DONE with slots 1-5 distinct validation
- [x] **2C** Update `resolve_round3_auction` - count check 4 → 5
- [x] **2D** Add `slot_position integer` column to `auction_cards` with unique constraint on `(event_id, slot_position)` - backfilled from card_number
- [x] **2E** New RPC `assign_round3_slot(p_event_id, p_card_id, p_slot_position)` - host-only, rejects if bidding already open, swaps on reorder
- [x] **2F** Update `get_round3_cards` RPC - hide `title`/`effect` from teams when `is_revealed = false`; add `current_highest_bid` and `bid_count` aggregates; allow eliminated teams; return `slot_position`, winner team name + winning bid
- [x] **2G** New RPC `submit_round3_bids(p_event_id, p_bids jsonb)` - takes all slots as `[{card_id, amount}]`; validates each bid meets min_bid; validates total <= balance; replaces all previous bids atomically; allows eliminated teams; no coin deduction; old per-card `submit_round3_bid` dropped
- [x] **2H** Add RLS policies to `auction_bids` - teams read own bids only; host reads all (writes go through the SECURITY DEFINER RPC only)
- [x] **2K-remaining** Frontend: live bid stats (highest bid + bid count, 5s refresh) in host panel
- [x] **2L** Frontend: single "Submit all bids" button in team panel; one input per slot A-E; running total; eliminated teams can bid
- [x] **2M** Reveal design: after resolution, ALL teams see every card's title/effect plus who won each slot and for how much (`get_round3_results` returns slot_position, winner, amount)

## Round 3 - Frontend

- [x] **2I** `Round3HostPanel.tsx` - 5 draft cards (was 4); slot dropdown A-E per card; all `allFour` → `allFive`
- [x] **2J** `Round3TeamPanel.tsx` - slot labels A-E instead of card numbers; hide title/effect when null
- [x] **2K-partial** `HostDashboard.tsx` - new CardManager section: create/edit/delete cards at any time before Round 3; cards locked once bidding opens
- [ ] **2K-remaining** `Round3HostPanel.tsx` - wire slot dropdown to `assign_round3_slot` RPC; show `current_highest_bid` and `bid_count` per card during bidding
- [ ] **2L** `Round3TeamPanel.tsx` - replace 5 per-card save buttons with single "Submit all bids" button; one input per slot A-E; running total; remaining balance = `coin_balance - sum(entered bids)`; calls `submit_round3_bids`; teams can resubmit until bidding closes

---

## Misc - Frontend (no DB needed)

- [x] **3A** `WaitingRoom.tsx` - elimination banner
- [x] **3B** `WaitingRoom.tsx` - status indicator shows correct round state (Round 2, Round 3)
- [ ] **3C** `HostDashboard.tsx` - better empty states for settled bets and teams list sections
- [ ] **3D** `index.css` - remove duplicate CSS blocks (same rules appended 6+ times)

---

## Work Progress

### Already Done
- [x] Auth page tab highlight bug fixed
- [x] Global CSS rule removed that gold-highlighted first button in every section
- [x] All RPC names corrected to match DB (7 functions were misnamed)
- [x] Missing RLS policies added (teams UPDATE/DELETE, round2_matches INSERT/UPDATE, round2_predictions INSERT, game_rounds INSERT/UPDATE, team_bets INSERT)
- [x] Logout button added to host dashboard and team waiting room
- [x] Coin distribution fixed (was silently blocked by missing UPDATE RLS policy)
- [x] README rewritten
- [x] Elimination banner added to WaitingRoom
- [x] Round3HostPanel: 4 → 5 draft cards; slot dropdown A-E; all `allFour` → `allFive`; slot labels in display
- [x] Round3TeamPanel: slot labels A-E; title/effect hidden when null
- [x] Round 2 DB: `round2_staking_open` column, updated `start_round2`, new `close_round2_staking`, updated `place_round2_prediction`
- [x] Round 2 Frontend: staking grid, elimination banner, staking-closed state, "Start matchups" button, status indicator
- [x] Round 3 DB: `create_round3_card` updated (1-5, hidden, anytime); new `update_round3_card` and `delete_round3_card` RPCs; `open_round3_auction` count 4→5
- [x] Round 3 Frontend: CardManager in HostDashboard - create/edit/delete cards before Round 3
- [x] Dev: `dev_reset_all_rounds` RPC + button in header
- [x] WaitingRoom status indicator updated for all round states
- [x] CardManager: single "SAVE ALL CARDS" button replaces per-card saves
- [x] Security: dropped unused RLS-less tables (`matches`, `match_predictions`, `game_audit_logs`)
- [x] Security: `update_updated_at` search_path fixed; resolve_round3_auction count 4 → 5

### Round 3 - Remaining
- [x] **2B-remaining** DB: `open_round3_auction` - validate slot_positions
- [x] **2D** DB: add `slot_position` to `auction_cards`
- [x] **2E** DB: new `assign_round3_slot` RPC (host-only, swap-based reorder)
- [x] **2E-frontend** CardManager: slot dropdown A-E per saved card, wired to `assign_round3_slot`
- [x] **2F** DB: update `get_round3_cards` - hide titles, add bid aggregates, allow eliminated teams
- [x] **2G** DB: new `submit_round3_bids` RPC
- [x] **2H** DB: RLS on `auction_bids`
- [x] **2K-remaining** Frontend: live bid stats in host panel
- [x] **2L** Frontend: single "Submit all bids" button in team panel
- [x] **2M** Reveal: all teams see who won and what they won after resolution

### Misc - Remaining
- [x] **3C** HostDashboard better empty states (teams list, settled bets, pending bets)
- [x] **3D** index.css duplicate block cleanup (736 → ~420 lines, one copy of each block)

### Misc - Remaining
- [ ] Manual: enable leaked password protection (Supabase dashboard → Authentication)
- [ ] Full test checklist run (see below)

---

## Test Checklist

- [ ] Teams cannot see card titles/effects via screen, network, or Realtime before reveal
- [ ] A team's total across 5 bids never exceeds its balance
- [ ] Editing bids and resubmitting updates `current_highest_bid` and `bid_count` live for other teams
- [ ] A team that wins nothing ends with original coins
- [ ] A team that wins two cards pays exactly the two winning amounts
- [ ] A tie blocks resolve until host picks winner
- [ ] Slot order cannot change once bidding opens
- [ ] Round 3: partial bid submission fails entirely - all or nothing
- [ ] Round 2: stake deducted on submission, cannot be edited
- [ ] Round 2: staking closes for all teams when host clicks "Start matchups"
- [ ] Round 2: winner's backers receive stake + 5; loser's backers lose the stake
- [ ] Round 2: undoing a match restores team, removes banner in real time
- [ ] Settling or undoing the same match twice never double-pays
- [ ] Eliminated teams can bid in Round 3
- [ ] Host sees real card titles at all times; teams see null until reveal
