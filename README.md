# Drone Derby

An asynchronous multiplayer programming game in the classic factory-race style:
program five moves for your drone, submit, and watch everyone's turn play
out at once — with conveyor belts, gears, lasers, and pits doing their best
to ruin the plan.

**▶ Play now: https://drone-derby.pages.dev**

Stack: Vite + React + TypeScript PWA over a pure, deterministic game engine
(`src/engine/`); Convex backend (`convex/`) for online play, hosted on
Cloudflare Pages + Convex prod.

## Quick start (local)

Two terminals:

```sh
npm install
npm run dev                                # Vite dev server → http://localhost:5173
```

```sh
CONVEX_AGENT_MODE=anonymous npx convex dev # local Convex backend (no account needed)
```

The Convex CLI writes `.env.local` with `VITE_CONVEX_URL` on first run.
Without it, the app still works but falls back to **hot-seat only** (no
online games, editor stays local-first).

Other commands: `npm test` (Vitest), `npm run typecheck`,
`npm run build`, `npm run deploy` (Convex prod + Cloudflare Pages).

## Firing up the playtest

**Recommended: play on prod** — https://drone-derby.pages.dev

- **Multiplayer**: Create game → pick a board → share the invite code (or
  the `#/join/CODE` link). The second player can be another browser
  profile, an incognito window, or a phone — players are anonymous, no
  sign-up. Program your registers, submit, and the turn executes when
  everyone's in; push notifications (installed PWA) nudge you when it's
  your move.
- **Solo rules-testing**: Hot-seat mode from the lobby — two players, one
  screen, no backend round-trips.
- **New players**: the in-app rules live at `#/rules` (linked from the
  lobby, the join screen, and hot-seat setup) — point first-timers there.

## The 3D board (the default since Phase 3D-7)

The player-facing board renders in WebGL: the programming screen, the
replay, the highlight reel, online and hot-seat alike. **3D / 2D** in the
board's top-left corner switches renderer at any time — mid-turn, mid-replay,
without losing where you are — and the choice is remembered across turns and
reloads. The DOM board is the fallback, not a museum piece: it is what a
machine without WebGL2 gets, what a failed scene falls back to, and what
anyone on an old phone can choose.

- `?render=dom` forces the flat board for one session (e.g.
  `.../?render=dom#/hotseat`) and always wins, whatever is stored.
  `?render=3d` forces the other way, but **cannot** overrule a machine that
  has no WebGL2.
- **No WebGL2** → the flat board, with the 3D button disabled and a reason
  on hover. Nothing is silently blank.
- **If the 3D scene fails to start** (a bad chunk, a dead driver) the board
  swaps itself to the flat one on the spot and files a telemetry entry. That
  downgrade lasts the page load only — a reload puts you back in 3D, because
  your stored choice was never overwritten.
- The **editor and the board thumbnails are always DOM**, whatever the
  toggle says. They are not affected by any of this.

The 3D board's tiles are modelled — an industrial factory floor, from
`public/models/tiles.glb` (rebuild with `npm run art:tiles`, which needs
Blender). It deliberately does **not** match the flat board's palette, so
the setup-screen thumbnails and the editor look like a different game to the
one you play. That is expected. If the `.glb` is missing the board falls back
to the old procedural primitives and logs one warning.

The six robots are the **Astra racing bots** — Rollo, Grudge, Tack, Slip,
Sprig and Zephyr, one per seat colour — built in the browser from their
three.js modules (`src/components/board3d/astra/`), and **animated**: Rollo's
one big tyre and Grudge's axles roll, Tack walks a tripod gait, Slip skates,
Sprig bounces on its pogo, Zephyr's four slicks spin, and every head looks
round while idle. The animation clock is **distance travelled, not time**, so
a robot's parts move exactly as far as the robot does and everything stops
dead the moment the board settles. A bot that fails to build shows as a plain
box; the board always loads. The flat board's robot pictures
(`public/robots/robot-N.png`) are rendered from the same modules with
`npm run art` (needs `npm run dev` running).

Camera, on both the programming screen and the replay:

| Gesture | Does |
|---|---|
| drag / one finger | orbit and tilt |
| wheel / pinch | zoom |
| right-drag / two fingers | pan — this parks the camera (*Free*) |
| double-click / double-tap | back to the default view and auto-follow |

The overlay in the board's **top-right** corner picks who the camera
follows: **Action** (whatever is happening — the default), **My robot**
(locks onto your robot's area; disabled in a pass-and-play replay, which has
no single local player), **Free**. **↺** resets the view — the camera only;
it never changes your renderer choice. The renderer toggle keeps the
opposite corner, so the two never collide.

Your angle, tilt and zoom are remembered across turns and reloads, so ↺
**Watch again** in the replay controls re-runs the turn from wherever you
have parked the camera.

## Inviting friends

The friend-facing walkthrough lives **in the app** (join screen → "First
time?" → the *Your first game* section at the top of `#/rules`), so an
invite link is all a first-timer needs. The host-side flow:

1. **Create game** on https://drone-derby.pages.dev, pick a board
   (Proving Grounds is the gentlest first track).
2. In the game lobby, **copy the invite link** and send it however you
   like. Each friend opens it, types a name, joins — no account.
3. Program and submit your own turn. The turn executes when everyone has
   submitted; if someone stalls, an installed PWA with 🔔 notifications
   nudges them, or just ping them yourself.
4. **Feedback lands in telemetry**: crashes upload automatically, and the
   🐞 button (bottom-left, every screen) files their notes. Mine it with
   `npx convex run telemetry:recent --prod`.

Paste-ready invite message:

> Wanna playtest my robot-programming game? It's a robot factory race in the
> browser — plan 5 moves, submit, watch everyone's plans collide.
> Turns are async, so play whenever. No account needed, ~2 min to learn
> (there's a "First time?" link when you join). If anything feels broken
> or confusing, smash the 🐞 button and tell me. → LINK

## TV mode (couch play)

Big screen shows the board and plays every turn; everyone programs on their
own phone. Remote players can be in the same game. 2–6 players: the boards
built on the dockyard (Grand Circuit, Hot Zone, Rattle Oven and the layout
boards) and The Gauntlet have 6 docks; the smaller boards seat 4.
Phone-readable start card: `docs/couch-how-to.md`.

1. Create the game on a phone. Pick a **turn timer** if you want one
   (Off by default; 1 min · 2 min · 5 min · 1 h · 24 h — the host can
   change it in the game lobby until the game starts).
2. On the TV's browser type the short address **`drone-derby.pages.dev/tv`**
   (or `/tv/<code>`) and then the invite code; a `#/tv` start page takes it
   (case and spaces ignored, no sign-in). Also: **📺 Show on TV** from the
   game lobby, or **Watch on a TV** on the home screen (`#/tv/<code>`). The TV shows a QR code — friends scan it
   to join. The board and text scale to the TV (1080p and 4K checked).
   **Host without a seat:** tick **📺 I'm just running this (no seat)** when
   creating the game (on the TV's own browser, say). Every seat goes to
   joiners, the lobby offers **🪑 Take a seat myself**, and once started the
   host's screen is the TV view.
3. Phones that join through the TV's QR (`#/join/<code>/couch`) are
   **🎮 Controller mode** for that game automatically: they skip the turn
   replays (the TV plays them) and get a **🃏 Program | 🗺 Board** switch:
   Program shows the cards, Board shows the course full width so a player
   can study it privately (hold or tap a square for what it does).
   The host ticks it in the game lobby (tapping 📺 Show on TV also does).
   It is per game, so the same phone still replays its other games.
   Remote players leave it off.
4. When the timer runs out, anyone still programming gets random cards
   from their hand in every empty register (the official rule) and the
   turn runs. The TV plays it, then goes back to the board.

**Hedgerow Hustle works on the TV too**, the same way: create the game with
the *Hedgerow Hustle* switch, open it on the TV, scan the QR. The TV lobby
shows each seat's racer as the phones pick them (every player picks on their
own phone in the game lobby; anyone with no racer when the host starts is
dealt a random free one). On a controller phone the racer cards are one per
row, the same Program | Board switch applies and the cards come first.

## Hedgerow Hustle (the hex game)

A second game living beside Drone Derby: the same rules moved to a hex grid,
as a woodland race between ten animals that each play differently. The racers
sitting a race out watch from the bank, and the podium is a tree stump. Two
ways in:

- **Pass & play**: `#/hex` (or the **Hedgerow Hustle** card in the
  lobby). Needs no backend and no sign-in.
- **Online**: under **New online game**, switch from *Drone Derby* to
  *Hedgerow Hustle* and create. Same invite code and link, same turn timer,
  same async loop (watch the turns you missed → program → wait) as Drone
  Derby. In the game lobby every player ranks their favourite racers on their
  own phone; the start deals each player their best one still free, and the
  lobby previews that deal. **Anyone who ranks nothing is dealt a random free
  one**. The lobby's game list tags these games *Hedgerow Hustle*.

What is there today:

- 2–6 players, pass & play or online, on **four starter courses** — pick one
  from the thumbnails at setup (pass & play) or on the *New online game* card:

  | Course | Level | What it teaches |
  |---|---|---|
  | First Meadow | easy | moving and turning: open grass, 4 pits, a few walls, two mending spots |
  | Ant Trails | medium | belts and gears: a long ant column running south-east between the start and flag 1, an express column south across the top, a short one north on the east side, and a gear where each long trail lets go |
  | Millpond | hard | everything that moves or hurts you: a stream whose current carries you south-east into a pond, a whirlpool (spins you, 1 damage a register), two pushers on the one-hex bank north of the pond, two Magic Missile emitters crossing on flag 3, and a purple portal pair that skips the first stream crossing |
  | Hedge Garden | medium | the showcase: the last flag stands in a hedge-walled garden with an ant ring marching round it; three gates, a one-way stile, two Trapdoor Spiders on the lanes, a stream in front of flag 2 |

  All four are 12 × 10 with the same six start hexes and three flags.
- **Build your own course** at `#/hex/editor` (the *Build a course* link on
  the pass & play setup). Paint any of the 16 tile kinds, drag to paint,
  right-click to erase, `[` `]` turn the facing; walls go on whichever side
  of a hex you click nearest; lasers, pushers, crushers, flamers and flags on
  a tile toggle per hex; *Remove hex* cuts holes in the slab. The panel on the
  right lists what stops the course being playable (and warns about a flag a
  spawn can't walk to). The draft saves itself on this device. **Test play**
  opens pass & play with the draft picked as *Editor draft*. **Save online**
  (signs you in as a guest the first time) stores the course on your account
  and moves to `#/hex/editor/<id>`, where *Save* updates it in place. Saved
  courses show up as *mine* in the pass & play picker and on the *New online
  game* card (the unsaved draft is pass & play only).
- Six facings. Turn cards are **Soft** (60°) and **Hard** (120°) Left/Right
  plus About-Face; the deck is still 84 cards on the classic priority ladder.
- 3D board by default (drag to orbit, wheel to zoom, right-drag to pan, ↺ to
  reset), with a flat 2D board as the fallback — same `?render=dom` /
  `?render=3d` switch and 3D/2D toggle as Drone Derby.
- Numbered ghosts while programming, six-way facing choice after a respawn,
  "Rest next turn" (power-down), "Fill the rest for me".
- **Ten racers, one of each per race.** Every player picks one at setup (or
  taps "Surprise me"); each has one perk and one flaw, both passive:

  | Racer | Perk | Flaw |
  |---|---|---|
  | Hare | Leap: a Move 3 starts with a bound of 2, clearing a pit or a racer between (walls still stop it) | holds 8 cards |
  | Badger | Immovable: other racers can't shove it (pushers and belts still move it) | its Move 3 moves 2 |
  | Otter | Swimmer: water never slows it, belt bends never turn it | blowgun reaches 3 hexes |
  | Mouse | draws 10 cards | a shove sends it sliding 2 hexes |
  | Squirrel | Climber: a Move 1 crosses a wall | registers start locking at 4 damage |
  | Mole | Burrower: falling in a pit costs no life | blowgun hits only the next hex |
  | Hedgehog | Spines: a racer that shoves it takes 1 damage | every card acts 100 later |
  | Fox | every card acts 50 earlier, and it wins ties | wrenches heal it nothing (flags still do) |
  | Shrew | blowgun deals 2 | 2 lives |
  | Stoat | Bully: a racer it shoves takes 1 damage | destroyed at 8 damage |

  Spines and bully hurt once per card, however far the shove goes. The
  numbers are first guesses, to be tuned from playtests
  (`src/hex/engine/racers.ts` is the whole roster, as data).
- In 3D the racers are the ten woodland animals (they walk when they move;
  the 2D tokens carry the racer's initials), on textured woodland tiles.
  Belts are army-ant columns marching the way they carry you (they hurry
  when a belt moves someone), currents ripple downstream, Magic Missiles
  fire from a crystal on a mossy stone, and a trapdoor is a Trapdoor
  Spider's burrow whose lid flies open when someone drops in. With
  *reduce motion* on, the ants and ripples hold still.

Not there yet: trinkets, taunts and the highlight reel online, card-face
art. The rules engine handles
more board elements than the four courses show (crushers, flamers, oil,
teleporters, repulsors — `src/hex/engine/`, own test suite).

How online works: the server (`convex/games.ts`) runs both games through one
adapter per game (`src/online/gameKinds.ts`), so lobby, invites, the turn
clock, secrecy and replays are one code path. A game row with no `gameKind`
is Drone Derby.

Headless checks (no window), with `npx vite --port 5199 --strictPort` running:

- `python scripts/e2e/hex_e2e.py [--course ant-trails|millpond]` — pass &
  play: pick the course, a few turns and a scripted win on both boards;
  screenshots in `screengrab/hex/`.
- `python scripts/e2e/hex_online_e2e.py` — online, against the DEV Convex
  deployment (`npx convex dev --once` first): Ant Trails picked on the create
  card, three phones, racer picks (a
  taken racer refused by the server, an unpicked player dealt one), two
  turns, then a turn run by the timer; screenshots in `screengrab/hex-online/`.
- `python scripts/e2e/couch_e2e.py --game hex --base http://localhost:5199/`
  — couch: a TV at 1080p and 4K plus four phones joined through the QR
  link, a racer picked on a phone showing on the TV lobby, two turns played
  on the TV; screenshots in `screengrab/couch-hex/`.

## Test-everything checklist

### Screens

- [ ] Lobby: create game, board picker shows 10 built-in thumbnail cards
      (the tall composed thumbs — Grand Circuit and the four authentic
      boards — stay inside their cards)
- [ ] Flag placement: "Customize flags" under the board picker (online
      create AND hot-seat setup) expands to a clickable board — click
      floor to add a flag, click a flag to remove it, reset restores the
      printed layout; the created game plays with the custom flags, and
      an untouched expander leaves the board exactly as printed
- [ ] Flags on any square: in "Customize flags", click a belt, gear,
      wrench or other standable square — the flag shows as a corner badge
      and the square keeps working (a belt under a flag still carries you;
      claiming happens where you END the register). Pits, trap-doors and
      docks refuse a flag
- [ ] Combine boards (online create AND hot-seat setup): "Combine boards"
      under the board picker — pick 2 / 3 side by side, 2 stacked, or 2 × 2,
      choose a board per slot; the preview shows the one course with one
      set of docks (up to 36 per side). Start it, play a turn; the online
      game rebuilds the same course server-side from the board keys
- [ ] How to play (`#/rules`): opens from the lobby card, the join
      screen's "First time?" link (back returns to the invite), and
      hot-seat setup; "Your first game" walkthrough sits on top;
      board-element sprites render in the legend
- [ ] Invite self-serve: a first-time friend can get from the invite
      link to a submitted turn using only the join screen + rules
      walkthrough (no host hand-holding)
- [ ] Sound toggle (🔊/🔇 in lobby header + replay controls): OFF by
      default; turn it on, reload — it stays on; sounds play in replays
      (phase 25: gentler clip set, loudness-normalized — worth an unmute)
- [ ] Hedgerow Hustle (`#/hex`): pick a course (First Meadow, Ant Trails, Millpond, Hedge Garden) → pick racers → program → replay → win, in 3D and 2D
- [ ] Hedgerow Hustle course editor (`#/hex/editor`): paint 2 spawns and a flag → panel goes green; wall a hex side (lands on the side you clicked nearest); drag a belt, Ctrl+Z takes back the whole drag; Remove hex leaves a dashed hole, paint on it to bring it back; reload — the draft is still there; Test play → *Editor draft* is selected → play a turn (`scripts/e2e/hex_editor_e2e.py`)
- [ ] Saved hex course: Save online → URL becomes `#/hex/editor/<id>`; reload — the course comes back; rename + Save keeps the id; `#/editor/<id>` (classic) says not found; the course is a *mine* card in pass & play and on New online game → Hedgerow Hustle, and a game created on it uses it (`hex_editor_e2e.py --online`, dev Convex)
- [ ] Ant Trails: end a register on an ant column and get carried along the arrows; a gear turns you 60°
- [ ] Hedgerow Hustle look: walls are hedges, flags are numbered banners, the camera swoops in the first time a course opens, animals not racing watch from the far bank and hop when a flag is claimed, and a win ends on a 3D podium (a portrait in 2D)
- [ ] Hedge Garden: the ants carry you round the garden hedge; the south stile lets you out but not in; a Trapdoor Spider takes you on its printed registers
- [ ] Millpond: the stream carries you into the pond, the whirlpool spins and hurts, a pusher shoves you off the bank, the purple portals swap you, both Magic Missiles hit a racer standing on flag 3
- [ ] Hedgerow Hustle online: New online game → Hedgerow Hustle → create;
      join from a second phone; each phone picks a racer (the other's is
      greyed out); leave one player unpicked and start — they get a random
      racer; program → replay → next turn on both phones; with a 1 min
      timer, an unprogrammed turn runs itself; "Watch past turns" replays
      any turn; a classic game created right after still plays as before
- [ ] Hot-seat: full game start → programming → replay loop
- [ ] Online: create → join via invite code from a second browser/phone
- [ ] Rejoin: close the tab mid-game, reopen the game link, state intact
- [ ] Programming dock: deal, drag/tap cards into registers, submit, taunt
- [ ] Ghost preview: each programmed register shows a translucent ghost
      badged with its number (1–5) where the robot ends that register —
      belts/gears/pits included, other robots ignored (no pushes); two
      registers on one square share a badge ("2·3"); a death shows a red ✕;
      updates on every placement change
- [ ] Board tooltips (both games, 3D and 2D): hover a square with a mouse, or hold / tap it on a phone, and a box says what is there; a trap door, pusher, crusher or flamer names its exact registers (`scripts/e2e/g3b_tooltips.py`)
- [ ] Phase-timed pieces: every trap door, pusher, crusher and flamer shows its register numbers; in a replay, during a register it acts on it gets a gold ring (and a short quiver unless reduced motion is on) (`g3b_tooltips.py --armed`)
- [ ] Turn replay: animations match outcomes; auto-plays for the player
      who was waiting
- [ ] **Renderer, both ways**: a fresh browser lands on the 3D board with
      no URL flag; **2D** in the board's top-left corner swaps to the flat
      board mid-turn without losing the turn; the choice survives a reload;
      `?render=dom` forces flat against a stored 3D choice
- [ ] **Both renderers reach everything**: programming, ghost preview,
      replay, ★ Highlights, online catch-up and Turn history all work with
      the toggle set either way
- [ ] ★ Highlights: the replay controls offer it on an eventful turn (and
      hide it on a dull one); beats play back to back with a counter, ✕
      returns to the replay where you left it
- [ ] Visual polish: belts scroll in their travel direction (express
      visibly faster), each seat's robot has a distinct silhouette +
      bright nose light, lasers glow/pulse, damaged robots flash
      (all animation respects OS reduced-motion settings)
- [ ] **Robots move like machines**: treads roll and the hexapod walks
      while a robot drives, and every part stops the instant it arrives
- [ ] **The board reacts to hits**: the key light dips red on damage,
      dims on a destruction, and pulses in time with a laser beam
- [ ] **Hazards land**: a shockwave under the crusher's slam, a flamer
      burst, a pulse on the hazard that hurt you, and an arc joining both
      ends of a teleport
- [ ] **The camera performs, briefly**: a short orbiting sweep on a win,
      and the view widens a little when it whips across the board to
      re-aim — never on an ordinary move
- [ ] **Reduced motion**: with the OS setting on, a replay reaches a
      still, settled board — no sweep, no bob, no rolling treads, and
      nothing left mid-pose
- [ ] Editor (`#/editor`): paint tiles/walls, validation, save online,
      import/export JSON — always the flat board, never a canvas, whatever
      the renderer toggle is set to
- [ ] Editor tools: palette grouped into sections (Terrain / Hazards /
      Movers / Course / Edges / Eraser) with single-key hotkeys shown on
      each button (e.g. W wall, C conveyor, K checkpoint, E eraser);
      hotkeys don't fire while typing in the board-name field
- [ ] Editor templates: "New from template…" replaces the draft with a
      copy of any built-in board ("Copy of <name>", one undo step)
- [ ] Editor renumber: delete a checkpoint → numbering error appears →
      "Renumber flags" button in the validation panel fixes 1..n in
      reading order (undoable)
- [ ] Editor append: ⬆ Append stacks a picked board ABOVE the draft
      (draft keeps its spawn docks, checkpoints renumber from the
      bottom up, one undo step; >24 tall is refused with an alert)
- [ ] Tall boards on a phone: Grand Circuit's tiles never shrink below
      legible — the board pans inside its frame instead (page itself
      never scrolls sideways)
- [ ] Gallery: publish a board, see it listed, play it, fork it
      ("forked from X by Y" appears on the fork's card once published)
- [ ] Push notifications: installed PWA, allow → nudge arrives when the
      other player submits
- [ ] **Seatless host**: tick *I'm just running this (no seat)*, create; the
      lobby shows no seat taken + **Take a seat myself**; two phones join and
      take the first two seats; **Start game**; the host's screen becomes the TV
      view (`couch_e2e.py --seatless-host`, classic and `--game hex`)
- [ ] **TV short address**: `/tv` (and `/tv/ABC 234`, `/tv/`) lands on the
      code box; typing a code + Enter opens that game's TV screen
- [ ] **TV mode**: `#/tv/<code>` in a signed-out browser shows the QR +
      code + players; after start it shows the board, ✓/⏳ per player and
      the countdown, and plays each new turn once (opening it mid-game does
      not replay the backlog), then the winner screen at the end
- [ ] **Turn timer**: a 1-min game counts down on every phone and the TV;
      lock in one player and wait — the other robot runs a random program
      and the turn executes; an untimed game shows no countdown at all
- [ ] **Controller mode**: with it on, the phone skips the replay and opens
      straight on the next turn with the board collapsed; off, it replays
      as before. A phone that scanned the TV's QR starts with it ticked, and
      it stays off in that phone's other games
- [ ] **6 players**: Hot Zone (or The Gauntlet) takes 6 joins; seats 5–6
      start on the flank docks as a silver tracked bot and a blue hexapod.
      Proving Grounds still says full at 4. Headless check:
      `scripts/e2e/couch_e2e.py --players 6 --board hot-zone --tvs 1080p`

### Mechanics, by board

- [ ] **Proving Grounds** — moves, rotation, chain pushing, edge walls
      blocking movement, checkpoints in order, win on last checkpoint
- [ ] **Spin Cycle** — belts and express belts (express pulses twice),
      gears rotating, pits killing, respawn at last checkpoint; the ring's
      corners are curved belts — a rider carried around one turns with the
      loop ("The bend swings X around"), so a lap keeps you aimed along it
- [ ] **The Gauntlet** — corridor lasers dealing damage per register-end,
      damage locking registers at 5+, route trade-offs (safe lane vs
      gauntlet vs belts) actually feel like choices
- [ ] **Pushers (The Gauntlet / Grand Circuit)** — the numbered wall
      plates: park a robot in front of one and it's shoved a space on
      exactly the registers printed on it (1/3/5 amber, 2/4 steel) —
      "Pusher shoves X" caption, thud, bump ring; shoves chain-push,
      are wall-blocked, and can dump you in a pit; the Gauntlet's
      corridor pair forces the lane switch on a clock, and the Grand
      Circuit baffles bounce dock campers south
- [ ] **Vortex Arena** — express whirlpool carries 2 cells/register;
      Move 2 shoots through a core gear gate, but STOPPING on one spins
      you every register (u-turn is the escape); core pits punish
      sloppy hops; does riding vs walking feel like a real choice? The
      whirlpool's corners are curves too — riders swing around with it
- [ ] **Pit Archipelago** — islands split by 1-wide pit channels; the
      floor causeways are free but demand exact programs (one wrong
      column is a life, and loitering on a shore invites a shove into
      the channel); belt bridges carry you over hands-free but the
      south one is swept by a laser (≈2 damage per crossing); gears on
      the causeway landings spin you on arrival — do both crossings
      see real use?
- [ ] **Grand Circuit** — Spin Cycle stacked on a dockyard staging
      board (12×17, the composed one): launch from the south docks
      through the baffle walls, then the whole Spin Cycle race above;
      Spin Cycle's old spawn row is plain floor
- [ ] **Hot Zone** (authentic; 12×19 over the dockyard) — nearly every tile is
      radiation: END THE TURN on green and take 1 damage; the bright
      mottled waste burns 1 per REGISTER ended on it. Four teleporters
      hurl you (card + 2) squares past walls and drains; belt lines feed
      them — and continue out the rims as death runs. The bare-metal
      rest pockets are one-way-walled: you can always leave, but belts
      can't shove you in — flag 2 sits in one (enter from N/W only).
      Drains are pits with grates. Check the one-way walls read
      red/green in both renderers
- [ ] **Rattle Oven** (authentic; 12×19 over the dockyard) — every
      belt is express and every line feeds the four-flamer oven in the
      middle; the oven's one-way doors (green side out) let belts and
      pushes shove you IN but nothing walks back out — check red/green
      band art on all 12 one-ways; something in the oven burns on every
      register, so escape via the blue/orange portal pairs or eat 1 a
      phase; eight trap-doors in stacked pairs guard the portals
- [ ] **The 23 transcribed boards** (authentic, faithful and unmirrored;
      each 12×19 over the dockyard, our names, our three flags):
      Atoll, Beam Lattice, Cog Yard, Crossroads, Far Straight, Gambit,
      Gorge Run, Packing Plant, Scrapyard, Service Lane, Short Circuit,
      Sinkhole Grid, Smelter, Spillway, Spiral Mill, Strongroom, Summit,
      Switchyard, The Rift, The Ring, Tool Room, Turntable, Windmill.
      Start a hot-seat game on each and play a turn: does every element
      look like what it does? House rules to judge (see Rules screen):
      OIL (Far Straight, Gorge Run, Service Lane, Tool Room, Summit —
      you slide one more square), WATER + currents + whirlpools
      (Spillway), the STEEP centre of Summit (drop off, can't climb on)
- [ ] Repair (any board): end a damaged robot's turn on a wrench tile or
      a checkpoint flag → 1 damage comes off (replay caption + a pip
      drops); at 5+ damage, repairing back below the threshold unlocks
      the register and next turn's hand is one card bigger
- [ ] Lives: 3 lives, death → respawn, last life → eliminated
- [ ] Respawn facing: die (pit/edge/10 damage), and while programming the
      next turn a "Back in play — face:" arrow row appears — toggling it
      turns your robot live on the board; submit and the replay opens
      with the robot swinging to your pick before register 1
- [ ] Power-down: hit "⏻ Power down next turn" in the programming footer →
      the replay ends with "powers down — all systems off"; next turn your
      seat gets a one-tap Stay/Wake screen, all damage clears at the turn
      start (repair caption + pips to 0), and the robot sits dimmed while
      belts still carry it and lasers still hit it (that damage sticks);
      wake and the following hand is 9 − damage cards
- [ ] Win: first to tag all checkpoints in order ends the game

### When something breaks

- **Crashes log themselves** — window errors, unhandled rejections, and
  React render errors upload automatically (and always land in a local
  buffer, even offline).
- **Anything that just feels wrong** — tap the **🐞 button** (bottom-left
  on every screen) and type a quick note. It records your note plus the
  current route/game so it can be found later.
- **Every report carries the build version** — the small stamp at the
  bottom of the lobby (e.g. `2.0.0+c3e8b77+20260731`). Ask playtesters to
  read it back when reporting by hand.

### Reading playtest logs

- **The digest** is the first stop:
  `node scripts/telemetry-digest.mjs --prod` (add `--hours 24` to narrow;
  drop `--prod` for local dev). One screen: the game funnel
  (created → joined → started → turns → finished), turn errors, renderer
  fallbacks, crash/note rows verbatim, sessions and versions seen. Game
  mutations log server-side `flow` rows automatically (create/join/start/
  submit/execute/finish/nudge), so the funnel needs no client cooperation.
- Raw rows: `npx convex run telemetry:recent --prod` (or without
  `--prod` for local dev), or the `telemetry` table in the Convex
  dashboard. In the browser console, `ddTelemetry.dump()` shows the local
  buffer and `ddTelemetry.note('...')` files a note.
- Pruning between rounds:
  `npx convex run telemetry:clear '{"olderThanDays": 7}' --prod`.

## Repo map

- `src/engine/` — pure deterministic engine (no DOM/IO/randomness; seeded
  RNG only). Shared verbatim by client and Convex.
- `src/components/` — React UI. The player-facing board is WebGL by default
  (`board3d/`, chosen in `board/BoardView.tsx`); the DOM/CSS-grid board
  (`board/Board.tsx`) is its fallback and the editor's only renderer.
- `src/services/` — client plumbing (Convex client, routing, push, telemetry)
- `convex/` — backend functions + schema
- `docs/game_mechanics_md.md` — rules source of truth

## License

MIT, see [LICENSE](LICENSE).
