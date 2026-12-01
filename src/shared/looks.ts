// A player's car: model, paint, decal and decal colour, picked on the Customize car screen and
// saved per player. Pure, so the server can check a look and the client can draw it.

export type CarModelId =
  | 'saloon'
  | 'hyper'
  | 'wing'
  | 'gt'
  | 'wedge'
  | 'muscle'
  | 'cruiser'
  | 'hatch'
  | 'suv'
  | 'van';

export const CAR_MODELS: readonly CarModelId[] = [
  'saloon',
  'hyper',
  'wing',
  'gt',
  'wedge',
  'muscle',
  'cruiser',
  'hatch',
  'suv',
  'van',
];

export const CAR_NAMES: Record<CarModelId, string> = {
  saloon: 'Saloon',
  hyper: 'Hyper',
  wing: 'Wing',
  gt: 'GT',
  wedge: 'Wedge',
  muscle: 'Muscle',
  cruiser: 'Cruiser',
  hatch: 'Hatch',
  suv: 'SUV',
  van: 'Van',
};

export const isCarModel = (s: unknown): s is CarModelId =>
  CAR_MODELS.some((m) => m === s);

export type PaintId =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'lime'
  | 'green'
  | 'teal'
  | 'sky'
  | 'blue'
  | 'violet'
  | 'pink'
  | 'silver'
  | 'graphite';

/** Decals also come in white and black (small areas read fine on the snow; a white body doesn't). */
export type DecalColourId = PaintId | 'white' | 'black';

export type Swatch<Id extends string> = { id: Id; name: string; hex: string };

export const PAINTS: readonly Swatch<PaintId>[] = [
  { id: 'red', name: 'Racing Red', hex: '#d3202f' },
  { id: 'orange', name: 'Signal Orange', hex: '#ff6a00' },
  { id: 'yellow', name: 'Sun Yellow', hex: '#f2c230' },
  { id: 'lime', name: 'Lime', hex: '#8cc63f' },
  { id: 'green', name: 'Racing Green', hex: '#1f6b45' },
  { id: 'teal', name: 'Teal', hex: '#1f9e9a' },
  { id: 'sky', name: 'Sky', hex: '#4fa8e0' },
  { id: 'blue', name: 'Royal Blue', hex: '#2a4fc9' },
  { id: 'violet', name: 'Violet', hex: '#7a4fc9' },
  { id: 'pink', name: 'Hot Pink', hex: '#e0448f' },
  { id: 'silver', name: 'Silver', hex: '#b8bec7' },
  { id: 'graphite', name: 'Graphite', hex: '#3a3f47' },
];

export const DECAL_COLOURS: readonly Swatch<DecalColourId>[] = [
  { id: 'white', name: 'White', hex: '#f4f4f2' },
  { id: 'black', name: 'Black', hex: '#16181c' },
  ...PAINTS,
];

export type DecalId =
  'none' | 'twin' | 'centre' | 'side' | 'twotone' | 'chequer' | 'roundel';

export const DECALS: readonly { id: DecalId; name: string }[] = [
  { id: 'none', name: 'None' },
  { id: 'twin', name: 'Twin stripes' },
  { id: 'centre', name: 'Centre stripe' },
  { id: 'side', name: 'Side stripe' },
  { id: 'twotone', name: 'Two-tone' },
  { id: 'chequer', name: 'Chequered tail' },
  { id: 'roundel', name: 'Roundel' },
];

/** A saved look (ids only). */
export type Look = {
  model: CarModelId;
  paint: PaintId;
  decal: DecalId;
  decalColour: DecalColourId;
};

/** A look ready to draw: colours as hex. */
export type CarLook = {
  model: CarModelId;
  paint: string;
  decal: DecalId;
  decalColour: string;
};

/** Your car before you've picked one: the orange Saloon. */
export const DEFAULT_LOOK: Look = {
  model: 'saloon',
  paint: 'orange',
  decal: 'none',
  decalColour: 'white',
};

const paintOf = (v: unknown): PaintId | null =>
  PAINTS.find((p) => p.id === v)?.id ?? null;
const decalOf = (v: unknown): DecalId | null =>
  DECALS.find((d) => d.id === v)?.id ?? null;
const decalColourOf = (v: unknown): DecalColourId | null =>
  DECAL_COLOURS.find((c) => c.id === v)?.id ?? null;

/** A look from untrusted input (`{ model, paint, decal, decalColour }`), or null. */
export const parseLook = (v: unknown): Look | null => {
  if (typeof v !== 'object' || v === null) return null;
  const model = 'model' in v && isCarModel(v.model) ? v.model : null;
  const paint = 'paint' in v ? paintOf(v.paint) : null;
  const decal = 'decal' in v ? decalOf(v.decal) : null;
  const decalColour = 'decalColour' in v ? decalColourOf(v.decalColour) : null;
  if (!model || !paint || !decal || !decalColour) return null;
  return { model, paint, decal, decalColour };
};

/** Stored as `model:paint:decal:decalColour`. */
export const lookToString = (l: Look): string =>
  `${l.model}:${l.paint}:${l.decal}:${l.decalColour}`;

export const lookFromString = (s: string | null | undefined): Look | null => {
  if (!s) return null;
  const [model, paint, decal, decalColour] = s.split(':');
  return parseLook({ model, paint, decal, decalColour });
};

export const sameLook = (a: Look, b: Look): boolean =>
  lookToString(a) === lookToString(b);

const hexOf = <Id extends string>(
  list: readonly Swatch<Id>[],
  id: Id
): string => list.find((s) => s.id === id)?.hex ?? '#888888';

export const drawLook = (l: Look): CarLook => ({
  model: l.model,
  paint: hexOf(PAINTS, l.paint),
  decal: l.decal,
  decalColour: hexOf(DECAL_COLOURS, l.decalColour),
});

/** Colours for drivers without a look (and bots): picked from the name, as before looks. */
const NAME_COLOURS = [
  '#3b6fd8',
  '#2f9e78',
  '#c9354a',
  '#8a56c9',
  '#d6b23a',
  '#4fa3c7',
  '#6b7a8f',
  '#b4508f',
  '#5d8f3a',
  '#2c4f8f',
];

export const nameColour = (name: string): string => {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return NAME_COLOURS[Math.abs(h) % NAME_COLOURS.length] ?? '#3b6fd8';
};

export const nameModel = (name: string): CarModelId => {
  let h = 7;
  for (let i = 0; i < name.length; i++) h = (h * 17 + name.charCodeAt(i)) | 0;
  return CAR_MODELS[Math.abs(h) % CAR_MODELS.length] ?? 'saloon';
};

/** How a driver's car is drawn: their saved look, else a model and colour from their name, no decal. Bots never have a look. */
export const lookFor = (
  name: string,
  house: boolean,
  looks: Readonly<Record<string, Look>>
): CarLook => {
  // Own keys only: a driver called "constructor" mustn't find Object's.
  const saved = !house && Object.hasOwn(looks, name) ? looks[name] : undefined;
  if (saved) return drawLook(saved);
  return {
    model: nameModel(name),
    paint: nameColour(name),
    decal: 'none',
    decalColour: '#f4f4f2',
  };
};
