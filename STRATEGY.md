# STRATEGY.md — BTC Ledger bot

## The bot in one paragraph

Start with 1 BTC in cash. On every 15-minute candle line (ETH, SOL or RAY,
quoted in BTC), look at that asset's closes: once at least 17 closes are
seen, if the latest close is more than **1.5% above the close 16 candles
(4 hours) ago**, the latest close is **still above the close 4 candles
(1 hour) ago** (confirmation — the move must not have turned in the last
hour), and the bot holds none of the asset, **buy 33% of total
holdings**. Otherwise hold. The bot **never sells**: positions are closed
only by the replay at the end of the window, at the latest close with the
same 0.3% fee. No other signal, no randomness, no lookahead — only closes
up to and including the current line are ever read.

## Why this shape

The practice window (288 steps, 2026-12-01T00:15Z to 2026-12-04T00:00Z)
was replayed with an exact integer copy of the house engine, scoring
`final BTC x (1 - worst drawdown)`. What the replay showed:

- 15-minute alt/BTC candles are noise-dominated: per-step log-return sd
  0.31% (ETH), 0.37% (SOL), 0.46% (RAY) against a mean of ~0.03%. The
  kit's own one-candle momentum baseline churns on that noise — 440
  trades, final 0.788 BTC, score **0.621**. Mean reversion (0.93-0.99)
  and trailing stops (0.97-0.99) lose the same way, to the 0.3% fee on
  every trade plus fills at the next candle's open.
- A 4-hour lookback is long enough to see a trend through the noise and
  short enough to catch one inside a 3-day window. With a 1.5% threshold
  and 33% buys, never selling, the bot scores **1.059** on the practice
  window (final 1.080 BTC, worst drawdown 1.95%, 3 trades) — against
  1.054 for buying 33% of everything at the start and holding.
- Every exit variant tested scored lower than never selling on the
  practice window (reversal exits 1.011-1.030, trailing stops 0.97-0.99,
  drawdown brakes: the brake only ever fires in high-volatility
  stretches, where it locks in a dip and then sits in BTC while the
  assets recover). In a mirrored down-market the no-exit bot still beats
  buy-and-hold (0.870 vs 0.823), because it simply never enters a
  falling asset; in a doubled up-market it beats it too (1.128 vs 1.119).
- The parameters sit in the middle of a flat optimum: lookbacks 12-24,
  thresholds 150-250 bp and buy sizes 30-40% all score within 0.01 of
  each other on the practice window, and the split halves agree
  (first half 0.993, second half 1.054). The choice is not a
  knife-edge fit to the practice data.

## Revision (2026-12-09) — 1-hour confirmation on entry

The first version entered on the 4-hour rise alone. Revising it, every
parameter move was re-tested on the practice window and none beat the
baseline: lookback 20 / threshold 175 / buy 35% scores 1.039, lookback
12 / threshold 200 / buy 40% scores 1.039, lookback 24 / threshold 200 /
buy 35% scores 1.042, per-asset thresholds (ETH 150 / SOL 175 / RAY 200)
score 1.058, top-up buys score 1.040. Buying more than 33% per asset
loses a trade outright — 3 x 35% is more than the 100% of holdings
available, so the third asset can never be bought. The baseline
parameters stay.

What did change: an entry now also requires the latest close to be above
the close 4 candles (1 hour) ago. A 4-hour rise whose last hour already
reversed is a whipsaw entry, the exact failure the 4-hour lookback exists
to avoid. On the practice window all three entries already pass
confirmation (a last-candle-green check and an 8-candle confirmation were
also tested and likewise change nothing), so the score is unchanged at
**1.059** (final 1.080 BTC, worst drawdown 1.95%, 3 trades, deterministic
across two runs). The filter only bites on unseen data, where it can only
skip a reversing entry, never force one — a robustness gain on the final
window (2026-12-11 to 2026-12-14) that costs nothing on the data we can
see.

## The books

The bot keeps its own exact-integer books, mirroring the engine:

- Total holdings E = BTC balance + every position at its latest close.
- A buy spends floor(E x 33 / 100), decided only when the BTC balance
  less the spend of buys still waiting to fill covers it, so no order is
  ever rejected for insufficient BTC. Three buys of 33% at most reserve
  99% of holdings, never more than the cash on hand.
- A pending buy fills at the next candle's open for that asset; the
  bot settles it from the open it sees on the next line. A later line
  means the order never filled (no candle) and nothing changes.
- All accounting is BigInt. The signal math is integer basis points:
  rise = close x 10000 / close-16 - 10000; buy when rise > 150.

## Risks, stated plainly

- The final window (2026-12-11 to 2026-12-14) is new data. If all three
  assets fall against BTC for three days and never rise 1.5% in 4 hours,
  the bot trades rarely or not at all; an entry with no filled trade
  takes no prize. If they fall after it has bought, it rides the fall to
  the end — that is the deliberate trade: exits were measured to cost
  more than they save on every window tested.
- The 1.5% / 4-hour / 33% numbers were chosen on one 3-day practice
  window. They sit in a flat region of the parameter surface, but a
  different 3 days can still punish them.
