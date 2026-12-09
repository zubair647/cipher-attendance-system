/**
 * ⚠️  ONE-TIME PILOT RESET  ⚠️
 *
 * Erases ALL test data so you can start the pilot with real mentors:
 *   • Clears every data row (keeps the header row) on the tabs:
 *     Mentors, Timetables, Attendance, DailyHours
 *   • Moves every check-in/out photo (all mentor folders & files inside the
 *     Drive photos folder) to Drive Trash — recoverable for ~30 days.
 *
 * This does NOT touch the admin login (that lives in the app's settings, not
 * the Sheet), so the admin dashboard keeps working — it will just show an empty
 * roster until you add the real pilot mentors.
 *
 * ──────────────── HOW TO RUN ────────────────
 * 1. Open the Sheet → Extensions ▸ Apps Script.
 * 2. Make sure this file (PilotReset.gs) and the latest Code.gs are both saved.
 * 3. In the function dropdown at the top, choose  RESET_EVERYTHING_FOR_PILOT
 * 4. Click ▶ Run.  Approve the permission prompt the first time.
 * 5. View ▸ Logs (or the execution log) to see the confirmation message.
 *
 * Sheet rows are deleted permanently; photos go to Trash (restorable). There is
 * no undo for the rows, so only run this once you're sure the test data can go.
 */

function RESET_EVERYTHING_FOR_PILOT() {
  var result = wipeAllDataForPilot_('WIPE');
  Logger.log(result);
  return result;
}

function wipeAllDataForPilot_(confirm) {
  if (confirm !== 'WIPE') {
    return 'Refused: safety guard. Run RESET_EVERYTHING_FOR_PILOT instead.';
  }
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var cleared = [];
  // Clear EVERYTHING (including the header row) so the backend rebuilds clean,
  // correctly-ordered headers — this also repairs any column drift from earlier
  // schema changes, so data and headers always line up for the pilot.
  ['Mentors', 'Timetables', 'Attendance', 'DailyHours'].forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (sh) { sh.clearContents(); cleared.push(name); }
  });
  // Rebuild clean headers immediately so the tabs aren't left empty.
  mentorsSheet(); timetablesSheet(); attendanceSheet(); dailyHoursSheet();

  var trashed = 0;
  try {
    var folder = DriveApp.getFolderById(DRIVE_FOLDER_ID);
    var subs = folder.getFolders();
    while (subs.hasNext()) { subs.next().setTrashed(true); trashed++; }
    var files = folder.getFiles();
    while (files.hasNext()) { files.next().setTrashed(true); trashed++; }
  } catch (e) {
    return 'Tabs cleared (' + cleared.join(', ') + '), but photo cleanup errored: ' + e.message;
  }

  return 'DONE. Cleared data rows on: ' + (cleared.join(', ') || '(none had data)') +
         '. Moved ' + trashed + ' photo folder(s)/file(s) to Drive Trash. ' +
         'The system is now empty and ready for the pilot.';
}
