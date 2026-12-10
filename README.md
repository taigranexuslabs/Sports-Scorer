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

Scores are saved on-device. Live OBS/PRISM Desktop overlays use the standalone backend described below.

## Monorepo layout

The PDF architecture is represented in the workspace folders:

- `apps/scorer` - phone scoring PWA screens
- `apps/dashboard` - tournament administration screens
- `apps/overlay` - OBS score bar
- `apps/public` - public match and tournament pages
- `server` - standalone REST backend for mobile and web clients
- `packages/engine` - pure cricket rules
- `packages/shared` - shared types and constants
- `packages/ui` - shared interface components
- `packages/overlay-kit` - score bar components and looks
- `supabase/migrations` - database migrations
- `supabase/functions` - optional edge functions

## Local backend (temporary)

The standalone REST backend lives in `server/` and stores overlay sessions in `server/data/overlay-sessions.json`. That data file is ignored by Git. For repo-local testing it serves the Browser Source page at `http://localhost:4310/overlay`. The API is isolated in `server/` and can be hosted separately later; host the overlay page separately too, and set `EXPO_PUBLIC_OVERLAY_BASE_URL` to that page's URL.

1. In the repository root, start the backend:

   ```powershell
   npm run backend
   ```

2. Check `http://localhost:4310/health`, then start Expo in a second terminal:

   ```powershell
   npx expo start
   ```

Stop the backend with Ctrl+C. `npm run backend:start` runs it without watch mode. No extra environment variables are needed when Expo and OBS/Prism run on the same computer.

The default server binds to `127.0.0.1`. To score from a physical phone on the same Wi-Fi, set the backend host to the computer's LAN interface and use the computer's LAN IP in both `.env` URLs. In a separate PowerShell terminal:

```powershell
$env:HOST="0.0.0.0"
npm run backend
```

For example, add `EXPO_PUBLIC_BACKEND_URL=http://192.168.1.20:4310` and `EXPO_PUBLIC_OVERLAY_BASE_URL=http://192.168.1.20:4310/overlay` to your existing `.env`, replacing the IP with the computer's actual address. Restart Expo after changing `.env`. On a phone, `localhost` means the phone itself, not the computer. `.env.example` shows the default localhost values.

The REST API is shared by the mobile app and the future desktop web client:

- `GET /health`
- `POST /api/overlay-sessions` creates a read link and a separate scorer write token.
- `PUT /api/overlay-sessions/:sessionId` publishes an updated score.
- `POST /api/overlay-sessions/:sessionId/assets/:assetKey` uploads a private team or sponsor logo.
- `GET /api/overlay-sessions/:sessionId/assets/:assetKey?token=...` serves a logo to the overlay page.
- `POST /api/overlay/read` reads the score using the link token.
- `DELETE /api/overlay-sessions/:sessionId` revokes the link.

This JSON-file backend is for local development only. Binding it to `0.0.0.0` exposes it to devices on your network; use it only on a trusted network. The existing `supabase/` schema and Edge Function are a separate cloud deployment path for later.

## Broadcast control

Broadcast Control has separate OBS Studio and PRISM Desktop choices. Each uses the same private, read-only Browser Source URL; add that URL as a Browser Source in the selected desktop encoder, then capture video and configure YouTube output there. SportsScorer does not encode or send camera video.

The URL is a bearer link: anyone who has it can view the score until it expires after seven days or the scorer revokes it in the app. Score updates are written to the local backend, and the overlay page polls for changes.

The Overlay Graphics editor offers six match-specific broadcast looks: Sky Blue, Midnight, Stadium Live, Champion Gold, Redline, and Ice Blue. Select a look from its visual preview, edit display names and match details, and add match, team, or sponsor logos. Changes sync to the live overlay. Image files are uploaded to the private overlay session so the encoder can load them from the backend; local phone file paths are not used in the Browser Source. Revoke the link to make both the score and its images inaccessible.

The overlay is a transparent 1920 × 1080 page. The match name and logo sit in a separate badge at the top left; the lower bar displays both teams, the live score, overs, batter details, and run rate. Sponsor logos have a dedicated side panel on wide layouts and move to a full-width row on narrow screens.

### Remote-control OBS or PRISM Desktop

The Broadcast Control screen can connect to OBS Studio or PRISM Desktop over the OBS WebSocket protocol. In the encoder, open **Tools > WebSocket Server Settings**, enable the server, keep authentication enabled, and set a password. The default WebSocket port is `4455`.

On the phone, use the computer's Wi-Fi IPv4 address (not `localhost`), port `4455`, and the WebSocket password. Keep the phone and computer on the same trusted Wi-Fi network. The app remembers the host and port but does not save the password.

Once connected, SportsScorer can switch program scenes, show or hide sources in the active scene (including cameras and graphics), mute or unmute the encoder's global microphone and desktop-audio inputs, and start or stop streaming. Scene/source names and stream output are configured in OBS or PRISM Desktop.

This remote control does not connect to PRISM Live Studio Mobile; control its camera and stream in the PRISM app. Do not expose the OBS WebSocket port to the public internet.
# Sports-Scorer
