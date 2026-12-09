import crypto from 'node:crypto';

export class DeterministicRng {
  private state: number;

  constructor(seedInput: string) {
    const hash = crypto.createHash('sha256').update(seedInput).digest();
    this.state = hash.readUInt32BE(0) >>> 0;
    if (this.state === 0) this.state = 0x9e3779b9;
  }

  static derive(
    worldSeed: string,
    scope: string,
    refId: string,
    ledgerSeq: number | string
  ): DeterministicRng {
    return new DeterministicRng(`${worldSeed}:${scope}:${refId}:${ledgerSeq}`);
  }

  /** Mulberry32 PRNG trả về [0, 1) */
  nextFloat(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Trả về số nguyên trong [min, max] (inclusive) */
  nextInt(min: number, max: number): number {
    if (max <= min) return min;
    return min + Math.floor(this.nextFloat() * (max - min + 1));
  }

  pickOne<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Cannot pick from empty array');
    return items[this.nextInt(0, items.length - 1)]!;
  }

  pickWeighted<T extends { weight: number }>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Cannot pickWeighted from empty array');
    const total = items.reduce((sum, item) => sum + item.weight, 0);
    let r = this.nextFloat() * total;
    for (const item of items) {
      r -= item.weight;
      if (r <= 0) return item;
    }
    return items[items.length - 1]!;
  }

  pickUnique<T>(items: readonly T[], count: number): T[] {
    const pool = [...items];
    const picked: T[] = [];
    const target = Math.min(count, pool.length);
    for (let i = 0; i < target; i++) {
      const idx = this.nextInt(0, pool.length - 1);
      picked.push(pool.splice(idx, 1)[0]!);
    }
    return picked;
  }
}
