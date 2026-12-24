import type { Request, Response } from "express";
import { z } from "zod";

import {
  getAssistantSessionMessages,
  listAssistantSessions,
} from "../services/assistant-session-service.js";
import { createSuccessResponse } from "../utils/api-response.js";

type AuthLocals = {
  userId: string;
};

const assistantSessionParamsSchema = z.object({
  id: z.string().uuid(),
});

const assistantSessionListQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

/**
 * `GET /api/assistant/sessions` — list the user's own sessions.
 *
 * @param req - Express request carrying `limit` and `cursor`.
 * @param res - Express response with the authenticated user id in locals.
 * @returns The JSON response.
 */
export async function listAssistantSessionsController(
  req: Request,
  res: Response<unknown, AuthLocals>,
) {
  const query = assistantSessionListQuerySchema.parse(req.query);
  const result = await listAssistantSessions({
    userId: res.locals.userId,
    limit: query.limit,
    cursor: query.cursor,
  });

  return res.status(200).json(createSuccessResponse(result));
}

/**
 * `GET /api/assistant/sessions/:id/messages` — read back one owned session.
 *
 * @param req - Express request carrying the session id path parameter.
 * @param res - Express response with the authenticated user id in locals.
 * @returns The JSON response.
 */
export async function getAssistantSessionMessagesController(
  req: Request,
  res: Response<unknown, AuthLocals>,
) {
  const params = assistantSessionParamsSchema.parse(req.params);
  const result = await getAssistantSessionMessages({
    sessionId: params.id,
    userId: res.locals.userId,
  });

  return res.status(200).json(createSuccessResponse(result));
}
