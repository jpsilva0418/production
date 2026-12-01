/**
 * GlossGenius → Google Calendar (main calendar) — keeps studio appointments on Leti's
 * main Google Calendar so the bridal consultation booking page never offers a time that
 * is already taken by a studio client.
 *
 * Why: Google's appointment booking page can only check calendars it owns, not calendars
 * added "From URL" (like the GlossGenius link). This script copies each GlossGenius
 * appointment into the main calendar, moves it when it is rescheduled, and removes it
 * when it is cancelled. Runs inside Leti's own Google account; nothing else is involved.
 *
 * Setup (once, ~3 minutes, signed in as contact@letisilvabeauty.com):
 *   1. Open https://script.google.com → New project. Delete the sample code.
 *   2. Paste this whole file. Put the GlossGenius "Copy Calendar Link" link in GG_URL.
 *   3. Save (disk icon). In the function menu choose  install  and press Run.
 *      Google asks for permission → choose the account → Advanced → Go to project → Allow.
 *   4. Done. It now runs every 15 minutes. To stop it: choose  uninstall  and press Run.
 *
 * After it has run once, remove the GlossGenius calendar that was added "From URL" in
 * Google Calendar (Settings → that calendar → Unsubscribe), or every appointment shows twice.
 */

const GG_URL = 'PASTE_THE_GLOSSGENIUS_CALENDAR_LINK_HERE';
const DAYS_AHEAD = 120; // how far ahead to keep in step
const TAG = 'glossgenius-sync:'; // marks the events this script owns (never touches others)
const HOME_TZ = 'America/New_York';

function install() {
  uninstall();
  ScriptApp.newTrigger('syncGlossGenius').timeBased().everyMinutes(15).create();
  syncGlossGenius();
}

function uninstall() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'syncGlossGenius')
    .forEach((t) => ScriptApp.deleteTrigger(t));
}

function syncGlossGenius() {
  if (GG_URL.indexOf('http') !== 0) throw new Error('Paste the GlossGenius calendar link into GG_URL first.');
  const res = UrlFetchApp.fetch(GG_URL.replace(/^webcal:/, 'https:'), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('GlossGenius link answered ' + res.getResponseCode());
  const appointments = parseIcs(res.getContentText());
  // An empty or broken feed must never wipe the calendar.
  if (appointments === null) throw new Error('The GlossGenius link did not return a calendar.');

  const cal = CalendarApp.getDefaultCalendar();
  const from = new Date(Date.now() - 86400000);
  const to = new Date(Date.now() + DAYS_AHEAD * 86400000);

  const mine = {};
  cal.getEvents(from, to).forEach((e) => {
    const d = e.getDescription() || '';
    const i = d.indexOf(TAG);
    if (i !== -1) mine[d.slice(i + TAG.length).split('\n')[0].trim()] = e;
  });

  const keep = {};
  appointments
    .filter((a) => a.end > from && a.start < to)
    .forEach((a) => {
      keep[a.uid] = true;
      const title = a.summary || 'Studio appointment (GlossGenius)';
      const existing = mine[a.uid];
      if (existing) {
        if (existing.getStartTime().getTime() !== a.start.getTime() || existing.getEndTime().getTime() !== a.end.getTime())
          existing.setTime(a.start, a.end);
        if (existing.getTitle() !== title) existing.setTitle(title);
        return;
      }
      const e = cal.createEvent(title, a.start, a.end, {
        location: a.location || '',
        description: 'Copied from GlossGenius automatically.\n' + TAG + a.uid,
      });
      e.removeAllReminders(); // GlossGenius already reminds her; no double alerts
      e.setColor(CalendarApp.EventColor.PALE_RED);
    });

  // Cancelled or moved out of GlossGenius → remove our copy.
  Object.keys(mine).forEach((uid) => {
    if (!keep[uid]) mine[uid].deleteEvent();
  });
}

/** Minimal iCalendar reader: returns [{uid, summary, location, start, end}] or null. */
function parseIcs(text) {
  if (text.indexOf('BEGIN:VCALENDAR') === -1) return null;
  const lines = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const out = [];
  let ev = null;
  lines.forEach((line) => {
    if (line === 'BEGIN:VEVENT') ev = {};
    else if (line === 'END:VEVENT') {
      if (ev && ev.uid && ev.start && ev.end && !ev.cancelled) out.push(ev);
      ev = null;
    } else if (ev) {
      const c = line.indexOf(':');
      if (c === -1) return;
      const head = line.slice(0, c);
      const value = line.slice(c + 1);
      const name = head.split(';')[0].toUpperCase();
      const tz = (/;TZID=([^;:]+)/i.exec(head) || [])[1];
      if (name === 'UID') ev.uid = value.trim();
      else if (name === 'SUMMARY') ev.summary = unescapeIcs(value);
      else if (name === 'LOCATION') ev.location = unescapeIcs(value);
      else if (name === 'STATUS' && /CANCELLED/i.test(value)) ev.cancelled = true;
      else if (name === 'DTSTART') ev.start = icsDate(value, tz);
      else if (name === 'DTEND') ev.end = icsDate(value, tz);
    }
  });
  return out;
}

function icsDate(v, tz) {
  v = v.trim();
  if (/^\d{8}$/.test(v)) return Utilities.parseDate(v, tz || HOME_TZ, 'yyyyMMdd');
  if (/Z$/.test(v)) return Utilities.parseDate(v.slice(0, 15), 'UTC', "yyyyMMdd'T'HHmmss");
  return Utilities.parseDate(v.slice(0, 15), tz || HOME_TZ, "yyyyMMdd'T'HHmmss");
}

function unescapeIcs(s) {
  return s.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\').trim();
}
