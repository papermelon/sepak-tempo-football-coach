import type { BeatMap } from "../beatmaps/index.ts";
import { ACTIONS, isPerceptionEvent, type TimedEvent } from "../protocol/index.ts";

export const DEFAULT_RULES = {
  perfectMs: 55,
  greatMs: 110,
  missMs: 180,
  perfectPoints: 1000,
  greatPoints: 600,
  minimumConfidence: 0.5,
} as const;
export type Rules = { readonly [K in keyof typeof DEFAULT_RULES]: number };
export type Judgement = "PERFECT" | "GREAT" | "MISS";
export interface NoteResult {
  readonly noteId: string;
  readonly judgement: Judgement;
  readonly deltaMs: number | null;
  readonly judgedAtMs: number;
  readonly sequence: number | null;
  readonly reason: "hit" | "wrong-action" | "outside-great" | "timeout";
}
export interface Run {
  readonly sessionId: string;
  readonly map: BeatMap;
  readonly rules: Rules;
}

export function createRun(sessionId: string, map: BeatMap, rules: Rules = DEFAULT_RULES): Run {
  if (
    !sessionId ||
    !Object.values(rules).every(Number.isFinite) ||
    rules.perfectMs < 0 ||
    rules.greatMs < rules.perfectMs ||
    rules.missMs < rules.greatMs ||
    rules.perfectPoints < 0 ||
    rules.greatPoints < 0 ||
    rules.minimumConfidence < 0 ||
    rules.minimumConfidence > 1
  ) {
    throw new Error("Invalid session or judgement rules");
  }
  const ids = new Set<string>();
  let previous = -Infinity;
  if (!Number.isFinite(map.durationMs) || map.durationMs <= 0 || map.schemaVersion !== 1) {
    throw new Error("Invalid beat map duration/schema");
  }
  for (const note of map.notes) {
    if (
      !note.id ||
      ids.has(note.id) ||
      !Number.isFinite(note.timeMs) ||
      note.timeMs < 0 ||
      note.timeMs < previous ||
      note.timeMs + rules.missMs >= map.durationMs ||
      !ACTIONS.includes(note.action) ||
      (note.action as string) === "UNKNOWN"
    ) {
      throw new Error("Notes must be valid, unique, ordered, and resolve before the track ends");
    }
    ids.add(note.id);
    previous = note.timeMs;
  }
  return { sessionId, map, rules };
}

/** Pure replay: identical semantic events + mapped times always yield the same score.
 * No frame history, wall clock, DOM, audio, or mutable engine state is consulted.
 */
export function evaluateRun(run: Run, stream: readonly TimedEvent[], gameTimeMs: number) {
  if (!Number.isFinite(gameTimeMs)) throw new Error("Game time must be finite");
  const { map, rules, sessionId } = run;
  const results = new Map<string, NoteResult>();
  const seen = new Set<number>();
  const events = stream
    .filter(
      ({ event, gameTimeMs: time }) =>
        isPerceptionEvent(event) && event.sessionId === sessionId && Number.isFinite(time),
    )
    .filter(({ event }) => {
      if (seen.has(event.sequence)) return false;
      seen.add(event.sequence);
      return true;
    })
    .filter(({ gameTimeMs: time }) => time >= 0 && time <= gameTimeMs && time <= map.durationMs)
    .toSorted((a, b) => a.gameTimeMs - b.gameTimeMs || a.event.sequence - b.event.sequence);

  function expire(time: number) {
    for (const note of map.notes) {
      if (!results.has(note.id) && time > note.timeMs + rules.missMs) {
        results.set(note.id, {
          noteId: note.id,
          judgement: "MISS",
          deltaMs: null,
          judgedAtMs: note.timeMs + rules.missMs,
          sequence: null,
          reason: "timeout",
        });
      }
    }
  }

  // ponytail: O(events × notes) replay is tiny for the short chart; use an incremental ledger for long charts.
  for (const { event, gameTimeMs: time } of events) {
    expire(time);
    if (event.action === "UNKNOWN" || event.confidence < rules.minimumConfidence) continue;
    const eligible = map.notes.filter(
      (note) => !results.has(note.id) && Math.abs(time - note.timeMs) <= rules.missMs,
    );
    const matching = eligible.filter((note) => note.action === event.action);
    const note = (matching.length ? matching : eligible).toSorted(
      (a, b) => Math.abs(time - a.timeMs) - Math.abs(time - b.timeMs) || a.timeMs - b.timeMs,
    )[0];
    if (!note) continue;
    const deltaMs = time - note.timeMs;
    const correct = note.action === event.action;
    const judgement: Judgement = !correct
      ? "MISS"
      : Math.abs(deltaMs) <= rules.perfectMs
        ? "PERFECT"
        : Math.abs(deltaMs) <= rules.greatMs
          ? "GREAT"
          : "MISS";
    results.set(note.id, {
      noteId: note.id,
      judgement,
      deltaMs,
      judgedAtMs: time,
      sequence: event.sequence,
      reason: !correct ? "wrong-action" : judgement === "MISS" ? "outside-great" : "hit",
    });
  }
  expire(gameTimeMs);
  const judgements = [...results.values()].toSorted((a, b) => a.judgedAtMs - b.judgedAtMs);
  let score = 0;
  let combo = 0;
  let maxCombo = 0;
  const counts = { PERFECT: 0, GREAT: 0, MISS: 0 };
  for (const result of judgements) {
    counts[result.judgement]++;
    combo = result.judgement === "MISS" ? 0 : combo + 1;
    maxCombo = Math.max(maxCombo, combo);
    score +=
      result.judgement === "PERFECT"
        ? rules.perfectPoints
        : result.judgement === "GREAT"
          ? rules.greatPoints
          : 0;
  }
  return { score, combo, maxCombo, counts, judgements };
}
