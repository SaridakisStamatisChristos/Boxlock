import {
  PANELS, encode, isOpen, slideRange, distancesToOpen, type Design, type Move,
} from '../core/index.ts';

/** One play-through: positions, move history and hints. No DOM, no rendering. */
export class Game {
  readonly design: Design;
  private readonly left: Int16Array;
  private at: number[] = Array(PANELS).fill(0);
  private readonly history: Move[] = [];
  /** True once a hint or the self-opening was used. */
  helped = false;

  constructor(design: Design, left: Int16Array = distancesToOpen(design)) {
    this.design = design;
    this.left = left;
  }

  get positions(): readonly number[] {
    return this.at;
  }

  get open(): boolean {
    return isOpen(this.design, this.at);
  }

  /** A pause mid-slide does not cost a move: consecutive slides of one board count as one. */
  get moveCount(): number {
    return this.history.length;
  }

  get movesLeft(): number {
    return this.left[encode(this.at, this.design.notches)]!;
  }

  range(panel: number): [number, number] {
    return this.open ? [this.at[panel]!, this.at[panel]!] : slideRange(this.design, this.at, panel);
  }

  /** Slides `panel` toward `to` as far as it goes. Returns the move made, or null if nothing moved. */
  slide(panel: number, to: number): Move | null {
    const [lo, hi] = this.range(panel);
    const from = this.at[panel]!;
    const target = Math.min(hi, Math.max(lo, to));
    if (target === from) return null;
    this.at[panel] = target;
    const last = this.history.at(-1);
    if (last?.panel === panel) {
      this.history.pop();
      if (last.from !== target) this.history.push({ panel, from: last.from, to: target });
    } else this.history.push({ panel, from, to: target });
    return { panel, from, to: target };
  }

  undo(): Move | null {
    const last = this.history.pop();
    if (!last) return null;
    this.at[last.panel] = last.from;
    return { panel: last.panel, from: last.to, to: last.from };
  }

  reset(): void {
    this.at = Array(PANELS).fill(0);
    this.history.length = 0;
    this.helped = false;
  }

  /** A move that brings the box one step closer to open; null once it is open. */
  best(): Move | null {
    const goal = this.movesLeft - 1;
    for (let panel = 0; goal >= 0 && panel < PANELS; panel++) {
      const [lo, hi] = this.range(panel);
      const from = this.at[panel]!;
      for (let to = lo; to <= hi; to++) {
        if (to !== from && this.left[encode(this.at.with(panel, to), this.design.notches)] === goal) {
          return { panel, from, to };
        }
      }
    }
    return null;
  }
}
