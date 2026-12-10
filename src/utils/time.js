// Timestamps are stored as store-local time ("YYYY-MM-DD HH:MM:SS"). Philippines = UTC+8, no daylight saving.
const offsetMs = () => {
  const h = process.env.TZ_OFFSET_HOURS;
  return (h === undefined || h === '' ? 8 : Number(h)) * 3600000;
};

export function now() {
  return new Date(Date.now() + offsetMs()).toISOString().slice(0, 19).replace('T', ' ');
}
export const today = () => now().slice(0, 10);

export function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
