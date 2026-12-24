# 003 · Money and date formatters in `@gym/shared`

**In one sentence:** `formatMoney`, `formatDate`, `formatShortDate` and `formatTime` turn stored values (integer feninga, UTC instants, calendar dates) into the exact text the design system asks for in Bosnian and English, and give the same result on the server, in every browser and in every time zone.

```mermaid
flowchart TD
  IN["value: Date or string"] --> CAL{"string like 2026-12-22?"}
  CAL -->|yes| CHECK{"real day?<br/>(not 2026-02-30)"}
  CHECK -->|no| ERR1["RangeError"]
  CHECK -->|yes| PARTS["year, month, day as written"]
  CAL -->|no| INSTANT["new Date(value)"]
  INSTANT --> VALID{"valid?"}
  VALID -->|no| ERR2["RangeError"]
  VALID -->|yes| TZ["Intl.DateTimeFormat<br/>timeZone Europe/Sarajevo<br/>formatToParts"]
  TZ --> PARTS2["Sarajevo year, month, day, hour, minute"]
  PARTS --> BUILD["our own template<br/>bs: 1. 12. 2026.<br/>en: 1 Dec 2026"]
  PARTS2 --> BUILD
```

## Terms

- **Feninga:** the hundredth of a convertible mark (KM). We store money as an integer number of feninga (`5000` = 50,00 KM), so there is never a rounding error like `0.1 + 0.2 = 0.30000000000000004`.
- **Instant:** one moment in time, stored in UTC (`2026-12-01T17:12:00Z`). The same instant is a different clock time in Sarajevo (18:12 in winter, UTC+1).
- **Calendar date:** a day with no time (`2026-12-22`), like "paid until". It must never move to another day when shown.
- **ICU:** the library behind `Intl` in Node and browsers. Different versions format some things differently.
- **Hydration mismatch:** React renders HTML on the server, then the browser renders again. If the two texts differ, React warns and may redraw the page.

## Walk-through

1. `src/locale.ts` holds `Locale` (`'bs' | 'en'`), `DEFAULT_LOCALE` and `DISPLAY_TIME_ZONE`. Every other package imports these from `@gym/shared` instead of typing the strings again.
   `src/format/locale-formats.ts` holds `LOCALE_FORMATS`, one entry per locale (separators, where `KM` goes, date patterns, month names). It is a `Record<Locale, LocaleFormat>`, so adding a language to `LOCALES` fails the typecheck until its formats exist, and the formatters never branch on a specific language.
2. `formatMoney(feninga, locale, { whole })` in `src/format/money.ts`:
   - refuses anything that is not a safe integer (`50.5`, `NaN`, `Infinity`, numbers above 2^53) with a `RangeError`, because that means a bug upstream;
   - splits the amount with integer maths (`Math.floor(abs / 100)` and `abs % 100`), groups thousands with `.` (bs) or `,` (en), and puts `KM` after (bs) or before (en) with a non-breaking space so the amount and currency never wrap apart;
   - puts the minus sign in front for storno amounts (`-50,00 KM`, `-KM 50.00`); `whole: true` drops `,00` only when the remainder is zero.
3. `src/format/date.ts`:
   - `toCalendarDay` returns a `YYYY-MM-DD` string exactly as written, after checking the day exists; any other value becomes an instant and goes through one shared `Intl.DateTimeFormat` with `timeZone: 'Europe/Sarajevo'` and `hourCycle: 'h23'`;
   - `formatToParts` gives us numbers, not finished text, and our own templates build the string; English month names come from our own list (`Sep`, never `Sept`);
   - `formatTime` refuses calendar dates, because "22 December" has no time.

## Why this way

- **We use `Intl` only for time zones, not for the final text.** Node prints `BAM 7,450.00` for English money, browsers can differ, and an ICU update could change a date format overnight. Building the strings ourselves makes server and browser output identical (no hydration mismatches) and makes the tests describe our design system, not ICU's taste. The alternative, `Intl.NumberFormat` with `currency: 'BAM'` and patching the output, is shorter but breaks quietly whenever ICU changes.
- **Time zones are the one thing we must not do by hand.** Summer time in Sarajevo starts and ends on the last Sunday of March and October at 01:00 UTC. The `Intl` time zone database already knows those rules, including any future changes.
- **Calendar dates are kept apart from instants** so "paid until 22. 12." can never show as the 21st on a machine in another time zone.
- **Errors are thrown, not hidden.** A formatter that silently prints `NaN KM` would hide a money bug; a `RangeError` makes the test or Sentry catch it.

## What could go wrong

| Risk | Covered by |
| --- | --- |
| Floats sneak in (`50.5`) | `throws a RangeError for 50.5` and the other invalid amounts |
| English shows `BAM` | `never shows the ISO code BAM` |
| UTC day shown instead of the Sarajevo day | `shows the Sarajevo day, not the UTC day` (four instants, incl. New Year) |
| Summer-time switch shifts the clock | `follows the summer-time switch` (both directions, a minute before and at the switch) |
| A calendar date moves a day | `formats a calendar date … without shifting it`, and the suite passes with the machine set to UTC, Los Angeles, Tokyo and Kiritimati (UTC+14) |
| Midnight shown as `24:00` | `2026-12-01T23:00:00Z` is `00:00` |

## Exercise

Add `formatRelativeDay(value, locale, today)` that returns `Danas` / `Today`, `Juče` / `Yesterday`, or `Prije 12 dana` / `12 days ago`, as the design system's format table shows. Pass `today` in as an argument instead of reading the clock, so the tests stay fixed (that is called dependency injection). Hint: compare the two Sarajevo calendar days, not the two instants.
