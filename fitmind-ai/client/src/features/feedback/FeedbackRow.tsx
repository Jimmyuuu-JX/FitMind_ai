import { useState } from "react";

import { ListRow } from "../../components/ListGroup";
import { useToast } from "../../components/ToastProvider";
import { FeedbackDialog } from "./FeedbackDialog";

export interface FeedbackRowProps {
  /** Route of the page the user came from, attached to the report. */
  sourceRoute: string;
  token: string;
}

/**
 * 意见反馈 row on the 我的 page: opens the feedback sheet and confirms the
 * submission with a toast.
 *
 * @param props - Source route and auth token for the submission
 * @returns List row plus its feedback sheet
 */
export function FeedbackRow(props: FeedbackRowProps) {
  const { showToast } = useToast();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <ListRow onClick={() => setIsOpen(true)} title="意见反馈" />
      <FeedbackDialog
        onClose={() => setIsOpen(false)}
        onSubmitted={(message) => showToast(message)}
        open={isOpen}
        sourceRoute={props.sourceRoute}
        token={props.token}
      />
    </>
  );
}
