import { useCallback, useEffect, useState } from "react";

import { HttpClientError } from "../../services/http-client";
import {
  abandonPlannedWorkout,
  acceptPlannedWorkout,
  archivePlannedWorkout,
  getCurrentPlannedWorkout,
  type PlannedWorkoutWithAdherence,
} from "./planned-workout-api";
import type { AssistantPlanDraft } from "./assistant-types";

export type CurrentPlanStatus = "idle" | "loading" | "ready" | "error";

export type CurrentPlanMutation = "accept" | "abandon" | "archive";

export interface UseCurrentPlanResult {
  plan: PlannedWorkoutWithAdherence | null;
  /**
   * The latest read of the plan. `error` carries no message: a failed read is
   * shown in plain words with a retry (docs/UI_SPEC.md 5).
   */
  status: CurrentPlanStatus;
  isMutating: boolean;
  /** Which change is under way, so only its own button says so. */
  pendingMutation: CurrentPlanMutation | null;
  /**
   * Why the last accept / abandon / archive failed, including the refresh
   * that confirms it: the server's HTTP status and message (UI_SPEC 4.6.4).
   * A read on its own never lands here.
   */
  actionError: string | null;
  refresh: () => Promise<boolean>;
  accept: (
    draft: AssistantPlanDraft,
    sourceMessageId?: string | undefined,
  ) => Promise<boolean>;
  abandon: () => Promise<boolean>;
  archive: () => Promise<boolean>;
}

/**
 * Loads and mutates the user's active weekly plan (with adherence) for the
 * persistent plan card.
 *
 * @param token - In-memory auth token
 * @returns The current plan, load status, and accept/abandon/archive/refresh actions
 */
export function useCurrentPlan(token: string | null): UseCurrentPlanResult {
  const [plan, setPlan] = useState<PlannedWorkoutWithAdherence | null>(null);
  const [status, setStatus] = useState<CurrentPlanStatus>("idle");
  const [pendingMutation, setPendingMutation] =
    useState<CurrentPlanMutation | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  /** Reads `/current` into state; a failure is rethrown for the caller. */
  const loadPlan = useCallback(async (activeToken: string): Promise<void> => {
    setStatus("loading");

    try {
      const current = await getCurrentPlannedWorkout(activeToken);
      setPlan(current);
      setStatus("ready");
    } catch (error) {
      setStatus("error");
      throw error;
    }
  }, []);

  const refresh = useCallback(async (): Promise<boolean> => {
    if (!token) {
      setPlan(null);
      setStatus("idle");
      setActionError(null);
      return true;
    }

    setActionError(null);

    try {
      await loadPlan(token);
      return true;
    } catch {
      return false;
    }
  }, [token, loadPlan]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const accept = useCallback(
    async (
      draft: AssistantPlanDraft,
      sourceMessageId?: string | undefined,
    ): Promise<boolean> => {
      if (!token) {
        setActionError("当前会话不可用，请重新登录后再试。");
        return false;
      }

      setPendingMutation("accept");
      setActionError(null);

      try {
        await acceptPlannedWorkout(token, { plan: draft, sourceMessageId });
        await loadPlan(token);
        return true;
      } catch (error) {
        setActionError(
          getReadableErrorMessage(error, "接受计划失败，请稍后再试。"),
        );
        return false;
      } finally {
        setPendingMutation(null);
      }
    },
    [token, loadPlan],
  );

  const abandon = useCallback(async (): Promise<boolean> => {
    if (!token || !plan) {
      setActionError(
        token
          ? "当前没有可放弃的计划，请刷新后再试。"
          : "当前会话不可用，请重新登录后再试。",
      );
      return false;
    }

    setPendingMutation("abandon");
    setActionError(null);

    try {
      await abandonPlannedWorkout(token, plan.id);
      await loadPlan(token);
      return true;
    } catch (error) {
      setActionError(
        getReadableErrorMessage(error, "放弃计划失败，请稍后再试。"),
      );
      return false;
    } finally {
      setPendingMutation(null);
    }
  }, [token, plan, loadPlan]);

  const archive = useCallback(async (): Promise<boolean> => {
    if (!token || !plan) {
      setActionError(
        token
          ? "当前没有可归档的计划，请刷新后再试。"
          : "当前会话不可用，请重新登录后再试。",
      );
      return false;
    }

    setPendingMutation("archive");
    setActionError(null);

    try {
      await archivePlannedWorkout(token, plan.id);
      await loadPlan(token);
      return true;
    } catch (error) {
      setActionError(
        getReadableErrorMessage(error, "归档计划失败，请稍后再试。"),
      );
      return false;
    } finally {
      setPendingMutation(null);
    }
  }, [token, plan, loadPlan]);

  return {
    plan,
    status,
    isMutating: pendingMutation !== null,
    pendingMutation,
    actionError,
    refresh,
    accept,
    abandon,
    archive,
  };
}

/**
 * A failed change, as UI_SPEC 4.6.4 asks for it: the HTTP status and the
 * server's message. Only changes use this; reads say it in plain words.
 */
function getReadableErrorMessage(
  error: unknown,
  fallbackMessage: string,
): string {
  if (error instanceof HttpClientError) {
    return typeof error.status === "number"
      ? `请求失败（HTTP ${error.status}）：${error.message}`
      : error.message;
  }

  return fallbackMessage;
}
