// Local time is refused: a value read in the machine's time zone changes with
// the machine. Each overload below repeats one of the standard library's and
// marks it @deprecated; a declaration merged later is tried first, so the call
// takes the mark, and typescript/no-deprecated reports it. Calls that name a
// time zone, or read UTC, match the library's own overloads.

interface Date {
  /** @deprecated Local time: use getUTCFullYear, or Temporal with a time zone. */
  getFullYear(): number;
  /** @deprecated Local time: use getUTCMonth, or Temporal with a time zone. */
  getMonth(): number;
  /** @deprecated Local time: use getUTCDate, or Temporal with a time zone. */
  getDate(): number;
  /** @deprecated Local time: use getUTCDay, or Temporal with a time zone. */
  getDay(): number;
  /** @deprecated Local time: use getUTCHours, or Temporal with a time zone. */
  getHours(): number;
  /** @deprecated Local time: use getUTCMinutes, or Temporal with a time zone. */
  getMinutes(): number;
  /** @deprecated Local time: use getUTCSeconds, or Temporal with a time zone. */
  getSeconds(): number;
  /** @deprecated Local time: use getUTCMilliseconds, or Temporal with a time zone. */
  getMilliseconds(): number;
  /** @deprecated Local time: the offset of the machine's time zone. Use Temporal with a time zone. */
  getTimezoneOffset(): number;
  /** @deprecated Local time: use setUTCFullYear, or Temporal with a time zone. */
  setFullYear(year: number, month?: number, date?: number): number;
  /** @deprecated Local time: use setUTCMonth, or Temporal with a time zone. */
  setMonth(month: number, date?: number): number;
  /** @deprecated Local time: use setUTCDate, or Temporal with a time zone. */
  setDate(date: number): number;
  /** @deprecated Local time: use setUTCHours, or Temporal with a time zone. */
  setHours(hours: number, min?: number, sec?: number, ms?: number): number;
  /** @deprecated Local time: use setUTCMinutes, or Temporal with a time zone. */
  setMinutes(min: number, sec?: number, ms?: number): number;
  /** @deprecated Local time: use setUTCSeconds, or Temporal with a time zone. */
  setSeconds(sec: number, ms?: number): number;
  /** @deprecated Local time: use setUTCMilliseconds, or Temporal with a time zone. */
  setMilliseconds(ms: number): number;
  /** @deprecated Local time: use toISOString. */
  toString(): string;
  /** @deprecated Local time: use toISOString. */
  toDateString(): string;
  /** @deprecated Local time: use toISOString. */
  toTimeString(): string;
  /** @deprecated Local time: name the time zone, as in { timeZone: "UTC" }. */
  toLocaleString(
    locales?: Intl.LocalesArgument,
    options?: Intl.DateTimeFormatOptions & { timeZone?: undefined },
  ): string;
  /** @deprecated Local time: name the time zone, as in { timeZone: "UTC" }. */
  toLocaleDateString(
    locales?: Intl.LocalesArgument,
    options?: Intl.DateTimeFormatOptions & { timeZone?: undefined },
  ): string;
  /** @deprecated Local time: name the time zone, as in { timeZone: "UTC" }. */
  toLocaleTimeString(
    locales?: Intl.LocalesArgument,
    options?: Intl.DateTimeFormatOptions & { timeZone?: undefined },
  ): string;
}

interface DateConstructor {
  /** @deprecated Local time: use new Date(Date.UTC(year, monthIndex, ...)). */
  new (
    year: number,
    monthIndex: number,
    date?: number,
    hours?: number,
    minutes?: number,
    seconds?: number,
    ms?: number,
  ): Date;
  /** @deprecated Local time: use new Date().toISOString(). */
  (): string;
}

declare namespace Intl {
  interface DateTimeFormatConstructor {
    /** @deprecated Local time: name the time zone, as in { timeZone: "UTC" }. */
    new (locales?: LocalesArgument, options?: DateTimeFormatOptions & { timeZone?: undefined }): DateTimeFormat;
    /** @deprecated Local time: name the time zone, as in { timeZone: "UTC" }. */
    (locales?: LocalesArgument, options?: DateTimeFormatOptions & { timeZone?: undefined }): DateTimeFormat;
  }
}

declare namespace Temporal {
  namespace Now {
    /** @deprecated Local time: name the time zone, as in plainDateTimeISO("UTC"). */
    function plainDateTimeISO(): PlainDateTime;
    /** @deprecated Local time: name the time zone, as in zonedDateTimeISO("UTC"). */
    function zonedDateTimeISO(): ZonedDateTime;
    /** @deprecated Local time: name the time zone, as in plainDateISO("UTC"). */
    function plainDateISO(): PlainDate;
    /** @deprecated Local time: name the time zone, as in plainTimeISO("UTC"). */
    function plainTimeISO(): PlainTime;
    /** @deprecated Local time: the machine's time zone. Name the time zone the code means. */
    function timeZoneId(): string;
  }
}
