# Live Scoring App: Screens, UX, UI and Broadcast Graphics Spec

Companion to the architecture document. That document explains how the system works; this one explains how every screen and TV board **looks, behaves and connects** to it.

Scope: cricket first (as in the SportsScorer reel), built so other sports can reuse the same screens.

---

## Contents

0. How to read this spec
1. Product principles
2. Design system (tokens, type, motion, canvas rules)
3. App map and how screens connect to the existing system
4. The graphics engine: scenes, triggers, payloads
5. Before the match: live customisation (Match Setup Wizard and Overlay Studio)
6. Scorer app screens (phone)
7. Broadcast graphics catalogue (everything the viewer sees on stream)
8. Director console (the premium control room)
9. Dashboard screens (organizer web)
10. Public viewer pages
11. Premium and extraordinary features
12. UX rules: states, accessibility, performance budgets
13. Delivery phases and priority
14. Checklist

Wireframes use monospace boxes. They show **layout and hierarchy**, not final pixels.

---

## 0. How to read this spec

| Term | Meaning |
| --- | --- |
| **Scorer** | The person tapping runs on a phone |
| **Director** | The person who fires TV graphics (can be the same person in small events) |
| **Overlay** | The transparent web page loaded in OBS, vMix or Prism Live |
| **Graphic** | One visual element on the overlay (score bar, wicket card, result board) |
| **Scene** | The set of graphics that are allowed on screen at one time (Live, Break, Result) |
| **Look** | A visual theme for all graphics (Standard, Strip, Pavilion, or your own) |
| **Brand kit** | Logos, colors, fonts and sponsors saved once and reused across tournaments |
| **MVP / P2 / P3** | Build priority: first release, second release, later |

---

## 1. Product principles

1. **Scoring never waits.** The keypad updates instantly from local rules; the network follows.
2. **The stream is sacred.** The overlay must never show an error, a spinner or a blank frame. If data is late, it holds the last good picture.
3. **Two taps for the common case.** A single, a boundary, a dot ball: one tap. Everything unusual (wicket, extras, penalty) is at most three taps.
4. **Preview before air.** Any graphic can be previewed privately before the audience sees it.
5. **Looks like TV, costs like free.** Graphics are template-driven, so a village tournament gets a broadcast-grade look with no designer.
6. **Everything is a setting, nothing is hard-coded.** Colors, logos, fonts, language, which boards appear, how long they stay: all saved in a theme JSON (section 5.6).
7. **One source of truth.** The overlay, public page and exports all read the same match state. There is no second copy to get out of sync.

---

## 2. Design system

### 2.1 Canvas rules for broadcast output

| Rule | Value |
| --- | --- |
| Reference canvas | **1920 x 1080** (16:9). Everything is authored here and scaled to fit |
| Other outputs | 3840 x 2160 (same layout, scaled), **1080 x 1920** vertical (for Reels, Shorts, TikTok), 1080 x 1080 square (social cards) |
| Safe margin | Keep all important content at least **5% in from every edge** (96 px horizontally, 54 px vertically on the reference canvas). Many TVs and platforms crop the edges |
| Background | Fully transparent. No page background, no scrollbars |
| Bottom bar zone | Height **96 to 140 px** at the bottom safe margin; score bar sits here |
| Top-left zone | Tournament logo and "LIVE" tag |
| Top-right zone | Sponsor slot and clock or "presented by" |
| Center | Reserved for full-screen boards (result, scorecard, points table) which dim the video behind them |
| Frame rate | Animations target 60 fps; the page must still look correct at 30 fps capture |

### 2.2 Color tokens

The app UI and the overlay use the same token names, so a theme change updates everything.

```css
:root {
  /* Surfaces */
  --bg-app:        #0B1020;   /* app background (dark first) */
  --surface-1:     #121A30;   /* cards */
  --surface-2:     #1A2440;   /* raised, inputs */
  --stroke:        #2A3558;   /* borders */

  /* Text */
  --text-1:        #F4F7FF;
  --text-2:        #A9B4D0;
  --text-3:        #6F7BA0;

  /* Brand and meaning */
  --accent:        #FF6B2C;   /* primary action, "live" highlights */
  --accent-2:      #FFC53D;   /* gold, milestones, awards */
  --good:          #22C55E;   /* wicket taken for fielding side, good news */
  --danger:        #EF4444;   /* wicket, undo, destructive */
  --info:          #3B82F6;   /* links, neutral highlights */

  /* Runs */
  --run-0:  var(--surface-2);   /* dot */
  --run-1:  #2F6BFF;            /* 1, 2, 3 */
  --run-4:  #22C55E;            /* four */
  --run-6:  #FFC53D;            /* six */
  --run-w:  #EF4444;            /* wicket */
  --run-x:  #A855F7;            /* extras: wide, no ball, bye, leg bye */

  /* Team colors come from the match, not from this file */
  --team-a: #1D4ED8;
  --team-b: #DC2626;
}
```

**Team color rules (important for TV):**

- The app picks each team's primary color from the logo or from the organizer.
- It runs an automatic **contrast check**: text on the team color must reach at least 4.5:1. If not, it switches text to black or white and warns the organizer.
- If both teams have similar colors (distance below a threshold), the app suggests alternates and offers a one-tap "away color".

### 2.3 Typography

| Role | Font (open licence) | Use |
| --- | --- | --- |
| Numbers and scores | **Barlow Condensed** or **Oswald**, weights 600 to 700, tabular numerals | Score, overs, run rate: digits must not jump width as they change |
| Names and labels | **Inter** or **Barlow** | Player names, tags |
| Devanagari (Hindi, Nepali) | **Noto Sans Devanagari** | All text when language is Hindi or Nepali |
| Fallback | System UI fonts | Only for the scorer app, never the overlay |

Overlay type scale on the 1920 x 1080 canvas:

| Style | Size | Weight | Used for |
| --- | --- | --- | --- |
| Score hero | 64 to 72 px | 700 | `145/3` on the bar |
| Title | 40 px | 700 | Board titles |
| Name | 30 to 34 px | 600 | Batter and bowler names |
| Body | 24 to 26 px | 500 | Stats rows |
| Caption | 18 to 20 px | 500 | Labels such as "RUN RATE" |

Rules: never go below **18 px** on the 1080p canvas (unreadable on phones watching the stream). Use **tabular numbers** for every changing number. Truncate long names with an ellipsis at a fixed width, and offer a "short name" field per player (for example "R. SHARMA") so truncation is a choice, not an accident.

### 2.4 Spacing, shape and elevation

- Spacing scale: 4, 8, 12, 16, 24, 32, 48 (multiples of 4).
- Corner radius: 12 px for cards, 999 px for pills and ball dots, 0 to 8 px for TV bars (themes can change this).
- Overlay graphics use **flat fills and thin lines**, no heavy shadows or blurs (they cost frame time in OBS).
- Phone app: tap targets at least **48 x 48 dp**; the main keypad uses 64 dp or more.

### 2.5 Motion

| Motion | Duration | Easing | Notes |
| --- | --- | --- | --- |
| Graphic enters | 300 to 400 ms | ease-out (cubic-bezier 0.2, 0.8, 0.2, 1) | Slide plus fade |
| Graphic exits | 200 to 300 ms | ease-in | Faster out than in |
| Number change | 250 ms | ease-out | Old value slides up, new slides in from below |
| Ball dot appears | 150 ms | spring | Small pop |
| Boundary 4 / 6 burst | 900 to 1200 ms | ease-out | Accent color sweep plus text |
| Wicket card | 500 ms in, hold 5 to 7 s | ease-out | Red accent |
| Idle | none | none | **Nothing animates when nothing changes** (saves CPU) |

Rules: animate only `transform` and `opacity`. Respect a `reducedMotion` flag (organizer setting) that replaces slides with simple fades. Never loop animations on the live bar; endless loops waste CPU on the streamer's PC.

### 2.6 Iconography and imagery

- One icon set, 24 px grid, 2 px stroke (Lucide or Phosphor).
- Team and tournament logos: PNG or SVG with transparency, minimum 512 px, converted to WebP, and automatically trimmed.
- Player photos (optional, P2): square crop, face-aware, 400 px.
- Sponsor logos: monochrome version preferred; the app generates a white and a dark variant.

---

## 3. App map and how screens connect to the existing system

### 3.1 Apps and who uses them

| App | Users | Device | Role in the system |
| --- | --- | --- | --- |
| **Scorer app** | Scorer, director | Phone (PWA, later native) | Writes ball events; fires graphics |
| **Director console** | Director, producer | Tablet or laptop browser | Fires and previews graphics, runs scenes (P2) |
| **Dashboard** | Organizer, admin | Laptop browser | Tournaments, teams, brand kit, sponsors, looks |
| **Overlay** | Streaming software | Browser source in OBS and similar | Draws graphics; read-only |
| **Public pages** | Viewers | Any phone | Live score, scorecard, tables |

### 3.2 Navigation map

```
                        +------------------+
                        |      Login       |
                        +--------+---------+
                                 |
                        +--------v---------+
                        |       Home       |  my matches, tournaments, quick start
                        +----+--------+----+
                             |        |
              +--------------v+      ++--------------------+
              | Match Setup   |      |  Tournament (dash)   |
              | Wizard (5.1)  |      |  teams, fixtures,    |
              +------+--------+      |  brand kit, tables   |
                     |               +----------------------+
              +------v--------+
              | Overlay Studio|  pick look, colors, logos, preview (5.2)
              +------+--------+
                     |
              +------v--------+      +--------------------+
              |  Scoring      +----->+ Wicket / Extras /  |
              |  screen (6.2) |      | Bowler sheets      |
              +--+---+---+----+      +--------------------+
                 |   |   |
        +--------+   |   +-----------+
        |            |               |
+-------v-----+ +----v--------+ +----v-----------+
| Go Live /   | | Director    | | Innings break  |
| overlay link| | quick panel | | and Result     |
+-------------+ +-------------+ +----------------+
```

### 3.3 How the screens use the existing endpoints and channels

This is the wiring between the screens in this spec and the architecture document. Nothing here needs a new kind of infrastructure.

| Screen or feature | Reads | Writes | Realtime |
| --- | --- | --- | --- |
| Match Setup Wizard | `GET /v1/tournaments/:id`, teams, players, brand kit | `POST /v1/matches`, `PATCH /v1/matches/:id/config` | none |
| Overlay Studio | match config, theme JSON | `PUT /v1/matches/:id/theme`, `POST /v1/matches/:id/overlay-token` | Private preview channel `preview:{id}` |
| Scoring screen | match state (once) | `POST /v1/matches/:id/events`, `POST .../undo` | `scorer:{id}` for lock status |
| Director controls | match state, graphics queue | `POST /v1/matches/:id/graphics` (new) | Broadcast on `match:{id}` event `gfx` |
| Overlay page | token exchange once, full state once | none | Subscribe to `match:{id}` |
| Public page | `GET /v1/public/matches/:slug` (CDN cached) | none | Optional subscribe, read-only |
| Result, scorecard, tables | computed from `ball_events` | none | none (cached) |

**New things this spec adds to the earlier architecture** (small, additive):

1. A `theme` JSON per match (and per tournament as a default) stored in `matches.theme` and `tournaments.theme`.
2. A `brand_kits` table (logos, colors, fonts, sponsors) owned by an organization.
3. A `graphics_events` table (append-only) recording every manual or automatic graphic trigger, for audit and replays.
4. One new broadcast event type, `gfx`, next to the existing `diff` event, on the same `match:{id}` channel.
5. A `preview:{id}` channel so the director can see a graphic privately before it goes to air.

```sql
create table brand_kits (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  name text not null,
  tokens jsonb not null,             -- colors, fonts, radius (section 5.6)
  logos jsonb not null default '{}', -- { tournament, org, teamDefaults }
  sponsors jsonb not null default '[]'
);

create table graphics_events (
  id bigserial primary key,
  match_id uuid not null references matches on delete cascade,
  graphic text not null,             -- 'wicket_card', 'result_board', ...
  mode text not null check (mode in ('auto','manual')),
  payload jsonb not null default '{}',
  by_user uuid references auth.users,
  at timestamptz default now()
);
```

---

## 4. The graphics engine: scenes, triggers, payloads

Every board in section 7 follows the same contract. Build this once, and adding a new board becomes "write a component and a trigger rule".

### 4.1 Scenes

A **scene** decides which graphics may appear.

| Scene | When | Always visible | Can appear on demand |
| --- | --- | --- | --- |
| `pre_match` | Before toss | Starting-soon screen | Team sheets, match preview |
| `live` | Ball in play | Score bar, tournament bug | Batter card, bowler card, wicket, milestones, partnership, target |
| `break` | Over break, drinks, rain | Score bar (minimised) | Over summary, stats boards, sponsors, polls |
| `innings_break` | Between innings | Innings summary board | Target card, leaders, scorecard |
| `result` | Match over | Result board | Player of the match, scorecard, points table |
| `off_air` | Stream down | Nothing, or "be right back" | None |

### 4.2 Triggers

Each graphic has a **trigger mode**:

- **Auto**: the engine decides from the match state (for example, a wicket event fires the wicket card).
- **Manual**: only the director fires it.
- **Both**: auto by default, with a switch per tournament and a manual override.

Auto rules are plain data, so organizers can change them without code:

```json
{
  "autoRules": [
    { "when": "event.type == 'wicket'",           "show": "wicket_card",   "holdMs": 6000 },
    { "when": "event.runs == 4",                  "show": "boundary_burst","holdMs": 1500, "variant": "four" },
    { "when": "event.runs == 6",                  "show": "boundary_burst","holdMs": 1800, "variant": "six" },
    { "when": "batter.runs crosses 50 or 100",    "show": "milestone_card","holdMs": 5000 },
    { "when": "over.completed",                   "show": "over_summary",  "holdMs": 6000, "optional": true },
    { "when": "innings.ended",                    "scene": "innings_break" },
    { "when": "match.completed",                  "scene": "result" }
  ],
  "cooldownMs": 3000,
  "maxQueue": 3
}
```

**Queue rules (stops the screen from getting cluttered):**

- Only one *major* board (wicket, milestone, partnership, etc.) at a time. Others wait in a queue.
- If the queue is longer than `maxQueue`, the oldest low-priority item is dropped.
- A wicket always jumps the queue. A boundary burst never delays a wicket.
- A cooldown stops the same board from flashing repeatedly.
- The score bar itself is never blocked by any other graphic.

### 4.3 Payload contract

The overlay receives state diffs (already in the architecture) plus graphic commands:

```json
{
  "v": 4812,
  "type": "gfx",
  "action": "show",
  "graphic": "wicket_card",
  "variant": "default",
  "holdMs": 6000,
  "data": {
    "batter": { "name": "R. SHARMA", "runs": 34, "balls": 22, "fours": 3, "sixes": 2 },
    "dismissal": "c Kumar b Singh",
    "fallOfWicket": "3-87",
    "overs": "10.4"
  }
}
```

Rules:

- Data inside `gfx` messages is **self-contained**, so a graphic never has to look up anything while on air.
- The overlay applies `gfx` messages in order by `v`. A gap triggers a resync, same as score diffs.
- `action` is one of `show`, `hide`, `update`, `clear_all`.
- The overlay validates every message against a schema and ignores anything unknown (forward compatible).

### 4.4 Graphic component contract (for developers)

```ts
// packages/overlay-kit/src/types.ts
export interface Graphic<TData> {
  id: string;                      // 'wicket_card'
  category: 'bar' | 'card' | 'board' | 'fullscreen' | 'utility';
  priority: number;                // higher wins the queue
  defaultHoldMs: number | null;    // null = stays until hidden
  layer: 'base' | 'lower' | 'upper' | 'full';
  supports: Array<'16:9' | '9:16' | '1:1'>;
  render(data: TData, theme: Theme): JSX.Element;
  enter(el: HTMLElement): Animation;
  exit(el: HTMLElement): Animation;
}
```

Each look (Standard, Strip, Pavilion, custom) provides its own version of each graphic, or falls back to the Standard version. That keeps new looks cheap to add.

---

## 5. Before the match: live customisation

Two connected tools: the **Match Setup Wizard** (what is being played) and the **Overlay Studio** (how it looks on air). Both save into the match `config` and `theme`, and both can be reopened during the match. Changes during a live match apply **at a safe moment** (between balls), never mid-animation.

### 5.1 Match Setup Wizard (phone and web)

Six steps, one screen each. A progress bar shows steps; "Back" never loses data; everything autosaves as a draft.

```
+--------------------------------------+
|  <  New match            Step 1 of 6 |
|  [====----------------------------]  |
|                                      |
|  Match basics                        |
|                                      |
|  Tournament   [ Kumbharpara Premier v]|
|  Match name   [ Final                ]|
|  Format       ( T20 )( ODI )( Custom )|
|  Overs        [ - ]  15  [ + ]        |
|  Max per bowler  3 (auto)            |
|  Ball type    ( Leather )( Tennis )  |
|  Venue        [ Ground name        ] |
|  Date & time  [ 09 Dec  15:30     ]  |
|                                      |
|  > Advanced rules                    |
|                                      |
|  [            Continue             ] |
+--------------------------------------+
```

| Step | Fields | Smart helpers |
| --- | --- | --- |
| **1. Match basics** | Tournament (or friendly), match name or stage (Group, Quarter-final, Semi, Final), format preset, overs, venue, date and time, ball type | Format presets fill overs, powerplay and bowler limits. Last match's settings are one tap to copy |
| **Advanced rules** (collapsed) | Powerplay overs, max overs per bowler, free hit on no ball (on/off), wide and no-ball extra run (1 or custom), last-man-stands, super over rule, "retired batter may return", points rules inherited from tournament | Warns if rules disagree with tournament defaults |
| **2. Teams** | Pick team A and B from tournament, or create ad hoc: name, short name (3 to 4 letters), logo, primary and secondary color | Auto-picks colors from the logo; contrast check; "swap home and away colors" |
| **3. Squads and Playing XI** | Choose 11 (or custom) from the squad, order the batting line-up by drag, mark captain and wicketkeeper, add substitutes | Last match's XI preselected. Missing player: "add new player" inline. Player short names and optional photos |
| **4. Toss and start** | Toss winner, decision (bat or bowl), openers, opening bowler, who is scoring, who is directing | Winner and decision are two big buttons. The scorer picker lists members with the scorer role |
| **5. Broadcast package** | Look, colors, logos, sponsors, which boards to use, language, automation preset | Opens the **Overlay Studio** (5.2) with a live preview |
| **6. Review and go** | Checklist of everything, overlay link, test button | See below |

**Step 6 review screen**

```
+--------------------------------------+
|  <  Review                 Step 6 of 6|
|                                      |
|  RB Warriors  vs  Kalinga Warriors   |
|  Final · 15 overs · 15:30            |
|                                      |
|  [x] Teams and logos         OK      |
|  [x] Playing XI (11 + 11)    OK      |
|  [x] Toss and openers        OK      |
|  [x] Overlay look: Pavilion  OK      |
|  [!] Sponsor logo too small  Fix >   |
|  [x] Scorer: you             OK      |
|                                      |
|  Overlay link                        |
|  [ overlay.app/m/ab12cd...   ] [Copy]|
|  [ Send test graphic to stream ]     |
|                                      |
|  [        Start match (go live)    ] |
+--------------------------------------+
```

- "Send test graphic" fires a harmless "TEST" board so the streamer can confirm OBS is connected. It disappears after 5 seconds.
- Warnings never block starting: an organizer in a hurry can always press Start.
- Starting the match creates the scorer lock and flips status to `live`.

### 5.2 Overlay Studio (the live customiser)

Where the organizer designs the broadcast. Works on phone (stacked) and, best, on a laptop or tablet (three panels).

```
+---------------------------------------------------------------+
| Overlay Studio                  [Preview v]  [Revert] [Apply] |
+----------------+----------------------------+-----------------+
| SETTINGS       |       PREVIEW (16:9)       |  DEVICE VIEW    |
|                | +------------------------+ |  +-----------+  |
| > Look         | |  (stream picture or    | |  |  9:16     |  |
| > Colors       | |   sample ground)       | |  |  crop     |  |
| > Fonts        | |                        | |  |           |  |
| > Logos        | |  [LIVE]        [spons] | |  |           |  |
| > Sponsors     | |                        | |  +-----------+  |
| > Layout       | | +--------------------+ | |                 |
| > Info shown   | | |  score bar here    | | |  SCENARIOS      |
| > Boards       | | +--------------------+ | |  [ Wicket ]     |
| > Language     | +------------------------+ |  [ Six ]        |
| > Motion       |  [x] safe area  [ ] grid   |  [ Last over ]  |
| > Output       |  16:9 | 9:16 | 1:1  | 4K   |  [ Result ]     |
+----------------+----------------------------+-----------------+
```

**How it behaves**

1. A preview connects to a private `preview:{id}` channel, so nothing changes on the live stream while the organizer experiments.
2. The preview background can be a sample photo of a ground, a plain green, a plain white (to check readability), or a real screenshot from the stream.
3. The **Scenarios** buttons feed fake but realistic data (wicket, six, hat-trick, last over chase, super over, result) so every board can be judged before the match, in the chosen look and colors.
4. **Apply** pushes the theme to the live overlay at the next safe moment (after the current ball or graphic). **Revert** restores the last applied theme. A theme history keeps the last 10 versions.
5. While the match is live, the studio shows a banner "Changes affect the live stream when you press Apply".

**What can be customised (complete list)**

| Group | Options |
| --- | --- |
| **Look** | Standard, Strip, Pavilion (from the reel), plus custom looks (P3). Each look can be duplicated and edited |
| **Colors** | Primary, secondary, accent, text, bar background, opacity (0 to 100%), team A and B colors, "auto from logo", gradient on/off, light or dark bar |
| **Fonts** | Number font, name font from the allowed set; font size scale (S, M, L, XL); upload custom font (P3, paid) |
| **Logos** | Tournament logo, organization logo, team logos, logo shape (circle, rounded, original), position, size |
| **Sponsors** | Slots (score bar end, top-right, over break, full-screen), logo per slot, rotation rule (per over, every N seconds, on boundary, on wicket), per-sponsor schedule, "powered by" line |
| **Layout** | Bar position (bottom or top), width (full, floating, compact), height scale, corner radius, safe-area margin, drag-to-position for tournament bug and sponsor slot |
| **Info shown** | Toggles: run rate, required rate, target, partnership, last 6 balls, striker strike rate, bowler figures, extras, powerplay marker, free hit tag, overs left, venue, match name |
| **Boards** | On/off and auto/manual per board (section 7), hold time per board, which innings stats appear |
| **Language** | English, Hindi, Nepali (P2), label overrides (for example "Wkts" to "Wickets"), digit style (0-9 or Devanagari digits) |
| **Names** | Player names as full, initials plus surname, surname only, or short name field; ALL CAPS on/off |
| **Number formats** | Overs as 5.3 or 5.3 ov, run rate decimals (1 or 2), comma or dot decimals |
| **Motion** | Speed (Fast, Normal, Calm, Off), boundary burst on/off, reduced motion |
| **Sound** | Off by default. Optional short stings for wicket and boundary (P3). Sound plays only if the streamer enables browser-source audio |
| **Output** | Transparent (default) or **green key** background for older mixers, 16:9, 9:16, 1:1, 4K, "monochrome sponsors" option |
| **Watermark** | "Scored with <app>" bug on the free plan; removable on paid plans |

### 5.3 Brand kit (set once, reuse everywhere)

On the dashboard, an organization saves a **brand kit**: logos, colors, fonts, sponsors, default look. Every new tournament and match starts from the kit, so the wizard step 5 usually needs zero changes. Changing the kit updates all *future* matches; past matches keep the theme they aired with.

### 5.4 Presets (one tap to a good result)

| Preset | Automation | Boards used | Best for |
| --- | --- | --- | --- |
| **Minimal** | Score bar only, wicket and boundary bursts | 3 | Village matches, tiny stream setup |
| **TV Standard** | Bar, wicket card, milestones, over summary, innings break, result | 10 | Most tournaments |
| **Full Broadcast** | Everything auto, sponsors rotating, stats boards, polls | 20+ | Finals and featured matches (needs a director) |

### 5.5 Live changes during the match

Allowed during a match, applied at a safe moment:

- Look, colors, fonts, sizes, sponsor rotation, boards on or off, language.
- **Not allowed** mid-innings: change of overs or rules (needs an "amend rules" action with a reason, saved in the audit log).
- Swap in a substitute player or fix a name: allowed, shown immediately on the next graphic that uses it.

### 5.6 Theme JSON (what everything saves into)

```json
{
  "version": 3,
  "look": "pavilion",
  "tokens": {
    "primary": "#0B1B3F",
    "accent": "#FFC53D",
    "text": "#FFFFFF",
    "barOpacity": 0.92,
    "radius": 8,
    "font": { "numbers": "Barlow Condensed", "names": "Inter", "scale": 1.0 }
  },
  "teams": {
    "a": { "color": "#1D4ED8", "short": "RBW", "logo": "asset://logos/rbw.webp" },
    "b": { "color": "#DC2626", "short": "KLW", "logo": "asset://logos/klw.webp" }
  },
  "layout": { "bar": "bottom", "width": "full", "heightScale": 1.0, "safeMargin": 0.05 },
  "show": {
    "runRate": true, "partnership": true, "lastBalls": 6,
    "strikeRate": true, "bowlerFigures": true, "target": true
  },
  "sponsors": {
    "barEnd":  { "asset": "asset://sp/sharma-sweets.webp", "rotate": "over" },
    "topRight": { "asset": "asset://sp/rk-studios.webp",   "rotate": "none" }
  },
  "boards": {
    "wicket_card":   { "mode": "auto",   "holdMs": 6000 },
    "milestone":     { "mode": "auto",   "holdMs": 5000 },
    "over_summary":  { "mode": "manual", "holdMs": 6000 },
    "result_board":  { "mode": "auto",   "holdMs": null }
  },
  "language": "en",
  "motion": "normal",
  "output": { "background": "transparent", "aspect": "16:9" }
}
```

Validation: the server checks every theme against a schema (allowed fonts, color formats, asset ids that belong to the organization, size limits). A bad theme can never be saved, so it can never break a live stream.

---

## 6. Scorer app screens (phone)

Designed for one thumb, bright sunlight and a cheap Android phone. Dark theme by default (saves battery, reads well outdoors with high contrast); a light theme is available.

### 6.1 Login and Home

**Login:** logo, three buttons (Continue with phone, Google, email). Phone OTP is the default for the target market. No password to remember.

**Home**

```
+--------------------------------------+
|  Hi Amit                       (bell)|
|  [ Stream on YouTube v ]             |
|                                      |
|  LIVE NOW                            |
|  +--------------------------------+  |
|  | Kalinga vs RB Warriors   LIVE  |  |
|  | 51/2  (5.3)        [Resume]    |  |
|  +--------------------------------+  |
|                                      |
|  UPCOMING                            |
|  +--------------------------------+  |
|  | Royal Kings vs Night Riders    |  |
|  | Today 17:00        [Set up]    |  |
|  +--------------------------------+  |
|                                      |
|  [ + New match ]  [ Quick match ]    |
|                                      |
|  Home | Matches | Tournaments | Me   |
+--------------------------------------+
```

- **Quick match** skips the wizard with two team names and overs, for a casual game. It still creates a full overlay link.
- Resume always opens at the exact ball the scorer left off, even after the phone was restarted.

### 6.2 Scoring screen (the most important screen)

```
+--------------------------------------+
| <  KLW v RBW      [LIVE] [wifi ok] : |   header: status chips, menu
+--------------------------------------+
|                                      |
|   51 / 2          5.3 / 15 ov        |   hero score
|   RR 9.3      Target 112   Need 61   |   chase info (hidden in 1st innings)
|                                      |
|   THIS OVER  ( 1 )( 1 )( 6 )( . )( ) |   ball dots, color coded
+--------------------------------------+
|  * Dinesh      18 (11)    SR 163     |   striker marked with *
|    Dhansingh   30 (19)               |   [ swap strike ]
|  Bowler  Debendra  2-0-21-1          |   [ change ]
+--------------------------------------+
|  [  0  ] [  1  ] [  2  ] [  3  ]     |   row 1: runs
|  [  4  ] [  6  ] [  WICKET     ]     |   row 2: boundaries, wicket (red)
|  [ Wide ][ No ball ][ Bye ][ Leg bye]|   row 3: extras chips
|  [Overthrow][Penalty][Retire]        |   row 4: rare actions
|  [  UNDO  ]            [End innings] |   undo left, end innings hold-to-press
+--------------------------------------+
|  Last: 1 run, Dinesh                 |   last ball strip with undo window
+--------------------------------------+
```

**Layout principles**

- The score block is at the top so a glance confirms "the app matches what I just saw".
- The keypad lives in the **bottom 45%** of the screen (thumb zone). Runs are the biggest buttons (at least 64 dp). WICKET is red and wide. UNDO is on the **left**, away from the run buttons to avoid accidental presses.
- Rare actions (Overthrow, Penalty, Retire, End innings) are smaller and further from the thumb. **End innings** requires a press-and-hold plus a confirm.
- The six ball dots use the run colors from section 2.2 so the scorer can read the over at a glance.

**Behaviours**

| Action | What happens | Taps |
| --- | --- | --- |
| Tap `0` to `6` | Ball recorded, strike rotates automatically on odd runs and at end of over, dots update | 1 |
| Tap `Wide` | Sheet "Wide + runs?" with `0 1 2 3 4`; default selected is 0, so tapping Wide then Confirm records a plain wide | 2 |
| Tap `No ball` | Sheet "No ball: runs off the bat or byes?" Sets **free hit** flag if enabled. A "FREE HIT" chip appears over the dots | 2 to 3 |
| Tap `Bye` or `Leg bye` | Sheet with `1 2 3 4` | 2 |
| Tap `WICKET` | Wicket sheet (6.3) | 3 to 4 |
| End of over | Bowler picker slides up automatically (previous bowler is greyed out; max-overs bowlers are disabled) | 1 |
| New batter needed | Batter picker, ordered by batting order | 1 |
| Tap `Undo` | Last ball is voided; a toast shows "Undid: 4 runs, Dinesh" with a 5-second "Redo" | 1 |
| Tap a ball dot | (P2) Opens that ball for correction; the server replays events | 2 |
| Pull down | Shows full over-by-over history | 1 |

**Safety and trust**

- Every ball shows a short haptic tick. Wicket gives a double tick. Settings: off, light, strong.
- A top banner shows connection: green "Live", yellow "Offline: 3 balls waiting", red "Another device is scoring" (lock lost).
- The screen stays awake while scoring and warns at low battery.
- Accidental double taps are ignored within 250 ms for run buttons.
- Large changes (end innings, retire, abandon) always ask for confirmation.
- In the overflow menu: Amend rules, Edit players, Pause (rain or break), Handover scorer, Export backup, Help.

### 6.3 Wicket sheet

```
+--------------------------------------+
|  WICKET                          [x] |
|                                      |
|  How out?                            |
|  [Bowled][Caught][LBW][Run out]      |
|  [Stumped][Hit wicket][Retired out]  |
|  [Obstruct][Handled ball][Timed out] |
|                                      |
|  (after choosing "Caught")           |
|  Caught by   [ pick fielder  v ]     |
|  Bowler credited   Debendra          |
|                                      |
|  (after choosing "Run out")          |
|  Who is out   ( Striker )( Non-str.) |
|  Runs completed  0 1 2 3             |
|  Fielder      [ pick  v ]            |
|                                      |
|  Next batter  [ pick  v ]            |
|                                      |
|  [        Confirm wicket          ]  |
+--------------------------------------+
```

- Only valid choices appear (for example "Stumped" and "Bowled" are hidden after a wide or no ball where the rules forbid them).
- Defaults are chosen smartly: striker out, last fielder used, next batter in order. A routine bowled wicket is: WICKET, Bowled, Confirm (3 taps).

### 6.4 Extras and other sheets

All sheets share one pattern: a title, one row of big options, a Confirm button, and an X. They open from the bottom, cover less than half the screen, and keep the score visible above them.

### 6.5 Share and Go Live screen

```
+--------------------------------------+
|  Go live                         [x] |
|                                      |
|  1  Copy      2  Paste     3  Go Live|
|  [ link ]     in OBS or    start     |
|               Prism Live   stream    |
|                                      |
|  overlay.app/m/ab12cd           [Copy]|
|  (read-only link. Revoke anytime)    |
|                                      |
|  Look      [ Pavilion      v ]       |
|  Connected [ ] Waiting for overlay.. |
|  [ Send test graphic ]               |
|                                      |
|  Viewer link  app.in/m/GKNG8G [Share]|
|  [ Revoke and make new link ]        |
+--------------------------------------+
```

- A live "Connected" indicator shows the moment the overlay page connects, so the scorer knows the stream is receiving data.
- The viewer link opens a rich preview (team logos and score) when shared on WhatsApp.
- "Revoke" kills the old link immediately and creates a new one.

### 6.6 Innings break and Result (scorer side)

- **End of innings** shows a summary (score, top batters, top bowlers, extras), a "Start second innings" button, and automatically sets the target. The director can also fire the Target board here.
- **Match result** asks the scorer to confirm the result text ("Kalinga Warriors won by 33 runs"), choose Player of the Match, then publishes the result board and updates the points table.

### 6.7 Me and Settings

Language, theme (dark or light), haptics, keep-awake, scoring preferences (ask for fielder on caught: always or only when known), backup export, sign out. The "Premium" card appears here for paid features (section 11).

---

## 7. Broadcast graphics catalogue

Every board the viewer can see, in the order a TV production uses them. All boards follow the contract in section 4, use the tokens in section 2, and exist in every look.

### 7.1 Catalogue at a glance

**Layers:** `base` = always on, `lower` = lower-third cards above the bar, `upper` = top corners, `full` = full-screen boards that dim the video.

| # | Board | Layer | Trigger | Hold | Phase |
| --- | --- | --- | --- | --- | --- |
| **A. Always on** | | | | | |
| 1 | Live score bar | base | Auto | always | MVP |
| 2 | Tournament bug (logo, LIVE, match name) | upper | Auto | always | MVP |
| 3 | Sponsor bug | upper | Auto, rotating | rule-based | P2 |
| 4 | "Scored with" watermark | upper | Auto (free plan) | always | MVP |
| **B. Before the match** | | | | | |
| 5 | Starting soon screen | full | Manual | until hidden | P2 |
| 6 | Match preview (versus board) | full | Manual | 8 to 10 s | P2 |
| 7 | Team sheets (Playing XI) | full | Manual | 10 to 12 s | P2 |
| 8 | Toss board | full or lower | Auto after toss | 8 s | MVP |
| 9 | Venue and conditions | lower | Manual | 8 s | P3 |
| **C. During play** | | | | | |
| 10 | Batter card | lower | Manual, or auto on new batter | 6 s | P2 |
| 11 | Bowler card | lower | Manual, or auto on new bowler | 6 s | P2 |
| 12 | Wicket card | lower | Auto | 6 to 7 s | MVP |
| 13 | Boundary burst (FOUR, SIX) | base accent | Auto | 1.5 s | MVP |
| 14 | Milestone card (50, 100, 3 wickets, 5 wickets, hat-trick) | lower | Auto | 5 s | P2 |
| 15 | Partnership card | lower | Manual, or auto at milestones (50, 100) | 6 s | P2 |
| 16 | Over summary | lower | Auto or manual at over end | 6 s | P2 |
| 17 | Target and equation card ("Need 24 from 22") | lower | Manual, auto in last 5 overs | 6 s | P2 |
| 18 | Free hit, powerplay, last over banners | base accent | Auto | 3 s or while active | P2 |
| 19 | Review / third umpire | lower | Manual | until hidden | P3 |
| 20 | Fall of wickets strip | lower | Manual | 6 s | P2 |
| 21 | Run rate comparison (worm and bars) | full or half | Manual | 10 s | P3 |
| 22 | Wagon wheel | half | Manual (needs shot direction) | 10 s | P3 |
| 23 | Win probability bar (estimate) | lower | Manual or auto | while on | P3 |
| 24 | Name strap (lower-third for commentators, guests) | lower | Manual | 6 s | P2 |
| 25 | Stat of the moment (records, milestones) | lower | Manual | 6 s | P3 |
| **D. Breaks** | | | | | |
| 26 | Over break board | full or half | Manual | until next ball | P2 |
| 27 | Drinks and strategic timeout | full | Manual | until hidden | P3 |
| 28 | Rain delay and revised target | full | Manual | until hidden | P2 |
| 29 | Innings break summary | full | Auto at end of innings | until hidden | MVP |
| 30 | Target board (start of chase) | full | Auto after innings 1 | 8 s | MVP |
| 31 | Super over board | full | Auto | 8 s | P3 |
| **E. After the match and tournament boards** | | | | | |
| 32 | Full scorecard (batting and bowling) | full | Manual or auto | 15 s or until hidden | P2 |
| 33 | Match summary (both innings on one board) | full | Manual | 12 s | P2 |
| 34 | Result board | full | Auto | until hidden | MVP |
| 35 | Player of the match | full | Manual | 10 s | P2 |
| 36 | Top performers of the match | lower or full | Manual | 8 s | P2 |
| 37 | Points table (groups, with NRR) | full | Manual | 12 s | P2 |
| 38 | Leaderboards (run leader, wicket leader, sixes, fours, strike rate, economy, catches) | full | Manual | 10 s | P2 |
| 39 | Fixtures and results | full | Manual | 12 s | P2 |
| 40 | Knockout bracket | full | Manual | 12 s | P3 |
| 41 | Head to head and team form | full | Manual | 10 s | P3 |
| 42 | Player profile card (in-tournament stats) | lower or full | Manual | 8 s | P3 |
| 43 | Awards board (player of the series, best bowler, best batter, fair play) | full | Manual | 10 s | P3 |
| **F. Stream utilities** | | | | | |
| 44 | Be right back | full | Manual | until hidden | P2 |
| 45 | Thanks for watching and next match | full | Manual | until hidden | P2 |
| 46 | Social handles and QR code | lower or full | Manual | 8 s | P2 |
| 47 | Full-screen sponsor | full | Manual or timed | 5 to 10 s | P2 |
| 48 | Viewer poll and poll result | lower | Manual | 15 s | P3 |
| 49 | Tournament score ticker (other matches) | base | Auto | scrolling | P3 |

**MVP set (the first release): 1, 2, 4, 8, 12, 13, 29, 30, 34.** Nine boards plus one look gives a stream that already feels like TV.

---

### 7.2 Live score bar (the hero)

The one graphic that is on screen for the entire match. Everything else decorates it.

**Three looks** (all show the same data, laid out differently):

**Look A: Standard (two rows)**

```
+------------------------------------------------------------------------------------+
| [logo]  RB WARRIORS   145 / 3    14.2 ov       * R. SHARMA   34 (22)   D. SINGH      |
|         RUN RATE 10.1                            A. PATEL    18 (11)   3-0-21-1      |
+------------------------------------------------------------------------------------+
|  THIS OVER  (1)(4)(.)(6)( )( )           NEED 24 FROM 22 BALLS        [ sponsor ]   |
+------------------------------------------------------------------------------------+
```

**Look B: Strip (single thin line, minimal screen use)**

```
+------------------------------------------------------------------------------------+
| RBW 145/3 (14.2)   *SHARMA 34  PATEL 18   |  SINGH 3-21   |  CRR 10.1  REQ 12.0     |
+------------------------------------------------------------------------------------+
```

**Look C: Pavilion (broadcast style: team block, centered batters, dots under the bowler)**

```
                                                           +------------------------+
                                                           |  Presented by [sponsor] |
+-------+--------------------------------------+-----------+------------------------+
|  RBW  |  * R. SHARMA  34 (22)  A. PATEL 18   |  145/3    |  D. SINGH   3-0-21-1   |
| [logo]|  SR 154         SR 163               |  14.2 ov  |  (1)(4)(.)(6)( )( )    |
+-------+--------------------------------------+-----------+------------------------+
```

**Content rules (all looks)**

| Element | Rule |
| --- | --- |
| Batting team | Short name plus logo on the team color. In the second innings, the target appears beside it |
| Score | Large tabular digits. When it changes, the changed number does a slide-up animation |
| Overs | `14.2` format. Switches to `14.2 / 15` if the organizer enables "overs left" |
| Batters | Striker marked with `*` or a small bat icon. Names use the chosen name format. If a name is too long, it truncates at the fixed width |
| Bowler | Name and figures (overs-maidens-runs-wickets) |
| This over | Six dots at most (more if extras happen: the strip grows to hold 8). Colors from section 2.2 |
| Chase info | Replaces the left detail line: "NEED 24 FROM 22" in the last overs, "TARGET 162" earlier. Switches by rule, not randomly |
| Sponsor slot | Fixed size box at the bar end, rotating per the sponsor rule |
| Language | All labels from the language pack; numbers in the chosen digit style |

**Bar states (what changes the bar's appearance)**

| State | Visual change |
| --- | --- |
| Normal play | Static, nothing animating |
| Four | Accent sweep across the bar and a "FOUR" tag slides in at the left for 1.5 s |
| Six | Gold sweep, "SIX" tag, bar glows briefly (opacity only) |
| Wicket | Bar flashes red once, the wicket card rises above it, batter slot is replaced by "NEW BATTER" |
| Free hit | Yellow "FREE HIT" tag stays until the next legal ball |
| Powerplay | Small "POWERPLAY" tag with overs remaining in it |
| Last over | "LAST OVER" tag |
| Super over | "SUPER OVER" tag, bar colors invert |
| Review | "REVIEW" tag until decision |
| Drinks, rain, innings break | Bar shrinks to a one-line summary (team, score) so a full board can take the screen |
| Match over | Bar turns into the result line: "KLW WON BY 33 RUNS" |
| Data delay | Nothing visible. The bar holds the last good values. A tiny dot (only visible to the director's preview) shows the delay |

**Data needed:** `battingTeam`, `score`, `wickets`, `overs`, `balls`, `striker`, `nonStriker`, `bowler`, `thisOver[]`, `runRate`, `target`, `required`, flags (`freeHit`, `powerplay`, `lastOver`, `superOver`).

---

### 7.3 Pre-match boards

**Starting soon (screen 5)**

```
+----------------------------------------------------------+
|                                                          |
|                 [ TOURNAMENT LOGO, large ]               |
|                                                          |
|              KUMBHARPARA PREMIER LEAGUE 2026             |
|                      FINAL                                |
|                                                          |
|        RB WARRIORS      vs      KALINGA WARRIORS         |
|          [logo]                      [logo]               |
|                                                          |
|           STARTING IN  04 : 32       Venue name           |
|                                                          |
|  [sponsor]  [sponsor]  [sponsor]         @handle   [QR]   |
+----------------------------------------------------------+
```

- Countdown reads from the match start time or is set by the director. Background can be a looped image or solid brand color (video backgrounds are optional in P3 because they cost CPU).

**Match preview (versus board)** - two team panels, tournament position (from the points table), last five results as W and L dots, key players (up to 2 per team), and venue and time.

**Team sheets (Playing XI)**

```
+----------------------------------------------------------+
| [logo] RB WARRIORS   PLAYING XI            [logo] KLW    |
|----------------------------------------------------------|
|  1  R. Sharma (c)                      1  S. Das         |
|  2  A. Patel                           2  M. Roy (c)     |
|  3  D. Singh (wk)                      3  K. Nair (wk)   |
|  ...                                   ...               |
| 11  P. Gupta                          11  T. Bose        |
|  Substitutes: ...                      Substitutes: ...  |
+----------------------------------------------------------+
```

Each team has its color header. (c) captain and (wk) keeper tags; optional player photos in a row beneath (P3). Alternate version: one team at a time for longer reads.

**Toss board (8)** - Auto-fires after toss entry: both logos, winner highlighted, text "RB WARRIORS WON THE TOSS AND CHOSE TO BAT", toss time, venue. Lower-third variant for when play is imminent.

---

### 7.4 In-play cards (lower-third layer)

They rise from above the score bar, never covering it. Width is 60% of the canvas; they align left by default (center optional).

**Batter card (10)**

```
+----------------------------------------------------------+
| [photo]  R. SHARMA                     RB WARRIORS        |
|          RIGHT-HAND BAT                                   |
|  34 (22)   SR 154.5   4s 3   6s 2        TOURNAMENT: 212 runs, avg 42.4 |
+----------------------------------------------------------+
```

Fields: name, role or batting style, today's score, strike rate, boundaries, tournament totals (optional, from the leaderboard data). Auto-fires when a new batter walks in and shows "NEW BATTER" first.

**Bowler card (11)** - Same layout with today's figures (O-M-R-W, economy, dots), tournament wickets, "EXPENSIVE OVER" or "MAIDEN" chips if applicable.

**Wicket card (12)**

```
+----------------------------------------------------------+
| WICKET!   [3-87]                                         |
|  R. SHARMA        c Kumar b Singh                         |
|  34 (22)   4s 3   6s 2   SR 154.5                         |
|  Partnership: 56 runs (38 balls)       Bowler: D. Singh   |
+----------------------------------------------------------+
```

- Red accent, enters with a sharp slide (400 ms), holds 6 to 7 s.
- Auto-fires from the wicket event. It always jumps the queue.
- Shows fall-of-wicket text (`3-87`), dismissal in standard notation, the batter's final innings, and the partnership that ended.
- Variants: run out (shows the fielder), hat-trick (adds "HAT-TRICK BALL" tag before, "HAT-TRICK!" after), golden duck, retired.

**Boundary burst (13)** - A bold "FOUR" (green) or "SIX" (gold) tag that sweeps across the bar for 1.5 s, with the batter's name and running total. No separate lower-third: it is part of the bar to avoid covering the action.

**Milestone card (14)** - Triggers: batter hits 50, 100, 150; bowler takes 3, 4 or 5 wickets; hat-trick; fastest fifty of the tournament; team 50, 100, 150, 200. Gold accent, shows the achievement and how it was reached (balls, 4s, 6s). Optional confetti is **off** by default (CPU).

**Partnership card (15)**

```
+----------------------------------------------------------+
| PARTNERSHIP  4th wicket                      56 (38)     |
|  R. SHARMA  34 (22)  =======|=========  A. PATEL 18 (11) |
|  Extras: 4                                               |
+----------------------------------------------------------+
```

A split bar shows each batter's contribution to the partnership.

**Over summary (16)**

```
+----------------------------------------------------------+
| OVER 14       RB WARRIORS  145/3                          |
|  (1)(4)(.)(6)(W)(1)      = 12 runs                       |
|  D. SINGH  3-0-21-1                                      |
|  Run rate  10.1       Required  12.0                      |
+----------------------------------------------------------+
```

Shows the six balls in color, runs in the over, bowler figures, and the run rate comparison. Auto at the end of each over if enabled; many organizers prefer manual or "every second over".

**Target and equation card (17)**

```
+----------------------------------------------------------+
|  KLW NEED  24  FROM  22 BALLS                             |
|  Required rate  10.9      Current  10.1      Wickets 7    |
+----------------------------------------------------------+
```

Auto-switches in the last 5 overs of a chase. Colors: green when ahead of rate, red when behind (always with text, never color alone).

**Banners (18)** - Slim, centered, 3 s: "FREE HIT", "POWERPLAY OVER", "LAST OVER", "SUPER OVER".

**Review (19)** - A slim "REVIEW" banner with the decision pending, then "OUT" (red) or "NOT OUT" (green) or "UMPIRE'S CALL" when the director confirms.

**Fall of wickets strip (20)** - A row of wicket chips (`1-12`, `2-45`, `3-87`) with batter short names under each.

**Run rate comparison (21), worm and bars** - A chart: cumulative runs per over for both innings (worm) or runs per over bars (Manhattan). Drawn from the ball events. Half-screen with the video visible on the other half. This is one of the most "TV-like" premium boards.

**Wagon wheel (22)** - A circular field diagram with shot lines colored by runs. Needs shot direction input from the scorer (optional tap on the wheel after a scoring shot, section 11). Boards show the selected batter or the whole team.

**Win probability bar (23)** - A thin two-color bar between the teams with a percentage. Clearly labeled "estimate". Calculated from a simple model (runs, wickets and balls remaining, ground average), not from betting data.

**Name strap (24)** - A simple lower-third: name, role ("COMMENTATOR", "GUEST", "UMPIRE"), optional photo. Director types it live.

---

### 7.5 Breaks

**Over break board (26)** - Half-screen: last over summary, current score, next bowler and batters, sponsor. Hides itself on the first ball of the next over.

**Innings break summary (29)**

```
+----------------------------------------------------------+
|  INNINGS BREAK                                            |
|  RB WARRIORS   162 / 6    (15 ov)         [logo]          |
|----------------------------------------------------------|
|  TOP BATTERS                    TOP BOWLERS               |
|  R. Sharma    68 (41)           K. Das     2-0-24-2       |
|  A. Patel     41 (28)           M. Roy     3-0-31-2       |
|                                                          |
|  Extras 9   Run rate 10.8   Powerplay 52/1                |
+----------------------------------------------------------+
```

**Target board (30)**

```
+----------------------------------------------------------+
|           KALINGA WARRIORS NEED  163  TO WIN              |
|        FROM 15 OVERS      REQUIRED RATE  10.87            |
|    [logo]                                   [logo]        |
+----------------------------------------------------------+
```

**Rain delay (28)** - "PLAY SUSPENDED: RAIN", with a manual field for revised target ("Revised target: 128 from 11 overs") typed by the organizer, since weather rule calculations are applied by the match officials, not the app.

**Drinks and timeout (27), Super over (31)** - Simple full-screen boards with team logos, current state, and rules reminder.

---

### 7.6 After the match boards (the viewer's "recap" moment)

**Full scorecard (32)**

Two panels, one per innings, or one innings at a time for long names. Sections: batting rows, extras, total, fall of wickets, bowling rows.

```
+----------------------------------------------------------------------+
| RB WARRIORS  162/6 (15)                     [logo]    SCORECARD     |
|----------------------------------------------------------------------|
|  BATTER            HOW OUT               R    B   4s  6s    SR        |
|  R. Sharma         c Kumar b Singh       68   41   6   3   165.9      |
|  A. Patel          b Roy                 41   28   4   1   146.4      |
|  D. Singh          not out               22   12   2   1   183.3      |
|  ...                                                                |
|  Extras (w 4, nb 1, lb 3)                                       9    |
|  TOTAL                                          162/6 (15.0 ov)      |
|  Fall: 1-24 (3.2) 2-66 (7.5) 3-87 (10.4) ...                         |
|----------------------------------------------------------------------|
|  BOWLER          O     M    R    W    ECON   0s   WD   NB            |
|  K. Das          3     0    24   2    8.0    9    1    0             |
|  M. Roy          3     0    31   2    10.3   7    2    1             |
+----------------------------------------------------------------------+
```

- Rows are 44 px tall. Eleven batters plus extras fit on one board; the bowling table sits beside or below depending on look.
- Player of the innings row is highlighted in the accent color.
- Mobile-friendly variant (9:16) is a stacked layout.

**Match summary (33)** - Both innings side by side: score, top two batters, top two bowlers, extras, powerplay and death-over scores.

**Result board (34), the closing graphic**

```
+----------------------------------------------------------+
|                         FINAL                             |
|                                                          |
|  [logo] KALINGA WARRIORS      161 / 8  (15.0)            |
|  [logo] RB WARRIORS           128 / 10 (14.5)            |
|                                                          |
|        KALINGA WARRIORS WON BY 33 RUNS                    |
|                                                          |
|  TOP BATTER  S. Das  68 (41)    TOP BOWLER  K. Das 3-24   |
|  PLAYER OF THE MATCH:  S. Das                [photo]      |
|                                                          |
|  [sponsor]                      @handle           [QR]    |
+----------------------------------------------------------+
```

**Result variants:** win by runs, win by wickets (with balls remaining), tie, tie broken by super over, no result, abandoned, walkover (forfeit), revised target (shows "(revised target)"), won by innings (long formats).

**Player of the match (35)**

```
+----------------------------------------------------------+
|              PLAYER OF THE MATCH                          |
|   [ large photo ]      S. DAS                             |
|                        KALINGA WARRIORS                   |
|                        68 (41)  and  1-0-9-0              |
|   Award sponsor logo                                      |
+----------------------------------------------------------+
```

---

### 7.7 Tournament boards (leaderboards and tables)

**Points table (37)**

```
+----------------------------------------------------------------------+
|  POINTS TABLE            GROUP A                      [tournament]   |
|----------------------------------------------------------------------|
|  #  TEAM                  P   W   L   T/NR   PTS     NRR     FORM     |
|  1  [logo] Kalinga        9   7   2    0     14    +2.12   (W)(W)(L)(W)(W)|
|  2  [logo] RB Warriors    8   6   2    0     12    +1.38   (W)(L)(W)(W)(W)|
|  3  [logo] Royal Chal.    8   5   3    0     10    +0.65   (L)(W)(W)(L)(W)|
|  - - - - - - - - - -  qualification line  - - - - - - - - - - - - - -|
|  4  [logo] Raigar Bulls   7   3   4    0      6    -1.72   ...         |
|  ...                                                                  |
|  After 25 of 32 matches                                               |
+----------------------------------------------------------------------+
```

- Qualification zone shaded by the organizer's setting (top 2, top 4, etc.).
- Rows can **animate rank changes** after a match (premium): the row slides to its new place, with an up or down arrow.
- NRR positive in green, negative in red, always with a sign.
- Supports groups (A, B), a pager for more than 8 teams (auto-rotate every 8 s), and a compact version for 6 teams.

**Leaderboards (38)**

```
+----------------------------------------------------------+
|  TOP RUN SCORERS                       [tournament]       |
|----------------------------------------------------------|
|  1  [photo] R. Sharma    RBW    9 inns   412 runs  HS 96* |
|  2  [photo] S. Das       KLW    9 inns   388 runs  HS 87  |
|  3  [photo] A. Patel     RBW    8 inns   301 runs  HS 74  |
|  4  ...                                                   |
|  5  ...                                                   |
|  Strike rate shown where relevant           After 25 matches|
+----------------------------------------------------------+
```

Available lists (each its own board or switchable tab): **run leaders, wicket leaders, most sixes, most fours, best strike rate (minimum balls faced), best economy (minimum overs), highest score, best bowling figures, most catches, most dismissals (wicketkeepers), most valuable player points**. The "most valuable player" points formula is configurable per tournament. The leader's row can be styled as a colored "cap" or badge (the organizer picks the name and color; the product ships neutral names like "Run leader").

**Fixtures and results (39)** - Date, teams, time or result, venue; today's matches highlighted; next three matches on a lower-third variant.

**Knockout bracket (40)** - Quarter-finals, semi-finals, final as a tree, winners advance with a line animation. Auto-fills from results.

**Head to head and team form (41)** - Past results between the two teams and last five results each.

**Player profile card (42)** and **Awards board (43)** - Player photo, tournament totals, rank in leaderboards; awards with sponsor logos.

---

### 7.8 Stream utility boards

| Board | What it shows | Notes |
| --- | --- | --- |
| **Be right back (44)** | Brand background, "WE WILL BE BACK", sponsor row, optional countdown | For power or network breaks |
| **Thanks and next match (45)** | "THANKS FOR WATCHING", next fixture, social handles, QR code | End of stream |
| **Social and QR (46)** | Handles for Instagram, YouTube, Facebook, a QR that opens the viewer score page | Auto-generated from the tournament profile |
| **Full-screen sponsor (47)** | One sponsor logo and a line of text, timed | Counted for sponsor reports |
| **Poll (48)** | Question, options, live percentage bars pulled from the public page (P3) | Moderation required |
| **Score ticker (49)** | One scrolling line of other live matches' scores and finished results | Uses one cached tournament feed, not one socket per match |

---

### 7.9 Rules that apply to every board

- **No board may block the next ball.** Full-screen boards are dismissed automatically when play resumes if the director has marked them "auto-hide on next ball".
- **Boards use only data in their payload.** No network requests while on air.
- **Long text never overflows.** Fixed widths, ellipsis, and per-player short names.
- **Fallback for missing photos.** A neutral silhouette with team color, never a broken image.
- **Check on every look.** Each board has a visual test (screenshot per look, per language, per aspect ratio) in the build pipeline.
- **Accessibility on stream.** Contrast at least 4.5:1, no color-only meaning (every red or green item also has a sign, icon or text), no flashing faster than 3 times per second.

---

## 8. Director console (the premium control room)

For events with a stream team, one person (the **director**) controls graphics while another scores. Small events can skip this: the scorer's phone has a **Quick graphics** drawer with the 8 most-used buttons. The full console is a tablet or laptop screen modelled on the way TV vision mixers work: **Preview, then Take**.

```
+------------------------------------------------------------------------------+
| Director  KLW v RBW   [LIVE]  scorer: Amit (connected)  overlay: connected   |
+---------------+----------------------------------------+---------------------+
| SCENES        |  PREVIEW (private)    |   PROGRAM (air) |  GRAPHICS           |
|  Pre-match    |  +----------------+   |  +-------------+|  Cards              |
|  [Live]       |  | next graphic   |   |  | what viewers||  [Batter][Bowler]   |
|  Break        |  | shown here     |   |  | see now     ||  [Partner][FoW]     |
|  Innings brk  |  +----------------+   |  +-------------+|  Boards             |
|  Result       |   [ TAKE > ]  [ Cut ] |   [ Hide ]      ||  [Scorecard][Table] |
|  Off air      |                       |                 ||  [Leaders][Bracket] |
+---------------+------------------------+-----------------+  Sponsors           |
| QUEUE   1. Over summary (auto, in 3 s)   2. Milestone 50  |  [Next][Hold][Off]  |
| LOG     14:32 wicket_card shown (auto)  14:31 six (auto)  |  Text: [ name strap]|
| [ AUTO RULES: ON ]  [ HOLD ALL ]       [ CLEAR ALL ] (red, always visible)    |
+------------------------------------------------------------------------------+
```

**Key controls**

| Control | Behaviour |
| --- | --- |
| **Preview and Take** | Selecting a graphic loads it in the private preview first. **Take** sends it to air; **Cut** removes it instantly. Single-tap "Take now" is available for experienced users |
| **Scenes** | One tap moves the whole broadcast to a scene (section 4.1). The overlay handles the transitions |
| **Auto rules** | A single switch turns all automatic triggers on or off. Individual auto rules can be toggled |
| **Hold all** | Pauses the queue so nothing auto-fires (during a replay, an interview, an ad) |
| **Clear all** | The panic button. Removes every graphic except the score bar. Always visible, always red |
| **Queue** | Shows what is waiting, with the option to reorder or drop |
| **Text fields** | Name strap, custom headline, rain message: plain text only, length limits, language aware |
| **Sponsor controls** | Show next sponsor, hold on current, switch off for a segment |
| **Hotkeys** (laptop) | Number keys for boards, Space for Take, Esc for Cut, Shift+Esc for Clear all. Fully remappable |
| **Presence** | Shows who is scoring and who is directing; only one director at a time (same lock model as the scorer) |
| **Stream health** | Overlay connected or not, last diff age, scorer connection, and a "test graphic" button |

**Rules and safety**

- The console sends commands to `POST /v1/matches/:id/graphics`; the server validates, logs to `graphics_events`, and broadcasts. The overlay never accepts commands from any other source.
- Only users with `director` or `admin` role (a scorer who is also a director counts) can use it.
- The preview channel is private: only the director's browser receives preview data.

---

## 9. Dashboard screens (organizer web)

Laptop-first, responsive down to tablets. These screens extend the screen list in the architecture document (its dashboard screens 11 to 19), so they carry new IDs (D1 to D12) to avoid mixing the two numberings. A left sidebar (Tournaments, Matches, Teams, Brand kit, Sponsors, Members, Settings) and a content area.

| ID | Screen | Layout | Key functions and UX |
| --- | --- | --- | --- |
| D1 | **Tournaments list** | Card grid with logo, dates, status, "next match" | Create, duplicate last season, archive. Empty state: a large "Create your first tournament" with a 3-step explainer |
| D2 | **Tournament settings** | Tabbed: Basics, Rules, Points, Look, Sponsors, Public page | Name, format, groups, qualification places, points for win or tie, tie-breakers, default theme, public page URL and logo |
| D3 | **Import teams and players** | 3-step wizard: Download template, Upload, Review | Drag-and-drop file. Preview table with errors highlighted per cell ("Row 14: missing player name"). Confirm button shows "6 teams, 30 players". Nothing is saved until confirmed |
| D4 | **Teams and players** | Left list of teams, right editable roster | Inline edit, drag to reorder, logos, short names, photos, captain, roles, bulk edit, merge duplicates |
| D5 | **Fixtures** | Table and calendar toggle | Create manually or **auto-generate** (round robin, groups plus knockout). Assign scorer, director, venue, time. Status chips (scheduled, live, completed) |
| D6 | **Points table** | The table board plus a rules summary | Shows live standings, manual recalculation, tie-breaker order, "what-if" simulator (P3) |
| D7 | **Brand kit and looks** | Studio (section 5.2) at tournament level | Default look and colors, logo library, fonts, board defaults, auto-rule preset |
| D8 | **Sponsors** | List with logo, slot, schedule, plays | Upload logo, choose slots and schedule, preview on the bar, **impression report** (premium, section 11) |
| D9 | **Members and roles** | Table of people with role dropdowns | Invite by link or phone; roles: owner, admin, scorer, director, viewer; revoke; activity log |
| D10 | **Settings and plan** | Organization profile, plan, API keys (paid), audit log | Export all data, delete organization with confirmation |
| D11 | **Match detail** | Header with state, timeline of events, graphics log | Edit result, correct a ball (replays events), reopen, download scorecard PDF and CSV |
| D12 | **Reports** (P3) | Charts and downloads | Sponsor impressions, peak viewers, scoring accuracy, match summaries |

**Dashboard UX rules**

- Every list has search, filter, and an empty state with one obvious action.
- Destructive actions (delete, reopen match) use a typed confirmation.
- Unsaved changes are never lost: autosave with a visible "Saved" indicator.
- Bulk import is treated as the happy path, with the template always one click away.

---

## 10. Public viewer pages

Mobile-first pages that load fast on poor networks. Server-rendered (or static) with CDN caching, then enhanced with live updates.

**Live match page**

```
+--------------------------------------+
|  [logo] KUMBHARPARA PREMIER LEAGUE   |
|  Final · RB Warriors v Kalinga   LIVE|
+--------------------------------------+
|  RBW  145/3   (14.2)                 |
|  KLW  161/8   (15.0)                 |
|  RBW need 17 from 22 balls           |
|  RR 10.1    RRR 9.3                  |
+--------------------------------------+
|  Live | Scorecard | Commentary | Table|
+--------------------------------------+
|  * R. Sharma   34 (22)               |
|    A. Patel    18 (11)               |
|  D. Singh      3-0-21-1              |
|  This over (1)(4)(.)(6)              |
|                                      |
|  14.2  FOUR!  Sharma drives...       |
|  14.1  1 run                         |
+--------------------------------------+
```

| Tab | Content |
| --- | --- |
| **Live** | Score, chase status, current batters, bowler, this over, win probability (if enabled) |
| **Scorecard** | The full card from 7.6, collapsible per innings |
| **Commentary** | Ball by ball, newest first. Text is generated from events with the organizer's tone setting, and the scorer or a commentator can add notes |
| **Squads** | Playing XI with roles |
| **Table** | Points table and leaders for the tournament |

Extras: pull to refresh as fallback, "follow this match" (push notification on wicket, milestone, result), share buttons that produce a **rich link preview** (team logos plus the current score), and a "Watch live" button that links to the YouTube stream.

**Tournament hub** - Fixtures, results, points table, leaderboards, teams, sponsors. This page doubles as the organizer's free tournament website.

**Team page, player page** - Roster, results, stats across the tournament; player career totals across tournaments when the organization keeps player records (P3).

**Share cards** - Images generated server-side from match data, in 1:1 and 9:16: score card, result card, milestone card, player of the match, points table snapshot. They use the match theme, so social posts match the stream.

---

## 11. Premium and extraordinary features

Ideas that move the product from "scoreboard overlay" to "broadcast studio in a pocket". Each is optional and sorted by effort.

### 11.1 Scoring experience

| Feature | What it is | Notes | Phase |
| --- | --- | --- | --- |
| **Smart defaults** | The app predicts the likely next action (next batter, next bowler, fielder) and preselects it | Pure logic from history, no AI needed | MVP |
| **Sanity guards** | "7 runs off the bat? Confirm" and "Same bowler twice in a row?" warnings | Prevents most scoring mistakes | P2 |
| **Left-hand mode** | Mirrors the keypad | Accessibility and comfort | P2 |
| **Co-scorer and handover** | Second phone joins as reader or takes over by scanning a QR; the lock transfers safely | Uses the scorer lock | P2 |
| **Shot direction capture** | After a scoring shot, an optional tap on a small field diagram records direction; feeds the wagon wheel | Skippable, never blocks scoring | P3 |
| **Voice scoring** (experimental) | Say "four", "wicket bowled", "wide"; the app shows what it heard and waits for a tap to confirm | Browser speech support varies by device and language; keep as an opt-in lab feature | P3 |
| **Edit any ball** | Tap any ball in the history, correct it, the server replays the match | Needs event replay (already in the design) | P2 |

### 11.2 Broadcast and production

| Feature | What it is | Phase |
| --- | --- | --- |
| **Director console with Preview and Take** | Section 8 | P2 |
| **Scenes and automation rules** | One tap moves the stream through the match; rules are editable data | P2 |
| **Vertical 9:16 output** | The same overlay rendered for Reels, Shorts and TikTok streams, with layouts rebuilt for portrait | P2 |
| **Green key output** | Solid green background for software that cannot read transparency | P2 |
| **Animated points table** | Rows slide to new ranks after a result | P2 |
| **Run rate worm and Manhattan** | Auto-drawn charts from ball events | P3 |
| **Wagon wheel and pitch map** | Visual shot maps (needs shot input) | P3 |
| **Win probability (estimate)** | Simple model, clearly labeled as an estimate | P3 |
| **Sponsor engine** | Rotation rules, per-event triggers (sponsor on every six), exclusive slots, impression count per sponsor, PDF report for sponsors | P2 |
| **Highlight markers** | Every wicket, four, six and milestone is time-stamped; the organizer exports a CSV that video editors can use to cut highlights fast | P3 |
| **Stinger transitions** | Short branded transitions between scenes (logo wipe) | P3 |
| **Multi-match ticker** | A scrolling bar with other matches' scores for multi-ground tournaments | P3 |
| **Custom looks** | The organizer edits a look's layout in the studio (drag, resize, restyle) and saves it | P3 |
| **Multi-language and bilingual mode** | English, Hindi, Nepali; a bilingual switch that alternates names or labels | P2 |
| **Remote production** | A graphics operator in another city fires boards while the scorer is at the ground (just a second login on the director console) | P2 |

### 11.3 Organizer and business tools

| Feature | What it is | Phase |
| --- | --- | --- |
| **Brand kit** | One place for logos, colors, fonts, sponsors | MVP |
| **Fixture generator** | Round robin, groups plus knockout, home and away; avoids team clashes | P2 |
| **Team manager portal** | Each team captain submits and edits the playing XI before the match, with a deadline | P2 |
| **Auto tournament website** | The hub pages (section 10) published on a shareable address, with the organizer's branding | P2 |
| **Player records** | Career stats across tournaments for the organization | P3 |
| **Sponsor packages** | Define packages (title, associate, segment sponsors), assign slots, report delivery | P3 |
| **Role-based access** | Owner, admin, scorer, director, viewer; audit log | MVP |
| **API and webhooks** | Push events to the organizer's own site or app (paid) | P3 |
| **White label** | Custom domain, remove all vendor branding | P3 |

### 11.4 Fan engagement

| Feature | What it is | Phase |
| --- | --- | --- |
| **Rich share cards** | Auto-generated images for every result and milestone | P2 |
| **Follow and push** | Notifications for wickets, milestones, results | P2 |
| **Free predictions** | "Who will win?" points game with a leaderboard, **no money and no betting features**, to keep the product safe in every market | P3 |
| **Live polls** | Poll on stream and on the viewer page | P3 |
| **QR everywhere** | A QR on the stream opens the viewer page | P2 |

### 11.5 AI-assisted features (optional, always editable)

| Feature | Behaviour | Guardrails |
| --- | --- | --- |
| **Commentary lines** | Turns each ball event into one short line ("Dinesh drives through cover for four") | Facts come only from event data. The organizer picks tone. Humans can edit. Can be turned off |
| **Match report** | Drafts a summary after the match from the scorecard and events | A draft, shown with an "edit before publishing" step. Names, numbers and results are inserted from data, not invented |
| **Social captions** | Suggests a caption for each share card | Optional, never auto-posted |
| **Name pronunciation notes** | Stores a spelling hint for announcers | Typed by humans; no automatic guessing |

### 11.6 Reliability features viewers never see but organizers love

| Feature | What it is |
| --- | --- |
| **Stream health panel** | Shows overlay connected, last update age, scorer connected, sync queue |
| **Auto backup** | Every match's events are mirrored; one-tap export to a file |
| **Recovery mode** | If the scorer phone dies, another device joins and rebuilds from events |
| **Graphics test mode** | Cycles every board with sample data so the streamer can verify the look in OBS before going live |
| **Dry run matches** | A practice match that behaves like a real one and never touches the points table |

### 11.7 Suggested plans (for a premium model)

| | Free | Pro | Organization |
| --- | --- | --- | --- |
| Scorer app and overlay link | Yes | Yes | Yes |
| MVP boards (9) | Yes | Yes | Yes |
| Looks | 1 | All | All plus custom |
| Watermark | Shown | Removed | Removed |
| Brand kit and sponsors | Logo only | Full | Full plus packages and reports |
| Director console | Quick drawer | Full | Full plus remote production |
| Public tournament site | Basic | Branded | Custom domain |
| Share cards | Standard | Branded | Branded plus API |
| History and exports | Recent matches | Full | Full plus API and webhooks |

The reel advertises "free, no per-match fee". A free core with paid production tools keeps that promise while funding the extras.

---

## 12. UX rules: states, accessibility, performance

### 12.1 States every screen must design

| State | Rule |
| --- | --- |
| **Empty** | A friendly line and one clear action ("No matches yet. Create your first match") |
| **Loading** | Skeleton shapes (grey blocks), never a spinner covering the whole screen. Overlay: no loading UI at all |
| **Offline** | A calm yellow banner with the number of queued balls. Scoring stays fully functional |
| **Error** | Plain language plus a fix ("We could not save. Retrying. Your balls are safe on this phone") |
| **Locked** | Another device is scoring: a read-only screen with "Take over" for admins |
| **No permission** | Explain which role is needed and who can grant it |
| **Success** | Quiet confirmation (toast, 3 s), never a blocking dialog |
| **Destructive** | Press-and-hold or typed confirmation, always with what will be lost |

### 12.2 Microcopy

Short, human, and unambiguous.

- Buttons are verbs: "Start match", "Copy link", "Confirm wicket".
- Errors say what happened, what is safe, what to do next.
- Cricket terms follow the organizer's language pack ("Wkts" or "Wickets").
- Never use jargon in the scorer app that a village scorer would not use. "Overlay" is shown as "Live graphics" in the UI unless the user switches to advanced mode.

### 12.3 Accessibility

- Contrast of at least 4.5:1 for text and 3:1 for large UI, in both themes.
- Never rely on color alone: ball dots carry symbols (`.`, `W`, `4`, `6`, `wd`, `nb`), result colors carry text.
- All keypad buttons have screen reader labels ("Four runs").
- Text scales to 200% in the app without breaking layouts.
- Left-hand mode, large-key mode, haptics on or off.
- Overlay: no flashing faster than 3 flashes per second; reduced-motion option.

### 12.4 Performance budgets (targets to test against)

| Area | Target |
| --- | --- |
| Tap to screen update in the scorer app | Under 100 ms (local engine, no waiting for the network) |
| Scorer app first load on a mid-range Android on 3G | Usable within a few seconds, then fully offline-capable |
| Overlay bundle | Under about 60 KB gzipped for the core; boards load on demand and are preloaded when the match starts |
| Overlay idle CPU | Near zero when nothing changes (no looping animations) |
| Overlay update path | One WebSocket, small diffs, no polling |
| Images | WebP, sized for display, preloaded before first use; no remote fonts or images at show time |
| Public page | Server-rendered, cached at the CDN for 1 to 2 seconds during live play |

Test on a cheap Android phone, a low-power Windows laptop running OBS, and a poor mobile network, not only on a developer machine.

### 12.5 Security considerations for the new features

- **Graphics commands** are validated against a schema, rate limited, role-checked, and written to `graphics_events`.
- **Free text** (name strap, headline, rain message) is plain text only, with length limits; it is rendered as text, never as HTML.
- **Images** come only from the organization's asset store (re-encoded on upload), never from arbitrary URLs.
- **Themes** are validated against a schema; fonts must be on the allowed list; asset ids must belong to the organization.
- **Preview channels** are private to the director's session.
- **Share cards** are generated from server data, cached, and contain no tokens or private fields.
- **Public pages** never expose the overlay token, scorer identity, or internal ids beyond the share slug.
- **Polls and predictions** require rate limiting and bot protection; keep free and non-monetary.

---

## 13. Delivery phases and priority

| Phase | Screens | Boards | Features |
| --- | --- | --- | --- |
| **MVP** | Login, Home, Match setup (short), Scoring, Wicket and extras sheets, Go Live, Innings break and Result, Overlay, Live match page | Score bar (3 looks to start with one), tournament bug, watermark, toss, wicket card, boundary burst, innings break summary, target board, result board | Offline queue, undo, overlay link and revoke, basic theme (colors, logos) |
| **P2** | Full wizard, Overlay Studio, Director console, Dashboard (tournaments, import, teams, fixtures, table), Public tournament hub | Pre-match boards, batter and bowler cards, milestones, partnership, over summary, equation, scorecard, POTM, points table, leaderboards, fixtures, utilities | Brand kit, sponsor engine, auto rules, vertical output, green key, share cards, push, languages, edit any ball |
| **P3** | Reports, bracket builder, player records, custom look editor | Worm, wagon wheel, win probability, bracket, head to head, polls, ticker, awards | Voice scoring, shot capture, highlight markers, AI text, API, white label |

**Order of work inside each phase:** design system first, then the engine and graphics contract, then screens, then looks. Do not design every board before the contract exists; boards are cheap once the contract is stable.

---

## 14. Checklist

### Design deliverables

- [ ] Design tokens in code and in the design tool (same names)
- [ ] Component library: buttons, chips, ball dots, sheets, tables, cards
- [ ] Scorer app prototype tested with real scorers at a real ground, in sunlight
- [ ] Every board designed for each look, in 16:9, 9:16 and 1:1
- [ ] Motion spec (durations, easing) in a shared file
- [ ] Language packs for English, Hindi, Nepali, with long-text tests
- [ ] Contrast and color-blind checks on all looks

### Engineering deliverables

- [ ] `Graphic` contract and scene engine in `packages/overlay-kit`
- [ ] Auto-rule evaluator with a queue, cooldown, and priority (unit tested)
- [ ] `theme` schema validation shared between server and studio
- [ ] `gfx` event on `match:{id}` and private `preview:{id}` channel
- [ ] `brand_kits` and `graphics_events` tables with RLS
- [ ] Screenshot tests for every board, look and language
- [ ] Load test: many overlays on one match while the scorer taps quickly
- [ ] Soak test: a full match with the overlay open for hours, watching memory and CPU

### Acceptance tests for the first release

- [ ] A new scorer completes a full match, including a wicket, a no ball and an end of over, without help
- [ ] Network is cut for two overs; scoring continues; the overlay shows the correct score after reconnect
- [ ] The overlay runs in OBS for a full match with no dropped frames caused by the page
- [ ] A leaked overlay link is revoked and the old link stops updating within seconds
- [ ] The result board shows the right text for a win by runs, a win by wickets, and a tie

---

## Appendix A: What happens when a wicket falls (end to end)

1. The scorer taps WICKET, Bowled, Confirm. The local engine updates the score instantly on the phone.
2. The phone queues the event with a client-generated id and sends it to `POST /v1/matches/:id/events`.
3. The server checks role and scorer lock, validates, assigns `seq`, runs the same engine, and writes event plus new state in one transaction.
4. The server evaluates the auto rules for this event: rule "wicket" matches, so it builds a self-contained `gfx` message for `wicket_card` with the batter, dismissal, fall of wicket and partnership.
5. The server broadcasts two messages on `match:{id}`: the score `diff` (version N) and the `gfx` message (version N+1).
6. The overlay applies the diff (bar updates, bar flashes) and shows the wicket card on top of the bar for the hold time, then hides it.
7. The public page receives or re-fetches the new state through the cached endpoint; viewers following the match get a push notification.
8. The graphics event is written to `graphics_events` for audit and for highlight markers.

If the network drops at step 2, steps 3 to 8 happen after reconnect, in order, and the overlay shows the last good score in the meantime.

## Appendix B: New endpoints and channels added by this spec

| Method and path | Who | Purpose |
| --- | --- | --- |
| `PUT /v1/matches/:id/theme` | admin, director | Save and apply a theme (validated) |
| `GET/POST /v1/brand-kits` | admin | Create and list brand kits |
| `POST /v1/matches/:id/graphics` | director | Show, hide, update or clear a graphic (`target`: `preview` or `program`) |
| `POST /v1/matches/:id/scene` | director | Change scene |
| `PUT /v1/matches/:id/auto-rules` | admin, director | Edit automation rules |
| `GET /v1/tournaments/:id/leaderboards?type=runs` | public | Leaderboard data (cached) |
| `GET /v1/public/matches/:slug/share-card?format=9x16` | public | Server-rendered share image (cached) |
| `POST /v1/matches/:id/amend-rules` | admin | Change rules mid-match with a reason, audit logged |
| Channel `match:{id}` event `gfx` | server only | Graphic commands to the overlay |
| Channel `preview:{id}` | server to the director only | Private preview |
