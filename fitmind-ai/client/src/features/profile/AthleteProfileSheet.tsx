import { useEffect, useState } from "react";

import { CURRENT_PRIVACY_POLICY_VERSION } from "../../../../shared/src/consent";

import { Checkbox } from "../../components/Checkbox";
import { ActionSheet } from "../../components/ActionSheet";
import { Button } from "../../components/Button";
import { ErrorState } from "../../components/ErrorState";
import { Input } from "../../components/Input";
import { Skeleton } from "../../components/Skeleton";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import {
  SKELETON_DELAY_MS,
  useDelayedFlag,
} from "../training/use-delayed-flag";
import {
  EQUIPMENT_OPTIONS,
  GOAL_LABEL,
  TRAINING_GOALS,
  getAthleteProfile,
  parseInjuryTags,
  saveAthleteProfile,
  withdrawInjuryConstraints,
  type Equipment,
  type TrainingGoal,
} from "./athlete-profile-api";
import { classifyInjuryWithdrawalReadback } from "./injury-withdrawal-state";

export interface AthleteProfileSheetProps {
  open: boolean;
  onClose: () => void;
  token: string | null;
  onSaved?: ((label: string) => void) | undefined;
}

const EQUIPMENT_LABEL: Record<Equipment, string> = {
  barbell: "杠铃",
  dumbbell: "哑铃",
  machine: "器械",
  cable: "绳索",
  bodyweight: "自重",
  kettlebell: "壶铃",
};

const WEEKLY_DAYS_OPTIONS = [1, 2, 3, 4, 5, 6, 7];
const DEFAULT_GOAL: TrainingGoal = "hypertrophy";
const DEFAULT_WEEKLY_DAYS = 3;

type ProfileLoadState = "loading" | "ready" | "error";

/**
 * 训练档案 form opened from 我的 (docs/UI_SPEC.md 4.7.1). Loads the saved
 * profile on open and upserts goal / weekly days / equipment / injury
 * constraints; goal and days are single-choice chips, equipment multi-choice.
 *
 * The form exists only once this opening's read has come back: until then the
 * fields hold defaults, not the user's profile, and saving them would write
 * those defaults over what the server has. Loading shows a skeleton after
 * 300ms; a failed read shows 再试一次 and no 保存档案.
 *
 * @param props - Open state, close handler, token, and saved callback
 * @returns The profile editing sheet
 */
export function AthleteProfileSheet(props: AthleteProfileSheetProps) {
  const { theme } = useTheme();
  const [goal, setGoal] = useState<TrainingGoal>(DEFAULT_GOAL);
  const [weeklyDays, setWeeklyDays] = useState<number>(DEFAULT_WEEKLY_DAYS);
  const [equipment, setEquipment] = useState<Set<Equipment>>(() => new Set());
  const [injuryText, setInjuryText] = useState("");
  const [loadState, setLoadState] = useState<ProfileLoadState>("loading");
  // Bumped by 再试一次 to read the profile again.
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.open);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Whether the server already holds art. 29 consent for this user. Starts
  // true so the checkbox does not flash in before the profile loads.
  const [hasStoredHealthConsent, setHasStoredHealthConsent] = useState(true);
  const [acceptedHealthConsent, setAcceptedHealthConsent] = useState(false);
  // What the server actually holds, as opposed to what is currently typed in
  // the box. Withdrawal is about stored data, so a draft edit must not make the
  // control appear or disappear.
  const [storedInjuryCount, setStoredInjuryCount] = useState(0);
  // Not loaded until this opening's read succeeds, unlike
  // `hasStoredHealthConsent`: an optimistic default here would flash a
  // withdrawal control at users who have nothing to withdraw, which is the
  // worse of the two wrong first frames.
  const isProfileLoaded = loadState === "ready";
  const [isConfirmingWithdraw, setIsConfirmingWithdraw] = useState(false);
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const showSkeleton = useDelayedFlag(
    props.open && loadState === "loading",
    SKELETON_DELAY_MS,
  );

  // Every opening starts unloaded, so the form left from the last opening is
  // not on screen, or saveable, before this opening's read has come back.
  if (props.open !== wasOpen) {
    setWasOpen(props.open);
    if (props.open) {
      setLoadState("loading");
    }
  }

  const injuryTags = parseInjuryTags(injuryText);
  const hasInjuryTags = injuryTags.length > 0;
  const needsHealthConsent = hasInjuryTags && !hasStoredHealthConsent;
  // This control owns only the injury field. Other health records have their
  // own deletion controls, so a consent kept alive by body/menstrual data must
  // not make an empty injury form advertise a destructive action it cannot do.
  const canWithdrawHealthData = isProfileLoaded && storedInjuryCount > 0;

  useEffect(() => {
    if (!props.open || !props.token) {
      return;
    }

    let isActive = true;
    setError(null);
    setLoadState("loading");
    setIsConfirmingWithdraw(false);

    void getAthleteProfile(props.token)
      .then((state) => {
        if (!isActive) {
          return;
        }

        setHasStoredHealthConsent(state.healthConsentOnFile);
        setStoredInjuryCount(state.profile?.injuryConstraints.length ?? 0);
        setLoadState("ready");

        if (!state.profile) {
          return;
        }

        setGoal(state.profile.goal);
        setWeeklyDays(state.profile.weeklyDays);
        setEquipment(new Set(state.profile.availableEquipment));
        setInjuryText(state.profile.injuryConstraints.join("、"));
      })
      .catch(() => {
        if (isActive) {
          setLoadState("error");
        }
      });

    return () => {
      isActive = false;
    };
  }, [props.open, props.token, loadAttempt]);

  function toggleEquipment(item: Equipment): void {
    setEquipment((current) => {
      const next = new Set(current);
      if (next.has(item)) {
        next.delete(item);
      } else {
        next.add(item);
      }
      return next;
    });
  }

  async function handleSave(): Promise<void> {
    // Only a profile that was read can be saved: anything else would write
    // the form's defaults over the stored one.
    if (!props.token || !isProfileLoaded) {
      return;
    }

    if (needsHealthConsent && !acceptedHealthConsent) {
      setError(
        "伤病信息属于敏感个人信息，请先勾选同意，或清空伤病约束后保存。",
      );
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      await saveAthleteProfile(props.token, {
        goal,
        weeklyDays,
        availableEquipment: [...equipment],
        injuryConstraints: injuryTags,
        sensitiveHealthConsent: needsHealthConsent
          ? { accepted: true, policy_version: CURRENT_PRIVACY_POLICY_VERSION }
          : undefined,
      });
      props.onSaved?.("训练档案已保存");
      props.onClose();
    } catch {
      setError("保存失败，请稍后再试。");
    } finally {
      setIsSaving(false);
    }
  }

  /**
   * Reset only the injury-related state to its withdrawn values.
   *
   * @remarks
   * Goal, weekly days and equipment keep any edits in progress, and nothing
   * here touches training history or the account: withdrawing one category
   * must not cost the user everything else.
   *
   * Shared by the ordinary success path and the "committed but the response
   * was lost" path, so the two cannot end up leaving the form in different
   * states after the same thing happened on the server.
   */
  function applyWithdrawnState(flags?: { healthConsentOnFile: boolean }): void {
    setInjuryText("");
    setStoredInjuryCount(0);
    setHasStoredHealthConsent(flags?.healthConsentOnFile ?? false);
    setAcceptedHealthConsent(false);
    setIsConfirmingWithdraw(false);
  }

  /**
   * Withdraw the stored injury data and the consent that covered it.
   *
   * @returns Resolves once the sheet reflects what the server actually holds
   *
   * @remarks
   * Deliberately not a substitute for the server rule: clearing the box by hand
   * and pressing Save revokes the consent too (fitmind-lmy). This button exists
   * because a right the user cannot find is not a right they have — the only
   * entry point used to be the catch-up screen, which an account with its
   * consents settled never sees.
   */
  async function handleWithdraw(): Promise<void> {
    setIsWithdrawing(true);
    setError(null);

    try {
      const result = await withdrawInjuryConstraints(props.token);
      applyWithdrawnState({
        healthConsentOnFile: result.health_consent_on_file,
      });
      props.onSaved?.("伤病信息已删除，其他健康数据不受影响");
    } catch {
      // "Your data was not changed" is not something this catch block knows.
      // The transaction is atomic, so a *refusal* means nothing moved — but a
      // request can also fail after the server committed: a dropped connection,
      // a timeout, a proxy giving up on the response. Those land here too, and
      // in them the withdrawal succeeded and the reassurance would be a lie
      // about the one thing the user most needs to be true.
      //
      // So ask the server what actually happened rather than inferring it.
      try {
        const state = await getAthleteProfile(props.token);
        const readback = classifyInjuryWithdrawalReadback(state);

        if (readback.kind === "withdrawn") {
          // The write landed; only the response was lost.
          applyWithdrawnState({
            healthConsentOnFile: readback.healthConsentOnFile,
          });
          props.onSaved?.("伤病信息已删除，其他健康数据不受影响");
          return;
        }

        setStoredInjuryCount(readback.storedInjuryCount);
        setHasStoredHealthConsent(readback.healthConsentOnFile);
        // A snapshot of now, stated as a snapshot of now. "Your data was not
        // changed" is a claim about history, and this read cannot support it:
        // the withdrawal may have committed and another session may have saved
        // injury data again afterwards. What the read does establish is that
        // the data is there at this moment, so the withdrawal is not done.
        setError("当前仍检测到伤病信息，删除尚未完成，请重试。");
      } catch {
        // Two failures in a row: the honest answer is that we do not know.
        setError("撤回结果暂时无法确认，请稍后重新打开档案查看。");
      }
    } finally {
      setIsWithdrawing(false);
    }
  }

  // While a save or a withdrawal is under way the sheet stays open, so its
  // result (or its failure) is seen where it was asked for.
  const isBusy = isSaving || isWithdrawing;
  const close = () => {
    if (!isBusy) {
      props.onClose();
    }
  };

  return (
    <ActionSheet
      closeOnBackdrop={!isBusy}
      description="档案会用在教练排的计划里：目标决定次数和强度，伤病和每周天数会让计划更保守。"
      footer={
        <div style={footerRowStyle}>
          <Button
            disabled={isBusy}
            onClick={close}
            style={loadState === "error" ? { flex: 1 } : undefined}
            type="button"
            variant="secondary"
          >
            取消
          </Button>
          {loadState === "error" ? null : (
            <Button
              disabled={isSaving || !isProfileLoaded}
              onClick={() => void handleSave()}
              style={{ flex: 2 }}
              type="button"
            >
              {isSaving ? "保存中…" : "保存档案"}
            </Button>
          )}
        </div>
      }
      onClose={close}
      open={props.open}
      title="训练档案"
    >
      {loadState === "loading" ? (
        showSkeleton ? (
          <ProfileFormSkeleton />
        ) : null
      ) : loadState === "error" ? (
        <ErrorState
          message="训练档案没加载出来。你保存的档案都还在，再试一次就好。"
          onRetry={() => setLoadAttempt((current) => current + 1)}
        />
      ) : (
        <>
          <div style={fieldStyle}>
            <span id="athlete-goal-label" style={labelStyle(theme)}>
              训练目标
            </span>
            <div
              aria-labelledby="athlete-goal-label"
              role="radiogroup"
              style={chipRowStyle}
            >
              {TRAINING_GOALS.map((item) => (
                <button
                  aria-checked={goal === item}
                  key={item}
                  onClick={() => setGoal(item)}
                  role="radio"
                  style={chipStyle(theme, goal === item)}
                  type="button"
                >
                  {GOAL_LABEL[item]}
                </button>
              ))}
            </div>
          </div>

          <div style={fieldStyle}>
            <span id="athlete-days-label" style={labelStyle(theme)}>
              每周训练天数
            </span>
            <div
              aria-labelledby="athlete-days-label"
              role="radiogroup"
              style={dayGridStyle}
            >
              {WEEKLY_DAYS_OPTIONS.map((day) => (
                <button
                  aria-checked={weeklyDays === day}
                  aria-label={`每周 ${day} 天`}
                  key={day}
                  onClick={() => setWeeklyDays(day)}
                  role="radio"
                  style={{
                    ...chipStyle(theme, weeklyDays === day),
                    padding: 0,
                  }}
                  type="button"
                >
                  {day}
                </button>
              ))}
            </div>
          </div>

          <div style={fieldStyle}>
            <span id="athlete-equipment-label" style={labelStyle(theme)}>
              可用器械
            </span>
            <div
              aria-labelledby="athlete-equipment-label"
              role="group"
              style={chipRowStyle}
            >
              {EQUIPMENT_OPTIONS.map((item) => {
                const active = equipment.has(item);
                return (
                  <button
                    aria-pressed={active}
                    key={item}
                    onClick={() => toggleEquipment(item)}
                    style={chipStyle(theme, active)}
                    type="button"
                  >
                    {EQUIPMENT_LABEL[item]}
                  </button>
                );
              })}
            </div>
          </div>

          <label style={fieldStyle}>
            <span style={labelStyle(theme)}>伤病约束（可选）</span>
            <Input
              onChange={(event) => setInjuryText(event.target.value)}
              placeholder="用逗号分隔，如：膝盖, 肩"
              value={injuryText}
            />
          </label>

          {/* Asked here, at the moment the field is actually filled in, rather than
          bundled into the sign-up form. Injury data is sensitive personal
          information under PIPL art. 28, and art. 29 wants consent for the
          handling that is really happening — at registration there is no health
          data yet, so agreeing then would be agreeing to a hypothetical.

          Appears only when there is something to consent to, and disappears
          once the consent is on file, so it is not a checkbox users learn to
          tick past. */}
          {needsHealthConsent ? (
            <label style={healthConsentStyle(theme)}>
              <Checkbox
                checked={acceptedHealthConsent}
                onChange={setAcceptedHealthConsent}
              />
              <span>
                伤病信息属于<strong>敏感个人信息</strong>
                。我同意本站存储并使用它，用于在训练计划中规避相关动作；用途仅此一项，详见
                <a
                  href="/legal/privacy.html"
                  rel="noreferrer"
                  style={{ color: theme.colors.primary }}
                  target="_blank"
                >
                  隐私政策
                </a>
                。不填写伤病约束不影响其他功能。（政策版本{" "}
                {CURRENT_PRIVACY_POLICY_VERSION}）
              </span>
            </label>
          ) : null}

          {/* PIPL art. 15: withdrawal has to be as easy to reach as consent was.
          Kept visually quiet but plainly worded — it is a normal setting, not a
          danger zone, and dressing it up as one discourages people from using a
          right they have. The two-step confirm is there because the action is
          not undoable, not because it is discouraged. */}
          {canWithdrawHealthData ? (
            <div style={withdrawBlockStyle(theme)}>
              <span>
                <strong>删除伤病信息</strong>
                ：删除已存储的伤病约束。训练记录、身体数据、经期记录、其余档案设置与账号都不受影响；如果已无其他健康数据，相关同意也会一并撤回。
              </span>
              {isConfirmingWithdraw ? (
                <div style={withdrawActionRowStyle}>
                  <Button
                    disabled={isWithdrawing}
                    onClick={() => setIsConfirmingWithdraw(false)}
                    type="button"
                    variant="secondary"
                  >
                    取消
                  </Button>
                  <Button
                    disabled={isWithdrawing}
                    onClick={() => void handleWithdraw()}
                    type="button"
                  >
                    {isWithdrawing ? "删除中…" : "确认删除"}
                  </Button>
                </div>
              ) : (
                <Button
                  onClick={() => setIsConfirmingWithdraw(true)}
                  style={{ justifySelf: "start" }}
                  type="button"
                  variant="secondary"
                >
                  删除伤病信息
                </Button>
              )}
            </div>
          ) : null}

          {error ? <p style={errorStyle(theme)}>{error}</p> : null}
        </>
      )}
    </ActionSheet>
  );
}

/** The form's fields as placeholders: labels, chip rows, the day grid, the input. */
function ProfileFormSkeleton() {
  const { theme } = useTheme();
  const label = <Skeleton height={TYPE.caption.lineHeight} width={72} />;
  const chip = (key: number, width: number | string) => (
    <Skeleton height={44} key={key} radius={theme.radius.full} width={width} />
  );

  return (
    <div
      aria-label="正在加载训练档案"
      role="status"
      style={{ display: "grid", gap: 12 }}
    >
      <div style={fieldStyle}>
        {label}
        <div style={chipRowStyle}>
          {TRAINING_GOALS.map((_, index) => chip(index, 72))}
        </div>
      </div>
      <div style={fieldStyle}>
        {label}
        <div style={dayGridStyle}>
          {WEEKLY_DAYS_OPTIONS.map((day) => chip(day, "100%"))}
        </div>
      </div>
      <div style={fieldStyle}>
        {label}
        <div style={chipRowStyle}>
          {EQUIPMENT_OPTIONS.map((_, index) => chip(index, 64))}
        </div>
      </div>
      <div style={fieldStyle}>
        {label}
        <Skeleton height={44} />
      </div>
    </div>
  );
}

function withdrawBlockStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    backgroundColor: theme.colors.sunk,
    borderRadius: theme.radius.control,
    color: theme.colors.ink2,
    display: "grid",
    ...TYPE.caption,
    gap: 12,
    padding: 12,
  };
}

const withdrawActionRowStyle: React.CSSProperties = {
  display: "flex",
  gap: 8,
};

const fieldStyle: React.CSSProperties = {
  display: "grid",
  gap: 8,
};

function healthConsentStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    alignItems: "flex-start",
    backgroundColor: theme.colors.sunk,
    borderRadius: theme.radius.control,
    color: theme.colors.ink2,
    cursor: "pointer",
    display: "flex",
    ...TYPE.caption,
    gap: 12,
    padding: 12,
  };
}

/** Field label: 13/600 ink2 (docs/UI_SPEC.md 4.7.1). */
function labelStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    color: theme.colors.ink2,
    ...TYPE.caption,
    fontWeight: 600,
  };
}

const chipRowStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 8,
};

const dayGridStyle: React.CSSProperties = {
  display: "grid",
  gap: 6,
  gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
};

/** Chip: primarySoft fill and primary text when chosen, sunk otherwise. */
function chipStyle(
  theme: ReturnType<typeof useTheme>["theme"],
  active: boolean,
): React.CSSProperties {
  return {
    alignItems: "center",
    backgroundColor: active ? theme.colors.primarySoft : theme.colors.sunk,
    border: "none",
    borderRadius: theme.radius.full,
    color: active ? theme.colors.primary : theme.colors.ink2,
    cursor: "pointer",
    display: "inline-flex",
    ...TYPE.body,
    fontWeight: 600,
    justifyContent: "center",
    minHeight: 44,
    padding: "0 16px",
  };
}

const footerRowStyle: React.CSSProperties = {
  display: "flex",
  gap: 8,
};

function errorStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    color: theme.colors.danger,
    ...TYPE.caption,
    margin: 0,
  };
}
