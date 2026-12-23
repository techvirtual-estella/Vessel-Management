// Shared result type + error wrapper for server actions.

export class ActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ActionError";
  }
}

export type ActionResult<T = undefined> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; error: string };

type PrismaLikeError = { code?: string; meta?: { target?: unknown }; message?: string };

/**
 * Runs a mutation and converts thrown errors into a serializable result.
 * Expected problems should throw ActionError with a user-friendly message.
 */
export async function runAction<T>(
  fn: () => Promise<{ message?: string; data?: T } | void>,
): Promise<ActionResult<T>> {
  try {
    const result = (await fn()) ?? {};
    return { ok: true, message: result.message, data: result.data };
  } catch (error) {
    if (error instanceof ActionError) {
      return { ok: false, error: error.message };
    }
    const err = error as PrismaLikeError;
    if (err?.code === "P2002") {
      return { ok: false, error: "A record with that unique value already exists." };
    }
    if (err?.code === "P2025") {
      return { ok: false, error: "That record no longer exists. Refresh and try again." };
    }
    console.error("[action error]", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}
