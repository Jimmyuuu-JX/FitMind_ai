import { useEffect, useId, useState } from "react";

import { Button } from "../../components/Button";
import { IconButton } from "../../components/IconButton";
import { ListGroup, ListRow } from "../../components/ListGroup";
import { useToast } from "../../components/ToastProvider";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import { FeedbackRow } from "../feedback/FeedbackRow";
import { AboutView } from "./AboutView";
import { AppearanceRow } from "./AppearanceRow";
import { AthleteProfileSheet } from "./AthleteProfileSheet";
import { BodyMeasurementsView } from "./BodyMeasurementsView";
import { MenstrualTrackerView } from "./MenstrualTrackerView";
import { RmCalculatorView } from "./RmCalculatorView";
import { TrainingMemosView } from "./TrainingMemosView";
import { useProfileSummaries } from "./use-profile-summaries";

export interface ProfileViewProps {
  displayName: string | null;
  email: string;
  /** Whether 我的 is on screen; the row summaries are read only then. */
  isActive: boolean;
  /** Leaves 我的 for the tab it was opened from. */
  onBack: () => void;
  /** Route of that tab, attached to feedback. */
  feedbackSourceRoute: string;
  /** Signs out; while a returned promise is pending the button says 退出中…. */
  onLogout: () => void | Promise<void>;
  token: string | null;
}

type ActiveTool = "menu" | "menstrual" | "body" | "rm" | "memos" | "about";

/**
 * 我的 (docs/UI_SPEC.md 4.7): who is signed in, then 身体 / 工具 / 其他, then
 * 退出登录. Each sub-page is pushed in over the menu and 返回 brings it back.
 *
 * @param props - Account, navigation and session callbacks
 * @returns The menu, or the sub-page that is open
 */
export function ProfileView(props: ProfileViewProps) {
  const { theme } = useTheme();
  const { showToast } = useToast();
  const [activeTool, setActiveTool] = useState<ActiveTool>("menu");
  const [isProfileSheetOpen, setIsProfileSheetOpen] = useState(false);
  const [summaryVersion, setSummaryVersion] = useState(0);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const summaries = useProfileSummaries(
    props.token,
    props.isActive && activeTool === "menu",
    summaryVersion,
  );

  // A pushed page opens at its top, and so does the menu on the way back.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTool]);

  const backToMenu = () => setActiveTool("menu");

  async function handleLogout(): Promise<void> {
    setIsLoggingOut(true);
    try {
      await props.onLogout();
    } catch {
      showToast("没退出登录，稍后再试");
    } finally {
      setIsLoggingOut(false);
    }
  }

  if (activeTool === "menstrual") {
    return <MenstrualTrackerView onBack={backToMenu} token={props.token} />;
  }

  if (activeTool === "body") {
    return <BodyMeasurementsView onBack={backToMenu} token={props.token} />;
  }

  if (activeTool === "rm") {
    return <RmCalculatorView onBack={backToMenu} />;
  }

  if (activeTool === "memos") {
    return <TrainingMemosView onBack={backToMenu} token={props.token} />;
  }

  if (activeTool === "about") {
    return <AboutView onBack={backToMenu} />;
  }

  const shownName = props.displayName ?? props.email;
  const avatarChar = shownName.trim().charAt(0).toUpperCase() || "F";

  return (
    <div
      style={{
        display: "grid",
        gap: 24,
        paddingTop: "max(12px, env(safe-area-inset-top, 0px))",
      }}
    >
      <div style={{ display: "flex" }}>
        <IconButton icon="chevron-left" label="返回" onClick={props.onBack} />
      </div>

      <header style={{ alignItems: "center", display: "flex", gap: 16 }}>
        <div aria-hidden="true" style={avatarStyle(theme)}>
          {avatarChar}
        </div>
        <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
          <h1
            style={{
              color: theme.colors.ink,
              ...TYPE.conclusion,
              margin: 0,
              ...ellipsisStyle,
            }}
          >
            {shownName}
          </h1>
          <span
            style={{
              color: theme.colors.ink3,
              ...TYPE.caption,
              ...ellipsisStyle,
            }}
          >
            {props.email}
          </span>
        </div>
      </header>

      <MenuGroup title="身体">
        <ListRow
          onClick={() => setIsProfileSheetOpen(true)}
          title="训练档案"
          trailing={summaries.athlete ?? undefined}
        />
        <ListRow
          onClick={() => setActiveTool("body")}
          title="身体数据"
          trailing={summaries.body ?? undefined}
        />
        <ListRow
          onClick={() => setActiveTool("menstrual")}
          title="经期记录"
          trailing={summaries.period ?? undefined}
        />
      </MenuGroup>

      <MenuGroup title="工具">
        <ListRow onClick={() => setActiveTool("rm")} title="RM 计算器" />
        <ListRow onClick={() => setActiveTool("memos")} title="训练备忘录" />
      </MenuGroup>

      <MenuGroup title="其他">
        <AppearanceRow />
        <FeedbackRow
          sourceRoute={props.feedbackSourceRoute}
          token={props.token ?? ""}
        />
        <ListRow href="/legal/privacy.html" title="隐私政策" />
        <ListRow onClick={() => setActiveTool("about")} title="关于 FitMind" />
      </MenuGroup>

      <Button
        disabled={isLoggingOut}
        onClick={() => void handleLogout()}
        size="lg"
        variant="secondary"
      >
        {isLoggingOut ? "退出中…" : "退出登录"}
      </Button>

      <AthleteProfileSheet
        onClose={() => setIsProfileSheetOpen(false)}
        onSaved={(message) => {
          showToast(message);
          setSummaryVersion((current) => current + 1);
        }}
        open={isProfileSheetOpen}
        token={props.token}
      />
    </div>
  );
}

/** A titled group of rows on the menu. */
function MenuGroup(props: { children: React.ReactNode; title: string }) {
  const { theme } = useTheme();
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} style={{ display: "grid", gap: 8 }}>
      <h2
        id={headingId}
        style={{
          color: theme.colors.ink3,
          ...TYPE.caption,
          margin: 0,
          paddingLeft: 4,
        }}
      >
        {props.title}
      </h2>
      <ListGroup>{props.children}</ListGroup>
    </section>
  );
}

const ellipsisStyle: React.CSSProperties = {
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

function avatarStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    alignItems: "center",
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.full,
    boxShadow: `0 0 0 1px ${theme.colors.lineStrong}`,
    color: theme.colors.primary,
    display: "flex",
    flex: "0 0 56px",
    height: 56,
    justifyContent: "center",
    width: 56,
    ...TYPE.conclusion,
  };
}
