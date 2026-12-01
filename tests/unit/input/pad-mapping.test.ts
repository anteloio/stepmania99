import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InputManager } from '../../../src/input';
import { PadLearner, parsePadMapping, padLanes, type PadMapping } from '../../../src/input/pad-mapping';

// Lanes: 0 left, 1 down, 2 up, 3 right
function pad(pressed: number[] = [], axes: number[] = [0, 0], mapping: GamepadMappingType = '', id = 'Test Dance Pad'): Gamepad {
  return {
    id,
    index: 0,
    mapping,
    timestamp: 1,
    connected: true,
    buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i), touched: false, value: pressed.includes(i) ? 1 : 0 })),
    axes,
  } as unknown as Gamepad;
}

/** A pad sending left, right, up, down on buttons 0-3 (the order OutFox maps some pads to) */
const LRUD: PadMapping = {
  lanes: [
    { kind: 'button', index: 0 },
    { kind: 'button', index: 3 },
    { kind: 'button', index: 2 },
    { kind: 'button', index: 1 },
  ],
};

describe('PadLearner: step on each arrow once', () => {
  const stepOn = (l: PadLearner, buttons: number[], axes?: number[]) => {
    const lane = l.feed(pad(buttons, axes));
    l.feed(pad([], axes?.map(() => 0)));
    return lane;
  };

  it('learns left, down, up, right in order', () => {
    const l = new PadLearner();
    l.feed(pad());
    expect(stepOn(l, [0])).toBe(0);
    expect(stepOn(l, [3])).toBe(1);
    expect(stepOn(l, [2])).toBe(2);
    expect(stepOn(l, [1])).toBe(3);
    expect(l.mapping()).toEqual({ ...LRUD, padName: 'Test Dance Pad' });
  });

  it('a button already held when it starts does not count', () => {
    const l = new PadLearner();
    expect(l.feed(pad([5]))).toBeNull();
    expect(l.feed(pad([5]))).toBeNull();
    expect(l.feed(pad([5, 0]))).toBe(0);
  });

  it('the same button twice is ignored', () => {
    const l = new PadLearner();
    l.feed(pad());
    stepOn(l, [0]);
    expect(stepOn(l, [0])).toBeNull();
    expect(l.step).toBe(1);
  });

  it('pads that use axes work (and a resting axis does not)', () => {
    const l = new PadLearner();
    l.feed(pad([], [0, -1])); // axis 1 rests at -1
    expect(l.feed(pad([], [-1, -1]))).toBe(0);
    expect(l.learned[0]).toEqual({ kind: 'axis', index: 0, dir: -1 });
  });

  it('no mapping before all four arrows', () => {
    const l = new PadLearner();
    l.feed(pad());
    stepOn(l, [0]);
    expect(l.done).toBe(false);
    expect(l.mapping()).toBeNull();
  });
});

describe('parsePadMapping: saved settings are checked', () => {
  it('keeps a valid mapping', () => {
    expect(parsePadMapping({ ...LRUD, padName: 'X' })).toEqual({ ...LRUD, padName: 'X' });
  });

  it.each([
    ['nothing', undefined],
    ['wrong type', 'b0,b1'],
    ['3 lanes', { lanes: LRUD.lanes.slice(0, 3) }],
    ['bad kind', { lanes: [...LRUD.lanes.slice(0, 3), { kind: 'key', index: 1 }] }],
    ['bad axis dir', { lanes: [...LRUD.lanes.slice(0, 3), { kind: 'axis', index: 1, dir: 2 }] }],
    ['negative index', { lanes: [...LRUD.lanes.slice(0, 3), { kind: 'button', index: -1 }] }],
    ['same input twice', { lanes: [LRUD.lanes[0], LRUD.lanes[0], LRUD.lanes[2], LRUD.lanes[3]] }],
  ])('%s → automatic (null)', (_, raw) => {
    expect(parsePadMapping(raw)).toBeNull();
  });
});

describe('padLanes: automatic mapping when nothing is learned', () => {
  it('standard controllers: d-pad', () => {
    expect(padLanes(pad([], [], 'standard'), null).map((l) => [l.input, l.lane])).toEqual([
      [{ kind: 'button', index: 12 }, 2],
      [{ kind: 'button', index: 13 }, 1],
      [{ kind: 'button', index: 14 }, 0],
      [{ kind: 'button', index: 15 }, 3],
    ]);
  });

  it('other pads: buttons 0-3 in lane order', () => {
    expect(padLanes(pad(), null).map((l) => l.lane)).toEqual([0, 1, 2, 3]);
  });
});

describe('InputManager uses the learned mapping in gameplay', () => {
  let current: Gamepad;
  let original: typeof navigator.getGamepads;
  let im: InputManager;

  beforeEach(() => {
    original = navigator.getGamepads;
    Object.defineProperty(navigator, 'getGamepads', { value: () => [current], configurable: true, writable: true });
    im = new InputManager();
    im.start();
  });

  afterEach(() => {
    im.stop();
    Object.defineProperty(navigator, 'getGamepads', { value: original, configurable: true, writable: true });
  });

  function lanesFor(buttons: number[], axes?: number[]): number[] {
    current = pad(buttons, axes);
    im.pollGamepads();
    const lanes = im.drain().filter((e) => e.pressed).map((e) => e.lane);
    current = pad([], axes?.map(() => 0));
    im.pollGamepads();
    im.drain();
    return lanes;
  }

  it('without a mapping: buttons 0-3 = left, down, up, right (unchanged default)', () => {
    expect([0, 1, 2, 3].map((b) => lanesFor([b])[0])).toEqual([0, 1, 2, 3]);
  });

  it('with a mapping: each button goes to its learned lane', () => {
    im.setPadMapping(LRUD);
    im.drain();
    expect([0, 1, 2, 3].map((b) => lanesFor([b])[0])).toEqual([0, 3, 2, 1]);
  });

  it('axis mapping', () => {
    im.setPadMapping({
      lanes: [
        { kind: 'axis', index: 0, dir: -1 },
        { kind: 'axis', index: 1, dir: 1 },
        { kind: 'axis', index: 1, dir: -1 },
        { kind: 'axis', index: 0, dir: 1 },
      ],
    });
    im.drain();
    expect(lanesFor([], [1, 0])).toEqual([3]);
    expect(lanesFor([], [0, -1])).toEqual([2]);
  });

  it('back to automatic with null', () => {
    im.setPadMapping(LRUD);
    im.setPadMapping(null);
    im.drain();
    expect(lanesFor([1])).toEqual([1]);
  });

  it('a settings change that keeps the mapping lets go of nothing: a freeze survives V in a song', () => {
    im.setPadMapping(LRUD);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS' })); // left, on the keyboard
    current = pad([3]); // down, on the pad
    im.pollGamepads();
    im.drain();
    im.setPadMapping(LRUD);
    expect(im.drain()).toEqual([]);
    expect(im.heldLanes()).toEqual([true, true, false, false]);
  });

  it('a new mapping lets go of what the pad holds, not of the keys', () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS' })); // left, on the keyboard
    current = pad([1]); // down, on the pad (automatic mapping)
    im.pollGamepads();
    im.drain();
    im.setPadMapping(LRUD);
    expect(im.drain().map((e) => [e.lane, e.pressed])).toEqual([[1, false]]);
    expect(im.heldLanes()).toEqual([true, false, false, false]);
  });
});
