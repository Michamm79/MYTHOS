import type { DiceExpr } from "@mythos/rules-data";
import { dieFaces } from "./lookup.js";

/** Returns one die result from 1 to `faces`. Injected so the engine stays deterministic in tests. */
export type Roller = (faces: number) => number;

export const randomRoller: Roller = (faces) => 1 + Math.floor(Math.random() * faces);

/** Plays back fixed results in order (for tests, or dice the player rolled at the table). */
export function fixedRoller(results: number[]): Roller {
  let i = 0;
  return (faces) => {
    const r = results[i++];
    if (r === undefined) throw new Error("fixedRoller ran out of results");
    if (r < 1 || r > faces) throw new Error(`fixedRoller result ${r} is impossible on a d${faces}`);
    return r;
  };
}

export function rollDice(expr: DiceExpr, roll: Roller): { total: number; rolls: number[] } {
  const faces = dieFaces(expr.die);
  const rolls = Array.from({ length: expr.count }, () => roll(faces));
  return { total: rolls.reduce((a, b) => a + b, 0) + expr.bonus, rolls };
}

export const formatDice = (e: DiceExpr): string =>
  `${e.count}${e.die}${e.bonus > 0 ? ` + ${e.bonus}` : e.bonus < 0 ? ` − ${-e.bonus}` : ""}`;
