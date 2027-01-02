import { useTranslation } from "react-i18next";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd, KbdGroup } from "@/components/ui/kbd";

const GROUPS: { title: string; rows: [string, string[]][] }[] = [
  {
    title: "browse",
    rows: [
      ["previous_or_next_file", ["←", "→"]],
      ["previous_or_next_page", ["PgUp", "PgDn"]],
      ["show_or_hide_details", ["I"]],
      ["close_viewer", ["Esc"]],
    ],
  },
  {
    title: "view",
    rows: [
      ["zoom_in_or_out", ["+", "−"]],
      ["fit_to_screen", ["0"]],
      ["rotate_right_or_left", ["R", "⇧R"]],
      ["adjust_view", ["A"]],
    ],
  },
  {
    title: "file",
    rows: [
      ["download", ["D"]],
      ["print", ["P"]],
    ],
  },
];

/** Lists the file viewer's keyboard shortcuts. */
export function ViewerShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("keyboard_shortcuts")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
          {GROUPS.map((group) => (
            <section key={group.title} className="flex flex-col gap-2.5">
              <h3 className="text-xs font-semibold text-soft-foreground">
                {t(group.title)}
              </h3>
              <dl className="flex flex-col gap-2.5">
                {group.rows.map(([label, keys]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-4"
                  >
                    <dt>{t(label)}</dt>
                    <dd>
                      <KbdGroup>
                        {keys.map((key) => (
                          <Kbd key={key}>{key}</Kbd>
                        ))}
                      </KbdGroup>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
