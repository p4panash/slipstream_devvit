# Slipstream: Devpost submission text

Paste-ready text for the Reddit Game of the Day hackathon form, one section per field. Items in [square brackets] are links to fill in on the day. The background notes behind these claims, with where each lives in the code, are in [`submission.md`](submission.md).

---

## Project name

Slipstream

## Elevator pitch (200 characters max)

A daily racer where every car on your grid is another redditor's race from earlier today: solid traffic you draft, get boxed in by and pass. Then your race joins the next driver's grid.

(185 characters)

## Try it out

- Subreddit: https://www.reddit.com/r/SlipstreamRace_dev/
- Today's race: [link to the day's race post]
- App listing: https://developers.reddit.com/apps/slipstreamrace
- Source code: https://github.com/p4panash/slipstream_devvit

## Built with

devvit, devvit-web, reddit, typescript, react, three.js, webgl, hono, redis, vite, vitest, playwright, web-audio

---

## About the project

### Inspiration

Ghost racers are a staple of daily and async games: you race a see-through replay of someone's best run. But a ghost can't hold you up, so it isn't really a race. I wanted the feeling of a real pack in a game where nobody is online at the same time. What if the recordings were **solid**? Then a stranger's run from this morning changes your race this afternoon. You have to draft them, find a way past, or get stuck behind them on the hairpin.

Two rules guided every decision: it has to be fun with nobody else around, and a stranger's action has to change your next move.

### What it does

Every day at 00:01 UTC a new race is posted: one circuit, the same for everyone, three laps, about a minute.

- **Your grid is real redditors.** The five cars around you are other players' races from earlier today, replayed as solid traffic. They hold their recorded line, pull out to pass slower cars and give way rather than drive through you. You draft them, box them in and pass them. On a quiet morning, clearly named bots (PaceBot, BrakeBot and others) fill the empty places. There's one redditor for every four people who have raced, so the grid fills up with real cars as the day goes on.
- **Your race becomes someone else's rival.** Your first finished race each day is the one that counts: it goes on the leaderboard and into later players' grids, wearing the car and paint you picked.
- **Simple controls.** Swipe to change lane, hold to brake, swipe down to use an item. The car accelerates by itself. The same game works with arrow keys and Space.
- **Racecraft.** Brake before corners or slide wide. Find the racing line (outside, apex, outside), draft for a slingshot, and use boxes: a **Ghost** to drive through traffic for two seconds, or a **Trap** or **Oil** dropped for whoever's behind you. Rivals use items in your race too.
- **The leaders, as ghosts.** Today's top three run alongside you as see-through gold, silver and bronze ghosts that never block you, so you can follow the fastest lines.
- **A new day, a new place.** Each day has its own circuit, built from the date: hairpins, chicanes, S-bends, sweepers, and lanes that open and close. It's set on snowy Alpine passes, on a Coast circuit with palms and beach huts, or on a City street circuit with a tunnel, by day or at sunset. The week runs Easy, Medium, then Hard at the weekend.
- **The track remembers the day.** Every race that counts lays rubber on the road. By evening a dark line shows where the crowd drove and where it braked.
- **Boards.** Today by time. This week by points, with each day's top 10 scoring 25, 18, 15 … 1, as at a race weekend. A Hall of fame of daily gold, silver and bronze.
- **Your car.** Ten low-poly cars, twelve paints and decals (stripes, two-tone, a chequered tail, roundels) in fourteen colours. Other players race against your car, so your look travels with your race.

### How I built it

- **One deterministic engine on both sides.** The race simulation in `src/shared/` uses only integers, a fixed 60 Hz step and seeded randomness (the linter bans `Math.random`). The client and the server run exactly the same race from the same inputs.
- **The server replays every counted race** from its inputs, with luck fixed by the day and the player, and keeps it only if it finishes exactly as claimed and no sooner than it could be driven. A race is only about twenty inputs, so it's cheap to store, send and replay.
- **Circuits from a seed.** Each day's circuit is a closed loop on a 30° grid. Two values are solved so the loop closes exactly and never runs near itself. The day's **racing line** is found by the engine itself (coordinate descent over which lane to take into each corner, driven by a simulated expert) once per day on the server, then cached in Redis, so a phone never runs the search.
- **Solid traffic that's fair.** A recorded car changes lane only into clear space, never cuts in front of a faster car, and waits behind you rather than drive through you. Time it loses in traffic, it can only make back the way you can: in someone's slipstream. Its finishing time is what it really took.
- **3D on a phone, in a post.** three.js and WebGL, with only the stretch of road near the camera drawn. Instanced low-poly scenery is refilled as you drive, and a pixel budget keeps big screens smooth. The cars are a CC0 low-poly pack. Decals aren't textures: the paint's shader draws each pattern from the surface's position on the car, so edges stay crisp on every model at no extra cost.
- **A light feed card.** The post you scroll past is plain HTML and SVG (today's circuit with cars lapping it), with no React or three.js. The 3D game loads only after you tap Race.
- **Devvit Web** with a Hono server and Redis for runs, boards, tyre marks and looks. Scheduled jobs post each day's race and close yesterday's boards. Vitest covers the engine, the verification and the server (with an in-memory Redis), and a scripted real-time player in headless Chromium plays the actual game.

### Challenges I ran into

- **Solid cars can be no fun.** In early builds a slow car at the front of the grid jammed everyone behind it, and a wall of cars side by side on a long corner could hold you up for good. The grid now orders cars so nobody has to cross another, there's no drafting for the first 2.5 seconds, and the Ghost item always gets you through without changing anyone's recording.
- **Determinism across devices.** Floating-point differences between phones would break server replay, so physics, grip and drafting are all in integer maths, down to the corner geometry (square roots of 3 only).
- **Fairness for newcomers.** If you race the day's best, you lose every time. Rivals are drawn near your pace, at most one from the top five, so a first race is winnable and the leaders stay visible as ghosts.
- **Teaching racing in seconds.** The hints appear only at their moment (the first braking point, the first slingshot, the first time you're boxed in), worded for touch or keys, and go away once you've done what they say.

### Accomplishments that I'm proud of

- Asynchronous multiplayer that feels like a pack race, with every rival a real person's run.
- Anti-cheat by design: every counted race is replayed on the server, and the tyre marks can't be faked.
- Built from an empty folder to a 3D daily racer on Reddit in under ten days.

### What I learned

Async multiplayer works best when the other players' actions get in your way, not when they're just a score to beat. Determinism has to be designed in from day one: retrofitting it is close to impossible.

### What's next

Night races, earned unlocks for your car, and a "Race of Champions" broadcast where the day's top five race each other and the subreddit watches.

---

## Port declaration

Slipstream is **not a port**. It was built from scratch during the submission period: the first commit is 29 November 2026, and there are 99 commits since.

---

## Image gallery captions

1. The grid: today's rivals are other redditors' races. Coast circuit, sunset.
2. Racing on the Alpine circuit: the racing line painted through the bend, rivals to draft.
3. A City street circuit at sunset.

Screenshots are in `docs/screens/`.

## Video (under one minute)

| Time | Show | Voice-over or caption |
|---|---|---|
| 0–5 s | The feed card with today's circuit and cars lapping it; tap Race | "Every day, a new circuit. Every car on it is a redditor." |
| 5–15 s | The grid, the start lights, the field leaving the line | "They raced earlier today. Their cars still race." |
| 15–25 s | Tucked behind a car, the slipstream meter fills, slingshot past | "Draft them." |
| 25–32 s | Boxed in on a corner; grab a Ghost and drive through | "Get boxed in. Find a way through." |
| 32–40 s | The gold ghost pulling away; then the finish and "#3 today" | "Chase today's leaders." |
| 40–50 s | Customize car, then the same car appearing in another player's grid | "Then your race joins the next driver's grid." |
| 50–60 s | Quick cuts of Alpine, Coast and City at sunset; the week board; the logo | "Slipstream. Catch them." |

Load the demo data on the dev subreddit before recording (mod menu, "Load demo data") so the grids and boards are full.
