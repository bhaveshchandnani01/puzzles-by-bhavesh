# Planned Changes

## 1. Hardcoded cards in CardManager (`src/pages/HostDashboard.tsx`)

**Current:** CardManager shows blank text inputs for Title, Effect, Rules, Min bid per card, plus a "SAVE ALL CARDS" button.

**Change:** Remove all draft input forms and the `saveAllCards` function. Replace with a one-click "CREATE ALL 5 CARDS" button that creates these fixed cards:

| Card # | Title | Effect |
|--------|-------|--------|
| 1 | Hint | Reveals one fact about the puzzle of your choice. |
| 2 | Memory Curse (poison) | For the first 45 seconds, the affected player may not use their slip or pen. At the next bell, normal station rules apply. |
| 3 | Head Start | Your team enters the rotation 45 seconds early. |
| 4 | Freeze Card | Freeze a rival team for the first 45 seconds of Round 4. A frozen player may not flip, read, write on, or solve the station sheet during the Freeze period. |
| 5 | Shield Card | Cancels a Freeze against you. |

All 5 get min_bid = 1 on creation. The host can still EDIT (to change min bid or rules) and DELETE each card after creation. If some cards already exist, the button only creates the missing ones.

**Variables removed:** `drafts`, `setDrafts`, `blankDraft`, `saveAllCards`
**Variables added:** `DEFAULT_CARDS` constant (array of 5 objects), `createDefaultCards` function

---

## 2. Slot dropdown stays (no change)

The slot dropdown (A–E) next to each saved card already works via `assign_round3_slot`. No change needed here — point 2 of the request is already implemented.

---

## 3. Balance guard on bids (`src/components/Round3TeamPanel.tsx`)

**Current:** `enteredTotal > balance` is only checked when SUBMIT ALL BIDS is clicked. A team can type any numbers into inputs; there is no live check. The combined total can silently exceed the balance.

**Change:**
- Replace raw `setAmounts` in each input's `onChange` with a `setBidAmount(cardId, value)` helper that:
  - Computes the prospective combined total (new value for this card + current amounts for all others)
  - If prospective total > balance, shows an error immediately and **does not update the amount** (keystroke is rejected)
  - If fine, clears the error and updates the amount
- The `max` attribute on each input is set to `balance` (browser-level guard as well)
- The balance summary line turns red when `enteredTotal > balance` (shouldn't happen with the above, but defensive)
- SUBMIT ALL BIDS button is disabled when `overBudget` is true

---

## 4. Lock UI after submitting (`src/components/Round3TeamPanel.tsx`)

**Current:** After submitting, `message` shows "All bids saved. You can edit and resubmit..." but all five inputs stay visible. The team can keep typing and hit SUBMIT again. There is no clear visual indication that bids are locked.

**Change:**
- Add `hasSubmitted` derived value: `cards.some(card => card.own_bid != null)`
- When `biddingOpen && hasSubmitted`:
  - Hide all bid inputs (the `waiting-bet-input` divs)
  - Hide the SUBMIT ALL BIDS button
  - Show a "BIDS LOCKED" banner: "Your bids are submitted and locked. Waiting for the host to close bidding."
- Each card still shows "Your bid: X coins" (the `own_bid` line) so the team can see what they placed
- The 3s polling continues so live bid stats and eventual results still update

---

## Files changed

| File | What changes |
|------|-------------|
| `src/pages/HostDashboard.tsx` | CardManager: remove draft forms, add DEFAULT_CARDS + createDefaultCards |
| `src/components/Round3TeamPanel.tsx` | Balance guard on input, lock UI after submit |

## No DB changes needed

All backend validation for the balance (`submit_round3_bids` checks `v_total > v_team.coin_balance`) and the card creation (`create_round3_card`) are already in place.
