# Architecture

Frontend architecture reference for the CARE frontend (React 19 + TypeScript + Vite). See [`AGENTS.md`](../AGENTS.md) for the top-level agent guidance that links here.

## Routing (TanStack Router)

- **TanStack Router** owns the history. The route tree is file-based under `src/routes/` (`@tanstack/router-plugin`). `autoCodeSplitting` is off: each route file imports its page component directly. The plugin generates `src/routeTree.gen.ts`; the file is committed and is regenerated on every dev/build run. `src/router.tsx` creates the router with a string-preserving search serializer (`src/lib/router/searchParams.ts`), `queryClient` in context, intent preloading and scroll restoration.
- **Scroll.** Staff pages scroll in the persistent app shell's `app-content` restoration target. New page navigation starts that container at the top; Back and Forward restore the visited entry's position, and hash links scroll to their target. Query-only updates through `useQueryParams` preserve the current position of the page that is on screen, so filters, pagination and selection do not jump to the top. A write from a page that is still mounting (default filters) keeps that page's reset to the top. The patient portal scrolls the window, and `ScrollToTop` in `src/App.tsx` resets it on every history change. Keep the shell's restoration ID stable across layouts.
- **Areas.** The router context holds `{ queryClient, auth }` (`src/lib/router/auth.ts`). `auth.status` is `loading`, `user` (staff), `patient` (OTP) or `anonymous`. Pathless layouts guard each area in `beforeLoad`:
  - `_public` (sign-in, password reset, public facility pages): staff users go to `/`.
  - `_patient` (patient portal): signed-out users go to `/login?redirect=<url>`; staff users get a not-found.
  - `_app` (staff pages): signed-out users and patients go to `/login?redirect=<url>`.
  - `/admin` (`src/routes/_app/admin.tsx`): staff users who are not superusers (`auth.isSuperuser`) get a not-found (`requireSuperuser`).
- **Pages.** Every core page is a file route under `src/routes/_app/` (staff) or an area directory. Use flat file names that keep the param names of the URL (`facility.$facilityId.locations.$locationId.beds.tsx`). A file whose name is a prefix of other files becomes their layout; give it an `.index.tsx` child when its exact path is a page, or it renders an empty `<Outlet />` there. Create a layout only for a prefix whose pages share it. Pages that render the same component for several URLs (patient tabs, the encounters overview) use one route with an optional param (`{-$tab}`) or a layout whose children have no component, so the page does not remount when the user changes the tab. In a route component, read params with `useParams({ from: "<route id>" })`, not `Route.useParams()` (lint rule). This keeps the component independent of its route module: with `autoCodeSplitting` on, a component chunk that imports its route file makes every route definition load as a separate chunk at startup. Path params keep commas as is (`pathParamsAllowedCharacters`), because some params hold comma-separated ids.
- **Shared URLs.** Some URLs belong to more than one area: `/`, `/session-expired` and `/licenses` (staff and public), and `/patient/home`, `/patient/$id/{-$tab}`, `/referrals/$referralId` and `/referrals/$referralId/respond` (staff and patient). The router matches by path only, so each of these is one route at the root. Its `beforeLoad` resolves the area from `context.auth`, and its component uses `useArea()` to pick the page. Keep new URLs area-specific where possible.
- **Chrome.** `src/routes/__root.tsx` renders the chrome of the resolved area (`AreaChrome` in `src/Routers/AreaChrome.tsx`): the staff shell (`AppShell`), the patient shell (`PatientShell`) or the public chrome. The chrome stays mounted while the area is the same. The root shows the loading screen until the session is known.
- **Side effects during render.** The router renders a route change inside a React transition. A page that calls `toast` (or another update of a different component) during render interrupts that transition, and the render restarts without end. Call `toast` and `navigate` in effects or event handlers.
- **Layout flags.** Routes set `staticData` (`src/lib/router/staticData.ts`): `sidebar`, `workspace` and `navigation` for the staff shell, `patientChrome` for the patient shell, and `crumb` for breadcrumbs (`src/components/Common/Breadcrumbs.tsx`). The deepest matched route that sets a flag wins, and a flag on a layout covers its children. Read them with `useLayoutFlags()` (`src/lib/router/layoutFlags.ts`). Do not test the URL to choose a layout. Use `fullScreenPage` or `questionnaireFillPage` for pages without the sidebar.
- **Plugin routes.** Manifest `routes` and `organizationTabs` pages are attached to the live tree at runtime (`src/lib/router/pluginRoutes.tsx`). Until the manifests load, the `_app/$` splat shows a spinner for an unknown staff path; after that, not-found. A core route always wins over a plugin route with the same path. A plugin route takes its layout flags from the deepest core layout route above its path (for example, `/facility/$facilityId/settings/<page>` gets the settings workspace), and runs the `beforeLoad` guards of that layout and its parents below `_app` (so `/admin/<page>` is for superusers only).
- **Back.** `goBack(fallback?)` (`src/Utils/utils.ts`) and `<BackButton>` go back when the previous history entry belongs to the app (`router.history.canGoBack()`). Otherwise they replace the URL with the fallback or the nearest parent route, so the user does not leave the app. `navigateBackFrom()` (`src/Utils/navigationTrail.ts`) goes back past a group of pages (for example, all of an encounter's tabs) with `history.go(-n)`. It keys the trail by the router's history index.
- **Unsaved changes.** Use `useNavigationBlocker(when, message)` (`src/hooks/useNavigationBlocker.ts`), a `useBlocker` wrapper. It also covers reload and closing the tab.
- Federation shares `@tanstack/react-router`, so a plugin uses the host router for navigation (`Link`, `useNavigate`, `useLocation`, `useBlocker`, `useCanGoBack`). The host no longer installs or shares raviger: a plugin that imports raviger uses its own bundled copy, which does not see the host's navigations and breaks back tracking, so migrate it to `@tanstack/react-router`. Plugin code does not know the core route tree. Use an absolute `to`, or add `unsafeRelative: "path"` to resolve a relative `to` from the URL path. Without it, a relative `to` resolves from the nearest route match, not from the URL.

**Links and navigation.**

- Target route known: `<Link to params search>` from `@tanstack/react-router`, and `navigate({ to, params, search, replace })` from `src/lib/router/navigate.ts`. Both are type-checked against the route tree. `navigate` works outside components, `window.location` is current when it returns, and it skips a second navigation to the URL that is already in flight (a page that navigates during render does not restart the load).
- URL built at runtime (from the API, a `redirect` query param, a nav config): `<HrefLink href>` (`src/lib/router/HrefLink.tsx`) and `navigate({ href })`. A relative `href` resolves against the current URL; a URL on another origin loads that page. `HrefLink` renders a plain anchor: no preload and no active state.
- A link that looks like a button: `<ButtonLink variant to params>` (`src/components/Common/ButtonLink.tsx`, built with `createLink`, so it is typed like `Link`), and `<ButtonHrefLink variant href>` (`src/components/Common/ButtonHrefLink.tsx`) for a URL built at runtime. Do not wrap a `Link` in `<Button asChild>`. While `disabled`, both render a disabled `<button>`, since an anchor cannot be disabled.
- A typed `Link` that is active (prefix match by default) sets `aria-current="page"`, `data-status="active"` and the class `active`. Where a component owns its active state (nav items, tabs), use `HrefLink` or set `activeOptions`.
- Query string: `useQueryParams(schema)` (`src/lib/router/queryParams.ts`) returns typed values and a setter `(query, { overwrite, replace })`; a `null` or `undefined` value removes a key. Without a schema it returns the raw strings: use that only to copy the whole query string. `useFilters({ schema })` and `useScopedQueryParams(schema)` build on it and need a schema. Prefer `useSearch` where the route is known. `useFilters({ cache: true })` saves the filters of a page per path and restores them when the page opens without a query string. The cache is off by default.
- Search params: a route that reads query values sets `validateSearch` to a zod schema from `src/lib/router/search/` (one file per area, such as `billing.ts`). Pages import the same schema, so do not define one in a route file; the lint rule keeps pages and components out of these files, because they load at startup. The serializer reads every value as a string, and when the page loads and on each navigation the router writes the parsed values back into the URL with `String()`. Build schemas from the helpers in `fields.ts`: each field is optional, has no default, and reads an invalid value as `undefined` (the router drops it from the URL when the page loads). A page that renders under several routes gets the same schema on each of them. When the tabs of one route use the same key with different values (`status` on the account page), the route schema lists the key with `searchString()` and each tab parses its own schema. Read typed values with `useSearch({ from })` in a route component, and with `useFilters({ schema })` or `useQueryParams(schema)` in a page. `Link` and `navigate` type `search` from the schema.
- Current URL for code outside a route (sidebar, providers): `usePathname()` and `useCurrentLocation()` (`src/lib/router/location.ts`), `useRouteParams(pattern)` (`src/hooks/useRouteParams.ts`), and `useLocationChange(fn)` for each history change. While the router loads a page for a different route, the previous page stays on screen (the root route makes it `inert`, so a click cannot land on it), and these hooks return its location. `isShowingPreviousPage` in `src/lib/router/previousPage.ts` holds the rule.
- Do not call `window.history.pushState` directly: it breaks the router's back-stack index.

## API Layer (TanStack Query + custom wrappers)

API routes defined in `src/types/{domain}/{domain}Api.ts` using typed route objects:

```typescript
export default {
  list: {
    path: "/api/v1/users/",
    method: HttpMethod.GET,
    TRes: Type<PaginatedResponse<UserReadMinimal>>(),
  },
} as const;
```

Queries use `query()` wrapper from `src/Utils/request/query.ts`:

```typescript
const { data } = useQuery({
  queryKey: ["users"],
  queryFn: query(userApi.list),
});
// With path/query params:
queryFn: query(userApi.get, {
  pathParams: { username },
  queryParams: { search },
});
```

Mutations use `mutate()` wrapper from `src/Utils/request/mutate.ts`:

```typescript
const { mutate } = useMutation({
  mutationFn: mutate(userApi.create),
});
```

Also available: `query.debounced()` and `query.paginated()` for specialized use cases.

Errors handled globally — session expiry redirects to `/session-expired`, 400/406 show toast notifications. Use `silent: true` to suppress.

## State Management

- **TanStack Query** — Server state (API data caching, refetching)
- **Jotai atoms** (`src/atoms/`) — Lightweight client state (user, nav, filters)
- **React Context** (`src/context/`) — Permissions (`PermissionContext`), keyboard shortcuts

## UI Components

Built on **CareUI** + **Base UI primitives** + **Tailwind CSS v4**, distributed as shadcn registry source:

- `src/components/ui/` — The shared CareUI implementation (Button, Dialog, Form, Select, etc.) and CARE-specific compositions. All features, including referrals, import from this directory.
- `src/style/careui.css` — Global CareUI semantic tokens, light/dark themes, accessibility themes, and utilities. Use semantic colors such as `bg-background`, `text-foreground`, and `border-border`; no scoped `.careui` theme or `cui-*` aliases are needed.
- `components.json` — The `@careui` registry points to `https://careui.ohc.network/registry/care-ui/{name}/{name}.json`. Use the locally pinned shadcn CLI when importing registry source.

Use the shared `FilterSelect` for single-value toolbar filters. It composes CareUI's radio dropdown, displays the selected value beside the label, and clears through `onClear` when "All" is selected. Browser tests should target its button and `menuitemradio` options rather than a combobox or a separate clear button.

Use `DropdownMenuTrigger` directly for a native Base UI trigger with its own styling. Plain triggers are unstyled by default; opt into `appearance="field"` for field-like controls or `appearance="icon"` for flat overflow menus. Give icon-only triggers an accessible name. Use `render` or `asChild` only when supplying a custom trigger that owns its styling, such as a CareUI Button. The menu popup styles are independent of the trigger.

Select, standalone Combobox, and DropdownMenu field triggers share the same field surface without sharing behavior. Autocomplete and MultiSelect use that surface on both their desktop and mobile triggers. Inside a Combobox input, the input group owns the shadow and the chevron uses the flat `addon` appearance.

`SelectGroup` owns its top divider, using the shared border token. The first group omits the divider when it is the list's first child, so the popup's top edge is not doubled. Callers do not need separators between groups.

`ComboboxGroup` follows the same divider pattern, including patient-search action groups. Patient-search rows compose the default ghost Button size, growing for multiline content; search addons use the standard input-group button size rather than custom heights.

Standalone text inputs and textareas default to `bg-background`. For composite inputs such as password and phone fields, the input group owns the background; keep the inner control transparent. Explicit field colors and CareUI's dark-mode tint take precedence.

Use `PopoverTrigger appearance="field"` for field-like controls such as DatePicker. Plain Popover triggers remain unstyled, and custom `render` or `asChild` triggers keep their own styling.

`TabsList variant="line"` owns its divider: a bottom border for horizontal tabs and a right border for vertical tabs. Horizontal line lists are 1px taller than the shared tab height so each trigger keeps the default button height above the divider. The list fills the available width and grows with non-wrapping tabs inside horizontal scroll containers. Its active indicator stays within the list, so callers should not add divider borders or extra bottom padding to either the list or its wrapper. Keep wrappers for layout and scrolling only; put horizontal inset padding on the list so the divider still reaches both edges, and set `w-full` explicitly for wrapping or grid layouts. `FilterTabs variant="underline"` fills the remaining width of its row. The `default` and `browser` variants retain their own styling. Tab focus rings draw inside each trigger, so scroll containers do not clip them. Default tabs stay on one line; when translated labels do not fit on narrow screens, switch the page to a `Select` below a breakpoint or let its triggers wrap (`h-auto whitespace-normal`).

The shared components and theme are based on [CareUI commit 5e624f56](https://github.com/ohcnetwork/careui/tree/5e624f56b633758fbdc1cee78c4ddd93282e7a3a). CareUI is consumed as registry source. `@base-ui/react` is its required primitive dependency. Keep the `shadcn/tailwind.css` import: it provides CareUI's state and orientation variants, including `data-horizontal` and `data-vertical`.

The setup also imports CareUI's variable Figtree and Geist Mono fonts and typeset styles. Semantic colors and the primary scale come from the upstream theme. Existing numbered `secondary-*` classes are compatibility aliases for CareUI's neutral palette, rather than a separate brand palette. Keep Tailwind configuration from overriding these font and color tokens.

Stage registry additions in a temporary directory with `npx shadcn add @careui/<component> --path /tmp/careui-import`, then review and move UI files into `src/components/ui/` and hook files into `src/hooks/`. Check their imports and preserve the adaptations below. The registry's default file targets point to `components/careui/`; a plain `add` would recreate that separate directory. The `--path` override applies to hooks as well as components, so it should not be used to overwrite the shared UI directory blindly.

CARE retains typed compatibility for existing call sites: button/status variant names, `asChild`, single-value accordions, tri-state checkboxes, string selections, mounted tab panels, cancelable popup events, and form field association. Calendar year paging, phone number constraints, and clinical composites remain application-specific. When updating registry files, preserve these contracts and run type checking plus relevant browser workflows. Popup positioning uses Base UI variables such as `--anchor-width`; state styles use `data-active`, `data-checked`, and `data-open` (triggers use `data-popup-open`). Select popups align to the trigger's start edge (flipping to its end edge when the start side lacks room) rather than centring on it. Autocomplete popups anchor to the whole control (trigger and clear button), align to its start edge, and are at least the standard popover width (`w-72`), so narrow triggers don't wrap options.

Calendar uses React DayPicker for date selection. Its month/year dropdowns overlay accessible native selects on a single visual caption. Memoize its component renderers: changing component types on selection or hover remounts day buttons and loses clicks and keyboard focus. Range-middle dates use muted backgrounds and foreground text; only range endpoints and single selections use primary colors. Keep these states in Calendar rather than overriding range colors in consumers. When a consumer owns the selection, pass `onSelect`: without it DayPicker treats `selected` as an initial value and keeps its own selection, so the highlight drifts from your state.

Use `DateRangePicker` for local-date ranges that are applied as a whole. Apply commits any valid draft, including an open-ended one. Closing the picker for any reason except Escape (outside press, the trigger, focus leaving) also applies the draft when it is a complete, valid range that differs from the value; a lone date may be mid-selection, so it keeps the previous value. Escape and the panel's Back button always discard the draft. The default `popover` variant owns a trigger and does this itself; `variant="panel"` embeds the same editor in an existing surface, and its host reads `dismissRange` through `ref` when it closes. The date multi-filter's menus do this through `applyDateDraftOnClose`. `minDate` and `maxDate` on `DateFilterMeta` constrain both typing and calendar navigation. Masked text fields and the range calendar share draft state; the highlighted field determines which edge a day click edits, and clicking a day before Start while End is empty swaps them, as typing a reversed range does.

Use the arrows to move one month at a time, or open the month/year heading to browse years in pages of 12. Choose a year, then a month, to return to the day grid without changing the draft. No inner scroll region is introduced, and the Apply footer stays sticky if the containing popup must scroll on a short screen. Set `allowOpenEnded={false}` when both endpoints are required. In forms, wrap the popover variant in `FormControl` and pass the label's id as `aria-labelledby`; its field-style trigger then announces the label and the current range. Scheduling forms edit `valid_from` and `valid_to` together through `ScheduleValidityField`. Dates are normalized to local start-of-day values; never parse date-only ISO strings through `new Date(string)`.

The range fields compose `SegmentedDateInput` with CARE's `InputGroup`, input and clear button rather than copying their sizing, borders or shadows. They sit side by side on desktop when the panel has room and stack on mobile or in narrow containers so full-size date text fits; the shared range calendar is the only calendar picker. Left/Right selects DD, MM or YYYY; Up/Down steps that segment (month/year changes clamp to valid month ends), and typing replaces a selected segment. T commits today immediately; Escape clears only the focused field and is consumed before the containing popup can dismiss. Escape elsewhere still dismisses the relevant popup. Range header, month selectors and navigation buttons use standard default/icon sizes; the month/year caption uses `ghost` and a short month name so it fits beside Today, and only the month part may ellipsize, never the year.

Preserve layout compatibility when importing updates: inputs, input groups and the table container fill with `bg-background` (`dark:bg-input/30` for fields), so they stay legible on tinted page and card surfaces; responsive control defaults use local CSS variables so caller height and padding classes still win; cards leave spacing to their sections; wrapped badges and command rows grow with their content. Tabs read their own orientation rather than an ancestor group, so nested horizontal filters work inside vertical encounter navigation. Ghost buttons keep undecorated labels; the link variant retains link styling. When a page wants an underlined text action, add `underline underline-offset-4` to that button locally rather than changing the shared variant.

Bottom drawers keep their panel on the viewport's bottom edge and apply Base UI's keyboard inset as a spacer inside the panel, so the panel's own surface covers the strip Safari leaves between the content and the keyboard. The spacer and the content's max-height take the inset at once, without a transition: Base UI's keyboard provider measures the focused field's scroll container right after it sets the inset, and a half-grown layout reads as overlap it then pads for, leaving a gap below the field. Do not lift the panel by the inset, and do not try to paint that strip with fixed layers or their pseudo-elements. When the browser resizes the page for the keyboard instead of overlaying it (Android Chrome with `interactive-widget=resizes-content`, newer Chrome on iOS), the provider sees no overlap and does nothing; `DrawerContent` then scrolls the focused field's scroll area to bring it back into view, never the locked page. Below the panel, its bleed (`::after`, `--bleed: 6rem`, the backdrop's iOS overshoot) continues the popup background, so Safari's bottom bar and overscroll show the drawer rather than the page.

Button icons use a local size scale: 16px for `default`, legacy `md`, `sm`, `icon`, and `icon-sm`; 14px for `xs` and `icon-xs`; 20px for `lg`, `xl`, and `icon-lg`; and 24px for `icon-xl`. Default and standard icon buttons retain the icon's own stroke width rather than forcing 1.75. Explicit icon `size-*` classes still override the defaults. Preserve button heights and touch targets when adjusting icon sizing.

Compact radio cards (`RadioGroup` → `FieldLabel` → horizontal `Field`) match the default button's minimum height and horizontal padding. The card can grow for wrapped text; the radio indicator keeps its own size. Cards with a `FieldDescription` keep their content-driven spacing. A checked card uses the radio's `primary` token: `border-primary` with a `bg-primary/5` tint (`bg-primary/10` in dark mode), so the card and its indicator share one selection colour.

Below `sm`, Add New User uses field legends and dividers instead of section headings. Its repeatable lists share a card layout: adding a card focuses its first control; removing one focuses the next card, the previous card if it was last, or the Add button when the list is empty. Edit User, service accounts and desktop retain the existing layout.

Alert dialogs put padding on `AlertDialogHeader` and `AlertDialogFooter`, not `AlertDialogContent`. Standalone body content (including errors and plugin content) needs `px-4 md:px-6` to align with those sections. Avoid adding shell padding, which doubles section padding and insets the full-width footer. Pass `variant` and `size` directly to `Button`, `AlertDialogAction`, and `AlertDialogCancel`; layering `buttonVariants()` through `className` can leave the default variant's text shadows, shadow colors, and inset highlights behind. Reserve `buttonVariants()` for elements that do not already render a styled button.

CareUI composites also supply Combobox, Filters, Pagination, Kbd, Spinner, and Empty. Existing application wrappers compose these components: Autocomplete and MultiSelect retain asynchronous searches and selection callbacks; MultiFilter adapts URL filters and clinical date/tag/location/user pickers; Pagination retains server page state; ShortcutBadge retains shortcut lookup and visibility. Common/Table re-exports the shared table primitives. Extend these adapters for application behavior instead of recreating control styling in feature pages.

Facility general settings compose CareUI cards, buttons, and badges with semantic theme tokens. Only the General page is constrained to `max-w-5xl`. Empty and uploaded covers share a compact banner height; uploaded images fill it with `object-cover` while the upload cropper remains 16:9. Facility details and forms sit side by side on desktop and stack on mobile; quick links remain available below forms. Cover and description editing require facility-update permission. Deletion remains restricted to superusers and sits in a collapsed accordion directly below facility details on desktop, and last on mobile.

The imported Filters component exposes custom-renderer open state so clinical pickers open after adding a filter, plus per-field clear permissions and layout classes. Its select fields use single selection and multiselect fields use multiple selection. Preserve these adaptations when refreshing registry source. Questionnaire ChoiceChipGroup similarly supplies one shared RadioGroup for keyboard navigation while retaining optional-answer clearing.

The imported TreeSelect has CARE options for trees whose branches only group options, or whose options come from a server search. A node with `selectable: false` expands but has no checkbox or radio, and its name labels its expand button. `filterTree={false}` shows the tree as given rather than filtering it by name again, for fuzzy server results. `showSelected={false}` hides the selected-option cards when the page lists the selection itself. `pagination.hasFailed` shows a retry button in place of a level's load-on-scroll row or empty message, and an opened branch with no options says so. The service request activity definition picker (`ActivityDefinitionTreeSelect`) uses all of these. Preserve them when refreshing registry source.

Tags and Encounter Status use the [default CareUI checkbox](https://careui.ohc.network/#checkbox) (20px). The row is the only interactive target: a `menuitemcheckbox` for tags, or a listbox option with `aria-selected` for statuses. Encounter Status sets `optionSize: "default"` so the add menu and the existing filter's value picker use the same checkbox and row sizing. Other option filters retain their compact layout.

Filter option colour dots use the CareUI [Indicator](https://careui.ohc.network/#indicator) (`src/components/ui/indicator.tsx`) through `FilterOptionIndicator`, which maps an option's `bg-<colour>-*` badge class to an Indicator tone. Do not hand-draw dots in pickers.

Single-choice filters such as Department, Care Team and Priority use the CareUI radio. Picking another row replaces the value; use **Remove filter** to clear it. Expanding a department does not select it. Searchable domain pickers use Base UI's menu input and list: focus stays in search while Up/Down highlight results and Enter selects. In Tags, Right opens a desktop group, Left returns to search, and Escape dismisses the menu.

The encounter list opts into a single-line filter toolbar. **Add filter** uses the existing field menu and value pickers. Each picker it opens has a header (`FilterHeader`: back, field name, close) and a footer (`FilterFooter`: selection label, **Clear**, and **Done**). Multi-select footers show the total number of selected values (e.g. "2 selected"), even when search hides some of them. Single-select footers show "Pick one" instead of a count. Value pickers in chip layouts keep the keyboard hints. Once a field is applied, a **Filters** button appears before **Add filter**. When **Add filter** opens with no field applied, the toolbar waits until its popover closes before showing **Filters**, so the popover stays anchored under the button instead of following it. It keeps its label on every screen size and counts applied fields, not values. **Add filter** then shrinks to a plus icon, keeping its name as hidden text and in a tooltip. The **Filters** popover is titled **Active filters**: it shows the count beside its heading, lists values for editing or removing a field, and has **Clear all** and **Add filter** in its footer. Date is a separate trailing button and is excluded from both the count and **Clear all filters**. Other lists retain their chip layout.

Editing a row from **Active filters** replaces the summary list in place. **Back** returns to the list; **Done** or **Escape** returns focus to **Filters**. Clearing the last active field dismisses the picker and returns focus to **Add filter**.

Below `md`, the filter group and **Date** split their row equally, each in an unpadded wrapper so `flex-basis: 0` divides it evenly. To fit **Filters** and its count in half of a 360px screen, the toolbar hides **Clear all filters**; **Clear all** stays in the Filters drawer. The toolbar opens a bottom drawer instead of popovers. **Filters**, **Add filter** and each picker replace one another inside the same drawer; **Date** opens its own. When the drawer closes, it keeps the current view until it has slid away, then returns focus to the button that opened it. On desktop, **Filters** and **Add filter** each open one popover that works the same way: the Active filters list and the picker chosen from it swap inside the Filters popover, and the field list and its picker swap inside the Add filter popover, so editing never closes one popup to open another. Pressing **Add filter** while its picker is open returns to the field list. Pickers build their rows from `filterSurface.tsx` (`FilterMenuItem`, `FilterMenuGroup`, `FilterMenuLabel`, `FilterMenuSeparator`). These render Base UI menu parts in the chip layouts' menus and plain elements with the same roles in the compact toolbar's popovers and drawer, because menu items can't mount outside a menu. The search is a `searchbox`: focused on open in a popover, but not in a drawer, so the on-screen keyboard stays closed until it is tapped. The arrow keys highlight rows through `aria-activedescendant`, as they do in the menu, and Enter picks the highlighted row or the first match. Tag groups expand inline instead of opening submenus.

All encounter lists share `EncounterSearch`, including class-specific lists (Inpatient, Ambulatory, etc.). Tab in the search dismisses suggestions without applying a filter, then moves through **Clear search**, **Scan**, and **Add filter**; Shift+Tab follows the same controls in reverse. The class-specific route scopes both visit-count previews and the list to that class, so only All Encounters offers the **Encounter Class** filter. Inpatient keeps its default Planned / In Progress status and unrestricted dates; the other lists keep their configured default date range.

The combined search (`src/pages/Encounters/encounter-search/`) has a field selector, the input, clear and **Scan**. It is a Base UI Combobox (`aria-activedescendant`, `aria-expanded`) with a Select before the input, so Shift+Tab reaches the field. The input holds only a draft; the list reads the URL (`name`, `external_identifier`, `patient_filter`, `patient_name`), shown first inside the search, with the search icon moved after them to lead the input, where the search continues. They are gray: the name or visit ID filter as a neutral badge, the patient as an `xs` `MemberCard` in the same gray (`src/components/ui/member-card.tsx`), each removable. Below `md` (`useIsMobile`), the chips show instead in a row of their own below the toolbar, larger for touch, and Backspace leaves them alone. On desktop the search grows from 24rem to 36rem, or 40rem when two chips are applied. The chips take the line's space before the input and truncate, with the full text in a tooltip; when they would get narrower than about 8rem each, the input wraps to a second line inside the field. In a toolbar narrower than `lg`, the chips also wrap, one per line.

- **Fields.** Auto, Name, Visit ID (`external_identifier`), and each identifier config of the facility. The `name:` and `visit:` prefixes pick a field, as do `phone:`, `abha:` and `hid:` when the facility has a matching config. Other configs get no prefix. Backspace in an empty input returns to Auto; in Auto, it removes the last applied chip (the patient, then the text filter). A held Backspace stops at the empty input.
- **Visit filters.** Each row previews its count with the list's filters and `limit=1`, under its own query key and the 500 ms debounce, so typing never changes the list.
- **Patient lookups.** A lookup is enabled only for a complete value. Phone numbers must pass `isValidPhoneNumber`; other configs must match their regex. The lookup runs on Enter or click only, for one config. Detecting a complete value only moves the patient group first.
- **Partial records.** These ask for the year of birth in the popup, outside the listbox, via `search_retrieve`. The list then filters by the returned record's id, never the partial one.
- **Selecting a patient.** This clears the dates and any name or visit ID search. Removing the patient card lets the list's default dates return (Inpatient remains unrestricted).
- **Scanning.** Scans keep the patient filter, labelled as not verifying identity. With the input focused, a whole patient id typed in one rapid burst and followed by Enter is a handheld scan (`useScannerBurst`); the global `useBarcodeScanner` ignores inputs.

Status, Priority, and Encounter Class group matching choices under **Selected** at the top of the picker. Unchecked choices follow in their configured order. Searching narrows both sections without changing the selection. In checkbox pickers, Tab from search focuses **Done** first; another Tab reaches **Clear**.

Questionnaire visibility evaluates root answers and controller ancestry. Circular dependencies (including a group depending on its own descendant) are configuration errors: the builder blocks saving them, and previously saved forms display an alert and disable the circular questions. Submission is blocked for the entire fill session if any form has circular conditions, preserving every form's draft rather than silently omitting affected answers. Cycle detection runs when the link index is built; per-evaluation memoization then keeps overlapping conditional dependencies bounded without reusing stale answers.

- `src/CAREUI/` — Custom healthcare icon library, use `lucide-react` unless you are explicitly asked to use CAREUI icons.
- Forms use `react-hook-form` + `zod` validation with the custom `<Form>` component

## Plugin System (Module Federation)

Micro-frontend architecture via `@originjs/vite-plugin-federation`. Plugins configured via `REACT_ENABLED_APPS` env var. Plugin manifests define routes, components, tabs, and devices they provide. Key files: `src/PluginEngine.tsx`, `src/pluginTypes.ts`.

Detailed plugin references:

- [`care-apps-architecture-note.md`](./care-apps-architecture-note.md) — How `PluginEngine` resolves and merges build-time and API plugins.
- [`care-apps-local-dev.md`](./care-apps-local-dev.md) — Plugin discovery, Vite federation, and local dev workflow.
- [`care-apps-override-architecture.md`](./care-apps-override-architecture.md) — The component override framework.

## Auth Flow

JWT tokens in localStorage. `AuthUserProvider` (outside the router, in `src/App.tsx`) handles login/logout, token refresh (every 5 minutes), 2FA, and cross-tab session sync. It registers the session status that the route guards read, and calls `router.invalidate()` when the status changes. Patients sign in with an OTP; their pages are in the `_patient` area.

Staff can also sign in with a passkey (WebAuthn), either instead of the password or as the second factor on `/2fa`. `src/Utils/passkey.ts` runs the browser prompts. `usePasskeysAvailable()` hides passkeys on the sign-in card and in the user's settings when the backend or the browser does not support them. `/2fa` does not use it: it offers the methods that the server lists for the user, and shows an error if the browser cannot use passkeys. Adding a passkey, revoking one, and turning passwordless sign-in on or off go through `PasskeyReauthForm`, which asks for the proof that the backend needs: a passkey, or the password and an authenticator app code, or only the password while the user has neither. Renaming needs no proof. See [Passkeys](local-development.md#passkeys) for the local setup.

## Key Directories

- `src/components/` — Feature-organized components (Auth, Facility, Patient, Encounter, Medicine, etc.)
- `src/pages/` — Page components by feature (Admin, Appointments, Facility, Organization, Patient)
- `src/types/` — Domain type definitions with corresponding `*Api.ts` route files
- `src/Utils/request/` — API request infrastructure (query, mutate, error handling)
- `src/hooks/` — Custom React hooks (auth, file management, plugins, etc.)
- `src/Providers/` — Auth, history, patient user providers
- `src/Routers/` — App routing and route definitions

## Configuration

`care.config.ts` centralizes runtime config (API URLs, feature flags, locale settings, plugin config). Environment variables prefixed with `REACT_`. A deployment can override them without a rebuild through `/runtime-env.js`; see [Runtime configuration](runtime-configuration.md).
