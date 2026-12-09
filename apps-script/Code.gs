// ===== CONFIG =====
var DRIVE_FOLDER_ID = '1A50aptVEutcrlLBcnc48NFM_zmtE2wyW'; // Cipher Attendance Photos
var TIMEZONE = 'Asia/Kolkata';

var MENTOR_HEADERS = ['mentor_id','name','email','password_hash','university','created_at'];
var TIMETABLE_HEADERS = ['timetable_id','mentor_id','effective_from','mon_classes','tue_classes','wed_classes','thu_classes','fri_classes','minutes_per_class','reference_file_id'];
var ATTENDANCE_HEADERS = ['record_id','mentor_id','mentor_name','date','check_in_time','check_in_photo_id','check_out_time','check_out_photo_id','status','leave_reason','computed_hours','admin_hours_override','admin_remark','classes_reported','check_in_method','check_out_method'];
var DAILYHOURS_HEADERS = ['mentor_id','mentor_name','date','hours','source'];

// ===== ENTRY POINTS =====
function doGet(e) { return handleRequest(e); }
function doPost(e) { return handleRequest(e); }

function handleRequest(e) {
  var result;
  try {
    var params = {};
    if (e.postData && e.postData.contents) {
      params = JSON.parse(e.postData.contents);
    } else if (e.parameter) {
      params = e.parameter;
    }
    switch (params.action) {
      case 'login': result = login(params); break;
      case 'getMentorStatus': result = getMentorStatus(params); break;
      case 'checkIn': result = checkIn(params); break;
      case 'checkOut': result = checkOut(params); break;
      case 'markLeave': result = markLeave(params); break;
      case 'getPhoto': result = getPhoto(params); break;
      case 'getMentors': result = getMentors(params); break;
      case 'addMentor': result = addMentor(params); break;
      case 'updateMentorPassword': result = updateMentorPassword(params); break;
      case 'deleteMentor': result = deleteMentor(params); break;
      case 'getTimetable': result = getTimetable(params); break;
      case 'updateTimetable': result = updateTimetable(params); break;
      case 'getAttendanceLog': result = getAttendanceLog(params); break;
      case 'editAttendanceRecord': result = editAttendanceRecord(params); break;
      case 'getReports': result = getReports(params); break;
      default: result = { error: 'Unknown action: ' + params.action };
    }
  } catch (err) {
    result = { error: err.message };
  }
  return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
}

// ===== DATE/TIME NORMALIZERS =====
// Google Sheets often stores our "2026-09-30" and "09:25" text as real
// date/time values. When read back they become Date objects, which broke the
// original string comparisons (find today's row, date filters, month keys) and
// made check-out and computed hours fail. These make every comparison safe by
// coercing any value — Date OR string — to a canonical form in IST.
function ymd_(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (typeof v === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    var ds = new Date(v);
    return isNaN(ds) ? v : Utilities.formatDate(ds, TIMEZONE, 'yyyy-MM-dd');
  }
  var d = new Date(v);
  return isNaN(d) ? '' : Utilities.formatDate(d, TIMEZONE, 'yyyy-MM-dd');
}
function hm_(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v)) {
    var p = v.split(':');
    return (p[0].length < 2 ? '0' + p[0] : p[0]) + ':' + p[1];
  }
  var d = new Date(v);
  return isNaN(d) ? String(v) : Utilities.formatDate(d, TIMEZONE, 'HH:mm');
}
// Normalize a raw attendance row's date/time fields to clean strings for output.
function cleanRecord_(r) {
  r.date = ymd_(r.date);
  r.check_in_time = hm_(r.check_in_time);
  r.check_out_time = hm_(r.check_out_time);
  return r;
}

// ===== SHEET HELPERS =====
function getSheet(name, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) throw new Error('Missing tab: ' + name);
  var width = Math.max(sheet.getLastColumn(), headers.length);
  var firstRow = sheet.getRange(1, 1, 1, width).getValues()[0];
  if (firstRow.every(function (c) { return c === '' || c === null; })) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    return sheet;
  }
  // Back-fill any newly-added expected headers (e.g. mentor_name) so an existing
  // sheet picks up a schema change without a manual edit. Trailing blank cells
  // are ignored so the new header lands right after the last real column.
  var existing = firstRow.map(function (c) { return String(c); });
  while (existing.length && existing[existing.length - 1] === '') existing.pop();
  headers.forEach(function (h) {
    if (existing.indexOf(h) === -1) {
      sheet.getRange(1, existing.length + 1).setValue(h);
      existing.push(h);
    }
  });
  return sheet;
}
function mentorsSheet() { return getSheet('Mentors', MENTOR_HEADERS); }
function timetablesSheet() { return getSheet('Timetables', TIMETABLE_HEADERS); }
function attendanceSheet() { return getSheet('Attendance', ATTENDANCE_HEADERS); }
function dailyHoursSheet() { return getSheet('DailyHours', DAILYHOURS_HEADERS); }

// ── Column-name helpers ──────────────────────────────────────────────────
// These read the sheet's LIVE header row, so columns can be reordered, and new
// columns added, without breaking any write. (This is what lets you drag the
// mentor_name column wherever you like in the sheet.)
function headerRow_(sheet) {
  var width = Math.max(sheet.getLastColumn(), 1);
  return sheet.getRange(1, 1, 1, width).getValues()[0].map(function (c) { return String(c); });
}
function colIndex_(headers, name) { return headers.indexOf(name) + 1; } // 1-based; 0 if absent
function buildRow_(headers, obj) {
  return headers.map(function (h) { return (obj[h] !== undefined && obj[h] !== null) ? obj[h] : ''; });
}
// A mentor's display name, looked up from the Mentors tab by id — so every
// logged row carries a human-readable name alongside the id.
function mentorNameById_(mentorId) {
  var rows = sheetToObjects(mentorsSheet());
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].mentor_id) === String(mentorId)) return rows[i].name;
  }
  return '';
}

// Upsert the single hours tally for a mentor+date. The reports sum every
// DailyHours row, so there must be exactly ONE row per mentor per day —
// otherwise a correction or re-computation would double-count (or go missing).
function setDailyHours_(mentorId, date, hours, source, mentorName) {
  var sheet = dailyHoursSheet();
  var headers = headerRow_(sheet);
  var data = sheet.getDataRange().getValues();
  var mIdx = headers.indexOf('mentor_id');
  var dIdx = headers.indexOf('date');
  var target = ymd_(date);
  var arr = buildRow_(headers, { mentor_id: mentorId, mentor_name: mentorName || '', date: target, hours: hours, source: source });
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][mIdx]) === String(mentorId) && ymd_(data[i][dIdx]) === target) {
      sheet.getRange(i + 1, 1, 1, headers.length).setValues([arr]);
      return;
    }
  }
  sheet.appendRow(arr);
}

function sheetToObjects(sheet) {
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return [];
  var headers = data[0];
  return data.slice(1)
      .filter(function (r) { return r.join('') !== ''; })
      .map(function (row) {
        var obj = {};
        headers.forEach(function (h, i) { obj[h] = row[i]; });
        return obj;
      });
}

function findRowNumber(sheet, colName, value) {
  var data = sheet.getDataRange().getValues();
  var col = data[0].indexOf(colName);
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][col]) === String(value)) return i + 1;
  }
  return -1;
}

// ===== UTIL =====
function todayStr() { return Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd'); }
function nowTimeStr() { return Utilities.formatDate(new Date(), TIMEZONE, 'HH:mm'); }

function hashPassword(pw) {
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, pw, Utilities.Charset.UTF_8);
  return digest.map(function (b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function getOrCreateMentorFolder(mentorName) {
  var parent = DriveApp.getFolderById(DRIVE_FOLDER_ID);
  var existing = parent.getFoldersByName(mentorName);
  if (existing.hasNext()) return existing.next();
  return parent.createFolder(mentorName);
}

function savePhoto(mentorName, dateStr, label, base64Data) {
  var folder = getOrCreateMentorFolder(mentorName);
  var safeName = mentorName.replace(/\s+/g, '-');
  var fileName = dateStr + '_' + label + '_' + safeName + '.jpg';
  var bytes = Utilities.base64Decode(base64Data);
  var blob = Utilities.newBlob(bytes, 'image/jpeg', fileName);
  return folder.createFile(blob).getId();
}

// ===== AUTH =====
function login(p) {
  var mentors = sheetToObjects(mentorsSheet());
  var hash = hashPassword(p.password);
  var match = mentors.filter(function (m) { return m.email === p.email && m.password_hash === hash; })[0];
  if (!match) return { error: 'Invalid email or password' };
  return { mentor: { mentor_id: match.mentor_id, name: match.name, email: match.email, university: match.university } };
}

// ===== ATTENDANCE =====
function getMentorStatus(p) {
  var date = ymd_(p.date || todayStr());
  var rows = sheetToObjects(attendanceSheet());
  var rec = rows.filter(function (r) { return String(r.mentor_id) === String(p.mentor_id) && ymd_(r.date) === date; })[0];
  return { record: rec ? cleanRecord_(rec) : null };
}

// Run fn while holding the script lock, so simultaneous requests are processed
// one at a time (the "queue") and can't corrupt the sheet. The slow Drive
// upload happens BEFORE the lock so the lock is held only briefly.
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function checkIn(p) {
  // Timestamp is taken on the mentor's phone at capture time when provided,
  // so a delayed/retried upload still records the real moment.
  var date = p.client_date ? ymd_(p.client_date) : todayStr();
  var time = p.client_time ? hm_(p.client_time) : nowTimeStr();
  var classes = (p.classes === undefined || p.classes === null || p.classes === '') ? '' : Number(p.classes);
  var mname = mentorNameById_(p.mentor_id) || p.mentor_name || '';
  // How the photo was supplied: a live in-app capture, or an upload from the
  // phone gallery (the fallback a mentor uses if they missed the live photo).
  var method = (p.method === 'uploaded') ? 'uploaded' : 'live';
  var photoId = savePhoto(p.mentor_name, date, 'CheckIn', p.photo_base64);
  return withLock_(function () {
    var sheet = attendanceSheet();
    var headers = headerRow_(sheet);
    var rowNum = findRowNumber(sheet, 'record_id', findExistingRecordId(sheet, p.mentor_id, date));
    if (rowNum === -1) {
      sheet.appendRow(buildRow_(headers, {
        record_id: Utilities.getUuid(), mentor_id: p.mentor_id, mentor_name: mname,
        date: date, check_in_time: time, check_in_photo_id: photoId, status: 'present',
        classes_reported: classes, check_in_method: method
      }));
      return { success: true, check_in_time: time };
    }
    // Already has a row today. If already checked in, treat a repeat as success
    // (idempotent — a retried upload won't create a duplicate).
    var ciCol = colIndex_(headers, 'check_in_time');
    var existing = sheet.getRange(rowNum, ciCol).getValue();
    if (existing) return { success: true, check_in_time: hm_(existing), duplicate: true };
    sheet.getRange(rowNum, ciCol).setValue(time);
    sheet.getRange(rowNum, colIndex_(headers, 'check_in_photo_id')).setValue(photoId);
    if (classes !== '') sheet.getRange(rowNum, colIndex_(headers, 'classes_reported')).setValue(classes);
    var cimCol = colIndex_(headers, 'check_in_method'); if (cimCol) sheet.getRange(rowNum, cimCol).setValue(method);
    var ncCol = colIndex_(headers, 'mentor_name'); if (ncCol) sheet.getRange(rowNum, ncCol).setValue(mname);
    return { success: true, check_in_time: time };
  });
}

function findExistingRecordId(sheet, mentorId, date) {
  var target = ymd_(date);
  var rows = sheetToObjects(sheet);
  var match = rows.filter(function (r) { return String(r.mentor_id) === String(mentorId) && ymd_(r.date) === target; })[0];
  return match ? match.record_id : null;
}

function checkOut(p) {
  var date = p.client_date ? ymd_(p.client_date) : todayStr();
  var time = p.client_time ? hm_(p.client_time) : nowTimeStr();
  var mname = mentorNameById_(p.mentor_id) || p.mentor_name || '';
  var method = (p.method === 'uploaded') ? 'uploaded' : 'live';
  var photoId = savePhoto(p.mentor_name, date, 'CheckOut', p.photo_base64);
  return withLock_(function () {
    var sheet = attendanceSheet();
    var headers = headerRow_(sheet);
    var rowNum = findRowNumber(sheet, 'record_id', findExistingRecordId(sheet, p.mentor_id, date));
    if (rowNum === -1) return { error: 'No check-in found for today' };
    // Idempotent: if already checked out, a retry is a success, not a double.
    var coCol = colIndex_(headers, 'check_out_time');
    var existingOut = sheet.getRange(rowNum, coCol).getValue();
    if (existingOut) return { success: true, check_out_time: hm_(existingOut), duplicate: true };
    sheet.getRange(rowNum, coCol).setValue(time);
    sheet.getRange(rowNum, colIndex_(headers, 'check_out_photo_id')).setValue(photoId);
    var comCol = colIndex_(headers, 'check_out_method'); if (comCol) sheet.getRange(rowNum, comCol).setValue(method);
    var classesReported = sheet.getRange(rowNum, colIndex_(headers, 'classes_reported')).getValue();
    var hours = computeHours(p.mentor_id, date, classesReported);
    sheet.getRange(rowNum, colIndex_(headers, 'computed_hours')).setValue(hours);
    var ncCol = colIndex_(headers, 'mentor_name'); if (ncCol) sheet.getRange(rowNum, ncCol).setValue(mname);
    setDailyHours_(p.mentor_id, date, hours, 'computed', mname);
    return { success: true, check_out_time: time, hours: hours };
  });
}

// Teaching hours for a day = (number of classes) × (minutes per class) ÷ 60.
// The NUMBER of classes now comes from the mentor at check-in (classesReported),
// so ops no longer has to maintain a daily timetable. The class LENGTH defaults
// to 50 minutes, or the mentor's timetable minutes_per_class if one is set.
// If no class count was reported (e.g. a legacy row or an admin correction with
// no count), we fall back to the scheduled count from the timetable.
function computeHours(mentorId, dateStr, classesReported) {
  var target = ymd_(dateStr);
  var versions = sheetToObjects(timetablesSheet())
      .filter(function (t) { return String(t.mentor_id) === String(mentorId) && ymd_(t.effective_from) <= target; })
      .sort(function (a, b) { return ymd_(a.effective_from) < ymd_(b.effective_from) ? 1 : -1; });
  var v = versions[0] || null;

  var minutes = 50;
  if (v && Number(v.minutes_per_class)) minutes = Number(v.minutes_per_class);

  var classes;
  if (classesReported !== undefined && classesReported !== null && classesReported !== '' && !isNaN(Number(classesReported))) {
    classes = Number(classesReported);
  } else if (v) {
    var parts = target.split('-');
    var dayIdx = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).getDay();
    var dayKey = ['sun','mon','tue','wed','thu','fri','sat'][dayIdx] + '_classes';
    classes = Number(v[dayKey] || 0);
  } else {
    classes = 0;
  }
  return Math.round((classes * minutes / 60) * 100) / 100;
}

function markLeave(p) {
  var date = ymd_(p.date || todayStr());
  var mname = mentorNameById_(p.mentor_id) || '';
  return withLock_(function () {
    var sheet = attendanceSheet();
    var headers = headerRow_(sheet);
    var rowNum = findRowNumber(sheet, 'record_id', findExistingRecordId(sheet, p.mentor_id, date));
    if (rowNum !== -1 && sheet.getRange(rowNum, colIndex_(headers, 'check_in_time')).getValue()) {
      return { error: 'Cannot mark leave after check-in' };
    }
    if (rowNum === -1) {
      sheet.appendRow(buildRow_(headers, {
        record_id: Utilities.getUuid(), mentor_id: p.mentor_id, mentor_name: mname,
        date: date, status: 'leave', leave_reason: p.reason, computed_hours: 0
      }));
    } else {
      if (sheet.getRange(rowNum, colIndex_(headers, 'status')).getValue() === 'leave') return { success: true, duplicate: true };
      sheet.getRange(rowNum, colIndex_(headers, 'status')).setValue('leave');
      sheet.getRange(rowNum, colIndex_(headers, 'leave_reason')).setValue(p.reason);
      sheet.getRange(rowNum, colIndex_(headers, 'computed_hours')).setValue(0);
      var ncCol = colIndex_(headers, 'mentor_name'); if (ncCol) sheet.getRange(rowNum, ncCol).setValue(mname);
    }
    setDailyHours_(p.mentor_id, date, 0, 'leave', mname);
    return { success: true };
  });
}

function getPhoto(p) {
  var file = DriveApp.getFileById(p.photo_id);
  var blob = file.getBlob();
  return { base64: Utilities.base64Encode(blob.getBytes()), mimeType: blob.getContentType() };
}

// ===== MENTOR MANAGEMENT =====
function getMentors() {
  return { mentors: sheetToObjects(mentorsSheet()).map(function (m) {
    return { mentor_id: m.mentor_id, name: m.name, email: m.email, university: m.university };
  }) };
}
function addMentor(p) {
  var sheet = mentorsSheet();
  var headers = headerRow_(sheet);
  sheet.appendRow(buildRow_(headers, {
    mentor_id: Utilities.getUuid(), name: p.name, email: p.email,
    password_hash: hashPassword(p.password), university: p.university, created_at: todayStr()
  }));
  return { success: true };
}
function updateMentorPassword(p) {
  var sheet = mentorsSheet();
  var headers = headerRow_(sheet);
  var rowNum = findRowNumber(sheet, 'mentor_id', p.mentor_id);
  if (rowNum === -1) return { error: 'Mentor not found' };
  sheet.getRange(rowNum, colIndex_(headers, 'password_hash')).setValue(hashPassword(p.new_password));
  return { success: true };
}
function deleteMentor(p) {
  var sheet = mentorsSheet();
  var rowNum = findRowNumber(sheet, 'mentor_id', p.mentor_id);
  if (rowNum === -1) return { error: 'Mentor not found' };
  sheet.deleteRow(rowNum);
  return { success: true };
}

// ===== TIMETABLES =====
function getTimetable(p) {
  var versions = sheetToObjects(timetablesSheet())
      .filter(function (t) { return String(t.mentor_id) === String(p.mentor_id); })
      .map(function (t) { t.effective_from = ymd_(t.effective_from); return t; })
      .sort(function (a, b) { return a.effective_from < b.effective_from ? 1 : -1; });
  return { versions: versions };
}
function updateTimetable(p) {
  var sheet = timetablesSheet();
  var headers = headerRow_(sheet);
  sheet.appendRow(buildRow_(headers, {
    timetable_id: Utilities.getUuid(), mentor_id: p.mentor_id, effective_from: ymd_(p.effective_from),
    mon_classes: p.mon_classes, tue_classes: p.tue_classes, wed_classes: p.wed_classes,
    thu_classes: p.thu_classes, fri_classes: p.fri_classes,
    minutes_per_class: p.minutes_per_class, reference_file_id: p.reference_file_id || ''
  }));
  return { success: true };
}

// ===== ATTENDANCE LOG / REPORTS =====
function getAttendanceLog(p) {
  var start = p.start_date ? ymd_(p.start_date) : null;
  var end = p.end_date ? ymd_(p.end_date) : null;
  var rows = sheetToObjects(attendanceSheet())
      .map(cleanRecord_)
      .filter(function (r) {
        var matchMentor = !p.mentor_id || String(r.mentor_id) === String(p.mentor_id);
        var matchStart = !start || r.date >= start;
        var matchEnd = !end || r.date <= end;
        return matchMentor && matchStart && matchEnd;
      });
  return { records: rows };
}

function editAttendanceRecord(p) {
  var sheet = attendanceSheet();
  var headers = headerRow_(sheet);
  var rowNum = findRowNumber(sheet, 'record_id', p.record_id);
  if (rowNum === -1) return { error: 'Record not found' };
  ['check_in_time', 'check_out_time', 'admin_hours_override', 'admin_remark'].forEach(function (key) {
    if (p[key] !== undefined) { var c = colIndex_(headers, key); if (c) sheet.getRange(rowNum, c).setValue(p[key]); }
  });
  // After any edit, recompute the day's hours and keep BOTH the row's
  // computed_hours column and the DailyHours tally in sync, as a single upsert.
  // This is what makes "correct a missed check-out" actually populate the hours,
  // and stops an override from double-counting.
  var rowVals = sheet.getRange(rowNum, 1, 1, headers.length).getValues()[0];
  function cell(name) { var c = colIndex_(headers, name); return c ? rowVals[c - 1] : ''; }
  var mentorId = cell('mentor_id');
  var date = ymd_(cell('date'));
  var status = String(cell('status') || '').toLowerCase();
  var override = cell('admin_hours_override');
  var hasOverride = override !== '' && override !== null && override !== undefined && !isNaN(Number(override));
  var hasCheckIn = cell('check_in_time') !== '' && cell('check_in_time') !== null;
  var hasCheckOut = cell('check_out_time') !== '' && cell('check_out_time') !== null;
  var hours = null;
  if (status === 'leave') hours = 0;
  else if (hasOverride) hours = Number(override);
  else if (hasCheckIn && hasCheckOut) hours = computeHours(mentorId, date, cell('classes_reported'));
  if (hours !== null) {
    var hc = colIndex_(headers, 'computed_hours'); if (hc) sheet.getRange(rowNum, hc).setValue(hours);
    setDailyHours_(mentorId, date, hours, hasOverride ? 'admin_override' : (status === 'leave' ? 'leave' : 'computed'), cell('mentor_name'));
  }
  return { success: true };
}

// ── One-click repair ────────────────────────────────────────────────────
// Recomputes computed_hours AND the DailyHours tally for EVERY attendance row
// from its stored classes_reported (and any admin override / leave). Use this to
// fix rows that logged 0 hours because the class count wasn't recorded at the
// time of check-out. Safe to run repeatedly.
// To run: in the editor, pick RECOMPUTE_ALL_HOURS in the function dropdown → Run.
function cellOf_(headers, row, name) { var c = headers.indexOf(name); return c >= 0 ? row[c] : ''; }
function RECOMPUTE_ALL_HOURS() {
  var sheet = attendanceSheet();
  var headers = headerRow_(sheet);
  var data = sheet.getDataRange().getValues();
  var hc = colIndex_(headers, 'computed_hours');
  var fixed = 0;
  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    if (row.join('') === '') continue;
    var mentorId = cellOf_(headers, row, 'mentor_id');
    var date = ymd_(cellOf_(headers, row, 'date'));
    if (!date) continue;
    var status = String(cellOf_(headers, row, 'status') || '').toLowerCase();
    var override = cellOf_(headers, row, 'admin_hours_override');
    var hasOverride = override !== '' && override !== null && !isNaN(Number(override));
    var hasCheckIn = cellOf_(headers, row, 'check_in_time') !== '' && cellOf_(headers, row, 'check_in_time') !== null;
    var hasCheckOut = cellOf_(headers, row, 'check_out_time') !== '' && cellOf_(headers, row, 'check_out_time') !== null;
    var hours = null;
    if (status === 'leave') hours = 0;
    else if (hasOverride) hours = Number(override);
    else if (hasCheckIn && hasCheckOut) hours = computeHours(mentorId, date, cellOf_(headers, row, 'classes_reported'));
    if (hours !== null && hc) {
      sheet.getRange(i + 1, hc).setValue(hours);
      setDailyHours_(mentorId, date, hours, hasOverride ? 'admin_override' : (status === 'leave' ? 'leave' : 'computed'), cellOf_(headers, row, 'mentor_name'));
      fixed++;
    }
  }
  Logger.log('Recomputed hours for ' + fixed + ' row(s).');
  return 'Recomputed hours for ' + fixed + ' row(s).';
}

function getReports(p) {
  var rows = sheetToObjects(dailyHoursSheet())
      .filter(function (r) { return String(r.mentor_id) === String(p.mentor_id); })
      .map(function (r) { r.date = ymd_(r.date); return r; });
  var lifetime = rows.reduce(function (sum, r) { return sum + Number(r.hours); }, 0);
  var perMonth = {};
  rows.forEach(function (r) {
    var month = String(r.date).slice(0, 7);
    perMonth[month] = (perMonth[month] || 0) + Number(r.hours);
  });
  var start = p.start_date ? ymd_(p.start_date) : null;
  var end = p.end_date ? ymd_(p.end_date) : null;
  var trend = rows
      .filter(function (r) { return (!start || r.date >= start) && (!end || r.date <= end); })
      .map(function (r) { return { date: r.date, hours: Number(r.hours) }; });
  return { lifetime: lifetime, perMonth: perMonth, trend: trend };
}
