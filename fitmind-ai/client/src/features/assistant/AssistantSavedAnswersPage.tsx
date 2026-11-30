import { useState } from "react";

import { ActionSheet } from "../../components/ActionSheet";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { IconButton } from "../../components/IconButton";
import { ListGroup, ListRow } from "../../components/ListGroup";
import { MOTION } from "../../components/motion";
import { Skeleton } from "../../components/Skeleton";
import { SlideUpPage } from "../../components/SlideUpPage";
import { useToast } from "../../components/ToastProvider";
import { useTheme } from "../../theme/ThemeContext";
import { TYPE } from "../../theme/tokens";
import {
  SKELETON_DELAY_MS,
  useDelayedFlag,
} from "../training/use-delayed-flag";
import { formatMonthDay } from "./assistant-evidence";
import type { AssistantSavedInsight } from "./assistant-saved-insights-api";
import { getSavedAnswerText } from "./assistant-saved-insights";
import type { UseSavedAnswersResult } from "./use-saved-answers";

export interface AssistantSavedAnswersPageProps {
  onClose: () => void;
  open: boolean;
  saved: UseSavedAnswersResult;
}

/**
 * 收藏的回答 (docs/UI_SPEC.md 4.6.7): every saved answer with its title, a
 * two-line summary and the date. Tapping one opens its full text in place;
 * 「⋯」 offers 复制 and 删除这条收藏.
 *
 * @param props - Open state and the saved answers
 * @returns Slide-up page
 */
export function AssistantSavedAnswersPage(
  props: AssistantSavedAnswersPageProps,
) {
  const { theme } = useTheme();
  const { showToast } = useToast();
  const { saved } = props;
  const [openId, setOpenId] = useState<string | null>(null);
  const [menuItem, setMenuItem] = useState<AssistantSavedInsight | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const isFirstLoad = saved.status === "loading" && saved.items.length === 0;
  const showSkeleton = useDelayedFlag(isFirstLoad, SKELETON_DELAY_MS);

  function closeMenu(): void {
    setMenuItem(null);
    setIsConfirmingDelete(false);
  }

  async function copy(item: AssistantSavedInsight): Promise<void> {
    closeMenu();
    try {
      await navigator.clipboard.writeText(getSavedAnswerText(item));
      showToast("已复制");
    } catch {
      showToast("没复制上，稍后再试");
    }
  }

  async function remove(item: AssistantSavedInsight): Promise<void> {
    setIsDeleting(true);
    const removed = await saved.remove(item.id);
    setIsDeleting(false);
    closeMenu();
    showToast(removed ? "已删除这条收藏" : "没删掉，这条收藏还在，稍后再试");
  }

  return (
    <SlideUpPage
      ariaLabel="收藏的回答"
      header={
        <div
          style={{
            alignItems: "center",
            display: "flex",
            justifyContent: "space-between",
            padding: "16px 20px 8px",
          }}
        >
          <h2
            style={{ color: theme.colors.ink, ...TYPE.conclusion, margin: 0 }}
          >
            收藏的回答
          </h2>
          <IconButton icon="x" label="关闭收藏的回答" onClick={props.onClose} />
        </div>
      }
      onClose={props.onClose}
      open={props.open}
    >
      <div style={{ display: "grid", gap: 12, padding: "8px 20px 32px" }}>
        {isFirstLoad ? (
          showSkeleton ? (
            <div aria-hidden="true" style={{ display: "grid", gap: 12 }}>
              <Skeleton height={72} radius={theme.radius.card} />
              <Skeleton height={72} radius={theme.radius.card} />
            </div>
          ) : null
        ) : saved.status === "error" && saved.items.length === 0 ? (
          <ErrorState
            message="收藏没加载出来。你收藏的回答都还在，再试一次就好。"
            onRetry={() => void saved.refresh()}
          />
        ) : saved.items.length === 0 ? (
          <EmptyState
            actionLabel="回去问教练"
            description="觉得有用的回答，点它下面的「收藏」就会放到这里。"
            onAction={props.onClose}
            title="还没有收藏"
          />
        ) : (
          <ListGroup>
            {saved.items.map((item) => {
              const isOpen = openId === item.id;

              return (
                <div
                  key={item.id}
                  style={{ display: "flex", alignItems: "flex-start" }}
                >
                  <button
                    aria-expanded={isOpen}
                    onClick={() => setOpenId(isOpen ? null : item.id)}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: theme.colors.ink,
                      cursor: "pointer",
                      display: "grid",
                      flex: "1 1 auto",
                      gap: 4,
                      minHeight: 64,
                      minWidth: 0,
                      padding: "12px 0 12px 16px",
                      textAlign: "left",
                    }}
                    type="button"
                  >
                    <span style={{ ...TYPE.row, fontWeight: 600 }}>
                      {item.title}
                    </span>
                    {isOpen ? (
                      <span
                        style={{
                          animation: `fmViewIn ${MOTION.quickMs}ms ${MOTION.standard} both`,
                          color: theme.colors.ink,
                          ...TYPE.body,
                          whiteSpace: "pre-wrap",
                        }}
                      >
                        {getSavedAnswerText(item)}
                      </span>
                    ) : (
                      <span
                        style={{
                          color: theme.colors.ink2,
                          ...TYPE.body,
                          display: "-webkit-box",
                          overflow: "hidden",
                          WebkitBoxOrient: "vertical",
                          WebkitLineClamp: 2,
                        }}
                      >
                        {item.summary}
                      </span>
                    )}
                    <span style={{ color: theme.colors.ink3, ...TYPE.caption }}>
                      {formatMonthDay(item.created_at)}
                    </span>
                  </button>
                  <button
                    aria-label={`${item.title} 更多操作`}
                    onClick={() => setMenuItem(item)}
                    style={{
                      alignItems: "center",
                      background: "transparent",
                      border: "none",
                      color: theme.colors.ink3,
                      cursor: "pointer",
                      display: "inline-flex",
                      flex: "0 0 44px",
                      height: 44,
                      justifyContent: "center",
                      margin: "10px 8px 0 0",
                      padding: 0,
                      ...TYPE.heading,
                    }}
                    type="button"
                  >
                    ⋯
                  </button>
                </div>
              );
            })}
          </ListGroup>
        )}
      </div>

      <ActionSheet
        onClose={closeMenu}
        open={menuItem !== null}
        title={isConfirmingDelete ? "删除这条收藏？" : (menuItem?.title ?? "")}
        tone={isConfirmingDelete ? "danger" : "default"}
        description={
          isConfirmingDelete
            ? "删除后不能恢复，原来的对话不受影响。"
            : undefined
        }
      >
        {menuItem && !isConfirmingDelete ? (
          <ListGroup>
            <ListRow onClick={() => void copy(menuItem)} title="复制" />
            <ListRow
              onClick={() => setIsConfirmingDelete(true)}
              title="删除这条收藏"
              tone="danger"
            />
          </ListGroup>
        ) : null}
        {menuItem && isConfirmingDelete ? (
          <div style={{ display: "grid", gap: 8 }}>
            <Button
              disabled={isDeleting}
              onClick={() => void remove(menuItem)}
              size="lg"
              style={{
                backgroundColor: theme.colors.danger,
                color: theme.colors.onPrimary,
              }}
              variant="danger"
            >
              {isDeleting ? "删除中…" : "删除这条收藏"}
            </Button>
            <Button
              disabled={isDeleting}
              onClick={closeMenu}
              variant="secondary"
            >
              取消
            </Button>
          </div>
        ) : null}
      </ActionSheet>
    </SlideUpPage>
  );
}
