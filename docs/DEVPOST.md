# Slipstream: Devpost submission text

Paste-ready text for the Reddit Game of the Day hackathon form, one section per field. Items in [square brackets] are links to fill in on the day. The background notes behind these claims, with where each lives in the code, are in [`submission.md`](submission.md).

---

## Project name

Slipstream

## Elevator pitch (200 characters max)

A daily racer against other redditors' races from earlier today, replayed as solid cars you draft, get boxed in by and pass. Then your race joins the next driver's grid.

(169 characters)

## Try it out

- Subreddit: https://www.reddit.com/r/SlipstreamRace_dev/
- Demo race: https://www.reddit.com/r/SlipstreamRace_dev/comments/1yf2drt/slipstream_monday_7_december_todays_circuit/
- Demo video: https://youtu.be/G8hZY5oXzPA
- App listing: https://developers.reddit.com/apps/slipstreamrace
- Source code: https://github.com/p4panash/slipstream_devvit

## Built with

devvit, devvit-web, reddit, typescript, react, three.js, webgl, hono, redis, vite, vitest, playwright, web-audio, claude-code, codex

---

## About the project

### Inspiration

Mario Kart and racing games in general: the pack, the fight for the inside line, an item box that turns a race around. Daily and async games usually race you against ghosts, see-through replays of someone's best run. But a ghost can't hold you up, so it isn't really a race. I wanted the feeling of a real pack in a game where nobody is online at the same time. What if the recordings were **solid**? Then a stranger's run from this morning changes your race this afternoon. You have to draft them, find a way past, or get stuck behind them on the hairpin.

Two rules guided every decision: it has to be fun with nobody else around, and a stranger's action has to change your next move.

### What it does

Every day at 00:01 UTC a new race is posted: one circuit, the same for everyone, three laps, about a minute.

- **Other redditors on the grid, more as the day goes on.** Your rivals are other players' races from earlier today, replayed as solid traffic: you draft them, box them in and pass them, and they can hold you up on a hairpin. How many depends on how many people have raced today: one grid place for every four racers (1 to 4 racers give one redditor on your grid, 5 to 8 give two, and from 17 racers on all five rivals are redditors). Clearly named house bots (PaceBot, BrakeBot and others) fill the other places, so the day's first racer still gets a full grid.
- **Winnable whenever you play.** Your rivals are picked from the runs closest to your own pace, with at most one of the day's top five on your grid, and the house bots are matched to your pace too. Whether you race first thing in the morning or late at night, you get a race you can win, and the leaders stay in view as ghosts.
- **Your race becomes someone else's rival.** Your first finished race each day is the one that counts: it goes on the leaderboard and into later players' grids, wearing the car and paint you picked.
- **Simple controls.** Swipe to change lane, hold to brake, swipe down to use an item. The car accelerates by itself. The same game works with arrow keys and Space.
- **Racecraft.** Brake before corners or slide wide. Find the racing line (outside, apex, outside), draft for a slingshot, and use boxes: a **Ghost** to drive through traffic for two seconds, or a **Trap** or **Oil** dropped for whoever's behind you. Rivals use items in your race too.
- **The leaders, as ghosts.** Once people have raced, today's top three run alongside you as see-through gold, silver and bronze ghosts that never block you, so you can follow the fastest lines.
- **A new day, a new place.** Each day has its own circuit, built from the date: hairpins, chicanes, S-bends, sweepers, and lanes that open and close. It's set on snowy Alpine passes, on a Coast circuit with palms and beach huts, or on a City street circuit with a tunnel, by day or at sunset. The week runs Easy, Medium, then Hard at the weekend.
- **The track remembers the day.** Every race that counts lays rubber on the road. On a busy day, a dark line builds up where the crowd drove and where it braked.
- **Boards.** Today by time. This week by points, with each day's top 10 scoring 25, 18, 15 … 1, as at a race weekend. A Hall of fame of daily gold, silver and bronze.
- **Your car.** Ten low-poly cars, twelve paints and decals (stripes, two-tone, a chequered tail, roundels) in fourteen colours. Other players race against your car, so your look travels with your race.

### How I built it

I built Slipstream in under ten days with two AI coding agents as pair programmers: **Claude** (Claude Code) on the game and its code, and **Codex** on the 3D modelling. I directed the design and play-tested every build.

- **Devvit Web.** The game runs inside the Reddit post. Reddit hosts the server and stores the runs, leaderboards and tyre marks, and a scheduled job posts each day's race.
- **The same race everywhere.** Every phone and the server work the race out in exactly the same way, so the server can replay every counted race to check it. That's the anti-cheat, and it's cheap: a whole race is only about twenty taps.
- **A new circuit every day,** generated from the date. The game finds the day's racing line by driving the circuit itself.
- **3D in a post,** with three.js, kept light enough for phones. The card you scroll past in the feed is a simple drawing that loads at once; the 3D game loads when you tap Race.

**Credits.** Cars: "Low Poly Cars" by Cosmo (cosmo-art.itch.io), CC0. Roadside trees, rocks, street lights and grandstands: Kenney's Holiday Kit, City Kit Roads and Racing Kit (kenney.nl), CC0. 3D engine: three.js.

### Challenges I ran into

- **Making recordings react to a race they were never in.** This was the hardest part, and the one that makes the game. A recording is a run from earlier: where a car was and when. In your race, things happen that never happened in it: you sit in front of it on a hairpin, you drop oil in its path, another recording blocks its lane. Played back as it was, it would drive straight through you. It took several rounds to get right. Each recorded car now keeps its recorded pace and line but behaves like a real car in your race: it changes lane only into clear space, waits behind you rather than drive through you, and never cuts in front of a faster car. Time it loses being held up, or to your trap or oil, it can only make back the way you could, in someone's slipstream, so its finishing time is honest. The recording itself never changes, so the next player races the same run.
- **A race everyone can win, at any time of day.** Racing the day's best means losing every time, and racing an empty track in the morning is no race at all. I went through a lot of ideas before landing on the grid described above: redditors in proportion to how many have raced, drawn from runs near your pace with at most one from the top five, and house bots at your pace in the gaps.
- **Solid cars can be no fun.** In early builds a slow car at the front of the grid jammed everyone behind it, and a wall of cars side by side could hold you up for good. The grid now orders cars so nobody has to cross another, there's no drafting for the first 2.5 seconds, and the Ghost item always gets you through.
- **The same race on every phone.** Tiny maths differences between devices would break the server's replay, so the whole race is worked out in whole numbers.
- **Teaching racing in seconds.** The hints appear only at their moment (the first braking point, the first slingshot, the first time you're boxed in) and go away once you've done what they say.

### Accomplishments that I'm proud of

- Asynchronous multiplayer that feels like a pack race: once the day gets going, your rivals are real people's runs.
- Anti-cheat by design: every counted race is replayed on the server, and the tyre marks can't be faked.
- Built from an empty folder to a 3D daily racer on Reddit in under ten days.

### What I learned

Async multiplayer works best when the other players' actions get in your way, not when they're just a score to beat. Determinism has to be designed in from day one: retrofitting it is close to impossible.

### What's next

Night races, earned unlocks for your car, and a "Race of Champions" broadcast where the day's top five race each other and the subreddit watches.

---

## Port declaration

Slipstream is **not a port**. It was built from scratch during the submission period: the first commit is 29 November 2026, and there are over 100 commits since.

---

## Image gallery captions

1. How it plays: race today's redditors, draft to fill the bar, change lane to slingshot.
2. Circuits by day: Coast, City and Alpine.
3. The same circuits at sunset.
4. Racing lines: easy days show the line, hard days have none, and the road wears in with today's rubber.
5. Gold boxes: drive through one for a Ghost, a trap or oil; a Ghost drives straight through cars.

The gallery banners are 2400×1600 (3:2). README screenshots are in `docs/screens/`.

## Video (under one minute)

https://youtu.be/G8hZY5oXzPA (57 s)

1. The feed card: today's circuit with cars lapping it.
2. The grid: other redditors' races from earlier today, as solid cars (bots fill any empty places).
3. A new circuit every day: Alpine, Coast or City, by day or at sunset.
4. Draft, then slingshot: the bar fills behind a car and a lane change fires it.
5. Easy days show the racing line and where to brake; hard days don't.
6. The road wears in: the same corner, clean and then laid with the day's rubber.
7. One race a day counts: the finish, the boards, and your car for the next driver's grid.
