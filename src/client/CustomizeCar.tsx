// Customize car: pick your model, paint, decal and decal colour. Your car behind the panel (the
// broadcast camera circles it) wears each pick at once; Save sends it to the server, and from
// then on other redditors race against it.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type {
  CarModelId,
  DecalColourId,
  DecalId,
  Look,
  PaintId,
  Swatch,
} from '../shared/looks';
import {
  CAR_MODELS,
  CAR_NAMES,
  DECALS,
  DECAL_COLOURS,
  PAINTS,
  drawLook,
  sameLook,
} from '../shared/looks';
import { carGeos, preloadCar } from './cars';
import { saveLook } from './net';
import { Panel } from './ui';
import { savedLook, setMyLook, tryLook } from './visuals';

type SaveState = 'idle' | 'saving' | 'failed';

/** Your car from above (front up) with a decal: the decal picker's chips. */
const DecalArt = ({
  decal,
  paint,
  colour,
}: {
  decal: DecalId;
  paint: string;
  colour: string;
}) => {
  const clip = useId();
  const pattern = (() => {
    switch (decal) {
      case 'twin':
        return (
          <>
            <rect x="7.6" y="0" width="3" height="40" />
            <rect x="13.4" y="0" width="3" height="40" />
          </>
        );
      case 'centre':
        return <rect x="8.5" y="0" width="7" height="40" />;
      case 'side':
        return (
          <>
            <rect x="3" y="7" width="2" height="26" />
            <rect x="19" y="7" width="2" height="26" />
          </>
        );
      case 'twotone':
        return <path fillRule="evenodd" d="M0 0h24v40H0z M6.5 5h11v30h-11z" />;
      case 'chequer':
        return (
          <>
            {[0, 1, 2, 3, 4, 5].flatMap((col) =>
              [0, 1, 2, 3, 4].map((row) =>
                (col + row) % 2 === 0 ? (
                  <rect
                    key={`${col}-${row}`}
                    x={3 + col * 3}
                    y={23 + row * 3}
                    width="3"
                    height="3"
                  />
                ) : null
              )
            )}
          </>
        );
      case 'roundel':
        return (
          <>
            <circle cx="12" cy="7" r="3.2" />
            <circle cx="3.6" cy="21" r="3" />
            <circle cx="20.4" cy="21" r="3" />
          </>
        );
      default:
        return null;
    }
  })();
  return (
    <svg viewBox="0 0 24 40" aria-hidden="true">
      <defs>
        <clipPath id={clip}>
          <rect x="3" y="1.5" width="18" height="37" rx="6" />
        </clipPath>
      </defs>
      <rect x="3" y="1.5" width="18" height="37" rx="6" fill={paint} />
      <g clipPath={`url(#${clip})`} fill={colour}>
        {pattern}
      </g>
      <path className="cz-glass" d="M6.5 12.5h11l-1.4 4.5h-8.2z" />
      <path className="cz-glass" d="M7.4 29h9.2l1 3H6.4z" />
      <rect
        x="3"
        y="1.5"
        width="18"
        height="37"
        rx="6"
        fill="none"
        className="cz-outline"
      />
    </svg>
  );
};

const Swatches = <Id extends string>({
  list,
  value,
  label,
  onPick,
}: {
  list: readonly Swatch<Id>[];
  value: Id;
  label: string;
  onPick: (id: Id) => void;
}) => (
  <div className="cz-swatches" role="group" aria-label={label}>
    {list.map((s) => (
      <button
        key={s.id}
        type="button"
        className="cz-swatch"
        title={s.name}
        aria-label={s.name}
        aria-pressed={s.id === value}
        style={{ background: s.hex }}
        onClick={() => onPick(s.id)}
      />
    ))}
  </div>
);

const nameOf = <Id extends string>(
  list: readonly { id: Id; name: string }[],
  id: Id
): string => list.find((s) => s.id === id)?.name ?? '';

export const CustomizeCar = ({
  online,
  onClose,
  onSaved,
}: {
  /** Off Reddit (the local glimpse) a look is kept for the session only. */
  online: boolean;
  onClose: () => void;
  /** Saved: back to the menu (which says so). */
  onSaved: () => void;
}) => {
  const [saved] = useState<Look>(savedLook);
  const [look, setLook] = useState<Look>(savedLook);
  const [state, setState] = useState<SaveState>('idle');
  const [, setLoaded] = useState(0);
  const foot = useRef<HTMLDivElement>(null);
  /** More to see below (on a phone the sheet scrolls): the save bar fades the content into it. */
  const [more, setMore] = useState(false);

  useEffect(() => {
    const body = foot.current?.closest('.panel-body');
    if (!(body instanceof HTMLElement)) return;
    const check = (): void =>
      setMore(body.scrollTop + body.clientHeight < body.scrollHeight - 4);
    check();
    body.addEventListener('scroll', check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(body);
    for (const c of body.children) ro.observe(c);
    return () => {
      body.removeEventListener('scroll', check);
      ro.disconnect();
    };
  }, [look.decal]);

  // Every model loads now, so picking one shows it at once.
  useEffect(() => {
    let live = true;
    for (const id of CAR_MODELS)
      void preloadCar(id).then(() => {
        if (live) setLoaded((n) => n + 1);
      });
    return () => {
      live = false;
    };
  }, []);

  // Your car wears the look being picked; closing puts back the saved one.
  useEffect(() => {
    tryLook(look);
  }, [look]);
  useEffect(() => () => tryLook(null), []);

  const pick = useCallback((change: Partial<Look>): void => {
    setLook((l) => ({ ...l, ...change }));
    setState('idle');
  }, []);

  const stepModel = useCallback(
    (by: number): void => {
      const i = CAR_MODELS.indexOf(look.model);
      const n = CAR_MODELS.length;
      const next = CAR_MODELS[(i + by + n) % n];
      if (next) pick({ model: next });
    },
    [look.model, pick]
  );

  const changed = !sameLook(look, saved);

  const doSave = useCallback(async (): Promise<void> => {
    if (!changed || state === 'saving') return;
    setState('saving');
    const ok = online ? await saveLook(look) : true;
    if (!ok) {
      setState('failed');
      return;
    }
    setMyLook(look);
    onSaved();
  }, [changed, state, online, look, onSaved]);

  // ← → change the model, Enter saves (unless a button has focus: then it's that button's).
  useEffect(() => {
    const kd = (e: KeyboardEvent): void => {
      if (e.target instanceof HTMLButtonElement) return;
      if (e.key === 'ArrowLeft') stepModel(-1);
      else if (e.key === 'ArrowRight') stepModel(1);
      else if (e.key === 'Enter') void doSave();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [stepModel, doSave]);

  const drawn = drawLook(look);
  const loading = carGeos(look.model) === null;
  const modelAt = CAR_MODELS.indexOf(look.model);

  return (
    <Panel title="Your car" kind="customize" onClose={onClose}>
      <p className="cz-text">
        Other redditors see this look when they race you, and it stays saved for
        all your races.
      </p>

      <div className="cz-part">
        <h3>Model</h3>
        <div className="cz-model">
          <button
            type="button"
            className="icon-btn"
            aria-label="Previous model"
            onClick={() => stepModel(-1)}
          >
            ‹
          </button>
          <b aria-live="polite">
            {CAR_NAMES[look.model]}
            {loading && <i className="cz-spin" aria-label="Loading" />}
          </b>
          <button
            type="button"
            className="icon-btn"
            aria-label="Next model"
            onClick={() => stepModel(1)}
          >
            ›
          </button>
        </div>
        <div className="cz-dots" aria-hidden="true">
          {CAR_MODELS.map((m: CarModelId, i) => (
            <i key={m} data-on={i === modelAt ? 1 : 0} />
          ))}
        </div>
      </div>

      <div className="cz-part">
        <h3>
          Paint <small>{nameOf(PAINTS, look.paint)}</small>
        </h3>
        <Swatches<PaintId>
          list={PAINTS}
          value={look.paint}
          label="Paint"
          onPick={(paint) => pick({ paint })}
        />
      </div>

      <div className="cz-part">
        <h3>
          Decal <small>{nameOf(DECALS, look.decal)}</small>
        </h3>
        <div className="cz-decals" role="group" aria-label="Decal">
          {DECALS.map((d) => (
            <button
              key={d.id}
              type="button"
              className="cz-decal"
              title={d.name}
              aria-label={d.name}
              aria-pressed={d.id === look.decal}
              onClick={() => pick({ decal: d.id })}
            >
              <DecalArt
                decal={d.id}
                paint={drawn.paint}
                colour={drawn.decalColour}
              />
            </button>
          ))}
        </div>
      </div>

      {look.decal !== 'none' && (
        <div className="cz-part">
          <h3>
            Decal colour{' '}
            <small>{nameOf(DECAL_COLOURS, look.decalColour)}</small>
          </h3>
          <Swatches<DecalColourId>
            list={DECAL_COLOURS}
            value={look.decalColour}
            label="Decal colour"
            onPick={(decalColour) => pick({ decalColour })}
          />
        </div>
      )}

      <div className="cz-foot" ref={foot} data-more={more ? 1 : 0}>
        <button
          type="button"
          className="btn-race"
          disabled={!changed || state === 'saving'}
          onClick={() => void doSave()}
        >
          <span>{state === 'saving' ? 'Saving…' : 'Save car'}</span>
        </button>
        {state === 'failed' && (
          <p className="cz-status" role="alert">
            Couldn't save. Check your connection and try again.
          </p>
        )}
      </div>
    </Panel>
  );
};
