/**
 * The standard spacing of a popover list: the options of a picker that opens
 * from a field (a combobox, a search popover, its mobile drawer). The
 * medicine's Instructions list and the diagnosis Body Site list follow it.
 *
 * The classes fit both list primitives, Base UI Combobox
 * (`ComboboxList`, `ComboboxGroup`, `ComboboxLabel`, `ComboboxItem`) and cmdk
 * (`CommandList`, `CommandGroup`, `CommandItem`):
 *
 * - Header (`popoverListHeader`): the search field, 8px from every edge, over
 *   a full-width border.
 * - List (`popoverList`): 4px around the rows, so a row's highlight sits 4px
 *   from both edges of the popup. It keeps the platform's scrollbar (an
 *   overlay on macOS), which takes no room; the thin scrollbar of other
 *   command lists would leave a wider gap on the right than on the left.
 * - Group (`popoverListGroup`): each group after the first starts with a
 *   full-width border. Do not add a separator between groups as well.
 * - Group label (`popoverListLabel`): 32px tall, its text in line with the
 *   rows' text.
 * - Row (`popoverListItem`): at least as tall as a default Button, 48px on
 *   touch screens and 40px from `md` (`popoverListRowHeight`; a Select's
 *   rows take it too). Give rows and their wrappers no other horizontal
 *   padding or margin.
 * - A button at the end of a row, such as a star
 *   (`popoverListItemWithAction` on the row, `popoverListAction` on a
 *   `size="icon-sm"` button, both in a `relative flex items-center`
 *   wrapper): the button sits inside the row's highlight, 4px from its end.
 *
 * The rules are also in `.github/instructions/react-components.instructions.md`.
 */

/** The search field's area above the list. */
export const popoverListHeader =
  "shrink-0 border-b border-border p-2 shadow-2xs";

/**
 * The scrolling list. `popover-list` opts a command list out of the thin
 * command-list scrollbar (`src/style/careui.css`).
 */
export const popoverList =
  "popover-list scroll-py-1 overflow-y-auto overscroll-contain p-1";

/** A group of rows; every group after the first starts with a border. */
export const popoverListGroup =
  "-mx-1 border-t border-border p-1 first:border-t-0";

/** A group's name, in line with the rows' text. */
export const popoverListLabel =
  "flex min-h-8 items-center py-1.5 ps-2.5 pe-2 text-xs font-medium text-soft-foreground md:ps-2";

/** A row's least height: a default Button's (48px, 40px from `md`). */
export const popoverListRowHeight = "min-h-12 md:min-h-10";

/** A row. */
export const popoverListItem = `${popoverListRowHeight} gap-2 rounded-sm py-1.5 ps-2.5 md:ps-2`;

/** A row with a button at its end: room for the button. */
export const popoverListItemWithAction = "pe-12";

/** The button at the end of a row (in a `relative` wrapper). */
export const popoverListAction = "absolute end-1";
