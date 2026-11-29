import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE } from "../../theme/tokens";
import {
  formatAxisDate,
  formatChineseDate,
  formatProgressValue,
  type ProgressModel,
} from "./exercise-progress-model";

export interface ExerciseTrendChartProps {
  exerciseName: string;
  model: ProgressModel;
  todayKey: string;
}

/** Plot height in px; the axes sit outside it. */
const PLOT_HEIGHT = 132;
/** Horizontal inset in % so the first and last dots are not clipped. */
const X_INSET = 6;
/** Vertical inset in % above the top value and below the bottom one. */
const Y_INSET = 14;
const DOT_SIZE = 10;

/**
 * 动作进展 chart: one dot per session on a date axis, joined by a line, with
 * the value axis on the left. A plateau is drawn as a `sunSoft` band; a lapse
 * extends the axis to today with a dashed tail and notes the last date.
 *
 * @param props - The card model, the exercise name and today
 * @returns Chart element
 */
export function ExerciseTrendChart(props: ExerciseTrendChartProps) {
  const { theme } = useTheme();
  const { model } = props;
  const { points } = model;
  const first = points[0];
  const last = points.at(-1);

  if (!first || !last) {
    return null;
  }

  const startTime = first.time;
  const endTime = model.gapNote
    ? Math.max(last.time, endOfDay(props.todayKey))
    : last.time;
  const values = points.map((point) => point.value);
  const top = Math.max(...values);
  const bottom = Math.min(...values);
  const span = top - bottom;
  const x = (time: number) =>
    endTime === startTime
      ? 50
      : X_INSET +
        ((time - startTime) / (endTime - startTime)) * (100 - 2 * X_INSET);
  const y = (value: number) =>
    span === 0 ? 50 : Y_INSET + ((top - value) / span) * (100 - 2 * Y_INSET);
  const line = points
    .map((point) => `${x(point.time)},${y(point.value)}`)
    .join(" ");
  const plateauFrom = model.plateau ? points[model.plateau.from] : undefined;
  const plateauTo = model.plateau ? points[model.plateau.to] : undefined;
  const unit = model.unit;
  const label = (value: number) => `${formatProgressValue(value)} ${unit}`;
  const metricName = model.metric === "weight" ? "最重一组" : "最多次数";

  return (
    <figure
      aria-label={`${props.exerciseName}每次训练的${metricName}：${points
        .map(
          (point) =>
            `${formatChineseDate(point.dateKey, props.todayKey)} ${label(point.value)}`,
        )
        .join("，")}`}
      role="img"
      style={{ display: "grid", gap: 6, margin: 0 }}
    >
      <div style={{ display: "grid", gap: 8, gridTemplateColumns: "auto 1fr" }}>
        <div
          aria-hidden="true"
          style={{ height: PLOT_HEIGHT, position: "relative", minWidth: 44 }}
        >
          {(span === 0 ? [top] : [top, bottom]).map((value) => (
            <span
              key={value}
              style={{
                ...TYPE.small,
                ...NUMERIC,
                color: theme.colors.ink3,
                position: "absolute",
                right: 0,
                top: `${y(value)}%`,
                transform: "translateY(-50%)",
                whiteSpace: "nowrap",
              }}
            >
              {label(value)}
            </span>
          ))}
        </div>

        <div
          aria-hidden="true"
          style={{
            borderBottom: `1px solid ${theme.colors.line}`,
            height: PLOT_HEIGHT,
            position: "relative",
          }}
        >
          <svg
            height="100%"
            preserveAspectRatio="none"
            style={{ inset: 0, overflow: "visible", position: "absolute" }}
            viewBox="0 0 100 100"
            width="100%"
          >
            {plateauFrom && plateauTo ? (
              <rect
                data-testid="plateau-band"
                fill={theme.colors.sunSoft}
                height="100"
                rx="2"
                width={Math.max(2, x(plateauTo.time) - x(plateauFrom.time) + 6)}
                x={x(plateauFrom.time) - 3}
                y="0"
              />
            ) : null}
            <polyline
              fill="none"
              points={line}
              stroke={theme.colors.primary}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
            {model.gapNote ? (
              <line
                stroke={theme.colors.lineStrong}
                strokeDasharray="4 4"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
                x1={x(last.time)}
                x2={100 - X_INSET}
                y1={y(last.value)}
                y2={y(last.value)}
              />
            ) : null}
          </svg>

          {points.map((point, index) => (
            <span
              data-workout-id={point.workoutId}
              key={point.workoutId}
              style={{
                backgroundColor:
                  index === points.length - 1
                    ? theme.colors.primary
                    : theme.colors.card,
                border: `2px solid ${theme.colors.primary}`,
                borderRadius: theme.radius.full,
                boxSizing: "border-box",
                height: DOT_SIZE,
                left: `${x(point.time)}%`,
                position: "absolute",
                top: `${y(point.value)}%`,
                transform: "translate(-50%, -50%)",
                width: DOT_SIZE,
              }}
            />
          ))}

          {model.gapNote ? (
            <span
              style={{
                ...TYPE.small,
                color: theme.colors.ink3,
                position: "absolute",
                right: 0,
                top: 0,
                whiteSpace: "nowrap",
              }}
            >
              {model.gapNote}
            </span>
          ) : null}
        </div>
      </div>

      <div
        aria-hidden="true"
        style={{
          ...TYPE.small,
          ...NUMERIC,
          color: theme.colors.ink3,
          display: "flex",
          justifyContent: "space-between",
          marginLeft: 52,
        }}
      >
        <span>{formatAxisDate(first.dateKey)}</span>
        <span>{model.gapNote ? "今天" : formatAxisDate(last.dateKey)}</span>
      </div>
    </figure>
  );
}

function endOfDay(dateKey: string): number {
  const [year = 0, month = 1, day = 1] = dateKey.split("-").map(Number);

  return new Date(year, month - 1, day, 23, 59).getTime();
}
