export const ACTIONS = ["LEFT_SOLE", "RIGHT_SOLE", "BALL_LEFT", "BALL_RIGHT", "UNKNOWN"] as const;
export type Action = (typeof ACTIONS)[number];
export type PlayableAction = Exclude<Action, "UNKNOWN">;
export type InputSource = "synthetic" | "manual" | "cv";

export interface PerceptionEvent {
  schemaVersion: 1;
  sessionId: string;
  sequence: number;
  action: Action;
  eventTime: number;
  confidence: number;
  source: InputSource;
  captureTime?: number;
  inferenceCompleteTime?: number;
  emittedTime?: number;
  metadata?: Record<string, string | number | boolean | null>;
}

/** The adapter maps sender time to the main audio timeline; the event stays intact. */
export interface TimedEvent {
  readonly event: PerceptionEvent;
  readonly gameTimeMs: number;
}

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export function isPerceptionEvent(value: unknown): value is PerceptionEvent {
  if (!value || typeof value !== "object") return false;
  const e = value as Record<string, unknown>;
  return (
    e.schemaVersion === 1 &&
    typeof e.sessionId === "string" &&
    e.sessionId.length > 0 &&
    Number.isSafeInteger(e.sequence) &&
    (e.sequence as number) >= 0 &&
    ACTIONS.includes(e.action as Action) &&
    finite(e.eventTime) &&
    e.eventTime >= 0 &&
    finite(e.confidence) &&
    e.confidence >= 0 &&
    e.confidence <= 1 &&
    ["synthetic", "manual", "cv"].includes(e.source as string) &&
    [e.captureTime, e.inferenceCompleteTime, e.emittedTime].every(
      (time) => time === undefined || (finite(time) && time >= 0),
    ) &&
    (e.metadata === undefined ||
      (e.metadata !== null &&
        typeof e.metadata === "object" &&
        !Array.isArray(e.metadata) &&
        Object.values(e.metadata).every(
          (item) =>
            item === null || typeof item === "string" || typeof item === "boolean" || finite(item),
        )))
  );
}
