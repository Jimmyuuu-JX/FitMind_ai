import { useTheme } from "../theme/ThemeContext";

export interface SkeletonProps {
  height?: number | string | undefined;
  /** Corner radius in px; defaults to the control radius. */
  radius?: number | undefined;
  width?: number | string | undefined;
}

/**
 * Placeholder block drawn to match the real layout (docs/UI_SPEC.md 3.9);
 * opacity breathes, no spinner.
 *
 * @param props - Size of the block
 * @returns Skeleton block
 */
export function Skeleton(props: SkeletonProps) {
  const { theme } = useTheme();

  return (
    <div
      aria-hidden="true"
      style={{
        animation: "fmSkeleton 1.4s ease-in-out infinite",
        backgroundColor: theme.colors.sunk,
        borderRadius: props.radius ?? theme.radius.control,
        height: props.height ?? 16,
        width: props.width ?? "100%",
      }}
    />
  );
}
