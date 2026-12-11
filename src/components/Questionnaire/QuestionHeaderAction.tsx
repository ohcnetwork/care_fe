import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";

/**
 * The element at the end of a question card's title row, where a question
 * can put an action such as its history button. Null outside such a card.
 */
export const QuestionHeaderSlotContext = createContext<HTMLElement | null>(
  null,
);

/**
 * Shows `children` at the end of the question's title row, or, where the
 * question has no title row, in a row of their own at the end.
 */
export function QuestionHeaderAction({ children }: { children: ReactNode }) {
  const slot = useContext(QuestionHeaderSlotContext);
  if (slot) return createPortal(children, slot);
  return (
    <div className="flex flex-wrap items-center justify-end">{children}</div>
  );
}
