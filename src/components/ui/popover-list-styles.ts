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
 * In a drawer (a picker on a phone), the same list has room for a thumb:
 *
 * - Header (`drawerListHeader`): the title starts 16px in; the close button
 *   sits 8px from the end, centred on the title (and the line under it).
 * - List (`drawerList`, with `popoverList` on a command list): rows sit 8px
 *   from both edges of the drawer.
 * - Group (`drawerListGroup`, in place of `popoverListGroup`): each group
 *   after the first starts with a border across the whole drawer.
 * - Group labels and row text start 16px in, in line with the title: rows
 *   and labels keep 8px of their own padding (`drawerListRow` on an
 *   `Item`; `popoverListItem` and `popoverListLabel` already have it).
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
  "flex min-h-8 items-center px-2 py-1.5 text-xs font-medium text-soft-foreground";

/** A row's least height: a default Button's (48px, 40px from `md`). */
export const popoverListRowHeight = "min-h-12 md:min-h-10";

/** A row. */
export const popoverListItem = `${popoverListRowHeight} gap-2 rounded-sm py-1.5 ps-2`;

/** A row with a button at its end: room for the button. */
export const popoverListItemWithAction = "pe-12";

/** The button at the end of a row (in a `relative` wrapper). */
export const popoverListAction = "absolute end-1";

/** A drawer's title row: the title 16px in, the close button 8px from the end. */
export const drawerListHeader =
  "items-center gap-2 py-2 ps-4 pe-2 md:py-2 md:ps-4 md:pe-2";

/** A drawer's list: rows 8px from both edges. */
export const drawerList = "px-2";

/** A group of a drawer's list; every group after the first starts with a
 * border across the drawer. */
export const drawerListGroup =
  "-mx-2 border-t border-border px-2 py-1 first:border-t-0";

/** A row built from `Item` in a drawer's list: a mobile Button's height,
 * its text 8px into the row. */
export const drawerListRow = "min-h-12 px-2";
