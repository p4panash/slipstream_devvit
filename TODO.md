# Slipstream: TODO

## Done (30 Nov)

- **Racing line instead of grip/hold numbers.** The speed numbers are gone (HUD, callout, road).
  The day's racing line is painted on the road, crossing lanes through the corners, amber then
  red where it brakes. The brake animation stays (the red BRAKE band in your lane, the lane tint,
  the brake lights).

## Next

- **Show the racing line only on easy rounds.** The painted line is a learner's aid: show it on
  easy rounds (an easy day or difficulty to be defined: e.g. early in the week, a practice
  run, or a first race on a circuit) and hide it on the others, where you read the corners
  yourself. The BRAKE band in your lane and the callout stay everywhere.

- **Pick your car.** Ask the player to choose a car (the six in `src/client/cars.ts`) and a
  styling (colour, maybe a stripe or roof colour), store both with each run, and draw recordings
  and ghosts in their driver's car and styling. Today rivals get a model from their name and
  yours comes from `?car=`.

## Open

- **More lanes, or a way to pass.** Rivals now follow the racing line too, and with more cars
  than lanes there's no room left to overtake: the field fills the road through the corners.
  Options: a fifth (or sixth) lane, a passing move (e.g. a slingshot that slips you past a car
  ahead in the same lane when there's room beside it), wider straights before corners, or rivals
  that leave the line more often when someone is close behind.

- **Inputs per race doubled** for bots on the line (41–55 now that bots drive it loosely; 3–4 swipes a corner when they follow it); target 6–10.
  Options: lane changes that take you across more than one lane, fewer corners per lap, 2 laps.
- **The line is fragile in traffic:** an expert on the line loses 3–5 s in a field (often last),
  since rivals hold the lanes it needs. Maybe that's the contest; maybe the line bonus is too big
  (about 7 s a race over a middle-lane driver). Tune `line` in `CORNER_SPECS` after a phone test.
