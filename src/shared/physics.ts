/**
 * Physics constants. Everything in the simulation is an integer:
 * - speed `v` is in mm/s;
 * - track position `s` is in "S units" of 1/60 mm, so one tick (1/60 s)
 *   at speed v advances s by exactly v on a straight;
 * - lateral position `x` is lane * 100 (0, 100, 200, 300; 400 on an extra lane), in between while
 *   changing lane.
 * No floats enter the per-tick state, so a replay is bit-identical on any machine.
 */
export const TICK_HZ = 60;
/** S units per millimetre. */
export const S_PER_MM = TICK_HZ;
export const S_PER_M = 1000 * S_PER_MM;

/** The road's lanes (corners, the grid, the racing line). */
export const LANES = 4;
/** Lane 4: an extra lane beside lane 3, open only on some straights (`Track.spans`). */
export const EXTRA_LANE = LANES;
/** Every lane a car can be in. */
export const MAX_LANES = LANES + 1;
export const LANE_WIDTH_M = 4;
/** Lane index × 100 of the road's centre line (between the two middle lanes). */
export const CENTRE_X = ((LANES - 1) * 100) / 2;

export const VMAX = 32_000; // mm/s
export const V_MIN = 3_000; // braking never stops the car dead
/** Auto-acceleration, mm/s per tick: strong from a standstill, gentle near the top. */
export const accelAt = (v: number, vTop: number): number =>
  40 + Math.floor((Math.max(0, vTop - v) * 110) / VMAX);
export const BRAKE = 330; // mm/s per tick (about 20 m/s²)
export const COAST_DRAG = 25; // mm/s per tick when above the current top speed

export const LANE_CHANGE_TICKS = 18; // 0.3 s
export const CAR_LEN = 4_500 * S_PER_MM; // 4.5 m in S units
export const ALONGSIDE_MARGIN = 500 * S_PER_MM; // extra space needed to pull alongside
/** A car occupies a lane when its lateral position is within this of the lane centre. */
export const OCCUPY = 75;

// Drafting and the slingshot.
export const DRAFT_RANGE = 2 * CAR_LEN; // gap behind a car on a straight
export const DRAFT_V = 1_800; // extra top speed while in the draft
export const DRAFT_ACCEL = 25; // extra mm/s per tick while in the draft
export const METER_MAX = 1000;
export const METER_CHARGE = 16; // per tick in the draft (about 1 s to fill)
export const METER_DECAY = 3; // per tick out of the draft
export const SLING_MIN = 250; // meter needed to fire
export const SLING_V = 5_000; // extra top speed at a full meter
export const SLING_TICKS = 90; // 1.5 s
export const SLING_ACCEL = 120;

// Corners: grip and understeer. The throttle is on whenever you aren't braking.
/** A corner opens up after its apex: over its second half the grip limit rises by up to this (‰). */
export const EXIT_GAIN = 250;
/** % of the grip limit the tyres take before the car starts to run wide. */
export const SLIDE_TOLERANCE = 103;
/** Running wide: the car drifts outward (‰ over the limit − 30) / WIDE_DIV lane-hundredths a tick (at least 1). */
export const WIDE_DIV = 12;
/** The fastest the car runs wide (lane-hundredths per tick: a lane in about 0.14 s, far over the limit). */
export const WIDE_MAX = 12;
/** Running wide, the tyres scrub (‰ over the limit) / SCRUB_DIV mm/s per tick, with no throttle. */
export const SCRUB_DIV = 2;
/** The most the tyres scrub off in a tick (mm/s): 18 m/s², a little less than the brakes. */
export const SCRUB_MAX = 300;
/** Back under the limit, the car settles to the middle of its lane (lane-hundredths per tick). */
export const SETTLE = 3;
/** Beyond the outer lane's middle by more than this (lane-hundredths), you're on the snow. */
export const VERGE_AT = 55;
export const VERGE_MAX = 95;
/** On the snow: mm/s lost per tick, with no throttle. */
export const VERGE_DRAG = 800;
/** Off into the snow, the wheels spin for a second once you're back on the road (no throttle). */
export const SNOW_SLIP_TICKS = 60;
/** A car beside you on the outside stops the drift this far over (lane-hundredths), with a bump. */
export const BUMP_AT = 25;
/** % of speed kept sliding into a car on the outside (milder than swiping into one: CONTACT_KEEP). */
export const BUMP_KEEP = 96;
export const SKID_TICKS = 36;

// Contact with other cars: you swipe into one alongside, run into one ahead, or one runs into you.
/** % of your speed kept when you touch another car. */
export const CONTACT_KEEP = 92;
/** How far back a rival you hit drops (S units): time it only makes back in a slipstream. */
export const CONTACT_LAG = 1_000 * S_PER_MM;
/** Closing faster than this (mm/s) on the car ahead is a hit, not a smooth slot-in behind it. */
export const REAR_HIT = 2_500;
/** The car in front of a hit is pushed forward this far (S units), over about half a second. */
export const REAR_PUSH = 500 * S_PER_MM;
/** Run into from behind, you're shoved forward this much (mm/s). */
export const RAMMED_PUSH_V = 1_500;
/** The lurch toward the car you swiped into (lane-hundredths); it settles back. */
export const CONTACT_LURCH = 20;

// Hazards. Cones cost speed; oil costs your line (you slide a lane toward the middle of the road).
export const OIL_KEEP = 90; // % of speed kept
export const OIL_SLIP_TICKS = 18; // no acceleration while slipping
/** Sliding on oil: no steering until you're through (about half a second). */
export const OIL_LOCK_TICKS = 30;
export const CONE_KEEP = 68;

// Items: a box (one row per lap) gives a Ghost, a Trap or Oil. Traps and oil are dropped behind
// you and last this race only; they hit whoever drives over them, you or a rival.
export const TRAP_KEEP = 58; // % of speed kept when you hit one
export const TRAP_SLIP_TICKS = 48; // spinning: no acceleration for 0.8 s
/** A dropped item lands this far behind the car that drops it. */
export const TRAP_BACK = CAR_LEN;
/** A Ghost drives through cars for 2 s... */
export const GHOST_TICKS = 120;
/** ...and never ends inside a car: it lasts until clear, up to 4 s in all. */
export const GHOST_MAX_TICKS = 240;
/** Traffic this close (ahead or behind) changes the odds of what a box gives. */
export const ITEM_NEAR = 3 * CAR_LEN;
/** Odds out of 100 for Ghost, Trap, Oil: a car close ahead (or beside), close behind, both, open road. */
export const ITEM_ODDS: Record<
  'ahead' | 'behind' | 'both' | 'open',
  readonly [number, number, number]
> = {
  ahead: [60, 20, 20],
  behind: [10, 45, 45],
  both: [40, 30, 30],
  open: [34, 33, 33],
};
/** A rival drops its trap or oil this long after picking it up: at least... */
export const RIVAL_DROP_MIN = 30;
/** ...plus up to this many ticks more (at once, with a car close behind it). */
export const RIVAL_DROP_SPAN = 150;
/** A rival drops at once with a car this close behind it in its lane. */
export const RIVAL_DROP_BEHIND = 2 * CAR_LEN;
/** A rival that isn't held up uses its Ghost anyway after this long. */
export const RIVAL_GHOST_WAIT = 600;
/**
 * What a hazard or item costs a rival that hits it off its recorded line (S units it drops back,
 * at up to a third of its speed: about 2.5 s for a trap). A little under what the same hit costs
 * you on a clear straight (14 m, 3 m and 33 m, measured in sim.test.ts), since braking for the
 * next corner takes some of yours back.
 */
export const RIVAL_CONE_LAG = 10 * S_PER_M;
export const RIVAL_OIL_LAG = 2_500 * S_PER_MM;
export const RIVAL_TRAP_LAG = 24 * S_PER_M;

/** A ghost eases from your spot into its own line over this. */
export const MERGE_TICKS = 90;

// Rivals: recorded runs made solid. They follow their recording but never drive through a car.
/** The space a rival needs in a lane, ahead and behind, before it moves into it. */
export const RIVAL_GAP = CAR_LEN + 1_500 * S_PER_MM;
/** A rival won't pull in front of a faster car unless it has this many ticks of the closing speed spare. */
export const RIVAL_CUT_TICKS = 90;
/** Ticks a rival waits behind a slower car before it pulls out to pass. */
export const RIVAL_PASS_AFTER = 20;
/** A rival won't pull out to pass into a lane with a hazard this close ahead. */
export const RIVAL_HAZARD_LOOK = 40 * S_PER_M;
/** The grid's row spacing. */
export const ROW_GAP = 8 * S_PER_M;
/**
 * You start this far behind the start line, and the grid sits between you and the line (the front
 * row is START_BACK − ROW_GAP = 3 m behind it). Every run starts here, so times stay comparable.
 */
export const START_BACK = 11 * S_PER_M;
/** No drafting in the first 2.5 s: nobody leaves the grid already towed. */
export const DRAFT_FROM_TICK = 150;

export const LAPS = 3;
/** No hazard this close after the line: the field leaves the grid bunched up and needs room to spread. */
export const HAZARD_FROM_LINE = 150 * S_PER_M;
export const SAMPLE_EVERY = 6; // 10 Hz recording
