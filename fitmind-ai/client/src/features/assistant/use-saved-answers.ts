import { useCallback, useEffect, useState } from "react";

import {
  deleteAssistantSavedInsight,
  listAssistantSavedInsights,
  saveAssistantInsight,
  type AssistantSavedInsight,
} from "./assistant-saved-insights-api";

export interface UseSavedAnswersResult {
  items: AssistantSavedInsight[];
  status: "loading" | "ready" | "error";
  /** Message ids of answers that are saved. */
  savedMessageIds: Set<string>;
  refresh: () => Promise<void>;
  /** Resolves true once the server has stored the answer. */
  save: (messageId: string) => Promise<boolean>;
  /** Resolves true once the server has deleted it; the list changes only then. */
  remove: (id: string) => Promise<boolean>;
}

/**
 * The user's saved coach answers, loaded with the page and kept in step with
 * every save and delete.
 *
 * @param token - In-memory auth token
 * @returns The saved answers and the actions on them
 */
export function useSavedAnswers(token: string | null): UseSavedAnswersResult {
  const [items, setItems] = useState<AssistantSavedInsight[]>([]);
  const [status, setStatus] =
    useState<UseSavedAnswersResult["status"]>("loading");
  // Saves the list does not show yet (its refresh may still be in flight).
  const [justSaved, setJustSaved] = useState<Set<string>>(() => new Set());

  const refresh = useCallback(async () => {
    if (!token) {
      return;
    }

    setStatus("loading");

    try {
      setItems(await listAssistantSavedInsights(token));
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }, [token]);

  useEffect(() => {
    if (!token) {
      setItems([]);
      setJustSaved(new Set());
      return;
    }

    let isActive = true;

    listAssistantSavedInsights(token)
      .then((nextItems) => {
        if (isActive) {
          setItems(nextItems);
          setStatus("ready");
        }
      })
      .catch(() => {
        if (isActive) {
          setStatus("error");
        }
      });

    return () => {
      isActive = false;
    };
  }, [token]);

  const savedMessageIds = new Set([
    ...justSaved,
    ...items.flatMap((item) => (item.message_id ? [item.message_id] : [])),
  ]);

  return {
    items,
    refresh,
    remove,
    save,
    savedMessageIds,
    status,
  };

  async function save(messageId: string): Promise<boolean> {
    if (!token) {
      return false;
    }

    try {
      const saved = await saveAssistantInsight(token, messageId);
      setJustSaved((current) => new Set(current).add(messageId));
      setItems((current) => [
        saved,
        ...current.filter((item) => item.id !== saved.id),
      ]);
      return true;
    } catch {
      return false;
    }
  }

  async function remove(id: string): Promise<boolean> {
    if (!token) {
      return false;
    }

    try {
      await deleteAssistantSavedInsight(token, id);
      const removed = items.find((item) => item.id === id);
      setItems((current) => current.filter((item) => item.id !== id));
      if (removed?.message_id) {
        const messageId = removed.message_id;
        setJustSaved((current) => {
          const next = new Set(current);
          next.delete(messageId);
          return next;
        });
      }
      return true;
    } catch {
      return false;
    }
  }
}
