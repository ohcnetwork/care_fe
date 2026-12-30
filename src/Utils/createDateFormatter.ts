/**
 * Create once per render so a language or time zone change is picked up on
 * the next render. Empty lists never need an Intl formatter.
 */
export function createDateFormatter(
  locale: string | undefined,
  options: Intl.DateTimeFormatOptions,
) {
  let formatter: Intl.DateTimeFormat | undefined;
  return (date: Date) => {
    // Date.toLocaleDateString and toLocaleTimeString return "Invalid Date"
    // for missing or malformed timestamps, while Intl.format throws.
    if (Number.isNaN(date.getTime())) return date.toString();
    formatter ??= new Intl.DateTimeFormat(locale, options);
    return formatter.format(date);
  };
}
