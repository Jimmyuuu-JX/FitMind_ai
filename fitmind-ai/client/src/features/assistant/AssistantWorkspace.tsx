import { useEffect, useEffectEvent, useRef, useState } from "react";

import { ActionSheet } from "../../components/ActionSheet";
import { Button } from "../../components/Button";
import { ListGroup, ListRow } from "../../components/ListGroup";
import { PageHeader } from "../../components/PageHeader";
import { useToast } from "../../components/ToastProvider";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import { getAthleteProfile } from "../profile/athlete-profile-api";
import type { DictionaryExercise } from "../training/dictionary-api";
import { MOTION } from "../../components/motion";
import { AssistantComposer } from "./AssistantComposer";
import { AssistantMessageList } from "./AssistantMessageList";
import { AssistantSavedAnswersPage } from "./AssistantSavedAnswersPage";
import { AssistantWeeklyReportDigest } from "./AssistantWeeklyReportDigest";
import {
  buildAssistantRequestPayload,
  buildClarificationChoiceMessage,
  type AssistantClarificationChoice,
} from "./assistant-request-payload";
import {
  buildAssistantInsightCopyText,
  isAssistantMessageSaveEligible,
} from "./assistant-saved-insights";
import {
  buildCoachSuggestions,
  getWaitingLabel,
  type CoachSuggestion,
} from "./assistant-suggestions";
import type {
  AssistantChatMessage,
  AssistantMode,
  AssistantPlanDraft,
  AssistantPlanPreferencesWire,
} from "./assistant-types";
import { isWeeklyPlanCreationRequest } from "./assistant-weekly-plan-entry";
import {
  UNFINISHED_ANSWER_MESSAGE,
  useAssistantChat,
} from "./use-assistant-chat";
import type { UseCurrentPlanResult } from "./use-current-plan";
import { useEvidenceDetails } from "./use-evidence-details";
import { useSavedAnswers } from "./use-saved-answers";
import { useWeeklyReportDigest } from "./use-weekly-report-digest";
import {
  DEFAULT_PLAN_PREFERENCES,
  preferencesFromProfile,
} from "./assistant-plan-preferences";
import { WeeklyPlanSetup } from "./WeeklyPlanSetup";

export interface AssistantWorkspaceProps {
  /**
   * A question asked from another page (进展's 问教练). Sent once per `id`;
   * while an answer is on its way it is put into the input instead.
   */
  askRequest?: CoachAskRequest | null | undefined;
  /** First character of the nickname, for the page header avatar. */
  avatarText: string;
  currentPlan: UseCurrentPlanResult;
  /** Exercise library entries the app already loaded, to name evidence. */
  exercises: DictionaryExercise[];
  /** Whether the 教练 tab is the one on screen. */
  isActive: boolean;
  onOpenProfile: () => void;
  /** Switches to 今天, where the weekly plan lives. */
  onOpenToday: () => void;
  selectedExerciseId?: string | null | undefined;
  selectedExerciseName?: string | null | undefined;
  token: string | null;
  /** Authenticated user id; keys the remembered coach session. */
  userId?: string | null | undefined;
}

/** A question another page hands to the coach; `id` makes each ask distinct. */
export interface CoachAskRequest {
  exerciseId: string;
  id: number;
  question: string;
}

interface PlanSetupState {
  /** The sentence the user tapped or typed; it becomes their message. */
  question: string;
  profileState: "missing" | "error";
  preferences: AssistantPlanPreferencesWire;
}

/**
 * The 教练 tab (docs/UI_SPEC.md 4.6), chat first.
 *
 * Before the first question the page fills one screen and does not scroll:
 * the page header, the coach's greeting (or this week's report in its place)
 * and the suggested questions right above the input bar. Once a conversation
 * is under way: a compact header that stays on top, and the thread. 收藏 sits
 * in the header in both, and the input bar stays at the bottom throughout.
 *
 * @param props - Auth, plan state, the focused exercise, and header wiring
 * @returns Assistant tab element
 */
export function AssistantWorkspace(props: AssistantWorkspaceProps) {
  const { theme } = useTheme();
  const { showToast } = useToast();
  const chat = useAssistantChat(props.token, props.userId ?? null);
  const evidence = useEvidenceDetails(props.token, props.exercises);
  const saved = useSavedAnswers(props.token);
  const weeklyReport = useWeeklyReportDigest(props.token);
  const currentPlan = props.currentPlan;
  const [draft, setDraft] = useState("");
  const [savingIds, setSavingIds] = useState<Set<string>>(() => new Set());
  const [acceptingPlanIds, setAcceptingPlanIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [acceptedPlanIds, setAcceptedPlanIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [planSetup, setPlanSetup] = useState<PlanSetupState | null>(null);
  const [isReadingProfile, setIsReadingProfile] = useState(false);
  const [isSavedPageOpen, setIsSavedPageOpen] = useState(false);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  // Bumped by 新对话, so a plan request still reading the profile is dropped
  // instead of landing in the conversation that was just cleared.
  const conversationRef = useRef(0);
  const inConversation = chat.messages.length > 0;
  const isBusy = chat.isStreaming || isReadingProfile;
  const selectedExercise =
    props.selectedExerciseId && props.selectedExerciseName
      ? { id: props.selectedExerciseId, name: props.selectedExerciseName }
      : null;
  const suggestions = buildCoachSuggestions(selectedExercise);
  const failures = getFailures(chat);
  const waitingLabel = getWaitingLabel(chat.status);

  // Keep the newest message in view as the thread grows, and the waiting
  // dots once a plan request starts reading the profile.
  const lastMessage = chat.messages.at(-1);
  useEffect(() => {
    if (props.isActive && lastMessage) {
      threadEndRef.current?.scrollIntoView({ block: "end" });
    }
  }, [
    props.isActive,
    lastMessage?.id,
    lastMessage?.text.length,
    lastMessage,
    isReadingProfile,
  ]);

  function send(
    question: string,
    mode: AssistantMode,
    extras: {
      exerciseId?: string | undefined;
      planPreferences?: AssistantPlanPreferencesWire | undefined;
      subjectExerciseId?: string | undefined;
    } = {},
  ): void {
    void chat.sendMessage(
      buildAssistantRequestPayload({
        message: question,
        mode,
        planPreferences: extras.planPreferences,
        selectedExerciseId: extras.exerciseId,
        sessionId: chat.sessionId,
        subjectExerciseId: extras.subjectExerciseId,
      }),
    );
  }

  // 进展's 问教练: each request id is handled exactly once.
  const consumedAskIdRef = useRef<number | null>(null);
  const consumeAskRequest = useEffectEvent((request: CoachAskRequest) => {
    if (consumedAskIdRef.current === request.id) {
      return;
    }

    consumedAskIdRef.current = request.id;

    if (isBusy || !props.token) {
      setDraft(request.question);
      return;
    }

    send(request.question, "auto", { subjectExerciseId: request.exerciseId });
  });
  const askRequest = props.askRequest ?? null;
  useEffect(() => {
    if (askRequest) {
      consumeAskRequest(askRequest);
    }
  }, [askRequest]);

  /**
   * 「帮我排一下下周计划」: with a training profile the plan is asked for
   * straight away from it; without one (or when it cannot be read) the
   * settings sheet opens first. While the profile is read the coach's waiting
   * dots show and the suggestions are disabled, so the tap visibly took and
   * cannot be sent twice.
   */
  async function startWeeklyPlan(question: string): Promise<void> {
    if (!props.token || isBusy) {
      return;
    }

    setIsReadingProfile(true);
    const conversation = conversationRef.current;

    try {
      const state = await getAthleteProfile(props.token);

      if (conversation !== conversationRef.current) {
        return;
      }

      if (state.profile) {
        send(question, "next_week_plan", {
          planPreferences: preferencesFromProfile(state.profile),
        });
      } else {
        setPlanSetup({
          preferences: DEFAULT_PLAN_PREFERENCES,
          profileState: "missing",
          question,
        });
      }
    } catch {
      if (conversation !== conversationRef.current) {
        return;
      }

      setPlanSetup({
        preferences: DEFAULT_PLAN_PREFERENCES,
        profileState: "error",
        question,
      });
    } finally {
      setIsReadingProfile(false);
    }
  }

  function handleSuggestion(suggestion: CoachSuggestion): void {
    if (isBusy) {
      return;
    }

    if (suggestion.mode === "next_week_plan") {
      void startWeeklyPlan(suggestion.label);
      return;
    }

    send(suggestion.label, suggestion.mode, {
      exerciseId: suggestion.exerciseId,
    });
  }

  function handleSubmit(): void {
    const question = draft.trim();

    if (question.length === 0 || isBusy) {
      return;
    }

    setDraft("");

    if (isWeeklyPlanCreationRequest(question)) {
      void startWeeklyPlan(question);
      return;
    }

    send(question, "auto");
  }

  /**
   * Answers a pending clarification by submitting the tapped option.
   *
   * The choice outranks any exercise the analysis tab still has selected, so
   * tapping a candidate cannot send a stale id.
   */
  function handleClarificationChoice(
    choice: AssistantClarificationChoice,
  ): void {
    if (chat.isStreaming) {
      return;
    }

    void chat.sendMessage(
      buildAssistantRequestPayload({
        choice,
        message: buildClarificationChoiceMessage(choice),
        // The clarification carries the entity, not the intent: let the
        // server re-route the continuation as it would a typed answer.
        mode: "auto",
        selectedExerciseId: props.selectedExerciseId,
        sessionId: chat.sessionId,
      }),
    );
  }

  async function handleSave(message: AssistantChatMessage): Promise<void> {
    if (!isAssistantMessageSaveEligible(message)) {
      return;
    }

    const messageId = message.messageId;
    setSavingIds((current) => new Set(current).add(messageId));
    const didSave = await saved.save(messageId);
    setSavingIds((current) => {
      const next = new Set(current);
      next.delete(messageId);
      return next;
    });

    if (!didSave) {
      showToast("没收藏上，稍后再试");
    }
  }

  async function handleCopy(message: AssistantChatMessage): Promise<void> {
    try {
      await navigator.clipboard.writeText(
        buildAssistantInsightCopyText(message),
      );
      showToast("已复制");
    } catch {
      showToast("没复制上，稍后再试");
    }
  }

  async function handleAcceptPlan(
    message: AssistantChatMessage,
    editedPlan: AssistantPlanDraft,
  ): Promise<void> {
    const planKey = message.id;
    setAcceptingPlanIds((current) => new Set(current).add(planKey));

    try {
      // The button turning into 已设为本周计划 is the confirmation.
      if (await currentPlan.accept(editedPlan, message.messageId)) {
        setAcceptedPlanIds((current) => new Set(current).add(planKey));
      } else {
        showToast("接受计划失败，请稍后再试");
      }
    } finally {
      setAcceptingPlanIds((current) => {
        const next = new Set(current);
        next.delete(planKey);
        return next;
      });
    }
  }

  async function handleDismissReport(): Promise<void> {
    if (!(await weeklyReport.dismiss())) {
      showToast("没关掉，稍后再试");
    }
  }

  function startNewConversation(): void {
    conversationRef.current += 1;
    chat.clearConversation();
  }

  /** Accepted here, or the draft the current plan was made from. */
  function isPlanAccepted(message: AssistantChatMessage): boolean {
    return (
      acceptedPlanIds.has(message.id) ||
      (message.messageId !== undefined &&
        currentPlan.plan?.sourceMessageId === message.messageId)
    );
  }

  // Shown when there are saves, and when they could not be read: the list
  // page says so and offers 再试一次.
  const savedEntry =
    saved.items.length > 0 || saved.status === "error" ? (
      <Button
        aria-label="收藏的回答"
        onClick={() => setIsSavedPageOpen(true)}
        variant="text"
      >
        收藏
      </Button>
    ) : null;

  return (
    <section
      style={
        inConversation
          ? { display: "grid", gap: 16, paddingBottom: 80 }
          : firstScreenStyle
      }
    >
      {inConversation ? (
        <header
          style={{
            alignItems: "center",
            backgroundColor: theme.colors.bg,
            borderBottom: `1px solid ${theme.colors.line}`,
            display: "flex",
            justifyContent: "space-between",
            margin: "0 -20px",
            padding: "max(8px, env(safe-area-inset-top, 0px)) 8px 8px 20px",
            position: "sticky",
            top: 0,
            zIndex: 5,
          }}
        >
          <h1 style={{ color: theme.colors.ink, ...TYPE.heading, margin: 0 }}>
            教练
          </h1>
          <div style={{ alignItems: "center", display: "flex" }}>
            {savedEntry}
            <Button
              disabled={isBusy}
              onClick={startNewConversation}
              variant="text"
            >
              新对话
            </Button>
          </div>
        </header>
      ) : (
        <PageHeader
          action={savedEntry}
          avatarText={props.avatarText}
          onOpenProfile={props.onOpenProfile}
          title="教练"
        />
      )}

      {inConversation ? (
        <>
          <AssistantMessageList
            evidence={evidence}
            failures={failures.texts}
            isMessageSaved={(message) =>
              typeof message.messageId === "string" &&
              saved.savedMessageIds.has(message.messageId)
            }
            isMessageSaving={(message) =>
              typeof message.messageId === "string" &&
              savingIds.has(message.messageId)
            }
            isPlanAccepted={isPlanAccepted}
            isPlanAccepting={(message) => acceptingPlanIds.has(message.id)}
            isSending={chat.isStreaming}
            messages={chat.messages}
            onAcceptPlan={(message, plan) =>
              void handleAcceptPlan(message, plan)
            }
            onClarificationChoice={handleClarificationChoice}
            onCopy={(message) => void handleCopy(message)}
            onRetry={() => void chat.retryLast()}
            retryMessageId={failures.retryId}
            onSave={(message) => void handleSave(message)}
            onViewPlan={props.onOpenToday}
            waitingLabel={waitingLabel}
          />
          {isReadingProfile ? <ProfileReadingStatus /> : null}
          {/* Scrolled to with room for the input bar and the tab bar. */}
          <div
            ref={threadEndRef}
            style={{
              scrollMarginBottom:
                "calc(168px + env(safe-area-inset-bottom, 0px))",
            }}
          />
        </>
      ) : (
        <>
          {/* The free height sits above: the report settles onto the
              questions, the greeting floats in the middle of it. */}
          {weeklyReport.digest ? (
            <div
              style={{
                animation: `fmViewIn ${MOTION.quickMs}ms ${MOTION.standard} both`,
                display: "flex",
                flex: 1,
                flexDirection: "column",
                justifyContent: "flex-end",
              }}
            >
              <AssistantWeeklyReportDigest
                digest={weeklyReport.digest}
                isDismissing={weeklyReport.isDismissing}
                onDismiss={() => void handleDismissReport()}
              />
            </div>
          ) : (
            <div
              style={{
                alignItems: "center",
                display: "flex",
                flex: 1,
                flexDirection: "column",
                gap: 8,
                justifyContent: "center",
                textAlign: "center",
              }}
            >
              <img
                alt=""
                height={56}
                src="/icons/icon-192.png"
                style={{ borderRadius: "28%" }}
                width={56}
              />
              <strong style={{ color: theme.colors.ink, ...TYPE.conclusion }}>
                想问什么都可以
              </strong>
              <span style={{ color: theme.colors.ink3, ...TYPE.body }}>
                我会先看你的训练记录再回答
              </span>
            </div>
          )}
          {isReadingProfile ? <ProfileReadingStatus /> : null}
          {/* A fieldset so one flag disables every row while the profile is
              read. */}
          <fieldset
            aria-label="建议问题"
            disabled={isReadingProfile}
            style={{
              border: "none",
              margin: 0,
              minWidth: 0,
              opacity: isReadingProfile ? 0.45 : 1,
              padding: 0,
              transition: `opacity ${MOTION.quickMs}ms ${MOTION.standard}`,
            }}
          >
            <ListGroup>
              {suggestions.map((suggestion) => (
                <ListRow
                  key={suggestion.label}
                  onClick={() => handleSuggestion(suggestion)}
                  title={suggestion.label}
                />
              ))}
            </ListGroup>
          </fieldset>
        </>
      )}

      <AssistantComposer
        isActive={props.isActive}
        isStreaming={chat.isStreaming}
        message={draft}
        onChangeMessage={setDraft}
        onStop={chat.abort}
        onSubmit={handleSubmit}
      />

      <ActionSheet
        footer={
          <Button
            disabled={chat.isStreaming}
            onClick={() => {
              if (planSetup) {
                send(planSetup.question, "next_week_plan", {
                  planPreferences: planSetup.preferences,
                });
                setPlanSetup(null);
              }
            }}
            size="lg"
            style={{ width: "100%" }}
            variant="primary"
          >
            开始排计划
          </Button>
        }
        onClose={() => setPlanSetup(null)}
        open={planSetup !== null}
        showCloseButton
        title="排下周计划"
      >
        {planSetup ? (
          <WeeklyPlanSetup
            disabled={chat.isStreaming}
            onChange={(preferences) =>
              setPlanSetup((current) =>
                current ? { ...current, preferences } : current,
              )
            }
            profileState={planSetup.profileState}
            value={planSetup.preferences}
          />
        ) : null}
      </ActionSheet>

      <AssistantSavedAnswersPage
        onClose={() => setIsSavedPageOpen(false)}
        open={isSavedPageOpen}
        saved={saved}
      />
    </section>
  );
}

/**
 * The coach's waiting dots (docs/UI_SPEC.md 4.6.2) while a plan request reads
 * the training profile, before anything has been sent.
 *
 * @returns Three dots and a caption, announced politely
 */
function ProfileReadingStatus() {
  const { theme } = useTheme();

  return (
    <div aria-live="polite" role="status" style={{ display: "grid", gap: 6 }}>
      <span aria-hidden="true" style={{ display: "flex", gap: 6 }}>
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            style={{
              animation: `fmDot 1.2s ${MOTION.standard} ${index * 0.2}s infinite`,
              backgroundColor: theme.colors.ink3,
              borderRadius: theme.radius.full,
              height: 8,
              width: 8,
            }}
          />
        ))}
      </span>
      <span style={{ color: theme.colors.ink3, ...TYPE.caption }}>
        正在看你的训练档案
      </span>
    </div>
  );
}

/**
 * The first screen fills the window above the tab bar and leaves room at the
 * bottom for the fixed input bar, so the questions sit right above it.
 */
const firstScreenStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 16,
  // The tab section adds 16px under it, and the shell the tab bar's height.
  minHeight: "calc(100dvh - 100px - env(safe-area-inset-bottom, 0px))",
  paddingBottom: 80,
};

/**
 * Answers that stopped before they finished: a failed stream, or one stopped
 * by hand before the server stored it. Every such answer keeps its mark, so
 * one left behind by a later question never passes for a whole answer; only
 * the last one, when the thread ends in it, can be sent again.
 */
function getFailures(chat: ReturnType<typeof useAssistantChat>): {
  retryId: string | null;
  texts: ReadonlyMap<string, string>;
} {
  const texts = new Map<string, string>();

  for (const message of chat.messages) {
    // A finished answer the server stored carries its id; restored ones too.
    if (
      message.role === "assistant" &&
      !message.isStreaming &&
      message.messageId === undefined
    ) {
      texts.set(message.id, UNFINISHED_ANSWER_MESSAGE);
    }
  }

  const last = chat.messages.at(-1);

  if (
    !last ||
    last.role !== "assistant" ||
    last.isStreaming ||
    chat.isStreaming
  ) {
    return { retryId: null, texts };
  }

  if (chat.status === "error") {
    texts.set(last.id, chat.errorMessage ?? UNFINISHED_ANSWER_MESSAGE);
  }

  return { retryId: texts.has(last.id) ? last.id : null, texts };
}
