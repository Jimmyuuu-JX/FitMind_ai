import { useEffect, useEffectEvent, useState } from "react";

export interface ProgressResource<T> {
  data: T | null;
  /** The request key `data` was loaded for; differs from the current key while a new request is out. */
  dataKey: string | null;
  hasError: boolean;
  isLoading: boolean;
  /** Ask again for the current key (the card's 再试一次). */
  retry: () => void;
}

interface ResourceState<T> {
  data: T | null;
  dataKey: string | null;
  /** Which load (key + refresh + attempt) last settled, and whether it failed. */
  settledFor: string | null;
  failedFor: string | null;
}

/**
 * Loads one 进展 card's data and reloads it when its key, the refresh signal
 * or a retry changes.
 *
 * The previous data stays in place while the next request is out, so a card
 * can keep showing it (and fade the new one in) instead of blanking. A failed
 * request clears the data, so a failure never sits next to stale numbers.
 *
 * @param requestKey - Identity of the request (range, exercise …); null stays idle
 * @param load - Performs the request for the current key
 * @param refreshSignal - Increment to reload after training changes
 * @returns Data, its key, loading and error flags, and a retry action
 */
export function useProgressResource<T>(
  requestKey: string | null,
  load: () => Promise<T>,
  refreshSignal: number,
): ProgressResource<T> {
  const [state, setState] = useState<ResourceState<T>>({
    data: null,
    dataKey: null,
    failedFor: null,
    settledFor: null,
  });
  const [attempt, setAttempt] = useState(0);
  const runLoad = useEffectEvent(() => load());
  const loadId =
    requestKey === null ? null : `${requestKey}#${refreshSignal}#${attempt}`;

  useEffect(() => {
    if (requestKey === null || loadId === null) {
      return;
    }

    let isActive = true;

    runLoad().then(
      (data) => {
        if (isActive) {
          setState({
            data,
            dataKey: requestKey,
            failedFor: null,
            settledFor: loadId,
          });
        }
      },
      () => {
        if (isActive) {
          setState({
            data: null,
            dataKey: null,
            failedFor: loadId,
            settledFor: loadId,
          });
        }
      },
    );

    return () => {
      isActive = false;
    };
  }, [loadId, requestKey]);

  const retry = () => setAttempt((current) => current + 1);

  if (loadId === null) {
    return {
      data: null,
      dataKey: null,
      hasError: false,
      isLoading: false,
      retry,
    };
  }

  return {
    data: state.data,
    dataKey: state.dataKey,
    hasError: state.failedFor === loadId,
    isLoading: state.settledFor !== loadId,
    retry,
  };
}
