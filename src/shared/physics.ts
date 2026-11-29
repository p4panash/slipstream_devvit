/**
 * Physics constants. Everything in the simulation is an integer:
 * - speed `v` is in mm/s;
 * - track position `s` is in "S units" of 1/60 mm, so one tick (1/60 s)
 *   at speed v advances s by exactly v on a straight;
 * - lateral position `x` is lane * 100 (0, 100, 200, 300), in between while changing lane.
 * No floats enter the per-tick state, so a replay is bit-identical on any machine.
 */
export const TICK_HZ = 60;
/** S units per millimetre. */
export const S_PER_MM = TICK_HZ;
export const S_PER_M = 1000 * S_PER_MM;

export const LANES = 4;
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

// Corners.
/** Within this distance of a corner the auto-throttle never pushes past your lane's safe speed. */
export const COAST_ZONE = 70_000 * 60;
export const SLIDE_TOLERANCE = 103; // % of the safe speed before you slide
export const SLIDE_KEEP = 55; // % of the new lane's safe speed kept after a slide
export const SLIDE_SLIP_TICKS = 40; // no acceleration while the tyres find grip again
export const VERGE_KEEP = 45; // % kept when sliding off the outside lane into the snow
export const BUMP_KEEP = 60; // % kept when the slide hits a car alongside
export const SKID_TICKS = 36;

// Hazards.
export const OIL_KEEP = 82; // % of speed kept
export const OIL_SLIP_TICKS = 30; // no acceleration while slipping
export const CONE_KEEP = 68;

// Traps: picked up from a crate row (one per lap), dropped behind you, waiting for later drivers.
export const TRAP_KEEP = 58; // % of speed kept when you hit one
export const TRAP_SLIP_TICKS = 48; // spinning: no acceleration for 0.8 s
/** A trap lands this far behind the car that drops it. */
export const TRAP_BACK = CAR_LEN;

/** A ghost eases from your spot into its own line over this. */
export const MERGE_TICKS = 90;

// Rivals: recorded runs made solid. They follow their recording but never drive through a car.
/** The space a rival needs in a lane, ahead and behind, before it moves into it. */
export const RIVAL_GAP = CAR_LEN + 1_500 * S_PER_MM;
/** A rival won't pull in front of a faster car unless it has this many ticks of the closing speed spare. */
export const RIVAL_CUT_TICKS = 90;
/** A rival held up makes the time back at about 1.2 m/s over its recording (S units per tick). */
export const RIVAL_RECOVER = 1_200;
/** Ticks a rival waits behind a slower car before it pulls out to pass. */
export const RIVAL_PASS_AFTER = 20;
/**
 * Giving room: when your lane has a hazard this close ahead and cars beside you box you in on both
 * sides, the one furthest back lifts by RIVAL_GIVE (S units per tick, 6 m/s) until you can move over.
 */
export const GIVE_LOOK = 80 * S_PER_M;
export const RIVAL_GIVE = 6_000;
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
export const SAMPLE_EVERY = 6; // 10 Hz recording
