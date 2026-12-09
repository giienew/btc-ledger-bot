// The signal: 4-hour momentum, entries only, never a sell.
//
// One rule, per asset, on BTC-quoted closes:
//   - once at least LOOKBACK + 1 closes are seen, if the latest close is more
//     than THRESHOLD_BP basis points above the close LOOKBACK candles ago,
//     and the bot holds none of the asset, buy BUY_PCT percent of total
//     holdings;
//   - otherwise hold. Positions are never sold by the bot: the replay closes
//     them at the end at the latest close with the same 0.3% fee.
//
// Why this shape (backtested on the kit's practice window, 288 steps,
// 2026-12-01T00:15Z to 2026-12-04T00:00Z, with an exact integer replay of
// the engine; see STRATEGY.md for the numbers):
//   - 15-minute alt/BTC candles are noise-dominated (per-step sd 0.3-0.5%
//     against a ~0.03% mean), so one-candle momentum churns: the kit's own
//     momentum baseline scores 0.621 on the practice window, 440 trades.
//     Mean reversion and trailing stops lose the same way, to fees and
//     whipsaws. A 4-hour lookback is long enough to see a trend through
//     the noise and short enough to catch one inside a 3-day window.
//   - Sells cost more than they save here: every exit variant tested
//     (reversal exits, trailing stops, drawdown brakes) scored lower than
//     never selling on the practice window, and in a mirrored down-market
//     the no-exit bot still beats buy-and-hold by a wide margin, because
//     it simply never enters a falling asset. The window is only 3 days;
//     riding is the right horizon.
//   - 33% per asset means at most 99% of holdings ever leaves BTC, and
//     each buy is decided only when the cash is actually there, so no
//     order is ever rejected for insufficient BTC.
//
// The parameters sit in the middle of a flat optimum: lookbacks 12-24,
// thresholds 150-250 bp and buy sizes 30-40% all score within 0.01 of each
// other on the practice window, so the choice is not a knife-edge fit.

import type { Books } from './books.ts';

export const LOOKBACK = 16; // candles: 16 x 15 minutes = 4 hours
export const THRESHOLD_BP = 150; // 1.5% rise over the lookback
export const BUY_PCT = 33; // percent of total holdings per buy

export type Decision = { action: 'hold' } | { action: 'buy'; pct: number };

/**
 * The decision for one candle line, after the books have observed it.
 * Pure integer math on closes; no floats, no randomness, no lookahead:
 * only closes up to and including this line are ever read.
 */
export function decide(books: Books, asset: string, t: number): Decision {
  const closes = books.closesOf(asset);
  if (books.held(asset)) return { action: 'hold' };
  if (closes.length <= LOOKBACK) return { action: 'hold' };
  const now = closes[closes.length - 1]!;
  const then = closes[closes.length - 1 - LOOKBACK]!;
  // Rise in basis points, floored exactly as the tuner computed it.
  const riseBp = (now * 10_000n) / then - 10_000n;
  if (riseBp <= BigInt(THRESHOLD_BP)) return { action: 'hold' };
  return books.buy(asset, BUY_PCT, t) ? { action: 'buy', pct: BUY_PCT } : { action: 'hold' };
}
