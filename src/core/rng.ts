import { sha256Words } from './hash.ts';

/**
 * sfc32 seeded from SHA-256. Every operation is an exact integer operation, so a
 * given seed text yields the same stream on every JavaScript engine.
 */
export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seedText: string) {
    const w = sha256Words(seedText);
    this.a = w[0]! | 0;
    this.b = w[1]! | 0;
    this.c = w[2]! | 0;
    this.d = w[3]! | 0;
    for (let i = 0; i < 12; i++) this.u32();
  }

  u32(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  /** Uniform-enough integer in [0, n), n ≤ 2^20. The product stays below 2^53, so it is exact. */
  int(n: number): number {
    return Math.floor((this.u32() * n) / 4294967296);
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError('pick from an empty list');
    return items[this.int(items.length)]!;
  }

  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [items[i], items[j]] = [items[j]!, items[i]!];
    }
    return items;
  }
}
