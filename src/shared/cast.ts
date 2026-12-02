// The demo cast (r/SlipstreamRace_dev only, for recording the submission video): made-up drivers
// with Reddit's default avatars and their own cars, from fast to slow. Hard-coded, so every load of
// the demo data looks the same. The server races them on real days (`server/core/demo.ts`).
import type { SkillTier } from './driver';

export type CastDriver = {
  name: string;
  tier: SkillTier;
  /** How often they race (percent of days). */
  turnout: number;
  /** Their car (`lookToString`: model:paint:decal:decalColour). */
  look: string;
  /** Reddit's default avatar (0–7). */
  avatar: number;
  /** Trophies from the weeks before (gold, silver, bronze), so the hall of fame isn't empty. */
  history: [number, number, number];
};

export const CAST: readonly CastDriver[] = [
  {
    name: 'apex_hunter_',
    tier: 'expert',
    turnout: 100,
    look: 'hyper:red:twin:white',
    avatar: 3,
    history: [6, 3, 1],
  },
  {
    name: 'LateBrakeLarry',
    tier: 'expert',
    turnout: 90,
    look: 'wing:yellow:chequer:black',
    avatar: 1,
    history: [4, 4, 2],
  },
  {
    name: 'slipstream_sally',
    tier: 'expert',
    turnout: 85,
    look: 'gt:sky:centre:white',
    avatar: 6,
    history: [3, 2, 4],
  },
  {
    name: 'gravel_trap_gus',
    tier: 'quick',
    turnout: 95,
    look: 'muscle:orange:side:black',
    avatar: 0,
    history: [2, 3, 3],
  },
  {
    name: 'pitwall_pia',
    tier: 'quick',
    turnout: 80,
    look: 'wedge:violet:roundel:white',
    avatar: 4,
    history: [1, 3, 2],
  },
  {
    name: 'tow_me_maybe',
    tier: 'quick',
    turnout: 75,
    look: 'saloon:teal:twin:white',
    avatar: 7,
    history: [1, 1, 3],
  },
  {
    name: 'hairpin_hannah',
    tier: 'quick',
    turnout: 90,
    look: 'hatch:pink:twotone:white',
    avatar: 2,
    history: [1, 2, 1],
  },
  {
    name: 'kerb_crawler',
    tier: 'club',
    turnout: 85,
    look: 'cruiser:green:centre:white',
    avatar: 5,
    history: [0, 1, 2],
  },
  {
    name: 'oil_slick_rick',
    tier: 'club',
    turnout: 70,
    look: 'suv:graphite:side:yellow',
    avatar: 1,
    history: [0, 1, 1],
  },
  {
    name: 'DraftDodger',
    tier: 'club',
    turnout: 80,
    look: 'gt:blue:none:white',
    avatar: 3,
    history: [0, 0, 2],
  },
  {
    name: 'sunday_driver_99',
    tier: 'club',
    turnout: 65,
    look: 'van:lime:chequer:black',
    avatar: 0,
    history: [0, 0, 1],
  },
  {
    name: 'lane_change_lou',
    tier: 'club',
    turnout: 75,
    look: 'hyper:silver:twin:red',
    avatar: 6,
    history: [0, 1, 0],
  },
  {
    name: 'cone_collector',
    tier: 'rookie',
    turnout: 70,
    look: 'hatch:yellow:roundel:black',
    avatar: 4,
    history: [0, 0, 0],
  },
  {
    name: 'first_lap_freya',
    tier: 'rookie',
    turnout: 60,
    look: 'saloon:red:none:white',
    avatar: 2,
    history: [0, 0, 0],
  },
  {
    name: 'wrong_way_wes',
    tier: 'rookie',
    turnout: 55,
    look: 'muscle:sky:side:white',
    avatar: 7,
    history: [0, 0, 0],
  },
  {
    name: 'just_here_4_snacks',
    tier: 'rookie',
    turnout: 50,
    look: 'van:orange:twotone:white',
    avatar: 5,
    history: [0, 0, 0],
  },
];

/** A cast member's user id (never a real Reddit id: those start t2_ and are lowercase base36). */
export const castId = (i: number): string =>
  `t2_DEMO${String(i + 1).padStart(2, '0')}`;

export const castAvatar = (d: CastDriver): string =>
  `https://www.redditstatic.com/avatars/defaults/v2/avatar_default_${d.avatar}.png`;
