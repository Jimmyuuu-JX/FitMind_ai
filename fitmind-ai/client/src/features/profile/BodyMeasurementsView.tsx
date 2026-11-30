import { useCallback, useEffect, useMemo, useState } from "react";
import { CURRENT_PRIVACY_POLICY_VERSION } from "../../../../shared/src/consent";
import type {
  BodyMeasurementDto,
  SaveBodyMeasurementRequest,
} from "../../../../shared/src/personal-tools";

import { ActionSheet } from "../../components/ActionSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { IconButton } from "../../components/IconButton";
import { Input } from "../../components/Input";
import { ListGroup } from "../../components/ListGroup";
import { SegmentedControl } from "../../components/SegmentedControl";
import { Skeleton } from "../../components/Skeleton";
import { useToast } from "../../components/ToastProvider";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE } from "../../theme/tokens";
import {
  SKELETON_DELAY_MS,
  useDelayedFlag,
} from "../training/use-delayed-flag";
import {
  deleteAllBodyMeasurements,
  deleteBodyMeasurement,
  getBodyMeasurements,
  saveBodyMeasurement,
} from "./personal-tools-api";
import { getPersonalToolWriteErrorMessage } from "./personal-tool-error-message";
import {
  fieldLabelStyle,
  unitLabel,
  UNIT_OPTIONS,
} from "./personal-tool-styles";
import {
  convertWeight,
  formatLocalDate,
  type WeightUnit,
} from "./personal-tools-model";
import { formatMonthDay } from "./profile-summary";
import {
  HealthConsentNotice,
  InlineStatus,
  PersonalToolShell,
} from "./PersonalToolShell";

type BodyTab = "data" | "trend" | "calendar";
type LoadState = "loading" | "ready" | "error";

const MEASUREMENT_FIELDS = [
  ["weightKg", "体重", "weight"],
  ["targetWeightKg", "目标体重", "weight"],
  ["bodyFatPercent", "体脂率", "percent"],
  ["neckCm", "颈围", "cm"],
  ["shoulderCm", "肩宽", "cm"],
  ["chestCm", "胸围", "cm"],
  ["waistCm", "腰围", "cm"],
  ["hipCm", "臀围", "cm"],
  ["leftUpperArmCm", "左臂围", "cm"],
  ["rightUpperArmCm", "右臂围", "cm"],
  ["leftThighCm", "左腿围", "cm"],
  ["rightThighCm", "右腿围", "cm"],
  ["leftCalfCm", "左小腿", "cm"],
  ["rightCalfCm", "右小腿", "cm"],
] as const;

type MeasurementKey = (typeof MEASUREMENT_FIELDS)[number][0];
type FormValues = Record<MeasurementKey, string> & { measuredOn: string };

export function BodyMeasurementsView(props: {
  onBack: () => void;
  token: string | null;
}) {
  const { theme } = useTheme();
  const { showToast } = useToast();
  const [items, setItems] = useState<BodyMeasurementDto[]>([]);
  const [tab, setTab] = useState<BodyTab>("data");
  const [unit, setUnit] = useState<WeightUnit>("kg");
  const [healthConsentOnFile, setHealthConsentOnFile] = useState(false);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormValues>(() => emptyForm());
  const [status, setStatus] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BodyMeasurementDto | null>(
    null,
  );
  const [confirmingDeleteAll, setConfirmingDeleteAll] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const showSkeleton = useDelayedFlag(
    loadState === "loading",
    SKELETON_DELAY_MS,
  );

  const load = useCallback(async () => {
    setLoadState("loading");
    setStatus(null);
    try {
      const result = await getBodyMeasurements(props.token);
      setItems(result.items);
      setHealthConsentOnFile(result.healthConsentOnFile);
      setLoadState("ready");
    } catch {
      setLoadState("error");
    }
  }, [props.token]);

  useEffect(() => {
    void load();
  }, [load]);

  const latest = items[0];

  function changeUnit(next: WeightUnit) {
    if (next === unit) return;
    setForm((current) => ({
      ...current,
      weightKg: convertInputWeight(current.weightKg, unit, next),
      targetWeightKg: convertInputWeight(current.targetWeightKg, unit, next),
    }));
    setUnit(next);
  }

  function openMeasurement(item?: BodyMeasurementDto) {
    setForm(item ? formFromMeasurement(item, unit) : emptyForm());
    setFormOpen(true);
    setStatus(null);
  }

  async function submitMeasurement() {
    if (!healthConsentOnFile && !consentAccepted) {
      setStatus("首次保存前，请先勾选健康数据的单独同意。");
      return;
    }

    const payload = buildPayload(form, unit);
    if (MEASUREMENT_FIELDS.every(([key]) => payload[key] == null)) {
      setStatus("请至少填写一项身体数据。");
      return;
    }

    setSaving(true);
    setStatus(null);
    try {
      const saved = await saveBodyMeasurement(props.token, {
        ...payload,
        ...(!healthConsentOnFile
          ? {
              sensitiveHealthConsent: {
                accepted: true,
                policy_version: CURRENT_PRIVACY_POLICY_VERSION,
              },
            }
          : {}),
      });
      setItems((current) =>
        [saved, ...current.filter((item) => item.id !== saved.id)].sort(
          (a, b) => b.measuredOn.localeCompare(a.measuredOn),
        ),
      );
      setHealthConsentOnFile(true);
      setConsentAccepted(false);
      setFormOpen(false);
      showToast("身体数据已保存");
    } catch (error) {
      setStatus(
        getPersonalToolWriteErrorMessage(
          error,
          "身体数据没有保存成功，请稍后重试。",
        ),
      );
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    setDeleting(true);
    try {
      if (confirmingDeleteAll) {
        await deleteAllBodyMeasurements(props.token);
        setItems([]);
        setHealthConsentOnFile(false);
        showToast("身体数据已全部删除");
      } else if (deleteTarget) {
        await deleteBodyMeasurement(props.token, deleteTarget.id);
        setItems((current) =>
          current.filter((item) => item.id !== deleteTarget.id),
        );
        showToast("已删除这一天的身体数据");
      }
    } catch {
      setStatus("删除失败，请稍后重试。");
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
      setConfirmingDeleteAll(false);
    }
  }

  const isConfirmingDelete = confirmingDeleteAll || deleteTarget !== null;

  return (
    <PersonalToolShell
      description="按日期保存体重、体脂率与围度，支持公斤和斤"
      onBack={props.onBack}
      title="身体数据"
    >
      <div
        style={{
          display: "grid",
          gap: 8,
          gridTemplateColumns: "minmax(0, 1fr) 112px",
        }}
      >
        <SegmentedControl
          label="身体数据视图"
          onChange={setTab}
          options={[
            { label: "数据", value: "data" },
            { label: "趋势", value: "trend" },
            { label: "日历", value: "calendar" },
          ]}
          value={tab}
        />
        <SegmentedControl
          label="重量单位"
          onChange={changeUnit}
          options={UNIT_OPTIONS}
          value={unit}
        />
      </div>

      {loadState === "loading" ? (
        showSkeleton ? (
          <div
            aria-label="正在加载身体数据"
            role="status"
            style={{ display: "grid", gap: 12 }}
          >
            <Skeleton height={72} radius={theme.radius.card} />
            <Skeleton height={168} radius={theme.radius.card} />
          </div>
        ) : null
      ) : loadState === "error" ? (
        <ErrorState
          message="身体数据没加载出来。你记下的数据都还在，再试一次就好。"
          onRetry={() => void load()}
        />
      ) : tab === "data" ? (
        items.length === 0 && formOpen ? null : (
          <DataPanel
            items={items}
            latest={latest}
            onAdd={() => openMeasurement()}
            onDelete={setDeleteTarget}
            onEdit={openMeasurement}
            unit={unit}
          />
        )
      ) : tab === "trend" ? (
        <TrendPanel items={items} unit={unit} />
      ) : (
        <BodyCalendar items={items} unit={unit} />
      )}

      {loadState === "ready" && !healthConsentOnFile ? (
        <HealthConsentNotice
          accepted={consentAccepted}
          onChange={setConsentAccepted}
        />
      ) : null}

      {loadState !== "ready" ? null : formOpen ? (
        <Card>
          <div style={{ display: "grid", gap: 16 }}>
            <div
              style={{
                alignItems: "center",
                display: "flex",
                justifyContent: "space-between",
              }}
            >
              <strong style={{ color: theme.colors.ink, ...TYPE.heading }}>
                记录身体数据
              </strong>
              <Button onClick={() => setFormOpen(false)} variant="text">
                收起
              </Button>
            </div>
            <label style={fieldLabelStyle(theme)}>
              日期
              <Input
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    measuredOn: event.target.value,
                  }))
                }
                type="date"
                value={form.measuredOn}
              />
            </label>
            <div
              style={{
                display: "grid",
                gap: 12,
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              }}
            >
              {MEASUREMENT_FIELDS.map(([key, label, kind]) => (
                <label key={key} style={fieldLabelStyle(theme)}>
                  {label}（
                  {kind === "weight"
                    ? unitLabel(unit)
                    : kind === "percent"
                      ? "%"
                      : "cm"}
                  ）
                  <Input
                    inputMode="decimal"
                    min="0"
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        [key]: event.target.value,
                      }))
                    }
                    placeholder="—"
                    step="0.1"
                    type="number"
                    value={form[key]}
                  />
                </label>
              ))}
            </div>
            {status ? <InlineStatus tone="error">{status}</InlineStatus> : null}
            <Button
              disabled={saving}
              onClick={() => void submitMeasurement()}
              size="lg"
            >
              {saving ? "保存中…" : "保存这一天"}
            </Button>
          </div>
        </Card>
      ) : items.length > 0 ? (
        <Button onClick={() => openMeasurement()} size="lg">
          新增身体数据
        </Button>
      ) : null}

      {status && !formOpen ? (
        <InlineStatus tone="error">{status}</InlineStatus>
      ) : null}

      {loadState === "ready" && items.length > 0 ? (
        <Button
          onClick={() => setConfirmingDeleteAll(true)}
          style={{ color: theme.colors.danger, justifySelf: "center" }}
          variant="text"
        >
          删除全部身体数据
        </Button>
      ) : null}

      <ActionSheet
        description={
          confirmingDeleteAll
            ? "训练记录不会被删除。删除后找不回来。"
            : "只删这一天，其他日子的数据不受影响。删除后找不回来。"
        }
        onClose={() => {
          if (!deleting) {
            setDeleteTarget(null);
            setConfirmingDeleteAll(false);
          }
        }}
        open={isConfirmingDelete}
        title={
          confirmingDeleteAll
            ? "删除全部身体数据？"
            : `删除${deleteTarget ? formatMonthDay(deleteTarget.measuredOn) : ""}的身体数据？`
        }
        tone="danger"
      >
        <div style={{ display: "grid", gap: 8 }}>
          <Button
            disabled={deleting}
            onClick={() => void confirmDelete()}
            size="lg"
            style={{
              backgroundColor: theme.colors.danger,
              color: theme.colors.onPrimary,
            }}
            variant="danger"
          >
            {deleting
              ? "删除中…"
              : confirmingDeleteAll
                ? "删除全部身体数据"
                : "删除这一天的数据"}
          </Button>
          <Button
            disabled={deleting}
            onClick={() => {
              setDeleteTarget(null);
              setConfirmingDeleteAll(false);
            }}
            variant="secondary"
          >
            取消
          </Button>
        </div>
      </ActionSheet>
    </PersonalToolShell>
  );
}

function DataPanel(props: {
  items: BodyMeasurementDto[];
  latest: BodyMeasurementDto | undefined;
  onAdd: () => void;
  onDelete: (item: BodyMeasurementDto) => void;
  onEdit: (item: BodyMeasurementDto) => void;
  unit: WeightUnit;
}) {
  const { theme } = useTheme();

  if (props.items.length === 0) {
    return (
      <EmptyState
        actionLabel="记录身体数据"
        description="先记录一次作为基线，之后这里会显示变化。"
        onAction={props.onAdd}
        title="还没有身体数据"
      />
    );
  }

  return (
    <>
      <div
        style={{
          display: "grid",
          gap: 8,
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
        }}
      >
        <SummaryTile
          label="当前体重"
          value={formatWeight(props.latest?.weightKg, props.unit)}
        />
        <SummaryTile
          label="目标体重"
          value={formatWeight(props.latest?.targetWeightKg, props.unit)}
        />
        <SummaryTile
          label="体脂率"
          value={
            props.latest?.bodyFatPercent == null
              ? "—"
              : `${props.latest.bodyFatPercent}%`
          }
        />
      </div>
      <section style={{ display: "grid", gap: 8 }}>
        <h3
          style={{
            color: theme.colors.ink3,
            ...TYPE.caption,
            margin: 0,
            paddingLeft: 4,
          }}
        >
          最近记录
        </h3>
        <ListGroup>
          {props.items.slice(0, 8).map((item) => (
            <div
              key={item.id}
              style={{ alignItems: "center", display: "flex", paddingRight: 8 }}
            >
              <button
                aria-label={`编辑${formatMonthDay(item.measuredOn)}的身体数据`}
                onClick={() => props.onEdit(item)}
                style={{
                  background: "transparent",
                  border: "none",
                  color: theme.colors.ink,
                  cursor: "pointer",
                  display: "grid",
                  flex: "1 1 auto",
                  gap: 2,
                  minHeight: 64,
                  minWidth: 0,
                  padding: "8px 16px",
                  textAlign: "left",
                }}
                type="button"
              >
                <span style={{ ...TYPE.row, ...NUMERIC }}>
                  {formatMonthDay(item.measuredOn)}
                </span>
                <span
                  style={{
                    color: theme.colors.ink3,
                    ...TYPE.caption,
                    ...NUMERIC,
                  }}
                >
                  {formatWeight(item.weightKg, props.unit)} ·{" "}
                  {item.bodyFatPercent == null
                    ? "体脂未填"
                    : `体脂 ${item.bodyFatPercent}%`}{" "}
                  · {summarizeCircumferences(item)}
                </span>
              </button>
              <IconButton
                icon="trash"
                label={`删除${formatMonthDay(item.measuredOn)}的身体数据`}
                onClick={() => props.onDelete(item)}
                tone="danger"
              />
            </div>
          ))}
        </ListGroup>
      </section>
    </>
  );
}

function TrendPanel(props: { items: BodyMeasurementDto[]; unit: WeightUnit }) {
  const { theme } = useTheme();
  const points = props.items
    .filter((item) => item.weightKg !== null)
    .slice(0, 10)
    .reverse();
  const weights = points.map((item) => item.weightKg ?? 0);
  const floor = Math.max(0, Math.min(...weights, 0) - 5);
  const max = Math.max(...weights, 1);

  return (
    <Card>
      <div style={{ display: "grid", gap: 12 }}>
        <strong style={{ color: theme.colors.ink, ...TYPE.heading }}>
          体重趋势
        </strong>
        {points.length < 2 ? (
          <InlineStatus>至少记录两次体重后，这里会显示变化趋势。</InlineStatus>
        ) : (
          points.map((point) => {
            const value = point.weightKg ?? 0;
            const share =
              max > floor ? Math.max(0, (value - floor) / (max - floor)) : 0;
            return (
              <div key={point.id} style={{ display: "grid", gap: 4 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    ...TYPE.caption,
                    ...NUMERIC,
                  }}
                >
                  <span style={{ color: theme.colors.ink3 }}>
                    {formatMonthDay(point.measuredOn)}
                  </span>
                  <strong style={{ color: theme.colors.ink }}>
                    {formatWeight(value, props.unit)}
                  </strong>
                </div>
                <div
                  aria-hidden="true"
                  style={{
                    background: theme.colors.sunk,
                    borderRadius: theme.radius.full,
                    height: 6,
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      background: theme.colors.primary,
                      borderRadius: theme.radius.full,
                      height: "100%",
                      width: `${Math.round(share * 100)}%`,
                    }}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </Card>
  );
}

function BodyCalendar(props: {
  items: BodyMeasurementDto[];
  unit: WeightUnit;
}) {
  const { theme } = useTheme();
  const [month, setMonth] = useState(() => new Date());
  const cells = useMemo(() => buildCalendar(month), [month]);
  const byDate = new Map(props.items.map((item) => [item.measuredOn, item]));
  return (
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
            style={{ color: theme.colors.ink, ...TYPE.conclusion, ...NUMERIC }}
          >
            {month.getFullYear()}年{month.getMonth() + 1}月
          </strong>
          <div style={{ display: "flex", gap: 8 }}>
            <IconButton
              icon="chevron-left"
              label="上个月"
              onClick={() =>
                setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))
              }
            />
            <IconButton
              icon="chevron-right"
              label="下个月"
              onClick={() =>
                setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))
              }
            />
          </div>
        </div>
        <div
          style={{
            display: "grid",
            gap: "4px 2px",
            gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
          }}
        >
          {["一", "二", "三", "四", "五", "六", "日"].map((day) => (
            <span
              key={day}
              style={{
                color: theme.colors.ink3,
                textAlign: "center",
                ...TYPE.small,
              }}
            >
              {day}
            </span>
          ))}
          {cells.map((cell) => {
            if (!cell.current) {
              return (
                <span
                  aria-hidden="true"
                  key={cell.key}
                  style={{ height: 48 }}
                />
              );
            }
            const item = byDate.get(cell.key);
            return (
              <div
                key={cell.key}
                style={{
                  alignItems: "center",
                  background: item ? theme.colors.primarySoft : "transparent",
                  borderRadius: theme.radius.control,
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                  height: 48,
                  justifyContent: "center",
                  minWidth: 0,
                }}
              >
                <span
                  style={{
                    color: theme.colors.ink,
                    ...TYPE.body,
                    ...NUMERIC,
                    lineHeight: "20px",
                  }}
                >
                  {cell.day}
                </span>
                {item?.weightKg != null ? (
                  <span
                    style={{
                      color: theme.colors.primary,
                      ...TYPE.small,
                      fontWeight: 600,
                      ...NUMERIC,
                    }}
                  >
                    {convertWeight(item.weightKg, "kg", props.unit).toFixed(1)}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}

function SummaryTile(props: { label: string; value: string }) {
  const { theme } = useTheme();
  return (
    <div
      style={{
        background: theme.colors.card,
        border: `1px solid ${theme.colors.line}`,
        borderRadius: theme.radius.card,
        display: "grid",
        gap: 4,
        minWidth: 0,
        padding: 12,
      }}
    >
      <span style={{ color: theme.colors.ink3, ...TYPE.small }}>
        {props.label}
      </span>
      <strong
        style={{
          color: theme.colors.ink,
          ...TYPE.heading,
          ...NUMERIC,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {props.value}
      </strong>
    </div>
  );
}

function emptyForm(): FormValues {
  return {
    measuredOn: formatLocalDate(new Date()),
    weightKg: "",
    targetWeightKg: "",
    bodyFatPercent: "",
    neckCm: "",
    shoulderCm: "",
    chestCm: "",
    waistCm: "",
    hipCm: "",
    leftUpperArmCm: "",
    rightUpperArmCm: "",
    leftThighCm: "",
    rightThighCm: "",
    leftCalfCm: "",
    rightCalfCm: "",
  };
}

function formFromMeasurement(
  item: BodyMeasurementDto,
  unit: WeightUnit,
): FormValues {
  const form = emptyForm();
  form.measuredOn = item.measuredOn;
  for (const [key, , kind] of MEASUREMENT_FIELDS) {
    const value = item[key];
    form[key] =
      value == null
        ? ""
        : `${kind === "weight" ? convertWeight(value, "kg", unit) : value}`;
  }
  return form;
}

function buildPayload(
  form: FormValues,
  unit: WeightUnit,
): SaveBodyMeasurementRequest {
  const payload: SaveBodyMeasurementRequest = { measuredOn: form.measuredOn };
  for (const [key, , kind] of MEASUREMENT_FIELDS) {
    const raw = form[key].trim();
    const parsed = raw === "" ? null : Number(raw);
    payload[key] =
      parsed == null || !Number.isFinite(parsed)
        ? null
        : kind === "weight"
          ? convertWeight(parsed, unit, "kg")
          : parsed;
  }
  return payload;
}

function formatWeight(
  value: number | null | undefined,
  unit: WeightUnit,
): string {
  if (value == null) return "—";
  const shown = convertWeight(value, "kg", unit);
  return `${shown.toFixed(1)} ${unit === "kg" ? "公斤" : "斤"}`;
}

function convertInputWeight(value: string, from: WeightUnit, to: WeightUnit) {
  const parsed = Number(value);
  return value.trim() === "" || !Number.isFinite(parsed)
    ? value
    : `${convertWeight(parsed, from, to)}`;
}

function summarizeCircumferences(item: BodyMeasurementDto) {
  const values = MEASUREMENT_FIELDS.filter(([, , kind]) => kind === "cm")
    .map(([key, label]) =>
      item[key] == null ? null : `${label} ${item[key]}cm`,
    )
    .filter(Boolean);
  return values.slice(0, 2).join(" · ") || "围度未填";
}

function buildCalendar(month: Date) {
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
