# COINSPIRACY — Puzzles 2026

A live game-show web app for running **COINSPIRACY**, a multi-round coin-betting competition played in a room with a single host and multiple competing teams.

## What it does

Teams register with a team name and password (no email required), receive a starting coin balance, and compete across three rounds. The host controls the game from a separate dashboard — opening rounds, settling outcomes, and managing teams in real time.

All state is live-synced via Supabase Realtime, so every team's screen updates the moment the host takes an action.

## Rounds

**Round 1 — Trust Your Gut**
Teams pick a difficulty tier (Easy ×2, Medium ×3, Hard ×4) and bet coins on a challenge. The host manually marks each bet won or lost, and coin balances update accordingly.

**Round 2 — Friendship Ends Here**
The host creates head-to-head matchups between teams. Teams predict which side will win and stake coins on it. The host declares a winner; the losing team is eliminated and correct predictors earn a bonus.

**Round 3 — Blind Card Auction**
The host creates four power-up cards with visible titles and effects. Teams submit secret bids. After the host closes bidding, all bids are revealed simultaneously, the highest bidder wins each card, and only winning bids are deducted.

## Tech stack

- **React 19** + **TypeScript** + **Vite**
- **Tailwind CSS v4**
- **Supabase** — Postgres database, Auth, Edge Functions, Realtime subscriptions
- Custom team auth via a Supabase Edge Function (`puzzles-auth`) — teams log in with a team name and password, no email or OTP

## Running locally

1. Clone the repo and install dependencies:
   ```bash
   npm install
   ```

2. Create a `.env` file at the project root:
   ```
   VITE_SUPABASE_URL=your_supabase_project_url
   VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
   ```

3. Start the dev server:
   ```bash
   npm run dev
   ```

## Host access

The host email is hardcoded in `src/contexts/AuthContext.tsx`. Update `HOST_EMAILS` to your own email before deploying. The host account must be created directly in Supabase Auth.
