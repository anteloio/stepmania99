// ============================================================================
// Which gamepad input drives which lane. Dance pads report their arrows in no
// standard order (button numbers differ by brand, some use axes or a hat), so
// the player can teach the game: step on each arrow once, the first new input
// becomes that lane. Without a saved mapping, the automatic one below is used.
// Lanes: 0 left, 1 down, 2 up, 3 right.
// ============================================================================

export type PadInput = { kind: 'button'; index: number } | { kind: 'axis'; index: number; dir: 1 | -1 };

export interface PadMapping {
  /** One input per lane: left, down, up, right */
  lanes: [PadInput, PadInput, PadInput, PadInput];
  /** Gamepad.id of the pad it was learned on, shown to the player */
  padName?: string;
}

/** Past this, an axis counts as pressed (dance pads report ±1) */
export const AXIS_THRESHOLD = 0.5;

/** Standard-mapping d-pad, and the button order many USB dance pads report */
const PAD_STANDARD: Record<number, number> = { 14: 0, 13: 1, 12: 2, 15: 3 };
const PAD_RAW: Record<number, number> = { 0: 0, 1: 1, 2: 2, 3: 3 };

type PadState = Pick<Gamepad, 'buttons' | 'axes' | 'mapping'>;

export function inputKey(i: PadInput): string {
  return i.kind === 'button' ? `b${i.index}` : `a${i.index}${i.dir > 0 ? '+' : '-'}`;
}

export function isInputActive(pad: Pick<Gamepad, 'buttons' | 'axes'>, i: PadInput): boolean {
  if (i.kind === 'button') return pad.buttons[i.index]?.pressed ?? false;
  const v = pad.axes[i.index] ?? 0;
  return v * i.dir > AXIS_THRESHOLD;
}

/** The inputs a pad reads, each with its lane: the learned mapping, or the automatic one */
export function padLanes(pad: Pick<Gamepad, 'mapping'>, mapping: PadMapping | null): { input: PadInput; lane: number }[] {
  if (mapping) return mapping.lanes.map((input, lane) => ({ input, lane }));
  const auto = pad.mapping === 'standard' ? PAD_STANDARD : PAD_RAW;
  return Object.entries(auto).map(([b, lane]) => ({ input: { kind: 'button', index: Number(b) }, lane }));
}

/** Every input active right now (buttons, then axes past the threshold) */
export function activeInputs(pad: Pick<Gamepad, 'buttons' | 'axes'>): PadInput[] {
  const out: PadInput[] = [];
  pad.buttons.forEach((b, index) => b?.pressed && out.push({ kind: 'button', index }));
  pad.axes.forEach((v, index) => {
    if (v > AXIS_THRESHOLD) out.push({ kind: 'axis', index, dir: 1 });
    else if (v < -AXIS_THRESHOLD) out.push({ kind: 'axis', index, dir: -1 });
  });
  return out;
}

export function describeInput(i: PadInput): string {
  return i.kind === 'button' ? `Button ${i.index}` : `Axis ${i.index}${i.dir > 0 ? '+' : '−'}`;
}

/** A saved mapping, checked: anything malformed (old build, hand edit) gives null, the automatic mapping */
export function parsePadMapping(raw: unknown): PadMapping | null {
  if (!raw || typeof raw !== 'object') return null;
  const lanes = (raw as { lanes?: unknown }).lanes;
  if (!Array.isArray(lanes) || lanes.length !== 4) return null;
  const parsed: PadInput[] = [];
  for (const l of lanes) {
    if (!l || typeof l !== 'object') return null;
    const { kind, index, dir } = l as Record<string, unknown>;
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) return null;
    if (kind === 'button') parsed.push({ kind, index });
    else if (kind === 'axis' && (dir === 1 || dir === -1)) parsed.push({ kind, index, dir });
    else return null;
  }
  if (new Set(parsed.map(inputKey)).size !== 4) return null;
  const padName = (raw as { padName?: unknown }).padName;
  return { lanes: parsed as PadMapping['lanes'], ...(typeof padName === 'string' ? { padName } : {}) };
}

/**
 * Learns a mapping one lane at a time. Feed it the pad on every frame: an input that
 * becomes active (it was not at the previous frame) and is not taken yet goes to the
 * current lane. Held or resting inputs (an axis stuck at -1, a button held down) never count.
 */
export class PadLearner {
  private readonly lanes: PadInput[] = [];
  private previous = new Set<string>();
  private started = false;
  private name: string | undefined;

  /** Lane being asked for (0-3), or 4 when done */
  get step(): number {
    return this.lanes.length;
  }

  get done(): boolean {
    return this.lanes.length === 4;
  }

  get learned(): readonly PadInput[] {
    return this.lanes;
  }

  /** Returns the lane just learned, or null */
  feed(pad: PadState & Partial<Pick<Gamepad, 'id'>>): number | null {
    const active = activeInputs(pad);
    const now = new Set(active.map(inputKey));
    const fresh = this.started ? active.filter((i) => !this.previous.has(inputKey(i))) : [];
    this.previous = now;
    this.started = true;
    if (this.done) return null;
    const taken = new Set(this.lanes.map(inputKey));
    const pick = fresh.find((i) => !taken.has(inputKey(i)));
    if (!pick) return null;
    this.lanes.push(pick);
    if (pad.id) this.name = pad.id;
    return this.lanes.length - 1;
  }

  /** The finished mapping, or null before all four lanes are learned */
  mapping(): PadMapping | null {
    if (!this.done) return null;
    return { lanes: [...this.lanes] as PadMapping['lanes'], ...(this.name ? { padName: this.name } : {}) };
  }
}
