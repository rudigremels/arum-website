/* Vercel serverless function — reads the Arum board's calendar link for the
 * website and turns it into booked date ranges.
 * Spec: arum-board/docs/specs/2026-12-18_website-calendar.md
 *
 * The board's link lists every night taken anywhere: stays from Airbnb, VRBO
 * and direct, board blocks, and each booking site's own unavailable nights.
 *
 * Env var required: BOARD_ICAL_URL
 * (https://arum-board.vercel.app/calendar/<website key>.ics — never shown anywhere)
 *
 * Returns: { bookings: [{ start: "YYYY-MM-DD", end: "YYYY-MM-DD" }, ...] }
 * `end` is exclusive — the first night that is free again.
 * On any failure: { bookings: [], note } so the page says the calendar is
 * unavailable rather than showing every date free.
 */

export default async function handler(req, res) {
  const url = process.env.BOARD_ICAL_URL;

  // Failures are never cached; a good answer is (15min fresh, 30min SWR).
  res.setHeader('Cache-Control', 'no-store');

  if (!url) {
    console.error('[availability] BOARD_ICAL_URL is not set');
    return res.status(200).json({ bookings: [], note: 'BOARD_ICAL_URL env var not set' });
  }

  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'arum-house/1.0' } });
    if (!r.ok) throw new Error('board calendar answered ' + r.status);
    const ical = await r.text();
    if (!ical.includes('BEGIN:VCALENDAR')) throw new Error('board calendar did not return a calendar');
    res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=1800');
    return res.status(200).json({ bookings: parseICal(ical) });
  } catch (err) {
    console.error('[availability] failed:', err);
    return res.status(200).json({ bookings: [], note: 'fetch_failed', error: String(err && err.message || err) });
  }
}

function parseICal(text) {
  const events = [];
  const blocks = text.split('BEGIN:VEVENT').slice(1);
  for (const block of blocks) {
    const startMatch = block.match(/DTSTART[^:]*:(\d{8})(?:T\d{6}Z?)?/);
    const endMatch   = block.match(/DTEND[^:]*:(\d{8})(?:T\d{6}Z?)?/);
    if (!startMatch || !endMatch) continue;
    events.push({ start: ymd(startMatch[1]), end: ymd(endMatch[1]) });
  }
  return events;
}

function ymd(s) {
  // "20260115" → "2026-01-15"
  return s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8);
}
