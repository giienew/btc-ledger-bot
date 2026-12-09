// BTC Ledger bot: reads one 15-minute candle per line on stdin, answers each
// with exactly one decision line on stdout, then exits at end of input.
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way:
//   - In: {"asset":"ETH","t":<close, ms since the epoch>,"open":"…","high":"…",
//     "low":"…","close":"…","volume":"0"} — prices decimal integer strings in
//     pBTC (10^-12 BTC) per whole unit; volume always "0".
//   - Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}
//     (N a whole number 20 to 100). Anything else counts as a hold, so a line
//     this bot cannot read is answered hold and the lockstep never breaks.
//   - No greeting, no balance, nothing after the last line: stdin ends, the
//     bot exits. No network, no randomness, no time source: two runs on the
//     same candles give the same answers.
//
// Node 22 runs this TypeScript as it is (erasable syntax only: no enums,
// no parameter properties). Run: node main.ts

import { Books, type Candle } from './lib/books.ts';
import { decide } from './lib/strategy.ts';

const HOLD = { action: 'hold' } as const;

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays
 * inside its line (the replay never sends one), an empty line is a line, and
 * a last line with no newline is yielded too. Each is answered before the
 * next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

/** Parse one candle line; null when it cannot be read (answered hold). */
function parseCandle(line: string): Candle | null {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return null;
  }
  if (c === null || typeof c !== 'object') return null;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return null;
  }
  // high/low/volume are information only: fills and marks use open/close.
  return { asset, t: t as number, open: BigInt(open), high: 0n, low: 0n, close: BigInt(close) };
}

const books = new Books();

for await (const line of stdinLines()) {
  const cd = parseCandle(line);
  let answer: object = HOLD;
  if (cd !== null) {
    books.observe(cd);
    answer = decide(books, cd.asset, cd.t);
  }
  // Wait for the pipe to take the answer before reading on: one line out per line in.
  if (!process.stdout.write(`${JSON.stringify(answer)}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
