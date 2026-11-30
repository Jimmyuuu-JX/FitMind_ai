import { useCallback, useEffect, useState } from "react";
import type { TrainingMemoDto } from "../../../../shared/src/personal-tools";

import { ActionSheet } from "../../components/ActionSheet";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { IconButton } from "../../components/IconButton";
import { Input } from "../../components/Input";
import { Pill } from "../../components/Pill";
import { Skeleton } from "../../components/Skeleton";
import { useToast } from "../../components/ToastProvider";
import { useTheme } from "../../theme/ThemeContext";
import { NUMERIC, TYPE } from "../../theme/tokens";
import {
  SKELETON_DELAY_MS,
  useDelayedFlag,
} from "../training/use-delayed-flag";
import {
  createTrainingMemo,
  deleteTrainingMemo,
  getTrainingMemos,
  updateTrainingMemo,
} from "./personal-tools-api";
import { fieldLabelStyle, textAreaStyle } from "./personal-tool-styles";
import { InlineStatus, PersonalToolShell } from "./PersonalToolShell";

type LoadState = "loading" | "ready" | "error";

export function TrainingMemosView(props: {
  onBack: () => void;
  token: string | null;
}) {
  const { theme } = useTheme();
  const { showToast } = useToast();
  const [items, setItems] = useState<TrainingMemoDto[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<TrainingMemoDto | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);
  // Memos whose 置顶 / 取消置顶 is on its way; each button waits for its own.
  const [pinningIds, setPinningIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const showSkeleton = useDelayedFlag(
    loadState === "loading",
    SKELETON_DELAY_MS,
  );

  const load = useCallback(async () => {
    setLoadState("loading");
    try {
      setItems(await getTrainingMemos(props.token));
      setLoadState("ready");
    } catch {
      setLoadState("error");
    }
  }, [props.token]);

  useEffect(() => {
    void load();
  }, [load]);

  function openEditor(item?: TrainingMemoDto) {
    setEditingId(item?.id ?? null);
    setTitle(item?.title ?? "");
    setContent(item?.content ?? "");
    setEditorError(null);
    setEditorOpen(true);
  }

  async function saveMemo() {
    if (title.trim() === "" || content.trim() === "") {
      setEditorError("标题和内容都需要填写。");
      return;
    }
    setSaving(true);
    setEditorError(null);
    try {
      const saved = editingId
        ? await updateTrainingMemo(props.token, editingId, {
            title: title.trim(),
            content: content.trim(),
          })
        : await createTrainingMemo(props.token, {
            title: title.trim(),
            content: content.trim(),
          });
      setItems((current) =>
        sortMemos([saved, ...current.filter((item) => item.id !== saved.id)]),
      );
      setEditorOpen(false);
      showToast("备忘录已保存");
    } catch {
      setEditorError("备忘录没有保存成功，请稍后重试。");
    } finally {
      setSaving(false);
    }
  }

  async function togglePinned(item: TrainingMemoDto) {
    setPinningIds((current) => new Set(current).add(item.id));
    try {
      const updated = await updateTrainingMemo(props.token, item.id, {
        isPinned: !item.isPinned,
      });
      setItems((current) =>
        sortMemos(
          current.map((entry) => (entry.id === updated.id ? updated : entry)),
        ),
      );
    } catch {
      showToast("置顶状态没有保存成功");
    } finally {
      setPinningIds((current) => {
        const next = new Set(current);
        next.delete(item.id);
        return next;
      });
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteTrainingMemo(props.token, deleteTarget.id);
      setItems((current) =>
        current.filter((item) => item.id !== deleteTarget.id),
      );
      showToast("已删除这条备忘录");
    } catch {
      showToast("没删掉，这条备忘录还在，稍后再试");
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  }

  const isEmpty = loadState === "ready" && items.length === 0;

  return (
    <PersonalToolShell
      description="记录动作提示、下次训练安排与临时想法"
      onBack={props.onBack}
      title="训练备忘录"
    >
      {loadState === "ready" && !isEmpty ? (
        <Button onClick={() => openEditor()} size="lg">
          新增备忘录
        </Button>
      ) : null}

      {loadState === "loading" ? (
        showSkeleton ? (
          <div
            aria-label="正在加载训练备忘录"
            role="status"
            style={{ display: "grid", gap: 12 }}
          >
            <Skeleton height={112} radius={theme.radius.card} />
            <Skeleton height={112} radius={theme.radius.card} />
          </div>
        ) : null
      ) : loadState === "error" ? (
        <ErrorState
          message="训练备忘录没加载出来。你记下的内容都还在，再试一次就好。"
          onRetry={() => void load()}
        />
      ) : isEmpty ? (
        <EmptyState
          actionLabel="新增备忘录"
          description="记下训练前后容易忘的细节，下次打开就能接着看。"
          onAction={() => openEditor()}
          title="还没有备忘录"
        />
      ) : (
        items.map((item) => (
          <Card key={item.id}>
            <div style={{ display: "grid", gap: 8 }}>
              <button
                aria-label={`编辑备忘录：${item.title}`}
                onClick={() => openEditor(item)}
                style={memoBodyStyle(theme)}
                type="button"
              >
                <span style={{ alignItems: "center", display: "flex", gap: 8 }}>
                  <strong
                    style={{ ...TYPE.heading, flex: "1 1 auto", minWidth: 0 }}
                  >
                    {item.title}
                  </strong>
                  {item.isPinned ? <Pill tone="accent">置顶</Pill> : null}
                </span>
                <span
                  style={{
                    color: theme.colors.ink2,
                    display: "-webkit-box",
                    ...TYPE.body,
                    overflow: "hidden",
                    WebkitBoxOrient: "vertical",
                    WebkitLineClamp: 3,
                    whiteSpace: "pre-line",
                  }}
                >
                  {item.content}
                </span>
              </button>
              <div
                style={{
                  alignItems: "center",
                  display: "flex",
                  gap: 4,
                  justifyContent: "space-between",
                }}
              >
                <span
                  style={{
                    color: theme.colors.ink3,
                    ...TYPE.caption,
                    ...NUMERIC,
                  }}
                >
                  更新于 {formatTimestamp(item.updatedAt)}
                </span>
                <span style={{ alignItems: "center", display: "flex" }}>
                  <Button
                    disabled={pinningIds.has(item.id)}
                    onClick={() => void togglePinned(item)}
                    variant="text"
                  >
                    {pinningIds.has(item.id)
                      ? item.isPinned
                        ? "取消中…"
                        : "置顶中…"
                      : item.isPinned
                        ? "取消置顶"
                        : "置顶"}
                  </Button>
                  <IconButton
                    icon="trash"
                    label={`删除备忘录：${item.title}`}
                    onClick={() => setDeleteTarget(item)}
                    tone="danger"
                  />
                </span>
              </div>
            </div>
          </Card>
        ))
      )}

      <ActionSheet
        footer={
          <div style={{ display: "flex", gap: 8 }}>
            <Button
              onClick={() => setEditorOpen(false)}
              type="button"
              variant="secondary"
            >
              取消
            </Button>
            <Button
              disabled={saving}
              onClick={() => void saveMemo()}
              style={{ flex: 2 }}
              type="button"
            >
              {saving ? "保存中…" : "保存"}
            </Button>
          </div>
        }
        onClose={() => {
          if (!saving) setEditorOpen(false);
        }}
        open={editorOpen}
        title={editingId ? "编辑备忘录" : "新建备忘录"}
      >
        <div style={{ display: "grid", gap: 16 }}>
          <label style={fieldLabelStyle(theme)}>
            标题
            <Input
              maxLength={80}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="例如：下次练胸"
              value={title}
            />
          </label>
          <label style={fieldLabelStyle(theme)}>
            内容
            <textarea
              maxLength={4000}
              onChange={(event) => setContent(event.target.value)}
              placeholder="记录要调整的重量、动作顺序或技术提示…"
              rows={7}
              style={textAreaStyle(theme)}
              value={content}
            />
          </label>
          {editorError ? (
            <InlineStatus tone="error">{editorError}</InlineStatus>
          ) : null}
        </div>
      </ActionSheet>

      <ActionSheet
        description="删除后找不回来，其他备忘录不受影响。"
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        open={deleteTarget !== null}
        title="删除这条备忘录？"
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
            {deleting ? "删除中…" : "删除这条备忘录"}
          </Button>
          <Button
            disabled={deleting}
            onClick={() => setDeleteTarget(null)}
            variant="secondary"
          >
            取消
          </Button>
        </div>
      </ActionSheet>
    </PersonalToolShell>
  );
}

function sortMemos(items: TrainingMemoDto[]) {
  return [...items].sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

function formatTimestamp(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("zh-CN", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(date);
}

function memoBodyStyle(
  theme: ReturnType<typeof useTheme>["theme"],
): React.CSSProperties {
  return {
    background: "transparent",
    border: "none",
    color: theme.colors.ink,
    cursor: "pointer",
    display: "grid",
    gap: 4,
    padding: 0,
    textAlign: "left",
    width: "100%",
  };
}
