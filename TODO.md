# Slipstream: TODO

## Done (30 Nov)

- **Racing line instead of grip/hold numbers.** The speed numbers are gone (HUD, callout, road).
  The day's racing line is painted on the road, crossing lanes through the corners, amber then
  red where it brakes. The brake animation stays (the red BRAKE band in your lane, the lane tint,
  the brake lights).

## Open

- **Inputs per race doubled** to about 60 for bots on the line (3–4 swipes a corner); target 6–10.
  Options: lane changes that take you across more than one lane, fewer corners per lap, 2 laps.
- **The line is fragile in traffic:** an expert on the line loses 3–5 s in a field (often last),
  since rivals hold the lanes it needs. Maybe that's the contest; maybe the line bonus is too big
  (about 7 s a race over a middle-lane driver). Tune `line` in `CORNER_SPECS` after a phone test.
