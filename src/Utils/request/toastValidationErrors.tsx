import { t } from "i18next";
import { toast } from "sonner";

export interface ValidationMessage {
  message: string;
  description?: string;
}

// Sonner shows three toasts by default but mounts every one. As with action
// outcomes, keep larger groups readable together, scoped to this response.
export function toastValidationErrors(entries: ValidationMessage[]) {
  if (entries.length <= 3) {
    for (const { message, description } of entries) {
      if (description) toast.error(message, { description, duration: 8000 });
      else toast.error(message);
    }
    return;
  }

  const heading = `${t("error")} (${entries.length})`;
  const duration = 15_000;
  // Sonner pauses on hover or its hotkey, but not ordinary Tab focus.
  // Updating a dismissed toast would recreate it when the list loses focus.
  function setDuration(duration: number) {
    if (toast.getToasts().some((item) => item.id === id)) {
      toast.error(heading, { id, duration });
    }
  }
  const id = toast.error(heading, {
    duration,
    classNames: {
      toast: "!items-start",
      content: "min-w-0 flex-1",
    },
    description: (
      <ul
        aria-label={heading}
        tabIndex={0}
        onFocus={() => setDuration(Infinity)}
        onBlur={() => setDuration(duration)}
        className="max-h-[clamp(3rem,33dvh-5rem,16rem)] space-y-2 overflow-y-auto overscroll-contain pr-1 break-words"
        onPointerDown={(event) => event.stopPropagation()}
      >
        {entries.map(({ message, description }, index) => (
          <li key={index} className="whitespace-pre-wrap">
            <p className="font-medium">{message}</p>
            {description && <p>{description}</p>}
          </li>
        ))}
      </ul>
    ),
  });
}
