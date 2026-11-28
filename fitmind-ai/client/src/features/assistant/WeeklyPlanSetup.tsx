import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import { MOTION } from "../../components/motion";
import { EQUIPMENT_OPTIONS } from "../profile/athlete-profile-api";
import type {
  AssistantPlanEquipment,
  AssistantPlanFocusArea,
  AssistantPlanPreferencesWire,
} from "./assistant-types";

interface WeeklyPlanSetupProps {
  disabled: boolean;
  onChange: (preferences: AssistantPlanPreferencesWire) => void;
  /** Why the setup is showing: no saved profile, or it could not be read. */
  profileState: "missing" | "error";
  value: AssistantPlanPreferencesWire;
}

const DURATION_OPTIONS = [30, 45, 60, 75, 90] as const;
const FOCUS_OPTIONS: Array<{ value: AssistantPlanFocusArea; label: string }> = [
  { value: "chest", label: "胸" },
  { value: "back", label: "背" },
  { value: "shoulders", label: "肩" },
  { value: "arms", label: "手臂" },
  { value: "legs", label: "腿" },
  { value: "glutes", label: "臀" },
  { value: "core", label: "核心" },
];
const EQUIPMENT_LABEL: Record<AssistantPlanEquipment, string> = {
  barbell: "杠铃",
  dumbbell: "哑铃",
  machine: "固定器械",
  cable: "绳索",
  bodyweight: "自重",
  kettlebell: "壶铃",
};

/**
 * This week's plan settings, shown only when there is no training profile to
 * plan from (docs/UI_SPEC.md 4.6.8). Changes apply to this plan only.
 *
 * @param props - Current settings, change handler, and why it is showing
 * @returns Settings form body
 */
export function WeeklyPlanSetup(props: WeeklyPlanSetupProps) {
  const { disabled, onChange, value } = props;
  const { theme } = useTheme();
  const equipment = value.available_equipment ?? ["bodyweight"];
  const focusAreas = value.focus_areas ?? [];

  function toggleEquipment(item: AssistantPlanEquipment) {
    const next = equipment.includes(item)
      ? equipment.filter((current) => current !== item)
      : [...equipment, item];
    if (next.length > 0) onChange({ ...value, available_equipment: next });
  }

  function toggleFocus(item: AssistantPlanFocusArea) {
    const next = focusAreas.includes(item)
      ? focusAreas.filter((current) => current !== item)
      : focusAreas.length < 3
        ? [...focusAreas, item]
        : focusAreas;
    onChange({ ...value, focus_areas: next });
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <p style={{ color: theme.colors.ink3, ...TYPE.caption, margin: 0 }}>
        {props.profileState === "error"
          ? "训练档案暂时没读出来，先按这里的设置排。"
          : "还没有训练档案，先按这里的设置排。填好档案后，下次会直接按档案排。"}
      </p>

      <Field label="本周训练天数">
        {[2, 3, 4, 5, 6].map((day) => (
          <Choice
            active={value.weekly_days === day}
            disabled={disabled}
            key={day}
            label={`${day} 天`}
            onClick={() => onChange({ ...value, weekly_days: day })}
          />
        ))}
      </Field>

      <Field label="单次可用时间">
        {DURATION_OPTIONS.map((minutes) => (
          <Choice
            active={value.session_duration_minutes === minutes}
            disabled={disabled}
            key={minutes}
            label={`${minutes} 分`}
            onClick={() =>
              onChange({ ...value, session_duration_minutes: minutes })
            }
          />
        ))}
      </Field>

      <Field label="本周可用器械">
        {EQUIPMENT_OPTIONS.map((item) => (
          <Choice
            active={equipment.includes(item)}
            disabled={disabled}
            key={item}
            label={EQUIPMENT_LABEL[item]}
            onClick={() => toggleEquipment(item)}
          />
        ))}
      </Field>

      <Field label="本周状态">
        <Choice
          active={(value.readiness ?? "ready") === "ready"}
          disabled={disabled}
          label="状态正常"
          onClick={() => onChange({ ...value, readiness: "ready" })}
        />
        <Choice
          active={value.readiness === "fatigued"}
          disabled={disabled}
          label="有点疲劳"
          onClick={() => onChange({ ...value, readiness: "fatigued" })}
        />
      </Field>

      <Field label="本周重点（最多 3 个，可不选）">
        {FOCUS_OPTIONS.map((item) => (
          <Choice
            active={focusAreas.includes(item.value)}
            disabled={disabled}
            key={item.value}
            label={item.label}
            onClick={() => toggleFocus(item.value)}
          />
        ))}
      </Field>
    </div>
  );
}

function Field(props: { children: React.ReactNode; label: string }) {
  const { theme } = useTheme();

  return (
    <fieldset
      style={{ border: "none", display: "grid", gap: 8, margin: 0, padding: 0 }}
    >
      <legend
        style={{
          color: theme.colors.ink,
          ...TYPE.heading,
          marginBottom: 8,
          padding: 0,
        }}
      >
        {props.label}
      </legend>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {props.children}
      </div>
    </fieldset>
  );
}

/** Selection capsule (docs/UI_SPEC.md 3.7). */
function Choice(props: {
  active: boolean;
  disabled: boolean;
  label: string;
  onClick: () => void;
}) {
  const { theme } = useTheme();

  return (
    <button
      aria-pressed={props.active}
      disabled={props.disabled}
      onClick={props.onClick}
      style={{
        backgroundColor: props.active
          ? theme.colors.primarySoft
          : theme.colors.sunk,
        border: "none",
        borderRadius: theme.radius.full,
        color: props.active ? theme.colors.primary : theme.colors.ink2,
        cursor: props.disabled ? "not-allowed" : "pointer",
        ...TYPE.body,
        fontWeight: props.active ? 600 : 400,
        minHeight: 44,
        opacity: props.disabled ? 0.45 : 1,
        padding: "0 16px",
        transition: `background-color ${MOTION.quickMs}ms ${MOTION.standard}, color ${MOTION.quickMs}ms ${MOTION.standard}`,
      }}
      type="button"
    >
      {props.label}
    </button>
  );
}
