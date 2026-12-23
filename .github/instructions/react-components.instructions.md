---
applyTo: "src/components/**/*.{ts,tsx}"
---

# React Components Instructions

## Import Path Conventions

- Use path aliases: `@/components/`, `@/types/`, `@/lib/`, `@/pages/`
- Import order: External packages → `@/components/ui/` → `@/components/` → `@/CAREUI/` → `@/types/` → `@/lib/` → relative imports
- Use named exports from `lucide-react` for icons (e.g., `import { SettingsIcon } from "lucide-react"`)
- Import `useTranslation` from `react-i18next` for internationalization

## Component Architecture Patterns

- Healthcare domain: Feature-based organization - Components grouped by Patient/, Facility/, Medication/, etc.
- React 19.1.1 hooks: Functional components only - Use React 19.1.1 hooks pattern
- TypeScript interfaces: Props interfaces - Always define PatientInfoCardProps, etc.
- Handle prefix: Event handlers - handleSubmit, handleTagsUpdate, handlePatientSelect

## UI Component System

- CareUI components: Primary UI - Button, Card, Badge, etc. from `@/components/ui/`
- Healthcare-specific: CAREUI custom - Calendar, WeekdayCheckbox, Zoom from `@/CAREUI/`
- Button variants: Use `buttonVariants` from `@/components/ui/button` with CVA patterns
- Card structure: Follow `<Card><CardHeader>` pattern for consistent layouts
- Popover lists: The options list of a picker that opens from a field (a combobox, a search popover, its mobile drawer) takes its spacing from `@/components/ui/popover-list-styles`, with `ComboboxList` or `CommandList` alike:
  - `popoverListHeader` on the search field's area, `popoverList` on the list, `popoverListGroup` on each group, `popoverListLabel` on a group's name (a `SelectLabel` too), `popoverListItem` on each row
  - A row's highlight sits 4px from both edges of the popup. Give rows and their wrappers no other horizontal padding or margin
  - A row is at least as tall as a default Button: 48px on touch screens, 40px from `md`. `popoverListItem` sets it; on a `SelectItem`, add `popoverListRowHeight`
  - In a `SelectContent`, put the items in a `SelectGroup` (one per group): the popup has no padding of its own, so items outside a group touch its edges. Set a last group apart with its own `SelectGroup`, not a `SelectSeparator`
  - Groups are divided by the border `popoverListGroup` draws. Do not add a separator between them as well
  - A button at a row's end (a star): `popoverListItemWithAction` on the row and `popoverListAction` on a `size="icon-sm"` button, both in a `relative flex items-center` wrapper
  - Keep `popoverList` on a `CommandList`: its `popover-list` class gives the list the platform's scrollbar, which takes no room beside the rows
  - In a drawer (a picker on a phone): `drawerListHeader` on the title row (the title 16px in, the close button 8px from the end, centred on the title), `drawerList` on the list (rows 8px from the drawer's edges), `drawerListGroup` on each group (its border spans the drawer), and `drawerListRow` on an `Item` row. The title, group labels and row text then all start 16px in

## Healthcare-Specific Patterns

- Patient data: Use `PatientRead` type from `@/types/emr/patient/patient`
- Tag system: Implement `TagAssignmentSheet` with `TagEntityType` for patient/facility tags
- Hover cards: Use `PatientHoverCard` for patient info overlays
- Badge usage: Display patient status, facility capacity, medication dosage with color variants

## Styling with Tailwind CSS 4.1.3

- Class variance authority: Use `cva()` for variant-based component styling
- Utility function: Use `cn()` from `@/lib/utils` for conditional classes
- Color system: Follow primary-700, gray-900, red-500 pattern with dark mode variants
- Placeholders: Placeholder text uses the `placeholder-foreground` token: `placeholder:text-placeholder-foreground` on inputs, `text-placeholder-foreground` on a trigger's empty-state text. Not `text-muted-foreground` or `text-gray-*`
- Shadow system: Use shadow-sm, shadow-xs for elevation
- Focus states: Include `focus-visible:ring-1` and `focus-visible:outline-hidden`

## State Management Integration

- Server state: React Query - Use `@tanstack/react-query` for facility data, patient records
- UI state: Local state - useState for UI state, useCallback for event handlers
- Controlled inputs: Form state - Handle controlled inputs with proper TypeScript typing
- Async operations: Loading states - Implement loading, error, and success states

## Internationalization (i18n)

- Translation hook: Use `const { t } = useTranslation()` pattern
- Text content: Wrap all user-facing text in `t("key.path")`
- Healthcare terminology: Use consistent medical term translations
- Date formatting: Use `date-fns` with locale support for medical timestamps

## Accessibility for Healthcare

- ARIA labels: Critical for medical data (patient names, vital signs, medication alerts)
- Keyboard navigation: Essential for clinical workflows and emergency situations
- Screen reader support: Proper heading hierarchy for medical records
- Color contrast: Meet WCAG AA standards for clinical environments
