# COINSPIRACY 2026 - Implementation Checklist

> Status: READY - all questions answered.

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

- [ ] **1A** Add `round2_staking_open boolean DEFAULT false` column to `events` table
- [ ] **1B** Update `start_round2` RPC to also set `round2_staking_open = true`
- [ ] **1C** New RPC `close_round2_staking(p_event_id)` - host-only, sets flag to false, rejects if not round2
- [ ] **1D** Update `place_round2_prediction` RPC - reject if `round2_staking_open = false`

## Round 2 - Frontend

- [x] **1E** Elimination banner in `WaitingRoom.tsx` - full width, shown when team is eliminated, disappears on undo
- [ ] **1F** Replace old Round 2 prediction UI in `WaitingRoom.tsx` with staking grid - team boxes, pick one, enter amount, lock in
- [ ] **1G** `WaitingRoom.tsx` - grid read-only when `round2_staking_open = false`, show staking-closed message
- [ ] **1H** `HostDashboard.tsx` - "Start matchups" button while `round2_staking_open = true`, calls `close_round2_staking`
- [ ] **1I** `HostDashboard.tsx` - staking status indicator (open/closed) in Round 2 section

---

## Round 3 - DB

- [ ] **2A** Update `create_round3_card` - card_number range 1-4 → 1-5; set `is_revealed = false` on insert
- [ ] **2B** Update `open_round3_auction` - count check 4 → 5; validate all 5 cards have a slot_position set
- [ ] **2C** Update `resolve_round3_auction` - count check 4 → 5
- [ ] **2D** Add `slot_position integer` column to `auction_cards` with unique constraint on `(event_id, slot_position)`
- [ ] **2E** New RPC `assign_round3_slot(p_event_id, p_card_id, p_slot_position)` - host-only, rejects if bidding already open
- [ ] **2F** Update `get_round3_cards` RPC - hide `title`/`effect` from teams when `is_revealed = false`; add `current_highest_bid` and `bid_count` aggregates; allow eliminated teams
- [ ] **2G** New RPC `submit_round3_bids(p_event_id, p_bids jsonb)` - replaces per-card `submit_round3_bid`; takes all 5 slots as `[{card_id, amount}]`; validates each non-empty bid meets min_bid; validates total <= balance; replaces all previous bids atomically; allows eliminated teams; no coin deduction
- [ ] **2H** Add RLS policies to `auction_bids` - teams read own bids only; host reads all

## Round 3 - Frontend

- [x] **2I** `Round3HostPanel.tsx` - 5 draft cards (was 4); slot dropdown A-E per card; all `allFour` → `allFive`
- [x] **2J** `Round3TeamPanel.tsx` - slot labels A-E instead of card numbers; hide title/effect when null
- [ ] **2K** `Round3HostPanel.tsx` - wire slot dropdown to `assign_round3_slot` RPC; show slot as locked once bidding opens; show `current_highest_bid` and `bid_count` per card during bidding
- [ ] **2L** `Round3TeamPanel.tsx` - replace 5 per-card save buttons with single "Submit all bids" button; one input per slot A-E; running total; remaining balance = `coin_balance - sum(entered bids)`; calls `submit_round3_bids`; teams can resubmit until bidding closes

---

## Misc - Frontend (no DB needed)

- [x] **3A** `WaitingRoom.tsx` - elimination banner
- [ ] **3B** `WaitingRoom.tsx` - status indicator shows correct round state (Round 2, Round 3) not just "WAITING FOR HOST"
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

### Round 2 - Next Up
- [ ] **1A** DB: add `round2_staking_open` to `events`
- [ ] **1B** DB: update `start_round2` RPC
- [ ] **1C** DB: new `close_round2_staking` RPC
- [ ] **1D** DB: update `place_round2_prediction`
- [ ] **1F** Frontend: staking grid in WaitingRoom
- [ ] **1G** Frontend: grid read-only when staking closed
- [ ] **1H** Frontend: "Start matchups" button in HostDashboard
- [ ] **1I** Frontend: staking status indicator in HostDashboard

### Round 3 - Next Up
- [ ] **2A** DB: `create_round3_card` - range 1-5, `is_revealed = false`
- [ ] **2B** DB: `open_round3_auction` - count 5, validate slot_positions
- [ ] **2C** DB: `resolve_round3_auction` - count 5
- [ ] **2D** DB: add `slot_position` to `auction_cards`
- [ ] **2E** DB: new `assign_round3_slot` RPC
- [ ] **2F** DB: update `get_round3_cards` - hide titles, add bid aggregates, allow eliminated teams
- [ ] **2G** DB: new `submit_round3_bids` RPC (atomic, all-or-nothing, all 5 slots)
- [ ] **2H** DB: RLS on `auction_bids`
- [ ] **2K** Frontend: wire slot dropdown; lock on bidding open; live bid stats in host panel
- [ ] **2L** Frontend: single "Submit all bids" button; running total; remaining balance

### Misc - Pending
- [ ] **3B** WaitingRoom status indicator for Round 2 / Round 3
- [ ] **3C** HostDashboard better empty states
- [ ] **3D** index.css duplicate block cleanup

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
