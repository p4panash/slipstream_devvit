# Slipstream

**Today's redditors are already on the grid. Catch them.**

Slipstream is a daily lane racer that you play in a Reddit post. Every car on your grid is another redditor's race from earlier today, replayed as solid traffic. Those cars hold you up in corners, you can tuck in behind them to draft, and you can pass them. When you finish, your race joins the grid for the next drivers.

Everyone races the same circuit each day, in a new place and at a new time of day. A race is three laps and lasts about a minute.

**Play on [r/SlipstreamRace_dev](https://www.reddit.com/r/SlipstreamRace_dev/)** · Built for Reddit's Game of the Day hackathon on the [Developer Platform](https://developers.reddit.com/)

<p align="center">
  <img src="docs/screens/grid-coast.jpg" width="31%" alt="The start grid on a coast circuit at sunset: palm trees, the sea, five rival cars with name tags, and a Start button with a lane picker">
  <img src="docs/screens/race-alpine.jpg" width="31%" alt="Mid-race on a snowy Alpine circuit: the player's orange car beside rivals, with the racing line painted green and yellow through the next bend">
  <img src="docs/screens/race-city.jpg" width="31%" alt="A city street circuit at sunset between tall buildings, with barriers, cones and the racing line through an S-bend">
</p>

## How to play

Tap **Race** on today's post. Pick your lane on the grid, wait for the lights, and go. The car accelerates by itself, so you only steer, brake and use items.

| | On a phone | On a keyboard |
|---|---|---|
| **Change lane** | Swipe left or right (keep sliding to cross two lanes) | ← → or A, D (Shift goes all the way across) |
| **Brake** | Hold anywhere on the screen | Hold Space |
| **Use an item** | Swipe down | Enter |

- **Corners.** Brake before a corner, not in it. Go in too fast and the car slides wide and loses speed, and far too fast puts you off the road. On easier days a red band across your lane shows where to brake, and the racing line painted on the road shows the fastest way through: in from the outside, across to the inside at the apex, and back out.
- **Slipstream.** Tuck in behind a car to draft it. The slipstream meter fills, and a lane change then slingshots you past.
- **Traffic.** Rival cars are solid. They drive their recorded line, pull out to pass slower cars and won't drive through you. You can box them in, too.
- **Boxes.** Drive through a gold box for an item. **Ghost** lets you drive through cars, cones, oil and traps for 2 seconds. A **Trap** or **Oil** drops behind you for whoever comes next. What you get depends on the traffic: stuck behind a car, a Ghost is likely; with a car on your tail, a trap or oil. Rivals pick up and use items in your race too.
- **Ghosts.** Today's three fastest races run alongside you as see-through gold, silver and bronze ghosts. They never block you, so you can follow the leaders' lines.

Short hints show up during your first races, at the moment they matter, and go away once you've done what they say.

## One race counts

Your **first finished race each day is the one that counts**. It goes on the leaderboard and becomes your car in other players' grids. After that you can practise as much as you like, but practice races aren't saved.

Who you race depends on how busy the day is. There's one redditor on your grid for every four people who have raced today, up to five. Clearly named bots (PaceBot, BrakeBot and others) fill the other places. Rivals are picked near your pace, and at most one comes from today's top 5, so a newcomer's first race is winnable.

## Every day is different

- **A new circuit every day,** built from the date: hairpins, chicanes, S-bends, sweepers, and lanes that open up or close.
- **Three places:** snowy Alpine passes, a Coast circuit round an island with palms and beach huts, or a City street circuit with a short tunnel. Each race runs by day or at sunset.
- **The week gets harder:** Easy on Monday and Tuesday, Medium midweek, Hard from Friday to Sunday, with tighter corners and more hazards. The chip on the start card shows the day's difficulty.
- **The track wears in.** Every race that counts lays rubber on the road. In the morning the road is clean. By evening a dark line shows where the crowd drove and braked.

## Leaderboards

- **Today:** everyone's race that counts, by time. A day closes at midnight UTC, and the next race is posted at 00:01 UTC.
- **This week:** each day's top 10 score points for the week, 25, 18, 15 down to 1, as at a race weekend.
- **Hall of fame:** each day's top 3 win gold, silver or bronze, ranked like a medal table.

## Your car

After your first race, **Customize car** lets you pick one of 10 cars, 12 paints, and a decal (stripes, two-tone, a chequered tail or roundels) in any of 14 colours. Your car is what other redditors race against, so your look goes with your race into their grids.

## Fair play

Every race that counts is replayed on the server from your inputs before it goes on the board, and kept only if the replay finishes exactly as claimed. What the boxes give in your counted race is fixed by the day and by you, so it can't be rerolled. The menus follow Reddit's light or dark mode, and the game works with touch or a keyboard.

---

## For developers

A [Devvit Web](https://developers.reddit.com/) app. A light feed card (`inline.html`, no React or three.js) opens the game (`game.html`, React and three.js) in Reddit's expanded view. A Hono server with Redis keeps the day, the runs, the boards and the cars' looks. The race engine in `src/shared/` is deterministic (integer state, a fixed 60 Hz step, seeded randomness), so the client and the server run the same race from the same inputs.

```sh
npm install
npm run dev        # local glimpse, no Reddit: http://localhost:5320/
npm test           # engine + app tests
npm run build      # Devvit build → dist/client, dist/server
npm run playtest   # devvit playtest on your dev subreddit
npm run deploy     # checks, build, devvit upload
```

The full reference (the Devvit layout, the race rules as the engine applies them, URL parameters for quick looks, and a map of the code) is in [`docs/DEVELOPING.md`](docs/DEVELOPING.md). The prototype's findings are in [`REPORT.md`](REPORT.md).

## Credits

- **Cars:** "Low Poly Cars" by Cosmo (cosmo-art.itch.io), CC0 1.0 (public domain). Ten of its twelve cars, renamed to generic names: saloon (coupe), hyper (fenyr), wing (ghini), gt (italia), wedge (lamb), muscle (kamaro), cruiser (mobil), hatch (rally), suv (armor), van. Not used: jeep (its grille is a trademark) and police.
- **Roadside:** Kenney (www.kenney.nl), CC0 1.0: Holiday Kit (snowy pines `tree-snow-a/b`, `tree`, `rocks-large`), City Kit Roads (`light-curved` street light), Racing Kit (`grandStandCovered`, as `grandstand.glb`). Files in `src/client/public/env/`, each Holiday/City set with its kit's `Textures/colormap.png`.
