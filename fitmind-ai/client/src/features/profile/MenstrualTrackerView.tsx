import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CURRENT_PRIVACY_POLICY_VERSION } from "../../../../shared/src/consent";

import { ActionSheet } from "../../components/ActionSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Checkbox } from "../../components/Checkbox";
import { ErrorState } from "../../components/ErrorState";
import { IconButton } from "../../components/IconButton";
import { useToast } from "../../components/ToastProvider";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE } from "../../theme/tokens";
import {
  deleteMenstrualRecords,
  getMenstrualOverview,
  setMenstrualDate,
  updateMenstrualSettings,
} from "./personal-tools-api";
import { getPersonalToolWriteErrorMessage } from "./personal-tool-error-message";
import {
  addMonths,
  formatLocalDate,
  formatMonth,
  groupConsecutiveDates,
} from "./personal-tools-model";
import {
  HealthConsentNotice,
  InlineStatus,
  PersonalToolShell,
} from "./PersonalToolShell";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];
const NO_DATES: string[] = [];

/** The marked days of one month, as read for that month. */
interface MonthRecord {
  month: string;
  dates: string[];
}

export function MenstrualTrackerView(props: {
  onBack: () => void;
  token: string | null;
}) {
  const { theme } = useTheme();
  const { showToast } = useToast();
  const [viewMonth, setViewMonth] = useState(() => new Date());
  // Keyed by month, so a month that is still loading or failed to load never
  // shows the days of the one read before it.
  const [record, setRecord] = useState<MonthRecord | null>(null);
  const [showInHistory, setShowInHistory] = useState(false);
  const [healthConsentOnFile, setHealthConsentOnFile] = useState(false);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [savingDate, setSavingDate] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const month = formatMonth(viewMonth);
  const todayKey = formatLocalDate(new Date());
  const isMonthLoaded = record?.month === month;
  const dates = isMonthLoaded ? record.dates : NO_DATES;
  // Only the latest read may land: months switched quickly can answer out of
  // order.
  const latestLoadRef = useRef(0);

  const load = useCallback(async () => {
    const loadId = latestLoadRef.current + 1;
    latestLoadRef.current = loadId;
    setLoading(true);
    setLoadFailed(false);
    setStatus(null);
    try {
      const overview = await getMenstrualOverview(props.token, month);
      if (loadId !== latestLoadRef.current) return;
      setRecord({ dates: overview.dates, month });
      setShowInHistory(overview.showInHistory);
      setHealthConsentOnFile(overview.healthConsentOnFile);
    } catch {
      if (loadId !== latestLoadRef.current) return;
      setLoadFailed(true);
    } finally {
      if (loadId === latestLoadRef.current) setLoading(false);
    }
  }, [month, props.token]);

  useEffect(() => {
    void load();
  }, [load]);

  const cells = useMemo(() => buildMonthCells(viewMonth), [viewMonth]);
  const ranges = groupConsecutiveDates(dates);

  async function toggleDate(date: string) {
    const isSelected = dates.includes(date);
    if (!isSelected && !healthConsentOnFile && !consentAccepted) {
      setStatus("首次保存前，请先勾选健康数据的单独同意。");
      return;
    }

    setSavingDate(date);
    setStatus(null);
    try {
      await setMenstrualDate(props.token, date, {
        isPeriod: !isSelected,
        ...(!isSelected && !healthConsentOnFile
          ? {
              sensitiveHealthConsent: {
                accepted: true,
                policy_version: CURRENT_PRIVACY_POLICY_VERSION,
              },
            }
          : {}),
      });
      setRecord((current) =>
        current?.month === date.slice(0, 7)
          ? {
              ...current,
              dates: isSelected
                ? current.dates.filter((item) => item !== date)
                : [...current.dates, date].sort(),
            }
          : current,
      );
      if (!isSelected) {
        setHealthConsentOnFile(true);
        setConsentAccepted(false);
      }
    } catch (error) {
      setStatus(
        getPersonalToolWriteErrorMessage(
          error,
          "这一天没有保存成功，请稍后重试。",
        ),
      );
    } finally {
      setSavingDate(null);
    }
  }

  async function confirmDeleteAll() {
    setDeleting(true);
    try {
      await deleteMenstrualRecords(props.token);
      setRecord((current) => current && { ...current, dates: [] });
      setHealthConsentOnFile(false);
      showToast("经期记录已删除");
    } catch {
      setStatus("删除失败，请稍后重试。");
    } finally {
      setDeleting(false);
      setConfirmingDelete(false);
    }
  }

  return (
    <PersonalToolShell
      description="点选实际经期日期；当前版本不做周期或排卵预测"
      onBack={props.onBack}
      title="经期记录"
    >
      <Card>
        <div style={{ display: "grid", gap: 12 }}>
          <div
            style={{
              alignItems: "center",
              display: "flex",
              gap: 8,
              justifyContent: "space-between",
            }}
          >
            <strong
              style={{
                color: theme.colors.ink,
                ...TYPE.conclusion,
                ...NUMERIC,
              }}
            >
              {viewMonth.getFullYear()}年{viewMonth.getMonth() + 1}月
            </strong>
            <div style={{ display: "flex", gap: 8 }}>
              <IconButton
                icon="chevron-left"
                label="上个月"
                onClick={() =>
                  setViewMonth((current) => addMonths(current, -1))
                }
              />
              <IconButton
                icon="chevron-right"
                label="下个月"
                onClick={() => setViewMonth((current) => addMonths(current, 1))}
              />
            </div>
          </div>

          <div style={{ display: "grid", gap: 4 }}>
            <div style={calendarGridStyle}>
              {WEEKDAYS.map((weekday) => (
                <span
                  key={weekday}
                  style={{
                    color: theme.colors.ink3,
                    textAlign: "center",
                    ...TYPE.small,
                  }}
                >
                  {weekday}
                </span>
              ))}
            </div>
            <div style={calendarGridStyle}>
              {cells.map((cell) => {
                if (!cell.current) {
                  return (
                    <span
                      aria-hidden="true"
                      key={cell.key}
                      style={{ height: 44 }}
                    />
                  );
                }

                const selected = dates.includes(cell.key);
                return (
                  <button
                    aria-label={`${cell.day} 日${selected ? "，经期" : ""}`}
                    aria-pressed={selected}
                    // A month not read yet cannot say which days are marked.
                    disabled={savingDate !== null || !isMonthLoaded}
                    key={cell.key}
                    onClick={() => void toggleDate(cell.key)}
                    style={dateButtonStyle(theme, {
                      selected,
                      today: cell.key === todayKey,
                    })}
                    type="button"
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            style={{
              background: theme.colors.sunk,
              borderRadius: theme.radius.control,
              display: "grid",
              gap: 2,
              padding: "8px 12px",
            }}
          >
            <span style={{ color: theme.colors.ink2, ...TYPE.caption }}>
              本月记录
            </span>
            <span style={{ color: theme.colors.ink, ...TYPE.body, ...NUMERIC }}>
              {ranges.length > 0
                ? `${ranges.join("、")}，共 ${dates.length} 天`
                : loading
                  ? "正在加载…"
                  : loadFailed
                    ? "记录加载失败"
                    : "还没有标记日期"}
            </span>
          </div>
        </div>
      </Card>

      {loadFailed ? (
        <ErrorState
          message="经期记录没加载出来。你标记的日期都还在，再试一次就好。"
          onRetry={() => void load()}
        />
      ) : null}

      {status ? <InlineStatus tone="error">{status}</InlineStatus> : null}

      {!healthConsentOnFile ? (
        <HealthConsentNotice
          accepted={consentAccepted}
          onChange={setConsentAccepted}
        />
      ) : null}

      <Card>
        <label
          style={{
            alignItems: "center",
            cursor: "pointer",
            display: "flex",
            gap: 12,
            justifyContent: "space-between",
            minHeight: 44,
          }}
        >
          <span style={{ display: "grid", gap: 2 }}>
            <span style={{ color: theme.colors.ink, ...TYPE.row }}>
              在历史日历中显示经期
            </span>
            <span style={{ color: theme.colors.ink3, ...TYPE.caption }}>
              仅显示日期标记，不展示预测信息
            </span>
          </span>
          <Checkbox
            checked={showInHistory}
            onChange={(next) => {
              setShowInHistory(next);
              void updateMenstrualSettings(props.token, {
                showInHistory: next,
              }).catch(() => {
                setShowInHistory(!next);
                setStatus("显示设置没有保存成功。");
              });
            }}
          />
        </label>
      </Card>

      {/* Always offered: the page reads one month, and records in other months
          still need a way out. */}
      <Button
        onClick={() => setConfirmingDelete(true)}
        style={{ color: theme.colors.danger, justifySelf: "center" }}
        variant="text"
      >
        删除全部经期记录
      </Button>

      <ActionSheet
        description="身体数据和训练记录不会被删除。删除后找不回来。"
        onClose={() => {
          if (!deleting) setConfirmingDelete(false);
        }}
        open={confirmingDelete}
        title="删除全部经期记录？"
        tone="danger"
      >
        <div style={{ display: "grid", gap: 8 }}>
          <Button
            disabled={deleting}
            onClick={() => void confirmDeleteAll()}
            size="lg"
            style={{
              backgroundColor: theme.colors.danger,
              color: theme.colors.onPrimary,
            }}
            variant="danger"
          >
            {deleting ? "删除中…" : "删除全部经期记录"}
          </Button>
          <Button
            disabled={deleting}
            onClick={() => setConfirmingDelete(false)}
            variant="secondary"
          >
            取消
          </Button>
        </div>
      </ActionSheet>
    </PersonalToolShell>
  );
}

function buildMonthCells(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(
    month.getFullYear(),
    month.getMonth(),
    1 - ((first.getDay() + 6) % 7),
  );
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate() + index,
    );
    return {
      current: date.getMonth() === month.getMonth(),
      day: date.getDate(),
      key: formatLocalDate(date),
    };
  });
}

const calendarGridStyle: React.CSSProperties = {
  display: "grid",
  gap: "4px 2px",
  gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
};

/** Same look as the 记录 calendar: marked days take the soft fill. */
function dateButtonStyle(
  theme: ReturnType<typeof useTheme>["theme"],
  state: { selected: boolean; today: boolean },
): React.CSSProperties {
  return {
    alignItems: "center",
    background: state.selected ? theme.colors.primarySoft : "transparent",
    border: `1px solid ${state.today ? theme.colors.primary : "transparent"}`,
    borderRadius: theme.radius.control,
    color: state.selected ? theme.colors.primary : theme.colors.ink,
    cursor: "pointer",
    display: "flex",
    height: 44,
    justifyContent: "center",
    minWidth: 0,
    padding: 0,
    ...TYPE.body,
    fontWeight: state.selected ? 700 : 400,
    ...NUMERIC,
  };
}
