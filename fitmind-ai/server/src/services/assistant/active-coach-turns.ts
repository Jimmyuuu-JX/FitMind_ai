/**
 * Coach turns running in this process, so a user can stop one or, after
 * losing the connection, find out that it is still being answered.
 *
 * With several server instances a turn is only known to the one running it.
 * Stopping then does nothing and the turn simply finishes.
 */
export interface ActiveCoachTurn {
  /** The question as the user wrote it. */
  readonly question: string;
  /** Messages this turn will replace once its answer is stored. */
  readonly replacedMessageIds: readonly string[];
}

interface ActiveTurn extends ActiveCoachTurn {
  controller: AbortController;
  finished: Promise<void>;
}

/** How long a stop request waits for the partial answer to be stored. */
const STOP_WAIT_MS = 3_000;
const turns = new Map<string, ActiveTurn>();

function keyOf(userId: string, sessionId: string): string {
  return `${userId}:${sessionId}`;
}

/**
 * Registers a turn.
 *
 * @param userId - Owner of the session.
 * @param sessionId - Session being answered.
 * @param about - The question and the messages it replaces.
 * @returns The signal that ends the turn, and a function to call when it is over.
 */
export function beginCoachTurn(
  userId: string,
  sessionId: string,
  about: ActiveCoachTurn,
): { signal: AbortSignal; end: () => void } {
  const key = keyOf(userId, sessionId);
  const controller = new AbortController();
  let finish = (): void => undefined;
  const turn: ActiveTurn = {
    ...about,
    controller,
    finished: new Promise((resolve) => {
      finish = resolve;
    }),
  };

  turns.set(key, turn);

  return {
    signal: controller.signal,
    end: () => {
      if (turns.get(key) === turn) {
        turns.delete(key);
      }
      finish();
    },
  };
}

/** The turn being answered in a session, or null. */
export function activeCoachTurn(
  userId: string,
  sessionId: string,
): ActiveCoachTurn | null {
  return turns.get(keyOf(userId, sessionId)) ?? null;
}

/**
 * Stops the running turn of a session and waits until it has been stored.
 *
 * @param userId - Authenticated user; another user's turn is never found.
 * @param sessionId - Session to stop.
 * @returns Whether a turn was running.
 */
export async function stopCoachTurn(
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const turn = turns.get(keyOf(userId, sessionId));

  if (turn === undefined) {
    return false;
  }

  turn.controller.abort();
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    turn.finished,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, STOP_WAIT_MS);
    }),
  ]);
  clearTimeout(timer);

  return true;
}
