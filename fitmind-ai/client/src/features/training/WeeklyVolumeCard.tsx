import { Card } from "../../components/Card";
import { MiniBarChart } from "../../components/MiniBarChart";
import { Skeleton } from "../../components/Skeleton";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import {
  CardConclusion,
  CardEyebrow,
  CardFailure,
  FadeIn,
} from "./progress-card-parts";
import { SKELETON_DELAY_MS, useDelayedFlag } from "./use-delayed-flag";
import type { ProgressResource } from "./use-progress-resource";
import type { WeeklyVolumeResponse } from "./weekly-volume-api";
import {
  averageCountedWeeks,
  buildWeeklyConclusion,
  formatTonnage,
  toWeeklyPoints,
  weeklyAxisLabel,
  weeklyMeanCaption,
} from "./weekly-trend-model";
import { formatAxisDate } from "./exercise-progress-model";

export interface WeeklyVolumeCardProps {
  resource: ProgressResource<WeeklyVolumeResponse>;
  todayKey: string;
}

const CHART_HEIGHT = 120;

/**
 * 进展 → 每周训练 (docs/UI_SPEC.md 4.5.3): twelve weekly bars from one
 * weekly-volume request, this week in `primary`, the mean of the counted
 * weeks (ended, from the first workout on) as a dashed line, and the
 * conclusion as the title.
 *
 * @param props - The card's weekly-volume resource and today
 * @returns Card element
 */
export function WeeklyVolumeCard(props: WeeklyVolumeCardProps) {
  const { theme } = useTheme();
  const { resource } = props;
  const showSkeleton = useDelayedFlag(
    resource.isLoading && resource.data === null,
    SKELETON_DELAY_MS,
  );
  const points = resource.data
    ? toWeeklyPoints(
        resource.data.weeks,
        props.todayKey,
        resource.data.first_workout_date,
      )
    : [];
  const hasTraining = points.some((point) => point.workoutCount > 0);
  const mean = averageCountedWeeks(points, (point) => point.totalVolume);
  const caption = weeklyMeanCaption(points);

  return (
    <Card>
      <div
        aria-label="每周训练"
        role="region"
        style={{ display: "grid", gap: 16 }}
      >
        <CardEyebrow>每周训练</CardEyebrow>
        {resource.hasError ? (
          <CardFailure onRetry={resource.retry} />
        ) : resource.data ? (
          <FadeIn key={resource.dataKey}>
            <CardConclusion>{buildWeeklyConclusion(points)}</CardConclusion>
            {hasTraining ? (
              <>
                <MiniBarChart
                  ariaLabel={`每周训练总重量：${points
                    .map(
                      (point) =>
                        `${point.isCurrentWeek ? "本周" : `${formatAxisDate(point.startDate)} 那周`} ${formatTonnage(point.totalVolume)}`,
                    )
                    .join("，")}`}
                  averageValue={mean !== null && mean > 0 ? mean : null}
                  bars={points.map((point, index) => ({
                    highlight: point.isCurrentWeek,
                    key: point.startDate,
                    label: weeklyAxisLabel(points, index),
                    value: point.totalVolume,
                  }))}
                  height={CHART_HEIGHT}
                />
                {caption !== null ? (
                  <p
                    style={{
                      ...TYPE.caption,
                      color: theme.colors.ink3,
                      margin: 0,
                    }}
                  >
                    {caption}
                  </p>
                ) : null}
              </>
            ) : null}
          </FadeIn>
        ) : showSkeleton ? (
          <div
            aria-label="正在加载每周训练"
            style={{ display: "grid", gap: 16 }}
          >
            <Skeleton height={26} width="72%" />
            <Skeleton height={CHART_HEIGHT} />
          </div>
        ) : null}
      </div>
    </Card>
  );
}
