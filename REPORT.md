# Slipstream: prototype report (29 Nov 2026)

A glimpse built to answer one question: is Slipstream fun enough to build properly before 8 Dec, next to Culori?

**Recommendation: a conditional go, as a lean build.** The gate is a 10-minute play on your phone (30 Nov). If swiping, braking and the pack feel good in your hands, build the lean scope below (about 6–7 days). If they don't, or if Culori needs more than 2 days from here, it's a no-go and this becomes a post-hackathon idea.

Why it's closer than Rink:
- **The crowd works with 3 players.** With only 3 strangers' runs in the field (no house drivers), the best line changes on 6 of 7 circuits.
- **Runs are short:** about 62 s and 9–13 inputs.
- **The effects are on screen:** a cyan draft tunnel, a slingshot meter, a red name tag on the car holding you, and brake lights.

Why it's still only a conditional go:
- I could not play it with hands on a phone. The play-tests below use a scripted player with human reaction time.
- The build is about a week, and so is the time left.

## Update after the first phone test (29 Nov, evening)

You played it on your phone and asked for seven changes. All seven are in:

| Feedback | Change |
|---|---|
| Too many cars | The solid field is now **5** (was 7), and ghosts show the **top 3** only (was 10). The Race of Champions is the top 5. |
| Random players, ranks, a board by time | **3 runs near your pace + 2 strangers drawn at random from today's board**, a new draw each attempt (seeded, so a run's field can still be stored by id and replayed). Every car shows its **day rank by time** ("#16 u/icicle_ivo"). Results lead with **"#7 of 41 today"** and a board of the top 3 plus the runs around you; the race place is a small "Race: 1st of 6" line. |
| The road disappeared behind me | That was the draw range (26 m behind the car), not cleanup. It now draws 70 m behind and 240 m ahead, past every screen edge, even when the view rotates in corners. |
| S-shaped curves | Every lap now has an **S-bend** (two 60° bends in opposite directions, 10 m apart), plus a hairpin and a medium or gentle bend. The inside lane flips halfway through the S. For the first half, "brake to N" and the throttle hold use the slower of the two halves in your lane, so **one brake covers the whole S** and the middle lanes are usually quickest through it. |
| More lanes | **4 lanes** (4 m each). |
| A bit 3D | A **tilted chase camera**: the road canvas leans back 30° under perspective, so you see further up the road. Cars have raised bodies and cabins, trees are stacked snowy cones, lamps are posts with light, cabins have walls. Name tags are drawn on a flat overlay so they stay crisp. |
| How do I brake? | A **red BRAKE band across your lane** marks where to start braking at your current speed, and your lane is tinted red from there to the corner. Under your speed, the HUD says **"brake to 71"** (amber, then red when you're late) and "hold 71" in the corner. The start card says "Hold to brake to your lane's number". |

**New numbers** (`npm run tune`, 7 circuits):

| | Before (7 cars, 3 lanes) | Now (5 cars, 4 lanes, S-bends) |
|---|---|---|
| Race time, expert | 62.7 s | 62.3 s |
| Drafting changes the finishing position | 74% | 66% |
| Blocking: mean cost / costs over 0.3 s | 1.75 s / 85% | **0.88 s / 67%** |
| Net effect of the field | −0.73 s | 0.00 s (drafting now pays back what blocking costs) |
| Expert over naive, solo / in a field | 2.40 / 2.16 s | 2.49 / 2.70 s |
| Best line changes: pool 0 / pool 3 / 3 runs only / pool 40 | 5 / 5 / 6 / 7 of 7 | 1 / 7 / 5 / 7 of 7 |
| Inputs, scripted human-like player | 9–13 | **17–22** |

What this means:
- **Better:** blocking is half as costly and far less often unfair, and the field no longer makes you slower on net. Strangers still change the best line on 5–7 of 7 circuits.
- **House bots matter less:** with 5 cars over 4 lanes, house drivers alone (pool 0) barely change your line (1 of 7). An empty day feels more like a solo time trial.
- **Worse: runs take about twice the inputs** (the S needs a brake, and 4 lanes invite more swipes), well over the 6–10 target. If that feels busy on the phone, the cheapest fix is 2 laps instead of 3.
- **The start jam is mostly gone** with 4 lanes and 5 cars. I couldn't find a held-at-a-corner moment on most circuits; the block screenshots now use `dec-05`.
- **Play-test (scripted, 3 races, pool 40, `dec-04`):** #32, #42 and #38 of the day, 1:06–1:08, with one slide (swerving out of traffic into a slower lane just before a corner). The field now includes two random strangers who can be much faster, so the race place swings more. That reads better now that results are by time.

The original findings follow; the numbers in them are from before this update.

## What was built

`~/Personal Projects/slipstream_devvit`, its own local git repo, committed as it went, not pushed.

- **`src/shared/`: a pure, deterministic engine.**
  - Fixed 60 Hz step.
  - **Every state value is an integer:** position in 1/60 mm, speed in mm/s, lateral position in lane × 100.
  - The seeded RNG is the only randomness (`Math.random` is banned by lint in shared code). The only floats are computed once per track (corner lengths and safe speeds from `sqrt` and `π`, which IEEE 754 rounds identically everywhere) and then floored to integers.
  - **Replay:** a run replays from its inputs plus its field's ids to the same millisecond. That is what a Devvit server would do with a submitted run.
  - `track.ts`: the daily circuit from a seed. Each lap has a start straight, then a hairpin, a medium and a gentle bend in a seeded order and direction, with 2 hazards (oil or cones). Laps are 476–539 m; races run about 60–66 s over 3 laps.
  - `sim.ts`: 3 lanes, auto-acceleration, braking, and lane changes of 18 ticks (0.3 s). Each lane has its own length and safe speed through a corner, and entering above it means a slide one lane wide. It also covers hazards, blocking, lane-change refusal, drafting and the slingshot, 10 Hz recording, and replay from inputs.
  - `pool.ts`:
    - House drivers: 7 labelled bots ("Pace car", "Rookie", …).
    - A day of 40 bot runs with fake usernames, raced in arrival order, so later runs had earlier runs in their field.
    - Field choice by pace, and the grid.
    - "Your car's day" and the Race of Champions.
  - `driver.ts`: bot drivers of 4 skill tiers. A bot brakes once per corner, looks before swiping, dodges hazards, pulls out of holds and fires the slingshot.
  - `story.ts`: the race story.
- **`src/client/`: React 19 + one canvas, plain CSS tokens, synthesised WebAudio.** No other libraries; 87 KB gzipped, mostly React.
  - **Look:** a winter-dusk road with snow banks, pines, lamp glow, cabins and warm headlights, plus a light "snowy afternoon" scheme.
  - **Feel:** a lane-change lean, brake lights (and on the car you're held behind), skid marks and smoke, and wind lines behind every car on straights. While you're drafting, the zone lights up as a cyan tunnel.
  - **HUD and sound:** each lane's safe speed is painted on the road before each corner. A corner callout shows your lane's number, turns amber, then shows BRAKE. There are toasts ("Held behind u/x", "u/x is alongside") and a sound for each event.
- **Tests:** 22 Vitest tests plus `npm run tune`. Screenshots are in `docs/screens/`. Two dev tools: `tools/shoot.mjs` takes screenshots, and `tools/play.mjs` is a real-time scripted player.

### Rules as built, and where I departed from the brief

- **Grid (my choice).** You start at the back; the 7 runs start ahead of you, slowest at the front, in the lane they chose at their own start. A car that starts `d` metres ahead is held back `d / top speed` seconds, so at speed it is level with where its own clock puts it. Its finishing time is its real time.
- **One-way collisions, as briefed, but with a detail.** You are held only by a car *in front* of you. A faster recorded car that catches you from behind passes through you, because recorded cars never react. Recorded cars pass through each other; when two overlap, the one behind is drawn see-through.
- **Throttle hold (added after play-testing).** Within 70 m of a corner, auto-acceleration never pushes you past your lane's safe speed once you're at or under it. Without it, braking early, releasing and turning in sped you up again and you slid. That punished the natural gesture and doubled the brake inputs. Braking too much still costs time, and not braking enough still slides.
- **Field spacing (a small change to "the 7 closest").** It takes the 7 runs closest to your pace, but skips a run within 0.25 s of one already chosen while others remain. Seven runs within 0.2 s drove as one blob.
- **Pool bots aren't solo:** each raced the field of runs already in the pool, like a real day.

## Tuning numbers (`npm run tune`, 7 circuits `dec-01`…`dec-07`, full output in `docs/tuning/tune.txt`)

**Spread by skill** (solo, expert line, 10 bots per tier per circuit):

| Tier | Mean race | Mean lap | Fastest | Slowest | Inputs |
|---|---|---|---|---|---|
| Rookie | 65.97 s | 21.99 s | 62.15 | 69.63 | 16.3 |
| Club | 64.01 s | 21.34 s | 60.87 | 67.61 | 15.4 |
| Quick | 63.30 s | 21.10 s | 60.25 | 67.37 | 14.3 |
| Expert | 62.68 s | 20.89 s | 60.10 | 66.04 | 15.4 |

The day's pool of 40 per circuit runs from 59.10 s (fastest) through 65.33 s (median) to 70.63 s (slowest). Bot input counts include hazard dodges and lane hops for their plan. Humans make fewer (see the play-test).

**How much the solid field matters** (all 280 pool bots re-raced against their own field with each rule switched off):

| Effect | Result |
|---|---|
| **Drafting changes the finishing position** | **74% of races**. Mean gain 1.19 s (median 0.88 s, best 5.23 s) |
| **Blocking** | Held at least once in 98% of races; costs over 0.3 s in 85%; mean cost 1.75 s; changes the finishing position in 84% |
| Net effect of the field (solo time − race time) | −0.73 s: on average the field costs a bot more than drafting gives back |

**Expert line vs naive line:**

| | Margin |
|---|---|
| Expert (best lane per corner, slingshot) over naive (middle lane, club braking, no traffic play), solo | **2.40 s** |
| The same, in a pool-40 field | **2.16 s** |
| Lane choice alone (same braking, middle lane instead of the plan), solo | 0.56–0.82 s per circuit |

The best line is a real choice, not "always inside": the inside lane wins most hairpins, and the middle or outside wins most medium bends. That comes from a safe speed of 2.45 × r^0.625, so the inside lane is quicker through the corner and slower out of it. An earlier exponent (0.75) made the outside win every corner.

## Does the solid field change the best line?

An expert bot searches all 9 corner-lane choices (coordinate descent), alone and then in a field. The last two columns compare the solo-best line driven in the field against the field-best line.

| Field | Circuits where the best line changes | Corners changed (of 9) | Solo-best line loses in the field | Worst case |
|---|---|---|---|---|
| Pool 0 (7 house drivers) | 5 of 7 | 1.3 | 0.76 s | 1.62 s |
| Pool 3 (3 runs + 4 house drivers) | 5 of 7 | 1.7 | 1.05 s | 3.13 s |
| **3 runs only, no house drivers** | **6 of 7** | 1.0 | **1.85 s** | 6.23 s |
| Pool 40 (7 runs closest to your pace) | 7 of 7 | 1.9 | 1.47 s | 3.00 s |

**Yes.** Even 3 strangers' runs change the best line almost every day. Driving your solo-best line through them costs about 2 s.
- **Most of the change is at the first corner of lap 1,** where the field is still packed (you change your start lane or first-corner lane to get round the traffic).
- **At pool 40 it spreads to later laps**, because the cars matched to your pace stay around you all race.

This is Rink's cold-start problem fixed: one recorded car is enough to matter.

## Play-test (honest version)

I can't put a thumb on a phone, so I played through `tools/play.mjs`, a scripted player in real time at 60 fps with a 180 ms reaction time. Its brakes come only from the on-screen cue. In "sighted" mode it reads car positions the way eyes would, and changes lane on simple human rules: pull out of a hold into the clearest lane, fire a full slingshot well before a corner, take the inside at hairpins, and dodge hazards. All runs were on `dec-04`.

| Session | Result | Inputs | Notes |
|---|---|---|---|
| Blind (HUD only), pool 40 | 8th, 1:06.90 | 23 | The BRAKE cue came 1–3 m before the corner: too late for a person. Slid, clipped the cones. **Fixed:** the cue now gives 0.6 s of lead, with an amber warning before it. |
| Blind, after the cue fix | 8th | 39 | Weaving blind into "is alongside" refusals. Releasing the brake early made the car speed up again and slide. **Fixed** by the throttle hold. |
| Sighted, pool 40, race 1 | 8th, 1:05.98 | 10 | Field matched to the pool's median pace: everyone was quicker. |
| Sighted, pool 40, race 2 | **3rd, 1:03.85** | 11 | Field re-matched to my time: "Drafted u/sleetcat and slingshotted past on the start straight on lap 2". |
| Sighted, pool 40, race 3 | 5th, 1:03.88 | 13 | "Drafted u/puddle_jump and slingshotted past on the lake straight", "Passed u/mittens_mo at the Lantern hairpin". |
| Sighted, pool 3 | 8th, 1:04.42 | 9 | **"Stuck behind Sunday driver for 5.9 s on the start straight."** |
| Sighted, pool 0 | 7th, 1:04.28 | 9 | Stuck 2.5 s behind the same bot at the start. |

**Fun (or very likely fun):**
- **The draft-and-slingshot loop is the game.** You tuck in, the cyan tunnel lights, the meter fills, "Swipe to slingshot" pulses, you swing out with a whoosh and pass. It is readable at a glance, it's one input, and it produces the story lines players will repeat. Drafting changes the result in 74% of races.
- **Corners are legible.** The lane speeds painted on the road, plus the callout with your lane boxed, make "inside is slower but shorter" a decision you can see. The throttle hold makes braking one gesture per corner.
- **Matching works.** After one run the field sits at your pace, and you finish mid-pack in real fights (3rd and 5th).
- **Results land.** For example: "Your car raced 6 times: won 0, podium 4, towed others for 12.9 s". That is the line that brings people back.
- **Short:** about 62 s and 9–13 inputs for the sighted player. That is a touch over the 6–10 target; the minimum is 6 (two brakes a lap).

**Not fun, or not yet:**
- **The start jam.** With the slowest at the front of a 3-wide grid, all three lanes are full at the start. In two of my runs I sat 2.5–6 s behind a rookie bot with nowhere to go, which feels unfair, not tactical. I tried spreading the rows to 12 m and it made blocking worse (mean cost 2.46 s against 1.75 s), so I reverted it. It needs a different start (see Risks).
- **Pack mush.** Runs at your pace stay in a pack all race. Recorded cars overlap each other because they pass through each other. With the top-10 ghosts on as well, a pack becomes a stack of overlapping see-through cars (`docs/screens/02` against `04`). Making the car behind see-through helps but doesn't solve it.
- **"Solid only in front" is a rule people will notice.** A faster recorded car passes *through* you from behind. It's consistent (recorded cars never react) but looks odd the first time.
- **Blocking is often costly for bots:** a mean 1.75 s, and the field makes a bot 0.73 s slower on net. Humans who see traffic should do better, but that's unproven.
- **Feel is unverified.** Swipe threshold (22 px), hold-to-brake delay (80 ms), the 0.3 s lane change and the sounds all need a human on a phone.
- **Alone (test 1):** a decent arcade lane racer: brake points, lane choice, hazards. It passes, but it is the field that makes it special.

### Does the top-10 layer help or clutter?

**Both. Help when you're alone, clutter in a pack.**
- **It helps** on straights when the pack is spread out. A dashed "1" 40 m up the road is an instant "where's the leader" reference, and the solid cars stay clearly different: opaque, shadowed, lit, named.
- **It clutters** in the first lap and in any pack, when 10 dashed outlines land on top of 7 solid cars.

Recommendation: default it **off**. When it's on, show only #1 and your own best, or move it off the road into a progress strip at the top ("#1 is 1.2 s ahead").

## Risks

1. **Time (decisive).** About 6–7 days of build against 9 calendar days, with Culori still needing the device pass, Devpost text, video and survey.
2. **The start jam and pack readability** need a real design fix, not tuning. Options:
   - A pace-ordered grid with you in the middle. That gives less blocking, but fewer passes.
   - A rolling start in single file.
   - Only two columns of recorded cars, so your start lane is always open.
3. **Feel on a phone is unverified** (see the play-test).
4. **Payload size.** A run is about 600 samples × 2 integers plus inputs: about 10 KB as JSON, about 3–4 KB delta-encoded. The field is 7 runs plus 10 ghosts. Fine, but it needs encoding work.
5. **Server replay cost.** One replay is about 3,700 ticks, a few milliseconds. Field ids must be stored with each run, and the field must be immutable (runs never edited), or old runs stop replaying.
6. **Cheating.** The server replays inputs, so times can't be forged. But inputs can be scripted (a perfect bot). That's the same risk as any input-replay game.
7. **One-way collision oddities** (pass-through from behind) may draw "bug" comments.

## Estimate to a polished Devvit app by 8 Dec, next to Culori

| Work | Days |
|---|---|
| Devvit scaffold from Culori (inline + expanded entry points, tRPC, devvit.json), daily post from the date seed | 0.5 |
| Server replay of submitted runs (inputs + field ids → the shared engine), reject mismatches, run encoding | 1 |
| Redis run pool (sorted set by time, run blobs), field matching by pace, house drivers seeded per day, ghosts | 1 |
| Your car's day, **for real**: every replayed run credits its 7 field cars (raced, won, towed ms from the replay's draft counters) | 0.5 |
| Race of Champions result post at rollover (top 8 replayed in the post), share text | 1 |
| Fixes from this glimpse: start jam, pack readability, ghost layer default, a first-race tutorial, a fast inline 512 first paint | 1.5 |
| Device pass (touch feel), bugs, Devpost text, video | 1 |
| **Total** | **≈ 6.5–7 days** |

**The lean scope that fits:**
- Skip the result post at first (the Race of Champions plays in the same post, under "Today's best").
- Ghosts show #1 only.
- No light theme.

That brings it to about 5 days. The engine, replay, matching and car's-day logic are already written and tested, which is most of the risk on the server side.

## Go / no-go

**Conditional go.**

| Test | Verdict |
|---|---|
| 1. Fun with no one else around? | **Passes**, modestly: a clean arcade lane racer. |
| 2. Does a stranger's action change my next move? | **Passes strongly**, even with 3 players: the best line changes on 6 of 7 circuits, and drafting decides 74% of finishing positions. This is the strongest answer to test 2 of any prototype so far, and the clearest difference from the pass-through ghost racers in the field. |

What's left is feel (unverified) and time (tight). Play it on your phone first. If it's fun, build the lean scope and keep Culori's remaining tasks on a fixed budget. If it isn't, or if anything in Culori slips, stop: Slipstream keeps as a strong post-hackathon idea.

## Files

- `docs/screens/` (`01`–`09` at 390×844, `20`–`26` at 390×512):
  - `01-start-grid`, `20-512-start-grid`: the grid, with the start card.
  - `02-mid-race-draft`, `21-512-mid-race-draft`: a draft is active (cyan tunnel, meter full, "Swipe to slingshot"), ghosts off.
  - `03-block-at-corner`, `22-512-block-at-corner`: held behind u/driftwood_dee in Owl bend (red tag, brake glow).
  - `04-top10-ghosts-on` / `05-top10-ghosts-off`: the same moment with the ghost layer on and off.
  - `06-results-your-cars-day`, `23-512-results`, `09-light-results`: results with the story and your car's day.
  - `07-race-of-champions`, `24-512-champions`: the Race of Champions with its live order.
  - `08-light-mid-race`, `25-512-light-ghosts`: the light scheme.
  - `26-512-pool0-house-drivers`: an empty day, all house drivers labelled BOT.
- `docs/tuning/tune.txt`: the full tuning output, including every circuit's solo-best and field-best lines.
- `tools/shoot.mjs`, `tools/play.mjs`: the screenshot and play tools (need `playwright@1.57.0` installed outside the repo, `PW=<folder>`).
