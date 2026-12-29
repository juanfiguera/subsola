import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_OFF,
  STORAGE_KEY,
  hiddenLayers,
  parseLayerChoices,
  readLayerChoices,
  saveLayerChoices,
  withChoice,
} from './layerPrefs';
import { layersPanel } from './layers';

describe('layer defaults', () => {
  it('opens on the pipes: utilities, services and active work on, street features off', () => {
    const hidden = hiddenLayers({});
    for (const on of ['water', 'sewer', 'gas', 'electric', 'telecom', 'steam', 'work', 'services'])
      expect(hidden.has(on as never)).toBe(false);
    for (const off of ['hydrant', 'catch-basin', 'manhole', 'street-lamp', 'traffic-signal'])
      expect(hidden.has(off as never)).toBe(true);
    expect(hidden.has('linknyc')).toBe(true);
    expect(hidden.has('electric-structure')).toBe(true);
    expect(hidden.has('dig-spots')).toBe(true);
  });

  it('lays choices over the defaults', () => {
    const hidden = hiddenLayers({ hydrant: true, gas: false });
    expect(hidden.has('hydrant')).toBe(false);
    expect(hidden.has('gas')).toBe(true);
    expect(hidden.has('street-lamp')).toBe(true);
  });
});

describe('withChoice', () => {
  it('records a switch flipped away from its default', () => {
    expect(withChoice({}, 'hydrant', true)).toEqual({ hydrant: true });
    expect(withChoice({}, 'water', false)).toEqual({ water: false });
  });

  it('forgets a switch flipped back, so it follows the defaults again', () => {
    expect(withChoice({ hydrant: true }, 'hydrant', false)).toEqual({});
    expect(withChoice({ water: false }, 'water', true)).toEqual({});
  });

  it('leaves the choices it was given alone', () => {
    const before = { hydrant: true };
    withChoice(before, 'manhole', true);
    expect(before).toEqual({ hydrant: true });
  });
});

describe('parseLayerChoices', () => {
  it('reads what was saved', () => {
    expect(parseLayerChoices('{"hydrant":true,"gas":false}')).toEqual({
      hydrant: true,
      gas: false,
    });
  });

  it('drops layers this version does not know', () => {
    expect(parseLayerChoices('{"hydrant":true,"trees":true}')).toEqual({ hydrant: true });
  });

  it('treats anything unreadable as no choices', () => {
    expect(parseLayerChoices(null)).toEqual({});
    expect(parseLayerChoices('not json')).toEqual({});
    expect(parseLayerChoices('["hydrant"]')).toEqual({});
    expect(parseLayerChoices('{"hydrant":"yes"}')).toEqual({});
  });

  it('keeps every default-off layer a known key', () => {
    const saved = Object.fromEntries([...DEFAULT_OFF].map((key) => [key, true]));
    expect(parseLayerChoices(JSON.stringify(saved))).toEqual(saved);
  });
});

describe('the buildings switch', () => {
  afterEach(() => vi.unstubAllGlobals());

  const memoryStorage = () => {
    const stored = new Map<string, string>();
    return {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
    };
  };

  it('starts on, so the street reads as a street until someone hides it', () => {
    expect(hiddenLayers({}).has('buildings')).toBe(false);
  });

  it('turns off and back on, and back at its default stops being a choice', () => {
    const off = withChoice({}, 'buildings', false);
    expect(off).toEqual({ buildings: false });
    expect(hiddenLayers(off).has('buildings')).toBe(true);
    expect(withChoice(off, 'buildings', true)).toEqual({});
  });

  it('is remembered across visits', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    saveLayerChoices(withChoice({}, 'buildings', false));
    expect(localStorage.getItem(STORAGE_KEY)).toBe('{"buildings":false}');
    expect(hiddenLayers(readLayerChoices()).has('buildings')).toBe(true);
    saveLayerChoices(withChoice(readLayerChoices(), 'buildings', true));
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(hiddenLayers(readLayerChoices()).has('buildings')).toBe(false);
  });

  it('draws as a switch in the layer list, saying whether it is on', () => {
    const row = {
      key: 'buildings',
      label: 'Buildings',
      color: 'var(--ink)',
      massing: true,
    } as const;
    const on = layersPanel([], [row], hiddenLayers({}), false);
    expect(on).toContain('role="switch" aria-checked="true" data-layer="buildings"');
    expect(on).toContain('>Buildings<');
    expect(on).toContain('layer-swatch is-massing');
    const off = layersPanel([], [row], hiddenLayers({ buildings: false }), false);
    expect(off).toContain('aria-checked="false" data-layer="buildings"');
  });
});
