// The API gives dates and times in UTC. These show them in the visitor's own timezone,
// with English formatting to match the rest of the page.
const LOCALE = 'en-GB';

export const USER_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

function format(date, time, dateOptions, timeOptions) {
  // Without a time there is nothing to convert, and converting would shift the day in some timezones.
  return time
    ? new Date(`${date}T${time}`).toLocaleString(LOCALE, { ...dateOptions, ...timeOptions })
    : new Date(`${date}T00:00:00Z`).toLocaleDateString(LOCALE, { ...dateOptions, timeZone: 'UTC' });
}

// "Sun 6 Dec, 15:00"
export function formatShort(date, time) {
  return format(
    date, time,
    { weekday: 'short', day: 'numeric', month: 'short' },
    { hour: '2-digit', minute: '2-digit' },
  );
}

// "Sunday 6 December 2026 at 15:00 GMT+2"
export function formatLong(date, time) {
  return format(
    date, time,
    { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
    { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' },
  );
}
