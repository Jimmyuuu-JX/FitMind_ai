import { useEffect, useMemo, useRef, useState } from "react";

import { getFeedbackSourceRoute, type AppTabKey } from "./app-navigation";
import { AppShell } from "./components/AppShell";
import { ErrorState } from "./components/ErrorState";
import { MOTION } from "./components/motion";
import { PageHeader } from "./components/PageHeader";
import { Skeleton } from "./components/Skeleton";
import {
  AssistantWorkspace,
  type CoachAskRequest,
} from "./features/assistant/AssistantWorkspace";
import { AuthScreen } from "./features/auth/AuthScreen";
import { ConsentCatchupScreen } from "./features/auth/ConsentCatchupScreen";
import { clearPendingConsent } from "./features/auth/use-auth";
import { withdrawAllHealthData } from "./features/profile/personal-tools-api";
import {
  bootstrap,
  clearAuth,
  login,
  refreshAuth,
  register,
  setToken,
  useAuth,
} from "./features/auth/use-auth";
import { useCurrentPlan } from "./features/assistant/use-current-plan";
import { ProfileView } from "./features/profile/ProfileView";
import { createAnalysisRange } from "./features/training/analysis-range";
import { AnalysisView } from "./features/training/AnalysisView";
import { HistoryView } from "./features/training/HistoryView";
import { TodaySkeleton } from "./features/training/TodaySkeleton";
import { TrainingView } from "./features/training/TrainingView";
import { useExerciseSearch } from "./features/training/use-exercise-search";
import { useTrainingSummary } from "./features/training/use-training-summary";
import {
  formatTodayCaption,
  getGreeting,
} from "./features/training/today-model";
import {
  SKELETON_DELAY_MS,
  useDelayedFlag,
} from "./features/training/use-delayed-flag";
import { useWorkouts } from "./features/training/use-workouts";
import { useTheme } from "./theme/ThemeContext";
import { TYPE } from "./theme/tokens";

declare global {
  interface Window {
    fitmindAuthDebug?: {
      clearAuth: () => void;
      login: (email: string, password: string) => Promise<void>;
      refreshAuth: () => Promise<void>;
      register: (
        email: string,
        password: string,
        displayName?: string,
      ) => Promise<void>;
      setToken: (token: string) => Promise<void>;
    };
  }
}

export function App() {
  const auth = useAuth();
  const exerciseSearch = useExerciseSearch();
  // The training tab's overview strip is labelled 近 30 天, so it keeps its own
  // fixed range; the 进展 tab asks for its own 12-week summary.
  const trainingRange = useMemo(() => createAnalysisRange("last30"), []);
  // The server refuses data while a consent is owed. These hooks load as soon
  // as they get a token and only reload when it changes, so they get the token
  // only once nothing is owed; recording the consent then starts their load.
  const dataToken = auth.pendingConsents.length === 0 ? auth.token : null;
  const trainingSummary = useTrainingSummary(dataToken, trainingRange);
  const workouts = useWorkouts(dataToken);
  const currentPlan = useCurrentPlan(dataToken);
  const [activeTab, setActiveTab] = useState<AppTabKey>("training");
  // The tab 我的 was opened from: its back button returns there and feedback
  // sent from 我的 is attributed to it.
  const [profileReturnTab, setProfileReturnTab] =
    useState<AppTabKey>("training");
  const [selectedProgressExerciseId, setSelectedProgressExerciseId] = useState<
    string | null
  >(null);
  const [selectedProgressExerciseName, setSelectedProgressExerciseName] =
    useState<string | null>(null);
  const [analysisRefreshSignal, setAnalysisRefreshSignal] = useState(0);
  const [coachAskRequest, setCoachAskRequest] =
    useState<CoachAskRequest | null>(null);
  // 今天 asks 记录 to open one workout's detail; the nonce lets the same
  // workout be opened again.
  const [historyOpenRequest, setHistoryOpenRequest] = useState<{
    id: string;
    nonce: number;
  } | null>(null);
  // Set only by an interactive login, so a cookie-restored session on boot
  // still lands straight on the app with no dwell.
  const isInteractiveLoginRef = useRef(false);
  const [isHoldingAuthScreen, setIsHoldingAuthScreen] = useState(false);
  const [isBootstrapping, setIsBootstrapping] = useState(true);

  useEffect(() => {
    let isActive = true;

    void bootstrap().finally(() => {
      if (isActive) {
        setIsBootstrapping(false);
      }
    });

    return () => {
      isActive = false;
    };
  }, []);

  // Design: after a successful login the submit button draws a checkmark before
  // the app appears, so hold the auth screen for that beat.
  useEffect(() => {
    if (auth.status !== "authenticated" || !isInteractiveLoginRef.current) {
      return;
    }

    isInteractiveLoginRef.current = false;
    setIsHoldingAuthScreen(true);

    const timerId = window.setTimeout(() => {
      setIsHoldingAuthScreen(false);
    }, LOGIN_SUCCESS_DWELL_MS);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [auth.status]);

  useEffect(() => {
    if (!import.meta.env.DEV) {
      return;
    }

    window.fitmindAuthDebug = {
      clearAuth,
      login: (email, password) => login({ email, password }),
      refreshAuth,
      register: (email, password, displayName) =>
        register({
          email,
          password,
          display_name: displayName,
        }),
      setToken,
    };

    return () => {
      delete window.fitmindAuthDebug;
    };
  }, []);

  if (isBootstrapping && auth.status !== "authenticated") {
    return <SessionRestoreSkeleton />;
  }

  // `/me` failed for a reason that says nothing about the session (network
  // down, server fault). The login page here would tell the user they were
  // signed out; 401 still goes there as before.
  if (auth.status === "restore-failed") {
    return <SessionRestoreError onRetry={retrySessionRestore} />;
  }

  if (!(auth.status === "authenticated" && auth.user) || isHoldingAuthScreen) {
    return (
      <AuthScreen
        errorMessage={auth.errorMessage}
        isAuthenticated={auth.status === "authenticated"}
        onLogin={auth.login}
        onRegister={auth.register}
        onSubmitStart={() => {
          isInteractiveLoginRef.current = true;
        }}
        status={auth.status}
      />
    );
  }

  // Blocks the app for accounts that predate the consent seam. Placed after the
  // auth gate and before everything else on purpose: these users are correctly
  // signed in, and the missing thing is permission, not authentication.
  if (auth.pendingConsents.length > 0) {
    return (
      <ConsentCatchupScreen
        onAccept={auth.acceptPendingConsent}
        onDecline={auth.logout}
        onDeleteAccount={auth.deleteAccount}
        onWithdrawHealthData={async () => {
          // Only the deletion is awaited, so only the deletion can report a
          // failure. Following it with `refreshAuth()` used to mean a momentary
          // `/me` hiccup logged the user out with an authentication error
          // straight after they exercised a privacy right — the server had done
          // exactly what was asked, and the app punished them for it.
          await withdrawAllHealthData();

          // The debt is gone because all of its subjects are gone: injury,
          // menstrual, and body-measurement data are deleted together.
          clearPendingConsent("sensitive_health_data");
        }}
        pendingConsents={auth.pendingConsents}
      />
    );
  }

  const shownName = auth.user.display_name ?? auth.user.email;
  const avatarText = shownName.trim().charAt(0).toUpperCase() || "F";
  const greetingName =
    auth.user.display_name?.trim() ||
    auth.user.email.split("@")[0] ||
    shownName;
  const pageHeader = (
    title: string,
    subtitle?: string,
    size?: "title" | "conclusion",
  ) => (
    <PageHeader
      avatarText={avatarText}
      onOpenProfile={openProfile}
      size={size}
      subtitle={subtitle}
      title={title}
    />
  );

  return (
    <AppShell
      activeTab={activeTab}
      offlineMessage="没有网络，联网后才能保存和刷新"
      onSelectTab={setActiveTab}
    >
      <section style={tabSectionStyle(activeTab === "training")}>
        {pageHeader(
          `${getGreeting(new Date())}，${greetingName}`,
          formatTodayCaption(new Date()),
          "conclusion",
        )}
        <TrainingView
          exercisePickerProps={{
            exercises: exerciseSearch.exercises,
            isLoadingExercises: exerciseSearch.isLoadingExercises,
            isLoadingMuscleGroups: exerciseSearch.isLoadingMuscleGroups,
            muscleGroups: exerciseSearch.muscleGroups,
            onSearch: exerciseSearch.searchExercises,
            searchError: exerciseSearch.searchError,
          }}
          currentPlan={currentPlan}
          onOpenAssistant={() => setActiveTab("assistant")}
          isLoadingWorkouts={workouts.isLoadingList}
          listError={workouts.listError}
          onOpenHistory={() => setActiveTab("history")}
          onOpenWorkout={openWorkoutFromToday}
          onRefreshWorkouts={workouts.refreshWorkouts}
          onWorkoutCreated={handleWorkoutCreated}
          workouts={workouts.workouts}
          token={auth.token}
        />
      </section>

      <section style={tabSectionStyle(activeTab === "history")}>
        {pageHeader("记录")}
        <HistoryView
          exercisePickerProps={{
            exercises: exerciseSearch.exercises,
            isLoadingExercises: exerciseSearch.isLoadingExercises,
            isLoadingMuscleGroups: exerciseSearch.isLoadingMuscleGroups,
            muscleGroups: exerciseSearch.muscleGroups,
            onSearch: exerciseSearch.searchExercises,
            searchError: exerciseSearch.searchError,
          }}
          token={auth.token}
          workoutsProps={{
            deleteError: workouts.deleteError,
            deletingWorkoutId: workouts.deletingWorkoutId,
            detailError: workouts.detailError,
            hasMoreWorkouts: workouts.hasMoreWorkouts,
            isLoadingDetail: workouts.isLoadingDetail,
            isLoadingList: workouts.isLoadingList,
            isLoadingMoreWorkouts: workouts.isLoadingMoreWorkouts,
            listError: workouts.listError,
            onDeleteWorkout: handleDeleteWorkout,
            onGoToToday: () => setActiveTab("training"),
            onWorkoutEdited: handleWorkoutCreated,
            openWorkoutRequest: historyOpenRequest,
            onLoadMoreWorkouts: workouts.loadMoreWorkouts,
            onRefresh: workouts.refreshWorkouts,
            onSelectWorkout: workouts.selectWorkout,
            selectedWorkout: workouts.selectedWorkout,
            selectedWorkoutId: workouts.selectedWorkoutId,
            token: auth.token,
            workouts: workouts.workouts,
          }}
        />
      </section>

      <section style={tabSectionStyle(activeTab === "analysis")}>
        {pageHeader("进展")}
        <AnalysisView
          exercisePickerProps={{
            exercises: exerciseSearch.exercises,
            isLoadingExercises: exerciseSearch.isLoadingExercises,
            isLoadingMuscleGroups: exerciseSearch.isLoadingMuscleGroups,
            muscleGroups: exerciseSearch.muscleGroups,
            onSearch: exerciseSearch.searchExercises,
            searchError: exerciseSearch.searchError,
          }}
          isAccountEmpty={
            !workouts.isLoadingList &&
            workouts.listError === null &&
            workouts.workouts.length === 0
          }
          isActive={activeTab === "analysis"}
          onAskCoach={askCoach}
          onExerciseSelect={handleExerciseSelect}
          onStartTraining={() => setActiveTab("training")}
          refreshSignal={analysisRefreshSignal}
          selectedExerciseId={selectedProgressExerciseId}
          selectedExerciseName={selectedProgressExerciseName}
          token={auth.token}
        />
      </section>

      <section style={tabSectionStyle(activeTab === "assistant")}>
        <AssistantWorkspace
          askRequest={coachAskRequest}
          avatarText={avatarText}
          currentPlan={currentPlan}
          exercises={exerciseSearch.exercises}
          isActive={activeTab === "assistant"}
          onOpenProfile={openProfile}
          onOpenToday={() => setActiveTab("training")}
          selectedExerciseId={selectedProgressExerciseId}
          selectedExerciseName={selectedProgressExerciseName}
          token={auth.token}
          userId={auth.user?.id ?? null}
        />
      </section>

      <section
        style={tabSectionStyle(
          activeTab === "profile",
          `fmPushFromRight ${MOTION.enterMs}ms ${MOTION.easeOut} both`,
        )}
      >
        <ProfileView
          displayName={auth.user.display_name}
          email={auth.user.email}
          feedbackSourceRoute={getFeedbackSourceRoute(profileReturnTab)}
          isActive={activeTab === "profile"}
          onBack={() => setActiveTab(profileReturnTab)}
          onLogout={auth.logout}
          token={auth.token}
        />
      </section>
    </AppShell>
  );

  function retrySessionRestore(): void {
    setIsBootstrapping(true);
    void bootstrap().finally(() => {
      setIsBootstrapping(false);
    });
  }

  function openProfile(): void {
    if (activeTab !== "profile") {
      setProfileReturnTab(activeTab);
    }
    setActiveTab("profile");
  }

  function openWorkoutFromToday(workoutId: string): void {
    setHistoryOpenRequest((current) => ({
      id: workoutId,
      nonce: (current?.nonce ?? 0) + 1,
    }));
    setActiveTab("history");
  }

  async function handleWorkoutCreated(): Promise<void> {
    await Promise.all([
      workouts.refreshWorkouts(),
      trainingSummary.refresh(),
      currentPlan.refresh(),
    ]);
    setAnalysisRefreshSignal((currentValue) => currentValue + 1);
  }

  async function handleDeleteWorkout(workoutId: string): Promise<boolean> {
    const wasDeleted = await workouts.deleteWorkoutById(workoutId);

    if (wasDeleted) {
      await trainingSummary.refresh();
      setAnalysisRefreshSignal((currentValue) => currentValue + 1);
    }

    return wasDeleted;
  }

  /**
   * Records which exercise the analysis tab is focused on.
   *
   * The analysis tab renders that focus itself; this state exists so the
   * assistant's exercise-scoped shortcuts know what to ask about.
   */
  function handleExerciseSelect(
    exerciseId: string,
    exerciseName: string,
  ): void {
    setSelectedProgressExerciseId(exerciseId);
    setSelectedProgressExerciseName(exerciseName);
  }

  /** 进展's 问教练: hand the question to the coach and switch there. */
  function askCoach(question: string, exerciseId: string): void {
    setCoachAskRequest((current) => ({
      exerciseId,
      id: (current?.id ?? 0) + 1,
      question,
    }));
    setActiveTab("assistant");
  }
}

/**
 * Pages stay mounted and toggle display. A tab switch fades the incoming page
 * up 6px (docs/UI_SPEC.md 2.3); 我的 passes its own push from the right.
 */
function tabSectionStyle(
  isActive: boolean,
  enterAnimation = `fmViewIn ${MOTION.quickMs}ms ${MOTION.standard} both`,
): React.CSSProperties {
  return {
    animation: isActive ? enterAnimation : undefined,
    display: isActive ? "grid" : "none",
    gap: 16,
    paddingBottom: 16,
  };
}

/**
 * How long the auth screen stays up after the session goes live.
 *
 * The checkmark finishes drawing about 520ms in (MOTION.quickMs delay plus
 * MOTION.enterMs draw); the ~950ms hold leaves the completed check on screen
 * rather than cutting away mid-stroke.
 */
const LOGIN_SUCCESS_DWELL_MS = 950;

/**
 * Placeholder while `/me` restores the session, drawn as 今天 — the screen a
 * restored session opens on (docs/UI_SPEC.md 5).
 *
 * @returns Nothing for the first 300ms, then the skeleton
 *
 * @remarks
 * Mounted only while restoring, so each attempt, a retry included, starts its
 * own delay and a fast `/me` never flashes anything.
 */
function SessionRestoreSkeleton() {
  const { theme } = useTheme();
  const isSlow = useDelayedFlag(true, SKELETON_DELAY_MS);

  if (!isSlow) {
    return null;
  }

  return (
    <div
      aria-busy="true"
      aria-label="正在恢复登录状态"
      role="status"
      style={{
        backgroundColor: theme.colors.bg,
        margin: "0 auto",
        maxWidth: 430,
        minHeight: "100dvh",
        padding: `0 ${theme.spacing.xl}px`,
        width: "100%",
      }}
    >
      {/* The label above speaks for the whole screen, so the inner status of
          the 今天 skeleton is hidden rather than announced a second time. */}
      <div
        aria-hidden="true"
        style={{
          display: "grid",
          gap: theme.spacing.lg,
          paddingBottom: theme.spacing.lg,
        }}
      >
        <div
          style={{
            alignItems: "center",
            display: "flex",
            gap: theme.spacing.md,
            justifyContent: "space-between",
            paddingTop: `max(${theme.spacing.md}px, env(safe-area-inset-top, 0px))`,
          }}
        >
          <div style={{ display: "grid", flex: 1, gap: theme.spacing.xs }}>
            <Skeleton height={TYPE.conclusion.lineHeight} width="60%" />
            <Skeleton height={TYPE.caption.lineHeight} width="35%" />
          </div>
          <Skeleton height={44} radius={theme.radius.full} width={44} />
        </div>
        <TodaySkeleton />
      </div>
    </div>
  );
}

/**
 * Full-screen failure for a session restore the network or server could not
 * answer. The session may well still be valid, so this offers a retry rather
 * than the login page (docs/UI_SPEC.md 3.9, 5).
 *
 * @param props - Retry handler that runs `/me` again
 * @returns Error screen
 */
function SessionRestoreError(props: { onRetry: () => void }) {
  const { theme } = useTheme();

  return (
    <main
      style={{
        alignItems: "center",
        backgroundColor: theme.colors.bg,
        color: theme.colors.ink,
        display: "grid",
        minHeight: "100dvh",
        padding: `${theme.spacing.xxl}px ${theme.spacing.lg}px`,
      }}
    >
      <ErrorState
        message="连不上 FitMind。你的训练记录都还在，再试一次就好。"
        onRetry={props.onRetry}
      />
    </main>
  );
}
