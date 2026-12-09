// The bot's own books: cash, positions and pending orders, kept in exact
// integers (BigInt) so they agree with the replay engine to the pBTC.
// Everything here mirrors the engine's rules in the kit (RULES.txt):
//   - a buy's spend is floor(E * pct / 100) of total holdings E, taken from
//     the BTC balance only when it fills at the next candle's open, with a
//     0.3% fee;
//   - a pending buy's BTC still counts in total holdings until it fills;
//   - an order fills only at the very next step's open; a later line means
//     the order was rejected (no candle) and nothing changed.

export const PBTC_PER_BTC = 10n ** 12n;
export const QTY_PER_UNIT = 10n ** 12n;
export const FEE_BPS = 30n;
export const BPS = 10_000n;
export const STEP_MS = 15 * 60_000;

export const value = (qty: bigint, price: bigint): bigint => (qty * price) / QTY_PER_UNIT;
export const afterFee = (x: bigint): bigint => (x * (BPS - FEE_BPS)) / BPS;

export interface Candle {
  asset: string;
  t: number;
  open: bigint;
  high: bigint;
  low: bigint;
  close: bigint;
}

type Pending = { side: 'buy'; spend: bigint; t: number };

/** One asset's view: its closes so far, its quantity, its latest close, a pending buy. */
interface AssetView {
  closes: bigint[];
  qty: bigint;
  latest: bigint;
  pending: Pending | null;
}

export class Books {
  cash: bigint = PBTC_PER_BTC;
  private views = new Map<string, AssetView>();

  private view(asset: string): AssetView {
    let v = this.views.get(asset);
    if (v === undefined) {
      v = { closes: [], qty: 0n, latest: 0n, pending: null };
      this.views.set(asset, v);
    }
    return v;
  }

  /** Total holdings E: BTC balance plus every position at its latest close, no fee. */
  equity(): bigint {
    let e = this.cash;
    for (const v of this.views.values()) if (v.qty > 0n) e += value(v.qty, v.latest);
    return e;
  }

  /** The BTC still free to spend: cash less the spend of buys still waiting to fill. */
  freeCash(): bigint {
    let reserved = 0n;
    for (const v of this.views.values()) if (v.pending !== null) reserved += v.pending.spend;
    return this.cash - reserved;
  }

  /** Record a candle line: settle this asset's pending buy, then note the close. */
  observe(cd: Candle): void {
    const v = this.view(cd.asset);
    const pend = v.pending;
    v.pending = null;
    if (pend !== null && cd.t === pend.t + STEP_MS) {
      const q = (afterFee(pend.spend) * QTY_PER_UNIT) / cd.open;
      if (q > 0n) {
        this.cash -= pend.spend;
        v.qty += q;
      }
      // A buy whose quantity floors to 0 is rejected at the fill and takes no BTC.
    }
    // Any other case (a later line, or none) means the order never filled.
    v.latest = cd.close;
    v.closes.push(cd.close);
  }

  closesOf(asset: string): readonly bigint[] {
    return this.view(asset).closes;
  }

  held(asset: string): boolean {
    return this.view(asset).qty > 0n;
  }

  /** Decide a buy of `pct` percent of total holdings, if the cash is there. */
  buy(asset: string, pct: number, t: number): boolean {
    const spend = (this.equity() * BigInt(pct)) / 100n;
    if (spend > this.freeCash()) return false;
    this.view(asset).pending = { side: 'buy', spend, t };
    return true;
  }
}
