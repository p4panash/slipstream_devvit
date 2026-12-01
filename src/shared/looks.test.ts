import { describe, expect, test } from 'vitest';
import {
  CAR_MODELS,
  DECALS,
  DECAL_COLOURS,
  DEFAULT_LOOK,
  PAINTS,
  drawLook,
  lookFor,
  lookFromString,
  lookToString,
  nameColour,
  nameModel,
  parseLook,
} from './looks';
import type { Look } from './looks';

const look: Look = {
  model: 'muscle',
  paint: 'blue',
  decal: 'twin',
  decalColour: 'white',
};

describe('looks', () => {
  test('a look goes to its stored string and back', () => {
    expect(lookFromString(lookToString(look))).toEqual(look);
    expect(lookToString(look)).toBe('muscle:blue:twin:white');
  });

  test('only known models, paints, decals and decal colours parse', () => {
    expect(parseLook(look)).toEqual(look);
    expect(parseLook({ ...look, model: 'tank' })).toBeNull();
    expect(parseLook({ ...look, paint: 'white' })).toBeNull(); // white is for decals only
    expect(parseLook({ ...look, decal: 'flames' })).toBeNull();
    expect(parseLook({ ...look, decalColour: '#fff' })).toBeNull();
    expect(parseLook({ model: 'gt' })).toBeNull();
    expect(parseLook(null)).toBeNull();
    expect(lookFromString('gt:red')).toBeNull();
    expect(lookFromString(undefined)).toBeNull();
  });

  test('a saved look is drawn with its colours', () => {
    const d = drawLook(look);
    expect(d.model).toBe('muscle');
    expect(d.paint).toBe(PAINTS.find((p) => p.id === 'blue')?.hex);
    expect(d.decalColour).toBe(
      DECAL_COLOURS.find((c) => c.id === 'white')?.hex
    );
  });

  test('drivers without a look, and bots, keep the car picked from their name, no decal', () => {
    const looks = { ann: look, bot: look };
    expect(lookFor('ann', false, looks)).toEqual(drawLook(look));
    const plain = lookFor('bob', false, looks);
    expect(plain).toMatchObject({
      model: nameModel('bob'),
      paint: nameColour('bob'),
      decal: 'none',
    });
    // A bot never wears a look, even one saved under its name.
    expect(lookFor('bot', true, looks).decal).toBe('none');
    // Names that are Object's own keys find nothing.
    expect(lookFor('constructor', false, {}).decal).toBe('none');
  });

  test('the lists: 10 models, 12 paints, white and black extra for decals, 7 decals', () => {
    expect(CAR_MODELS).toHaveLength(10);
    expect(PAINTS).toHaveLength(12);
    expect(DECAL_COLOURS).toHaveLength(14);
    expect(DECALS.map((d) => d.id)).toContain('none');
    expect(parseLook(DEFAULT_LOOK)).toEqual(DEFAULT_LOOK);
  });
});
