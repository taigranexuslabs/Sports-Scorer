# SportsScorer

Expo Go prototype for the SportsScorer cricket scoring flow.

## Run on a phone with Expo Go

1. Install [Expo Go](https://expo.dev/go) on your iOS or Android phone.
2. Open a terminal in this folder:

   ```powershell
   cd "G:\All Projects\Websites Projects\Complete Projects\Taigra Nexus Labs\Sports Scrorer\sports-scorer"
   ```

3. Start the development server:

   ```powershell
   npm install
   npx expo start
   ```

4. Scan the QR code shown in the terminal with Expo Go. Keep your phone and computer on the same Wi-Fi network. If your network blocks local connections, try `npx expo start --tunnel`.

## Included in this prototype

- Pre-match setup for tournament, venue/date, teams and squads, T10/T20/ODI/custom overs, toss decisions, and opening players; limited-overs scoring supports two innings and a chase target.
- Ball-by-ball runs, wides, no-balls, byes, leg-byes, wickets, bowler changes, and undo.
- Local match save/restore on the device.
- Native share-sheet summary and a sync-status screen.

Scores are stored locally only. Authentication, cloud sync, public score pages, tournament administration, and OBS/broadcast overlays need a backend and are not connected in this Expo Go prototype.

## Monorepo layout

The PDF architecture is represented in the workspace folders:

- `apps/scorer` - phone scoring PWA screens
- `apps/dashboard` - tournament administration screens
- `apps/overlay` - OBS score bar
- `apps/public` - public match and tournament pages
- `apps/api` - REST and realtime backend boundary
- `packages/engine` - pure cricket rules
- `packages/shared` - shared types and constants
- `packages/ui` - shared interface components
- `packages/overlay-kit` - score bar components and looks
- `supabase/migrations` - database migrations
- `supabase/functions` - optional edge functions

## Supabase setup

1. Copy `.env.example` to `.env`.
2. Add `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
3. Apply [supabase/migrations/20261209000000_initial_schema.sql](./supabase/migrations/20261209000000_initial_schema.sql).
4. Deploy `supabase/functions/events` and `supabase/functions/overlay-session`.
5. Restart Expo with `npm start`.

Without Supabase environment variables, the app continues to run in local-demo mode.

## Broadcast control

The home and scoring screens now open the Broadcast Control screen. It includes:

- Device camera preview, front/back switching, frame capture and local recording
- YouTube, Facebook and custom RTMP destination fields
- Multiple camera/device cards
- Five score overlay looks: Standard, Strip, Pavilion, Neon and Classic
- Midnight, Cricket Blue and Broadcaster dashboard themes
- Team A, Team B, tournament and sponsor logo uploads, shown in the scoreboard preview
- Visual mini-previews for all five scoreboard styles and each dashboard theme
- Full match preview scenes for live score, over summary and result card
- Sponsor ticker, match clock and required run-rate toggles
- Full live match preview with a bottom broadcast scoreboard

The app now includes a native H.264/AAC RTMP publisher for YouTube, Facebook and custom RTMP destinations, with adaptive bitrate and reconnect handling. It targets 1080p and requires an Android or iOS development/production build; Expo Go does not include the native publisher. Configure the destination URL and stream key in Broadcast Control.

The current publisher sends camera video only. Score graphics remain a local preview and are not yet composited into the outgoing video; device-verified 4K capture and automatic resolution fallback are also not implemented. Multi-device transport and cloud logo storage still require the production backend.
# Sports-Scorer
