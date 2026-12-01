import { audio } from '../audio';
import { DIRECTIONS } from '../types';
import { describeInput, isInputActive, PadLearner, type PadMapping } from '../input/pad-mapping';
import { escapeHtml } from './dom';

// ============================================================================
// Dance pad setup: step on each arrow when it lights up. Pads report their
// arrows as different buttons (or axes) depending on the brand, so the game
// learns them instead of guessing. Saved as soon as the fourth arrow is in,
// so a player standing on the pad never has to reach for the keyboard; the
// arrows then light up under the feet to check it.
// ============================================================================

export interface PadSetupCallbacks {
  /** The learned mapping, as soon as the fourth arrow is in */
  onSave: (mapping: PadMapping) => void;
  onClose: () => void;
}

const ARROW = ['←', '↓', '↑', '→'];
const NAME = DIRECTIONS.map((d) => d.toUpperCase());

type Pads = () => readonly (Gamepad | null)[];

export class PadSetupScreen {
  private readonly root: HTMLElement;
  /** The learner of the pad being set up; a blank one until a pad sends a fresh press */
  private learner = new PadLearner();
  /**
   * Until a pad is chosen, each connected pad has its own learner. A learner compares a pad with
   * its own previous frame: fed two pads in turn, it would take what rests on one (an axis at -1) for a step.
   */
  private candidates = new Map<number, PadLearner>();
  private saved: PadMapping | null = null;
  private raf = 0;
  private visible = false;
  /** The pad being learned: the first one that sends a fresh press */
  private padIndex: number | null = null;

  constructor(
    parent: HTMLElement,
    private readonly cb: PadSetupCallbacks,
    private readonly getPads: Pads = () => (navigator.getGamepads ? navigator.getGamepads() : [])
  ) {
    this.root = document.createElement('div');
    this.root.className = 'calib pad-setup hidden';
    parent.appendChild(this.root);
  }

  show(current: PadMapping | null): void {
    this.visible = true;
    this.root.innerHTML = `
      <div class="calib-card glass">
        <h2>Dance pad setup</h2>
        <p class="calib-lead">Step on each arrow when it lights up. Any USB dance pad or controller works: the game learns which button is which.</p>
        <div class="pad-arrows">${ARROW.map((a, i) => `<div class="pad-arrow" data-lane="${i}"><span class="pad-glyph">${a}</span><span class="pad-name">${NAME[i]}</span><span class="pad-input">—</span></div>`).join('')}</div>
        <div class="calib-readout pad-readout"></div>
        <div class="pad-current">Now: <b>${escapeHtml(describeMapping(current))}</b></div>
        <div class="calib-actions">
          <button class="btn" data-act="cancel"><kbd>Esc</kbd> Cancel</button>
          <button class="btn" data-act="restart"><kbd>R</kbd> Start over</button>
          <button class="btn btn-primary" data-act="done" disabled><kbd>Enter</kbd> Done</button>
        </div>
      </div>`;
    this.root.classList.remove('hidden');
    this.root.querySelector('[data-act="restart"]')!.addEventListener('click', () => this.restart());
    this.root.querySelector('[data-act="cancel"]')!.addEventListener('click', () => this.close());
    this.root.querySelector('[data-act="done"]')!.addEventListener('click', () => this.saved && this.close());
    window.addEventListener('keydown', this.onKey);
    this.restart();
  }

  private restart(): void {
    this.learner = new PadLearner();
    this.candidates.clear();
    this.saved = null;
    this.padIndex = null;
    this.root.querySelectorAll('.pad-input').forEach((el) => (el.textContent = '—'));
    this.render();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.tick);
  }

  /** One frame: learn while arrows are missing, then light up what is pressed */
  tick = (): void => {
    if (!this.visible) return;
    const pads = this.getPads();
    if (!this.saved) {
      for (const pad of pads) {
        if (!pad || (this.padIndex !== null && pad.index !== this.padIndex)) continue;
        const learner = this.candidate(pad.index);
        const lane = learner.feed(pad);
        if (lane === null) continue;
        this.padIndex = pad.index;
        this.learner = learner;
        (this.root.querySelector(`[data-lane="${lane}"] .pad-input`) as HTMLElement).textContent = describeInput(this.learner.learned[lane]!);
        audio.play1('ui-change', { gain: 0.7 });
        if (this.learner.done) this.save(this.learner.mapping()!);
        else this.render();
        break;
      }
    }
    const pad = this.padIndex !== null ? pads.find((p) => p?.index === this.padIndex) : null;
    this.root.querySelectorAll<HTMLElement>('.pad-arrow').forEach((el, lane) => {
      const input = this.saved?.lanes[lane];
      el.classList.toggle('pressed', !!(pad && input && isInputActive(pad, input)));
    });
    this.raf = requestAnimationFrame(this.tick);
  };

  private candidate(padIndex: number): PadLearner {
    let learner = this.candidates.get(padIndex);
    if (!learner) {
      learner = new PadLearner();
      this.candidates.set(padIndex, learner);
    }
    return learner;
  }

  private save(mapping: PadMapping): void {
    this.saved = mapping;
    this.cb.onSave(mapping);
    (this.root.querySelector('.pad-current b') as HTMLElement).textContent = describeMapping(mapping);
    audio.play1('ui-select');
    this.render();
  }

  private render(): void {
    const step = this.learner.step;
    this.root.querySelectorAll<HTMLElement>('.pad-arrow').forEach((el, lane) => {
      el.classList.toggle('current', !this.saved && lane === step);
      el.classList.toggle('learned', lane < step);
    });
    (this.root.querySelector('[data-act="done"]') as HTMLButtonElement).disabled = !this.saved;
    // Once saved there is nothing left to cancel
    (this.root.querySelector('[data-act="cancel"]') as HTMLElement).hidden = !!this.saved;
    const readout = this.root.querySelector('.pad-readout') as HTMLElement;
    if (this.saved) {
      readout.innerHTML = `<b>Saved.</b> Step on the arrows: each one lights up here. Wrong one? <kbd>R</kbd> to start over.`;
    } else if (this.padIndex === null && step === 0) {
      readout.innerHTML = `Step on <b>${NAME[0]}</b>. No pad yet? Plug it in: browsers only show a pad after its first press.`;
    } else {
      readout.innerHTML = `Step on <b>${NAME[step]}</b>`;
    }
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!this.visible) return;
    e.preventDefault();
    if (e.repeat) return;
    // Like calibration: Esc cancels, Enter confirms. The mapping is already saved after the
    // fourth arrow (no keyboard needed on the pad), so Enter only closes, and only then.
    if (e.code === 'Escape') this.close();
    else if (e.code === 'Enter') this.saved && this.close();
    else if (e.code === 'KeyR') this.restart();
  };

  private close(): void {
    if (!this.visible) return;
    this.visible = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKey);
    this.root.classList.add('hidden');
    audio.play1('ui-back');
    this.cb.onClose();
  }
}

function describeMapping(m: PadMapping | null): string {
  if (!m) return 'Automatic';
  return m.padName ? `Custom (${m.padName})` : 'Custom';
}
