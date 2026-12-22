"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var adapter_exports = {};
__export(adapter_exports, {
  SchulportalHessenAdapter: () => SchulportalHessenAdapter
});
module.exports = __toCommonJS(adapter_exports);
var import_node_crypto = require("node:crypto");
var utils = __toESM(require("@iobroker/adapter-core"));
var import_config_validation = require("./config-validation");
var import_dynamic_record_sync = require("./dynamic-record-sync");
var import_id_path_segments = require("./id-path-segments");
var import_portal_dates = require("./portal-dates");
var import_portal_data_requests = require("./portal-data-requests");
var import_portal_diagnostics = require("./portal-diagnostics");
var import_portal_session = require("./portal-session");
var import_portal_school_directory = require("./portal-school-directory");
var import_refresh_coordinator = require("./refresh-coordinator");
var import_portal_parser = require("./portal-parser");
const STUDENTS_BASE = "students";
const INBOX_BASE = "inbox";
const INBOX_CATEGORIES = ["read", "unread"];
const SUBSTITUTION_DAY_ALIASES = { today: "Today", tomorrow: "Tomorrow" };
const ACCOUNT_NAME_STATE = "info.accountName";
const ACCOUNT_PROVENANCE_OBJECT = "info";
const ACCOUNT_TYPE_STATE = "info.accountType";
const ROOT_LAST_ERROR_STATE = "info.lastError";
const RESOURCE_BASES = {
  account: "profile",
  timetable: `${STUDENTS_BASE}.timetable`,
  substitutions: "substitutions",
  calendar: "calendar.portal",
  "school-calendar": "calendar.school",
  lessons: `${STUDENTS_BASE}.lessons`,
  "learning-groups": "learningGroups",
  messages: INBOX_BASE,
  "file-metadata": "files"
};
function getResourceBase(resource) {
  return RESOURCE_BASES[resource];
}
function getSubstitutionIsoDate(value) {
  if (typeof value !== "string") {
    return null;
  }
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/u.exec(value);
  if (!match) {
    return null;
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = /* @__PURE__ */ new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
function isIsoCalendarDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) {
    return false;
  }
  return getSubstitutionIsoDate(`${match[3]}.${match[2]}.${match[1]}`) === value;
}
function getSubstitutionRecordDate(record) {
  return record.format === "json" ? getSubstitutionIsoDate(record.fields.portalDate) : null;
}
function isSubstitutionDayAlias(path) {
  return Object.hasOwn(SUBSTITUTION_DAY_ALIASES, path);
}
function getSubstitutionDayChannel(date, window) {
  return date === window.today ? "today" : date === window.tomorrow ? "tomorrow" : date;
}
function getSubstitutionDayChannelName(path) {
  return isSubstitutionDayAlias(path) ? SUBSTITUTION_DAY_ALIASES[path] : path === "undated" ? "Undated substitutions" : path;
}
function isStringOrTranslated(value) {
  if (typeof value === "string") {
    return true;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const translated = value;
  return typeof translated.en === "string" && Object.values(translated).every((item) => typeof item === "string");
}
function groupDailySubstitutionRows(records, window) {
  const groups = new Map(
    Object.keys(SUBSTITUTION_DAY_ALIASES).map((alias) => [alias, []])
  );
  for (const record of records) {
    const date = getSubstitutionRecordDate(record);
    if (!date) {
      continue;
    }
    const channel = getSubstitutionDayChannel(date, window);
    if (!groups.has(channel)) {
      groups.set(channel, []);
    }
    const columns = record.format === "json" ? record.fields.columns : void 0;
    if (!Array.isArray(columns)) {
      continue;
    }
    const row = {
      period: "",
      class: "",
      substitution: "",
      teacher: "",
      subject: "",
      room: "",
      note: ""
    };
    for (const column of columns) {
      if (typeof column !== "object" || column === null || Array.isArray(column)) {
        continue;
      }
      const pair = column;
      if (typeof pair.header !== "string" || typeof pair.value !== "string") {
        continue;
      }
      const header = (0, import_portal_parser.canonicalPortalColumn)(pair.header);
      if (Object.hasOwn(row, header)) {
        row[header] = pair.value;
      }
    }
    groups.get(channel)?.push(row);
  }
  return groups;
}
const SCHOOL_OPTIONS_CACHE_MS = 6 * 60 * 6e4;
const REFRESH_STATE = "info.refresh";
const ROOT_CONNECTION_STATE = "info.connection";
const ROOT_STATUS_STATE = "info.status";
const ROOT_LAST_UPDATE_STATE = "info.lastUpdate";
const RESOURCE_NAMES = {
  account: "Profile",
  timetable: "Timetable",
  substitutions: "Substitutions",
  calendar: "Portal calendar",
  "school-calendar": "School calendar",
  lessons: "Lessons and assignments",
  "learning-groups": "Learning groups and assessments",
  messages: "Inbox",
  "file-metadata": "Files"
};
const RECORD_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const CHILD_LESSON_SECTION_NAMES = {
  current: "Current lessons",
  assignments: "Assignments",
  history: "History",
  attendance: "Attendance",
  marks: "Marks",
  exams: "Exams",
  other: "Other student data"
};
function getFixedResourceChildPaths(resource, base) {
  const paths = /* @__PURE__ */ new Set(["status", "count", "lastUpdate", "json", "recordIds", "recordPaths", "records"]);
  if (resource === "messages") {
    paths.add("unreadCount");
  }
  if (resource === "substitutions" && base === getResourceBase(resource)) {
    paths.add("dailyJsonDates");
  }
  if (resource === "lessons" && base.endsWith(".lessons")) {
    paths.add("sectionIds");
    for (const section of Object.keys(CHILD_LESSON_SECTION_NAMES)) {
      paths.add(section);
    }
  }
  if (resource === "timetable" && base.endsWith(".timetable")) {
    for (const path of ["today", "tomorrow", "week"]) {
      paths.add(path);
    }
  }
  return [...paths];
}
function getChildLessonSection(record) {
  if (record.format !== "html") {
    return "other";
  }
  if (record.childSection) {
    return record.childSection;
  }
  switch ((0, import_portal_parser.canonicalPortalSection)(record.section)) {
    case "assignments":
      return "assignments";
    case "history":
      return "history";
    case "attendance":
      return "attendance";
    case "marks":
      return "marks";
    case "exams":
      return "exams";
    case "current":
      return "current";
    default:
      return "other";
  }
}
function isProfileRecord(record) {
  return record.format === "json" && record.fields.recordType === "profile";
}
function getProfileFieldValue(records, field) {
  const values = records.flatMap(
    (record) => isProfileRecord(record) && typeof record.fields.label === "string" && typeof record.fields.value === "string" && (0, import_portal_parser.getProfileSummaryField)(record.fields.label) === field ? [record.fields.value] : []
  );
  return values.length === 1 ? values[0] : "";
}
function getAccountType(records) {
  for (const record of records) {
    if (record.format === "json" && record.fields.recordType === "account-type" && (record.fields.type === "parent" || record.fields.type === "student" || record.fields.type === "teacher")) {
      return record.fields.type;
    }
  }
  return "";
}
const PORTAL_SECTION_NAMES = /* @__PURE__ */ new Map([
  ["learningGroups", "Learning groups"],
  ["exams", "Exams"],
  ["assignments", "Lesson folders"],
  ["attendance", "Attendance"],
  ["current", "Current"],
  ["history", "History"],
  ["marks", "Marks"]
]);
function getProfileFieldName(record) {
  if (record.format !== "json" || record.fields.recordType !== "profile" || typeof record.fields.label !== "string") {
    return "Profile field";
  }
  return (0, import_portal_parser.getProfileFieldDisplayName)(record.fields.label) ?? "Profile field";
}
function getReadableRecordName(record) {
  if (record.format === "json" && record.fields.recordType === "profile") {
    const name = getProfileFieldName(record);
    return name === "Profile field" && typeof record.fields.label === "string" ? `${name} \u2014 ${record.fields.label}`.slice(0, 160) : name;
  }
  if (record.format === "json" && record.fields.recordType === "account-type") {
    return "Account type";
  }
  const sectionName = record.format === "html" ? record.childSection ? CHILD_LESSON_SECTION_NAMES[record.childSection] : record.section === "own" ? "Personal timetable" : record.section === "all" ? "Class timetable" : PORTAL_SECTION_NAMES.get((0, import_portal_parser.canonicalPortalSection)(record.section)) ?? record.section : typeof record.fields.name === "string" ? record.fields.name : typeof record.fields.title === "string" ? record.fields.title : typeof record.fields.subject === "string" ? record.fields.subject : typeof record.fields.summary === "string" ? record.fields.summary : typeof record.fields.label === "string" ? record.fields.label : "Portal record";
  const values = record.format === "html" ? record.fields.map((field) => field.text) : [];
  const readableValues = values.map((value) => value.replace(/\s+/gu, " ").trim()).filter((value) => value.length > 0 && !/^[a-f0-9]{24,}$/iu.test(value)).slice(0, 2);
  return [sectionName, ...readableValues].join(" \u2014 ").slice(0, 160);
}
const BERLIN_CALENDAR_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});
function getCalendarEventDates(record) {
  if (record.format !== "json" || typeof record.fields !== "object" || record.fields === null) {
    return null;
  }
  const fields = record.fields;
  const start = getCalendarDateField(fields, "start");
  if (!start) {
    return null;
  }
  const hasEnd = Object.entries(fields).some(
    ([name, value]) => (0, import_portal_parser.canonicalCalendarDateField)(name) === "end" && value !== null && value !== void 0 && !(typeof value === "string" && !value.trim())
  );
  const end = getCalendarDateField(fields, "end");
  if (hasEnd && !end) {
    return null;
  }
  return { start, end, endIsExclusive: fields.end_type === "DATE" };
}
function getCalendarDateField(fields, kind) {
  const values = Object.entries(fields).filter(([name]) => (0, import_portal_parser.canonicalCalendarDateField)(name) === kind).map(([, value]) => value).filter((value) => !(typeof value === "string" && !value.trim()));
  if (values.length === 0 || !values.every((value) => typeof value === "string")) {
    return null;
  }
  const dates = values.map((value) => parseCalendarDate(value, fields[`${kind}_type`], fields[`${kind}_tzid`]));
  if (dates.some((date) => date === null) || new Set(dates).size !== 1) {
    return null;
  }
  return dates[0] ?? null;
}
function parseCalendarDate(value, dateType, timeZone) {
  const trimmed = value.trim();
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(trimmed);
  const compactDate = /^(\d{4})(\d{2})(\d{2})$/u.exec(trimmed);
  if (isoDate || compactDate) {
    if (dateType === "DATE-TIME") {
      return null;
    }
    const [, year2, month2, day2] = isoDate ?? compactDate;
    return isValidCalendarDate(Number(year2), Number(month2), Number(day2)) ? `${year2}-${month2}-${day2}` : null;
  }
  const isoDateTime = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/iu.exec(trimmed);
  const compactDateTime = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/iu.exec(trimmed);
  const dateTime = isoDateTime ?? compactDateTime;
  if (!dateTime || dateType === "DATE") {
    return null;
  }
  const [, year, month, day, hour, minute, second = "0", zone = ""] = dateTime;
  if (!isValidCalendarDate(Number(year), Number(month), Number(day)) || Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) {
    return null;
  }
  if (timeZone !== void 0 && timeZone !== null && typeof timeZone !== "string") {
    return null;
  }
  const timeZoneName = typeof timeZone === "string" ? timeZone : "";
  const isUtc = /^(?:UTC|ETC\/UTC|GMT)$/iu.test(timeZoneName);
  const berlinLocal = !timeZoneName || timeZoneName === "Europe/Berlin";
  if (!zone && berlinLocal) {
    return `${year}-${month}-${day}`;
  }
  if (!zone && !isUtc) {
    return null;
  }
  const normalizedValue = isoDateTime ? `${trimmed.replace(/([+-]\d{2})(\d{2})$/u, "$1:$2")}${!zone && isUtc ? "Z" : ""}` : `${year}-${month}-${day}T${hour}:${minute}:${second}${zone || "Z"}`;
  const instant = Date.parse(normalizedValue);
  if (!Number.isFinite(instant)) {
    return null;
  }
  const parts = Object.fromEntries(
    BERLIN_CALENDAR_FORMATTER.formatToParts(instant).map((part) => [part.type, part.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}
function isValidCalendarDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1) {
    return false;
  }
  const days = [
    31,
    year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31
  ];
  return day <= (days[month - 1] ?? 0);
}
function isCurrentCalendarEvent(record, today) {
  const dates = getCalendarEventDates(record);
  if (!dates || dates.end !== null && dates.end < dates.start) {
    return false;
  }
  if (!dates.end) {
    return dates.start >= today;
  }
  return dates.endIsExclusive ? dates.end > today : dates.end >= today;
}
function isCompactRecordResource(resource) {
  return resource === "calendar" || resource === "school-calendar" || resource === "file-metadata";
}
function getReadableRecordPathName(resource, record) {
  const name = getReadableRecordName(record);
  if (resource === "calendar" || resource === "school-calendar") {
    const dates = getCalendarEventDates(record);
    if (!dates) {
      throw new Error("Calendar record is missing a readable start date");
    }
    return `${dates.start}-${name}`;
  }
  if (resource === "account") {
    return `field-${getProfileFieldName(record)}`;
  }
  return name;
}
function serializePendingRecordMetadata(metadata) {
  return JSON.stringify(
    Object.fromEntries(
      [...metadata].map(([sourceId, recordMetadata]) => [
        sourceId,
        {
          ...recordMetadata.name === void 0 ? {} : { name: recordMetadata.name },
          ...recordMetadata.appliedPath === void 0 ? {} : { appliedPath: recordMetadata.appliedPath },
          fields: Object.fromEntries(recordMetadata.fields)
        }
      ])
    )
  );
}
const SAFE_READABLE_PATH_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SAFE_READABLE_RECORD_PATH_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*$/;
function getSubstitutionRecordPaths(records, window) {
  const entriesByChannel = /* @__PURE__ */ new Map();
  for (const record of records) {
    const sourceId = (0, import_dynamic_record_sync.toSafeDynamicRecordId)(record.id);
    const date = getSubstitutionRecordDate(record);
    const parentChannel = date ? getSubstitutionDayChannel(date, window) : "undated";
    const entries = entriesByChannel.get(parentChannel) ?? [];
    entries.push({ sourceId, displayName: "portal-record" });
    entriesByChannel.set(parentChannel, entries);
  }
  const paths = /* @__PURE__ */ new Map();
  for (const [parentChannel, entries] of entriesByChannel) {
    for (const [sourceId, segment] of (0, import_id_path_segments.allocateIdPathSegments)(entries)) {
      paths.set(sourceId, `${parentChannel}.${segment}`);
    }
  }
  return paths;
}
function getCurrentSubstitutionRecordPath(paths, record) {
  if (paths.some((path, index) => {
    const previousPath = paths[index - 1];
    return previousPath !== void 0 && path < previousPath;
  })) {
    return paths[0];
  }
  const relativePath = paths.find((path) => {
    const root = path.split(".")[0];
    return root === "undated" || isSubstitutionDayAlias(root);
  });
  if (relativePath) {
    return relativePath;
  }
  const date = getSubstitutionRecordDate(record);
  return (date ? paths.find((path) => path.startsWith(`${date}.`)) : void 0) ?? paths[0];
}
function allocateSegmentsWithReservations(entries, reservations) {
  const fixedReservations = reservations.filter(({ fixed }) => fixed);
  const fixedEntries = fixedReservations.map(({ path }, index) => ({
    sourceId: `!fixed-${index}-${path.toLowerCase()}`,
    displayName: path.toLowerCase()
  }));
  const baseline = (0, import_id_path_segments.allocateIdPathSegments)([...entries, ...fixedEntries]);
  const reservedPaths = [
    ...new Set(
      reservations.map(({ ownerId, path, fixed }) => ({ ownerId, path: path.toLowerCase(), fixed })).filter(
        ({ ownerId, path, fixed }) => SAFE_READABLE_PATH_PATTERN.test(path) && (fixed || baseline.get(ownerId)?.toLowerCase() !== path)
      ).map(({ path }) => path)
    )
  ].sort();
  if (reservedPaths.length === 0) {
    return new Map(entries.map(({ sourceId }) => [sourceId, baseline.get(sourceId)]));
  }
  const reservedEntries = reservedPaths.map((path, index) => ({
    sourceId: `!reserved-${index}-${path}`,
    displayName: path
  }));
  const allocated = (0, import_id_path_segments.allocateIdPathSegments)([...entries, ...reservedEntries]);
  return new Map(entries.map(({ sourceId }) => [sourceId, allocated.get(sourceId)]));
}
function isTimetablePeriodHeader(header) {
  return (0, import_portal_parser.canonicalPortalColumn)(header) === "period";
}
function getVerifiedTimetablePeriodNumber(value) {
  const normalized = value.replace(/\s+/gu, " ").trim();
  const match = /^\s*(\d{1,2})\.?$/u.exec(normalized) ?? /^\s*(\d{1,2})(?:(?:\s*\(\s*((?:[01]?\d|2[0-3]):[0-5]\d)\s*[-–—]\s*((?:[01]?\d|2[0-3]):[0-5]\d)\s*\))|(?:\s+((?:[01]?\d|2[0-3]):[0-5]\d)\s*[-–—]\s*((?:[01]?\d|2[0-3]):[0-5]\d)(?:\s+(\d{1,2})\.?)?))?$/u.exec(
    normalized
  );
  if (!match) {
    return null;
  }
  const period = Number(match[1]);
  if (!Number.isSafeInteger(period) || period < 1 || match[6] !== void 0 && Number(match[6]) !== period) {
    return null;
  }
  const startTime = match[2] ?? match[4];
  const endTime = match[3] ?? match[5];
  if (startTime && endTime) {
    const [startHour, startMinute] = startTime.split(":").map(Number);
    const [endHour, endMinute] = endTime.split(":").map(Number);
    if (startHour === void 0 || startMinute === void 0 || endHour === void 0 || endMinute === void 0 || startHour * 60 + startMinute >= endHour * 60 + endMinute) {
      return null;
    }
  }
  return String(period);
}
function getVerifiedTimetablePeriodTimes(value) {
  const normalized = value.replace(/\s+/gu, " ").trim();
  if (getVerifiedTimetablePeriodNumber(normalized) === null) {
    return null;
  }
  const match = /((?:[01]?\d|2[0-3]):[0-5]\d)\s*[-–—]\s*((?:[01]?\d|2[0-3]):[0-5]\d)/u.exec(normalized);
  return match?.[1] && match[2] ? { startTime: match[1], endTime: match[2] } : null;
}
function getRecordTimetablePeriod(record) {
  if (record.format !== "html") {
    return null;
  }
  const periodFields = record.fields.filter(
    (field2) => typeof field2.header === "string" && isTimetablePeriodHeader(field2.header)
  );
  if (periodFields.length !== 1) {
    return null;
  }
  const [field] = periodFields;
  if (!field) {
    return null;
  }
  const number = getVerifiedTimetablePeriodNumber(field.text);
  return number === null ? null : { field, number };
}
function getTimetableLessonIds(records) {
  const occurrences = /* @__PURE__ */ new Map();
  return records.map((record, index) => {
    const period = getRecordTimetablePeriod(record);
    if (period !== null) {
      const base = period.number.padStart(2, "0");
      const occurrence = (occurrences.get(base) ?? 0) + 1;
      occurrences.set(base, occurrence);
      return occurrence === 1 ? base : `${base}_${occurrence}`;
    }
    return `lesson_${String(index + 1).padStart(2, "0")}`;
  });
}
function getFieldId(label, index, usedIds) {
  const base = (0, import_portal_parser.normalizePortalLabel)(label).replace(/[^a-z0-9]+/gu, "_").replace(/^_+|_+$/gu, "").slice(0, 64).replace(/_+$/gu, "") || `column_${String(index + 1).padStart(2, "0")}`;
  let suffix = 1;
  let candidate = base;
  while (usedIds.has(candidate)) {
    suffix++;
    candidate = `${base.slice(0, 64 - String(suffix).length - 1)}_${suffix}`;
  }
  usedIds.add(candidate);
  return candidate;
}
const KNOWN_ENGLISH_COLUMN_HEADERS = /* @__PURE__ */ new Set([
  "additional information",
  "class",
  "course",
  "date",
  "day",
  "excused",
  "lesson details",
  "note",
  "other school event",
  "period",
  "present",
  "room",
  "subject",
  "substitution",
  "teacher",
  "weekday",
  "assessment",
  "course name",
  "description",
  "end",
  "end time",
  "entry",
  "homework",
  "item",
  "lesson",
  "mark",
  "name",
  "start",
  "start time",
  "time",
  "title",
  "topic"
]);
function getColumnDescriptor(header, index, value, usedIds, previousIds) {
  const key = (0, import_portal_parser.canonicalPortalColumn)(header ?? "");
  const knownName = header && KNOWN_ENGLISH_COLUMN_HEADERS.has(key) ? (0, import_portal_parser.normalizePortalHeader)(header) === key ? header.trim() : `${key[0].toUpperCase()}${key.slice(1)}` : void 0;
  const name = knownName ?? `Column ${index + 1}`;
  const columnId = `column_${String(index + 1).padStart(2, "0")}`;
  const id = getFieldId(knownName ?? columnId, index, usedIds);
  const previousId = getFieldId(header?.trim() ? header : columnId, index, previousIds);
  return { id, previousId, name, value, type: "string", role: "text" };
}
function getRecordFieldDescriptors(record, resource) {
  const usedIds = /* @__PURE__ */ new Set();
  if (record.format === "html") {
    const previousIds2 = /* @__PURE__ */ new Set();
    const timetablePeriod = resource === "timetable" ? getRecordTimetablePeriod(record) : null;
    return record.fields.flatMap((field, index) => {
      const isPeriodField = resource === "timetable" && field.header !== null && isTimetablePeriodHeader(field.header);
      const value = isPeriodField ? timetablePeriod?.field === field ? timetablePeriod.number : null : field.text;
      return typeof value === "string" ? [getColumnDescriptor(field.header, index, value, usedIds, previousIds2)] : [];
    });
  }
  const descriptors = Object.entries(record.fields).map(([key, value], index) => {
    let stateValue;
    let type;
    let role;
    if (value === null) {
      stateValue = "null";
      type = "string";
      role = "json";
    } else if (typeof value === "string") {
      stateValue = value;
      type = "string";
      role = "text";
    } else if (typeof value === "boolean") {
      stateValue = value;
      type = "boolean";
      role = "indicator";
    } else if (typeof value === "number" && Number.isFinite(value)) {
      stateValue = value;
      type = "number";
      role = "value";
    } else {
      const serialized = JSON.stringify(value);
      if (typeof serialized !== "string") {
        throw new Error("Invalid JSON record field");
      }
      stateValue = serialized;
      type = "string";
      role = "json";
    }
    return {
      id: getFieldId(key, index, usedIds),
      name: key,
      value: stateValue,
      type,
      role
    };
  });
  const columns = resource === "substitutions" ? record.fields.columns : void 0;
  if (!Array.isArray(columns)) {
    return descriptors;
  }
  const previousIds = new Set(usedIds);
  columns.forEach((column, index) => {
    if (typeof column !== "object" || column === null || Array.isArray(column)) {
      return;
    }
    const columnRecord = column;
    if (typeof columnRecord.value !== "string") {
      return;
    }
    const header = typeof columnRecord.header === "string" ? columnRecord.header : null;
    descriptors.push(getColumnDescriptor(header, index, columnRecord.value, usedIds, previousIds));
  });
  return descriptors;
}
function getRecordDateFields(record) {
  if (record.format !== "html") {
    return null;
  }
  const fields = record.fields.filter(
    (field) => typeof field.header === "string" && (0, import_portal_parser.isTimetableDateHeader)(field.header)
  );
  return fields.length > 0 ? fields.map((field) => field.text) : null;
}
function hasExplicitDateSyntax(value) {
  return /\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/u.test(value);
}
function getExplicitDate(value) {
  const iso = value.match(/(?:^|\D)(\d{4})-(\d{2})-(\d{2})(?:$|\D)/u);
  const european = value.match(/(?:^|\D)(\d{1,2})\.(\d{1,2})\.(\d{4})(?:$|\D)/u);
  const parts = iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])] : european ? [Number(european[3]), Number(european[2]), Number(european[1])] : null;
  if (!parts) {
    return null;
  }
  const [year, month, day] = parts;
  const date = /* @__PURE__ */ new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
function getDateWeekday(date) {
  const dayIndex = (/* @__PURE__ */ new Date(`${date}T00:00:00.000Z`)).getUTCDay();
  return import_portal_parser.TIMETABLE_WEEKDAY_IDS[(dayIndex + 6) % 7];
}
function getNextWeekdayDate(today, weekday) {
  const start = /* @__PURE__ */ new Date(`${today}T00:00:00.000Z`);
  const startIndex = (start.getUTCDay() + 6) % 7;
  const targetIndex = import_portal_parser.TIMETABLE_WEEKDAY_IDS.indexOf(weekday);
  start.setUTCDate(start.getUTCDate() + (targetIndex - startIndex + 7) % 7);
  return `${start.getUTCFullYear().toString().padStart(4, "0")}-${String(start.getUTCMonth() + 1).padStart(2, "0")}-${String(start.getUTCDate()).padStart(2, "0")}`;
}
function getRecordTimetableDate(record, today) {
  const contextualWeekday = record.context?.timetableWeekday ? (0, import_portal_parser.normalizeTimetableWeekday)(record.context.timetableWeekday) : null;
  if (contextualWeekday) {
    return getNextWeekdayDate(today, contextualWeekday);
  }
  const dateFields = getRecordDateFields(record);
  if (!dateFields) {
    return null;
  }
  const explicitDates = [];
  const weekdays = [];
  for (const value of dateFields) {
    const date = getExplicitDate(value);
    const weekday2 = (0, import_portal_parser.normalizeTimetableWeekday)(value);
    if (!date && hasExplicitDateSyntax(value) || !date && !weekday2) {
      return null;
    }
    if (date) {
      explicitDates.push(date);
    }
    if (weekday2) {
      weekdays.push(weekday2);
    }
  }
  if (explicitDates.length > 0) {
    const date = explicitDates[0];
    if (explicitDates.some((value) => value !== date) || weekdays.some((value) => value !== getDateWeekday(date))) {
      return null;
    }
    return date < today ? getNextWeekdayDate(today, getDateWeekday(date)) : date;
  }
  const weekday = weekdays[0];
  if (!weekday || weekdays.some((value) => value !== weekday)) {
    return null;
  }
  return getNextWeekdayDate(today, weekday);
}
function groupTimetableRecords(records, today) {
  const week = {
    monday: [],
    tuesday: [],
    wednesday: [],
    thursday: [],
    friday: [],
    saturday: [],
    sunday: []
  };
  const buckets = { today: [], tomorrow: [], week };
  const start = (/* @__PURE__ */ new Date(`${today}T00:00:00.000Z`)).getTime();
  for (const record of records) {
    const date = getRecordTimetableDate(record, today);
    if (!date) {
      return null;
    }
    const offset = Math.floor(((/* @__PURE__ */ new Date(`${date}T00:00:00.000Z`)).getTime() - start) / 864e5);
    if (offset < 0 || offset >= import_portal_parser.TIMETABLE_WEEKDAY_IDS.length) {
      continue;
    }
    buckets.week[getDateWeekday(date)].push(record);
    if (offset === 0) {
      buckets.today.push(record);
    } else if (offset === 1) {
      buckets.tomorrow.push(record);
    }
  }
  return buckets;
}
function parseTimetableClockTime(value) {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim();
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/u.exec(normalized);
  if (!match) {
    return null;
  }
  return { value: normalized, minutes: Number(match[1]) * 60 + Number(match[2]) };
}
function getTimetableClockTime(record, fieldId) {
  if (record.format !== "html") {
    return parseTimetableClockTime(record.fields[fieldId]);
  }
  const fieldHeader = fieldId.replace(/_/gu, " ");
  const explicitField = record.fields.find(
    (field) => field.header && (0, import_portal_parser.canonicalPortalColumn)(field.header) === fieldHeader
  );
  if (explicitField) {
    return parseTimetableClockTime(explicitField.text);
  }
  const period = getRecordTimetablePeriod(record);
  const times = period ? getVerifiedTimetablePeriodTimes(period.field.text) : null;
  return parseTimetableClockTime(fieldId === "start_time" ? times?.startTime : times?.endTime);
}
function getTimetableSchoolHours(records) {
  let earliestStart = null;
  let latestEnd = null;
  for (const record of records) {
    const start = getTimetableClockTime(record, "start_time");
    if (start && (!earliestStart || start.minutes < earliestStart.minutes)) {
      earliestStart = start;
    }
    const end = getTimetableClockTime(record, "end_time");
    if (end && (!latestEnd || end.minutes > latestEnd.minutes)) {
      latestEnd = end;
    }
  }
  return { schoolStart: earliestStart?.value ?? "", schoolEnd: latestEnd?.value ?? "" };
}
function isChildLessonSectionId(value) {
  return Object.prototype.hasOwnProperty.call(CHILD_LESSON_SECTION_NAMES, value);
}
class CredentialUnavailableError extends Error {
  constructor() {
    super("Credential unavailable");
    this.name = "CredentialUnavailableError";
  }
}
class SchulportalHessenAdapter extends utils.Adapter {
  refreshCoordinator = new import_refresh_coordinator.RefreshCoordinator();
  activeSessions = /* @__PURE__ */ new Set();
  refreshTimer;
  activeRefresh = null;
  schoolOptionsCache = null;
  schoolOptionsPromise = null;
  schoolSearchAbort = new AbortController();
  authFailure = null;
  nextAuthAttemptAt = 0;
  portalRefreshEnabled = false;
  unloading = false;
  /**
   * Construct the adapter instance.
   *
   * @param options Optional ioBroker adapter options.
   */
  constructor(options = {}) {
    super({ ...options, name: "schulportal-hessen" });
    this.on("ready", this.onReady.bind(this));
    this.on("message", this.onMessage.bind(this));
    this.on("stateChange", this.onStateChange.bind(this));
    this.on("unload", this.onUnload.bind(this));
  }
  onMessage(message) {
    if (this.unloading || !message.callback) {
      return;
    }
    if (message.command === "getHealth") {
      this.sendTo(message.from, message.command, this.getHealth(), message.callback);
      return;
    }
    if (message.command !== "searchSchools") {
      return;
    }
    const callback = message.callback;
    const payload = typeof message.message === "object" && message.message !== null ? message.message : {};
    const query = payload.query;
    const selectedId = typeof payload.selectedSchoolId === "string" ? payload.selectedSchoolId : this.config.schoolId;
    const fallback = () => (0, import_portal_school_directory.searchSchoolOptions)(this.schoolOptionsCache?.options ?? [], "", selectedId);
    this.log.debug(
      `Admin requested school search (query length: ${typeof query === "string" ? query.trim().length : 0}).`
    );
    void this.getSchoolOptions().then((options) => {
      if (this.unloading) {
        return [];
      }
      const matches = (0, import_portal_school_directory.searchSchoolOptions)(options, query, selectedId);
      this.log.debug(`School directory search returned ${matches.length} result(s).`);
      return matches;
    }).catch(() => {
      if (!this.unloading) {
        this.log.warn("Unable to complete the public Schulportal school search.");
      }
      return fallback();
    }).then((matches) => {
      if (!this.unloading) {
        this.sendTo(message.from, message.command, matches, callback);
      }
    }).catch(() => {
      if (!this.unloading) {
        this.log.warn("Unable to send the school search response.");
      }
    });
  }
  recordAuthFailure(kind) {
    const now = Date.now();
    if (this.authFailure?.kind !== kind) {
      this.authFailure = { kind, since: now, count: 1 };
    } else {
      this.authFailure.count++;
    }
    if (kind === "loginRejected" && this.authFailure.count >= 2) {
      this.nextAuthAttemptAt = now + Math.min(15 * 6e4, 6e4 * 2 ** Math.min(this.authFailure.count - 2, 4));
    }
  }
  clearAuthFailure() {
    this.authFailure = null;
    this.nextAuthAttemptAt = 0;
  }
  getHealth() {
    const failure = this.authFailure;
    if (!failure || Date.now() - failure.since < 6e4 || failure.kind === "loginRejected" && failure.count < 2) {
      return { findings: [] };
    }
    return {
      findings: [
        {
          check: failure.kind,
          severity: "error",
          lens: "config",
          title: { en: "Schulportal authentication", de: "Schulportal-Anmeldung" },
          message: failure.kind === "loginRejected" ? {
            en: "The Schulportal repeatedly rejected authentication. Verify the configured account and school.",
            de: "Das Schulportal hat die Anmeldung wiederholt abgelehnt. Bitte das konfigurierte Konto und die Schule pr\xFCfen."
          } : {
            en: "The configured credential is missing or invalid. Check the instance configuration.",
            de: "Die konfigurierte Zugangsinformation fehlt oder ist ung\xFCltig. Bitte die Instanzkonfiguration pr\xFCfen."
          }
        }
      ]
    };
  }
  async getSchoolOptions() {
    if (this.schoolOptionsCache && this.schoolOptionsCache.expiresAt > Date.now()) {
      return this.schoolOptionsCache.options;
    }
    if (this.schoolOptionsPromise) {
      return this.schoolOptionsPromise;
    }
    const request = (0, import_portal_school_directory.fetchSchoolOptions)(fetch, this.schoolSearchAbort.signal).then((options) => {
      if (!this.unloading) {
        this.schoolOptionsCache = { expiresAt: Date.now() + SCHOOL_OPTIONS_CACHE_MS, options };
      }
      return options;
    });
    this.schoolOptionsPromise = request;
    try {
      return await request;
    } finally {
      if (this.schoolOptionsPromise === request) {
        this.schoolOptionsPromise = null;
      }
    }
  }
  async onReady() {
    const configErrors = (0, import_config_validation.validateAdapterConfig)(this.config);
    const recoverableSchoolSearchConfig = (0, import_config_validation.hasOnlyRecoverableSchoolSearchErrors)(configErrors);
    if (configErrors.length > 0 && !recoverableSchoolSearchConfig) {
      if (await this.getObjectAsync(ACCOUNT_PROVENANCE_OBJECT)) {
        await this.reconcileAccountIdentity();
      }
      this.log.error(`Invalid adapter configuration: ${configErrors.join("; ")}`);
      this.terminate("Invalid adapter configuration", utils.EXIT_CODES.INVALID_ADAPTER_CONFIG);
      return;
    }
    try {
      await this.createObjectTree();
      await this.reconcileAccountIdentity();
      if (this.unloading) {
        return;
      }
      await this.subscribeStatesAsync(REFRESH_STATE);
      if (recoverableSchoolSearchConfig) {
        const code = configErrors.includes(import_config_validation.RECOVERABLE_SCHOOL_ID_ERROR) ? "invalid-school-id" : "account-config-incomplete";
        await this.setInvalidConfigStatus(code);
        return;
      }
      if (!this.hasConfiguredAccount()) {
        await this.setNotConfiguredStatus();
        return;
      }
      this.portalRefreshEnabled = true;
      await this.requestRefresh().catch(() => this.log.warn("Initial portal refresh failed."));
    } catch {
      this.log.error("Adapter initialization failed.");
      this.terminate("Adapter initialization failed", utils.EXIT_CODES.ADAPTER_REQUESTED_TERMINATION);
    }
  }
  async createObjectTree() {
    const configured = this.hasConfiguredAccount();
    const accountStatus = configured ? "not-updated" : "not-configured";
    await this.ensureChannel("info", "Adapter information");
    await this.ensureState(ROOT_CONNECTION_STATE, "Account connected", "boolean", "indicator.connected", false);
    await this.ensureState(
      ROOT_STATUS_STATE,
      "Overall status",
      "string",
      "text",
      configured ? "initializing" : "not-configured"
    );
    await this.ensureState(ACCOUNT_NAME_STATE, "Account display name", "string", "text", "");
    await this.setAckState(ACCOUNT_NAME_STATE, this.config.accountName?.trim() ?? "");
    await this.ensureState(ACCOUNT_TYPE_STATE, "Account type", "string", "text", "");
    await this.ensureTimestampState(ROOT_LAST_UPDATE_STATE, "Last successful data update");
    await this.ensureState(REFRESH_STATE, "Refresh now", "boolean", "button", false, void 0, true);
    await this.ensureState(ROOT_LAST_ERROR_STATE, "Last safe error code", "string", "text", "");
    await this.ensureChannel("profile", "Profile");
    await this.ensureState("profile.name", "Name", "string", "text", "");
    await this.ensureState("profile.school", "School", "string", "text", "");
    await this.ensureChannel("calendar", "Calendar");
    await this.ensureChannel(INBOX_BASE, "Inbox");
    await this.ensureChannel(STUDENTS_BASE, "Students");
    for (const resource of Object.keys(RESOURCE_NAMES)) {
      await this.createResourceTree(resource, accountStatus, void 0, void 0, resource !== "timetable");
    }
  }
  /**
   * Keep account provenance in object native metadata, never in a public state or the logs.
   *
   * @param username Resolved login, if currently available.
   */
  async reconcileAccountIdentity(username) {
    const object = await this.getObjectAsync(ACCOUNT_PROVENANCE_OBJECT);
    if (this.unloading) {
      return;
    }
    if (object?.type !== "channel") {
      throw new Error("Missing account provenance object");
    }
    const previous = object.native.portalAccountProvenance;
    const salt = typeof previous?.salt === "string" && /^[a-f0-9]{64}$/u.test(previous.salt) ? previous.salt : (0, import_node_crypto.randomBytes)(32).toString("hex");
    const fingerprint = (...values) => (0, import_node_crypto.createHash)("sha256").update(JSON.stringify([salt, ...values])).digest("hex");
    const config = this.hasConfiguredAccount() ? fingerprint(this.config.schoolId, this.config.credentialId) : "";
    const login = username === void 0 ? void 0 : fingerprint(config, username);
    const changed = !previous || previous.config !== config || login !== void 0 && previous.login !== login;
    if (changed) {
      this.clearAuthFailure();
      await this.invalidateAccountValues();
    }
    if (this.unloading) {
      return;
    }
    await this.extendObjectAsync(ACCOUNT_PROVENANCE_OBJECT, {
      native: {
        portalAccountProvenance: { salt, config, login: login ?? (changed ? "" : previous?.login ?? "") }
      }
    });
  }
  /** Invalidate current values only; retain objects, custom settings and history. */
  async invalidateAccountValues() {
    const prefix = `${this.namespace}.`;
    const { rows } = await this.getObjectListAsync({ startkey: prefix, endkey: `${prefix}\uFFFF` });
    const objects = new Map(rows.map((row) => [row.id, row.value]));
    for (const { id, value: object } of rows) {
      if (this.unloading) {
        return;
      }
      if (object.type !== "state" || !id.startsWith(prefix)) {
        continue;
      }
      const local = id.slice(prefix.length);
      const field = local.split(".").at(-1);
      const inResource = Object.values(RESOURCE_BASES).some((base) => local.startsWith(`${base}.`)) || local.startsWith("students.");
      const summary = local === ACCOUNT_TYPE_STATE || local === ROOT_LAST_UPDATE_STATE;
      if (!inResource && !summary) {
        continue;
      }
      if (typeof object.native?.portalRecordFieldDisplayName === "string") {
        await this.setStateAsync(local, { val: null, ack: true });
        continue;
      }
      const defaults = {
        status: "not-updated",
        count: 0,
        unreadCount: 0,
        lastUpdate: 0,
        json: "[]",
        lessonCount: 0,
        hasLessons: false,
        schoolStart: "",
        schoolEnd: "",
        name: "",
        school: "",
        id: "",
        accountType: "",
        recordIds: "[]",
        recordPaths: "{}",
        pathMapping: "{}",
        pendingTimetablePaths: "{}",
        pendingRecordFieldMetadata: "{}",
        dailyJsonDates: "[]",
        sectionIds: "[]"
      };
      if (!field || !Object.hasOwn(defaults, field)) {
        continue;
      }
      const expected = defaults[field];
      const fixedBase = Object.values(RESOURCE_BASES).some((base) => local === `${base}.${field}`) || INBOX_CATEGORIES.some((category) => local === `${INBOX_BASE}.${category}.${field}`);
      const student = local.startsWith("students.") ? local.split(".")[1] : void 0;
      const generatedLegacyParent = student !== void 0 && typeof objects.get(`${prefix}students.${student}`)?.native?.portalChildDisplayName === "string";
      const ownLegacy = object.from === `system.adapter.${this.namespace}` && (generatedLegacyParent || local.startsWith("substitutions.") || local.startsWith("students."));
      const legacyDefault = field === "status" ? typeof object.common.def === "string" : object.common.def === expected;
      if (object.native?.portalGeneratedState === true || (fixedBase || summary || ownLegacy) && Object.keys(object.native ?? {}).length === 0 && object.common.read === true && object.common.write === false && legacyDefault && object.common.type === typeof expected) {
        await this.setAckState(local, expected);
      }
    }
  }
  hasConfiguredAccount() {
    return Boolean(this.config.schoolId && this.config.credentialId);
  }
  getBerlinToday() {
    return (0, import_portal_dates.getPortalDateWindow)().today;
  }
  async setInvalidConfigStatus(code) {
    if (this.unloading) {
      return;
    }
    await this.setAckState(ROOT_CONNECTION_STATE, false);
    await this.setAckState(ROOT_STATUS_STATE, "invalid-config");
    await this.setAckState(ROOT_LAST_ERROR_STATE, code);
    for (const resource of Object.keys(RESOURCE_NAMES)) {
      await this.setResourceStatus(resource, "invalid-config");
    }
  }
  async setNotConfiguredStatus() {
    if (this.unloading) {
      return;
    }
    await this.setAckState(ROOT_CONNECTION_STATE, false);
    await this.setAckState(ROOT_STATUS_STATE, "not-configured");
    await this.setAckState(ROOT_LAST_ERROR_STATE, "");
    for (const resource of Object.keys(RESOURCE_NAMES)) {
      await this.setResourceStatus(resource, "not-configured");
    }
  }
  async setResourceStatus(resource, status) {
    await this.setAckState(`${getResourceBase(resource)}.status`, status);
    if (resource === "messages") {
      for (const category of INBOX_CATEGORIES) {
        await this.setAckState(`${INBOX_BASE}.${category}.status`, status);
      }
    }
  }
  async commitAccountSummary(records) {
    await this.setAckState(ACCOUNT_TYPE_STATE, getAccountType(records));
    await this.setAckState("profile.name", getProfileFieldValue(records, "name"));
    await this.setAckState("profile.school", getProfileFieldValue(records, "school"));
  }
  async createResourceTree(resource, initialStatus, base = getResourceBase(resource), name = RESOURCE_NAMES[resource], includeDataStates = true) {
    await this.ensureChannel(base, name);
    await this.ensureState(`${base}.status`, "Data area status", "string", "text", initialStatus);
    if (!includeDataStates) {
      return;
    }
    await this.ensureState(`${base}.count`, "Record count", "number", "value", 0);
    if (resource === "messages") {
      await this.ensureState(`${base}.unreadCount`, "Unread message count", "number", "value", 0);
    }
    await this.ensureTimestampState(`${base}.lastUpdate`, "Last successful data update");
    await this.ensureState(`${base}.json`, "Complete data (JSON)", "string", "json", "[]");
    if (resource === "messages" && base === INBOX_BASE) {
      for (const category of INBOX_CATEGORIES) {
        const categoryBase = `${INBOX_BASE}.${category}`;
        const categoryName = category === "read" ? "Read messages" : "Unread messages";
        await this.createResourceTree("messages", "not-updated", categoryBase, categoryName, true);
      }
      return;
    }
    await this.ensureState(`${base}.recordIds`, "Internal record manifest (JSON)", "string", "json", "[]");
    await this.ensureState(`${base}.recordPaths`, "Internal record path mapping (JSON)", "string", "json", "{}");
    if (resource === "substitutions" && base === getResourceBase(resource)) {
      await this.ensureState(
        `${base}.dailyJsonDates`,
        "Internal daily substitution JSON date manifest (JSON)",
        "string",
        "json",
        "[]"
      );
    }
  }
  async ensureChannel(id, name) {
    await this.ensureObject(id, { type: "channel", common: { name }, native: { portalGeneratedChannel: true } });
  }
  async ensureChildChannel(id, name, legacyObjectId) {
    const existing = await this.getObjectAsync(id);
    if (!existing) {
      const legacyObject = legacyObjectId ? await this.getObjectAsync(legacyObjectId) : null;
      const legacyName = legacyObject?.common.name;
      const generatedLegacyName = legacyObject?.native?.portalChildDisplayName;
      const objectName = typeof legacyName === "string" && typeof generatedLegacyName === "string" && legacyName !== generatedLegacyName ? legacyName : name;
      await this.setObjectNotExistsAsync(id, {
        type: "channel",
        common: { name: objectName },
        native: { portalChildDisplayName: name }
      });
      return;
    }
    if (!this.isOwnedChildChannel(id, existing)) {
      throw new Error("Unowned student channel collision");
    }
    const updatedName = (0, import_dynamic_record_sync.getGeneratedObjectNameUpdate)(
      existing.common.name,
      existing.native?.portalChildDisplayName,
      name
    );
    if (updatedName) {
      await this.extendObjectAsync(id, {
        common: { name: updatedName },
        native: { portalChildDisplayName: updatedName }
      });
    }
  }
  async ensureObject(id, object) {
    await this.setObjectNotExistsAsync(id, object);
  }
  async ensureState(id, name, type, role, defaultValue, unit, write = false) {
    await this.setObjectNotExistsAsync(id, {
      type: "state",
      common: {
        name,
        type,
        role,
        read: !write,
        write,
        def: defaultValue,
        ...unit ? { unit } : {}
      },
      native: { portalGeneratedState: true }
    });
    if (!await this.getStateAsync(id)) {
      await this.setAckState(id, defaultValue);
    }
  }
  async ensureTimestampState(id, name) {
    await this.ensureState(id, name, "number", "value.time", 0);
    const existing = await this.getObjectAsync(id);
    if (!existing || existing.type !== "state" || !Object.prototype.hasOwnProperty.call(existing.common, "unit")) {
      return;
    }
    const { _id, ...object } = existing;
    if (!_id) {
      return;
    }
    const common = { ...object.common };
    delete common.unit;
    await this.setObjectAsync(id, { ...object, common });
  }
  async setAckState(id, value) {
    await this.setStateAsync(id, { val: value, ack: true });
  }
  isOwnedChildChannel(id, object) {
    return object?.type === "channel" && object._id === `${this.namespace}.${id}` && typeof object.native?.portalChildDisplayName === "string";
  }
  isOwnedPortalObject(fullId, object) {
    return object._id === fullId && (object.from === `system.adapter.${this.namespace}` || object.native?.portalGeneratedChannel === true || object.native?.portalGeneratedState === true || typeof object.native?.portalChildDisplayName === "string" || typeof object.native?.portalRecordDisplayName === "string" || typeof object.native?.portalRecordFieldDisplayName === "string");
  }
  async deleteOwnedPortalTree(id, childRoot = false) {
    const root = await this.getObjectAsync(id);
    if (!root) {
      return;
    }
    const fullId = `${this.namespace}.${id}`;
    if (childRoot ? !this.isOwnedChildChannel(id, root) : !this.isOwnedPortalObject(fullId, root)) {
      return;
    }
    const { rows } = await this.getObjectListAsync({ startkey: fullId, endkey: `${fullId}.\uFFFF` });
    if (rows.some((row) => row.id.startsWith(`${fullId}.`) && !this.isOwnedPortalObject(row.id, row.value))) {
      throw new Error("Portal object contains unowned descendants");
    }
    await this.deleteObjectPreservingCustom(id, { recursive: true });
  }
  async deleteObjectPreservingCustom(id, options) {
    const fullId = `${this.namespace}.${id}`;
    const hasCustomSettings = (object) => {
      const custom = object?.common?.custom;
      return typeof custom === "object" && custom !== null && Object.keys(custom).length > 0;
    };
    let hasCustom;
    if (options?.recursive) {
      const { rows } = await this.getObjectListAsync({ startkey: fullId, endkey: `${fullId}.\uFFFF` });
      hasCustom = rows.some(
        (row) => (row.id === fullId || row.id.startsWith(`${fullId}.`)) && hasCustomSettings(row.value)
      );
    } else {
      hasCustom = hasCustomSettings(await this.getObjectAsync(id));
    }
    if (hasCustom) {
      this.log.debug(`Skipped automatic cleanup in ${id.split(".")[0]}: common.custom settings exist.`);
      throw new Error("Object contains common.custom configuration");
    }
    await this.delObjectAsync(id, options);
  }
  onStateChange(id, state) {
    if (id !== REFRESH_STATE && id !== `${this.namespace}.${REFRESH_STATE}` || !state || state.ack !== false) {
      return;
    }
    void this.setAckState(REFRESH_STATE, false).catch(() => this.log.warn("Could not acknowledge manual refresh."));
    if (state.val === true && this.portalRefreshEnabled) {
      void this.requestRefresh().catch(() => this.log.warn("Manual portal refresh failed."));
    }
  }
  requestRefresh() {
    if (this.unloading) {
      return Promise.resolve();
    }
    if (this.activeRefresh) {
      return this.activeRefresh;
    }
    this.cancelRefreshTimer();
    const refresh = this.refreshCoordinator.run(async () => {
      if (!this.unloading) {
        await this.setAckState(ROOT_STATUS_STATE, "updating");
        if (!this.unloading) {
          await this.refreshAccount();
        }
      }
    });
    this.activeRefresh = refresh;
    const onSettled = () => {
      this.activeRefresh = null;
      if (!this.unloading && this.hasConfiguredAccount()) {
        const intervalMinutes = this.config.refreshIntervalMinutes ?? import_config_validation.DEFAULT_REFRESH_INTERVAL_MINUTES;
        this.refreshTimer = this.setTimeout(() => {
          this.refreshTimer = void 0;
          void this.requestRefresh().catch(() => this.log.warn("Scheduled portal refresh failed."));
        }, intervalMinutes * 6e4);
      }
    };
    void refresh.then(onSettled, onSettled);
    return refresh;
  }
  cancelRefreshTimer() {
    if (this.refreshTimer !== void 0) {
      this.clearTimeout(this.refreshTimer);
      this.refreshTimer = void 0;
    }
  }
  async refreshAccount() {
    await this.reconcileAccountIdentity();
    if (!this.hasConfiguredAccount()) {
      await this.setNotConfiguredStatus();
      return;
    }
    let outcome;
    try {
      outcome = await this.updateAccount((0, import_portal_dates.getPortalDateWindow)());
    } catch {
      outcome = { connected: false, degraded: true, updated: false, lastError: "internal-error" };
      await this.markAccountUnavailable("internal-error");
    }
    if (this.unloading) {
      return;
    }
    await this.setAckState(ROOT_CONNECTION_STATE, outcome.connected);
    await this.setAckState(
      ROOT_STATUS_STATE,
      outcome.connected ? outcome.degraded ? "partial" : "connected" : "disconnected"
    );
    if (outcome.updated) {
      await this.setAckState(ROOT_LAST_UPDATE_STATE, Date.now());
    }
  }
  async updateAccount(dateWindow) {
    await this.setAckState(ROOT_CONNECTION_STATE, false);
    await this.setAckState(ROOT_STATUS_STATE, "connecting");
    await this.setAckState(ROOT_LAST_ERROR_STATE, "");
    let session;
    try {
      const credentials = await utils.Credentials.getCredentials(
        this,
        this.config.credentialId
      );
      if (this.unloading) {
        return { connected: false, degraded: false, updated: false, lastError: "" };
      }
      if (typeof credentials.values.login !== "string" || credentials.values.login.length === 0) {
        throw new CredentialUnavailableError();
      }
      await this.reconcileAccountIdentity(credentials.values.login);
      if (this.unloading) {
        return { connected: false, degraded: false, updated: false, lastError: "" };
      }
      if (typeof credentials.values.password !== "string" || credentials.values.password.length === 0) {
        throw new CredentialUnavailableError();
      }
      if (Date.now() < this.nextAuthAttemptAt) {
        await this.markAccountUnavailable("authentication-error", "authentication-backoff");
        return { connected: false, degraded: true, updated: false, lastError: "authentication-backoff" };
      }
      session = new import_portal_session.PortalSession({
        schoolId: this.config.schoolId,
        username: credentials.values.login,
        password: credentials.values.password,
        scheduleRequestTimeout: (callback, delay) => {
          const timer = this.setTimeout(callback, delay);
          return timer === void 0 ? void 0 : () => this.clearTimeout(timer);
        }
      });
    } catch (error) {
      if (!this.unloading) {
        let unusable = error instanceof CredentialUnavailableError || error instanceof import_portal_session.PortalSessionError && error.code === "invalid-config";
        if (!unusable) {
          try {
            unusable = await this.getForeignObjectAsync(this.config.credentialId) === null;
          } catch {
          }
        }
        if (unusable && !this.unloading) {
          this.recordAuthFailure("credentialUnavailable");
        }
      }
      await this.markAccountUnavailable("credential-unavailable");
      return { connected: false, degraded: true, updated: false, lastError: "credential-unavailable" };
    }
    if (this.authFailure?.kind === "credentialUnavailable") {
      this.clearAuthFailure();
    }
    this.activeSessions.add(session);
    try {
      await session.authenticate();
      if (this.unloading) {
        return { connected: false, degraded: false, updated: false, lastError: "" };
      }
      await this.setAckState(ROOT_CONNECTION_STATE, true);
      const requests = (0, import_portal_data_requests.createPortalResourceRequests)(session, dateWindow);
      let successfulResources = 0;
      let degraded = false;
      let lastError = "";
      for (const request of requests) {
        if (this.unloading) {
          break;
        }
        const result = await this.refreshResource(request.id, request.read, request.parse, dateWindow);
        if (result.success) {
          successfulResources++;
        }
        if (result.degraded) {
          degraded = true;
          lastError ||= `${request.id}:${result.status}`;
        }
      }
      if (this.unloading) {
        return { connected: true, degraded, updated: successfulResources > 0, lastError };
      }
      this.clearAuthFailure();
      const updated = successfulResources > 0;
      if (updated) {
        await this.setAckState(ROOT_LAST_UPDATE_STATE, Date.now());
      }
      await this.setAckState(ROOT_STATUS_STATE, degraded ? "partial" : "connected");
      await this.setAckState(ROOT_LAST_ERROR_STATE, lastError);
      return { connected: true, degraded, updated, lastError };
    } catch (error) {
      const portalError = error instanceof import_portal_session.PortalSessionError ? error : void 0;
      const code = portalError?.code ?? "internal-error";
      if (!this.unloading && (0, import_portal_session.isRejectedAuthentication)(error)) {
        this.recordAuthFailure("loginRejected");
      } else if (!this.unloading) {
        this.clearAuthFailure();
      }
      const status = code === "authentication-failed" || code === "handshake-failed" || code === "session-lost" ? "authentication-error" : code;
      const httpStatus = portalError?.httpStatus && Number.isInteger(portalError.httpStatus) && portalError.httpStatus >= 100 && portalError.httpStatus <= 599 ? `http-${portalError.httpStatus}` : "";
      const lastError = [portalError?.diagnosticCode, httpStatus].filter(Boolean).join(":") || code;
      await this.markAccountUnavailable(status, lastError);
      return { connected: false, degraded: true, updated: false, lastError };
    } finally {
      session.close();
      this.activeSessions.delete(session);
    }
  }
  async markAccountUnavailable(status, lastError = status) {
    if (this.unloading) {
      return;
    }
    await this.setAckState(ROOT_CONNECTION_STATE, false);
    await this.setAckState(ROOT_STATUS_STATE, status);
    await this.setAckState(ROOT_LAST_ERROR_STATE, lastError);
    for (const resource of Object.keys(RESOURCE_NAMES)) {
      await this.setResourceStatus(resource, status);
    }
    const detail = lastError !== status ? ` (${lastError})` : "";
    this.log.warn(`Portal account: ${status}${detail}.`);
  }
  async refreshResource(resource, read, parse, dateWindow) {
    const base = getResourceBase(resource);
    try {
      const response = await read();
      if (response.classification === "session-expired") {
        throw new import_portal_session.PortalSessionError("session-lost");
      }
      if (response.classification !== "success") {
        const diagnosticCode = typeof response.diagnosticCode === "string" && /^[a-z0-9-]{1,96}$/u.test(response.diagnosticCode) ? response.diagnosticCode : void 0;
        const status2 = `${this.responseStatus(response.classification)}${diagnosticCode ? `:${diagnosticCode}` : ""}`;
        if (!this.unloading) {
          await this.setResourceStatus(resource, status2);
          if (resource === "timetable") {
            await this.removeUnconfirmedEmptyTimetableDefaults(base);
            await this.updateKnownChildTimetableStatuses(status2);
          }
          if (diagnosticCode) {
            this.log.debug(`Portal data area ${resource} aggregation stopped (${diagnosticCode}).`);
          }
          if (response.classification === "response-too-large") {
            this.log.debug(
              `Portal data area ${resource} response exceeded its configured limit (${(0, import_portal_diagnostics.formatOversizedResponseDiagnostic)(response)}).`
            );
          }
        }
        return { success: false, degraded: !this.isExpectedUnavailable(status2), status: status2 };
      }
      const parsed = parse ? parse(response.body, response.contentType) : (0, import_portal_parser.parsePortalResource)(
        resource,
        Buffer.from(response.body).toString("utf8"),
        response.contentType ?? void 0
      );
      const children = parsed.status === "complete" ? parsed.children : void 0;
      const childTimetables = parsed.status === "complete" ? parsed.childTimetables : void 0;
      const childTimetablesValid = childTimetables === void 0 || resource === "timetable" && this.isParsedChildTimetables(childTimetables);
      const childMappingMismatch = childTimetablesValid && childTimetables !== void 0 && !await this.hasKnownTimetableChildren(childTimetables);
      const childPathMapping = childTimetables === void 0 ? /* @__PURE__ */ new Map() : await this.readChildPathMapping();
      const timetableToday = childTimetables === void 0 ? void 0 : this.getBerlinToday();
      const childTimetableAssignments = childTimetablesValid && !childMappingMismatch && childTimetables !== void 0 && timetableToday ? childTimetables.map((child) => ({
        child,
        childPath: childPathMapping.get(child.id) ?? child.id,
        buckets: groupTimetableRecords(child.records, timetableToday)
      })) : void 0;
      const childTimetableRowsUnassignable = childTimetableAssignments?.some((assignment) => assignment.buckets === null) ?? false;
      const completeChildTimetableAssignments = childTimetableAssignments?.filter(
        (assignment) => assignment.buckets !== null
      );
      if (parsed.status !== "complete" || !this.isParsedRecordArray(parsed.records) || children !== void 0 && (resource !== "lessons" || !this.isParsedChildLessons(children)) || !childTimetablesValid || childMappingMismatch || childTimetableRowsUnassignable) {
        const status2 = childMappingMismatch ? "invalid-response:unmatched-timetable-child" : childTimetableRowsUnassignable ? "invalid-response:unassignable-timetable-record" : parsed.status === "unavailable" ? parsed.reason : parsed.status === "invalid" ? `invalid-response:${parsed.reason}` : "invalid-response:invalid-records";
        if (!this.unloading) {
          await this.setResourceStatus(resource, status2);
          if (resource === "timetable") {
            await this.removeUnconfirmedEmptyTimetableDefaults(base);
            await this.updateKnownChildTimetableStatuses(status2);
          }
          if (resource === "timetable" && parsed.status === "invalid" && parsed.reason === "timetable-sections-missing-with-tables") {
            this.log.debug(
              `Portal timetable parser rejected response (${(0, import_portal_diagnostics.formatInvalidTimetableDiagnostic)(response)}).`
            );
          }
        }
        return { success: false, degraded: !this.isExpectedUnavailable(status2), status: status2 };
      }
      if (this.unloading) {
        return { success: false, degraded: false, status: "closed" };
      }
      if (resource === "account") {
        await this.commitAccountSummary(parsed.records);
      }
      if (resource === "timetable") {
        await this.createResourceTree("timetable", "not-updated", base, "Timetable", true);
      }
      const childCleanupPending = resource === "lessons" && children !== void 0 ? await this.commitChildLessons(children) : false;
      const childTimetableCleanupPending = resource === "timetable" && completeChildTimetableAssignments !== void 0 ? await this.commitChildTimetables(completeChildTimetableAssignments) : false;
      const rootRecords = childTimetables !== void 0 ? [] : resource === "account" ? parsed.records.filter(isProfileRecord) : resource === "calendar" || resource === "school-calendar" ? parsed.records.filter((record) => isCurrentCalendarEvent(record, this.getBerlinToday())) : parsed.records;
      const cleanupPending = resource === "messages" ? await this.commitMessageCategories(rootRecords) : await this.commitCompleteResource(resource, rootRecords, base, dateWindow);
      const cleanupPendingAny = cleanupPending || childCleanupPending || childTimetableCleanupPending;
      const status = cleanupPendingAny ? "complete-cleanup-pending" : "complete";
      const updatedAt = Date.now();
      await this.setResourceStatus(resource, status);
      await this.setAckState(`${base}.count`, rootRecords.length);
      await this.setAckState(`${base}.lastUpdate`, updatedAt);
      return { success: true, degraded: cleanupPendingAny, status };
    } catch (error) {
      if (error instanceof import_portal_session.PortalSessionError && (error.code === "authentication-failed" || error.code === "session-lost" || error.code === "handshake-failed")) {
        throw error;
      }
      const status = error instanceof import_portal_session.PortalSessionError ? error.diagnosticCode ? `${error.code}:${error.diagnosticCode}` : error.code : "request-error";
      if (!this.unloading) {
        await this.setResourceStatus(resource, status);
        if (resource === "timetable") {
          await this.removeUnconfirmedEmptyTimetableDefaults(base);
          await this.updateKnownChildTimetableStatuses(status);
        }
        this.log.debug(`Portal data area ${resource} failed (${status}).`);
      }
      return { success: false, degraded: true, status };
    }
  }
  isParsedRecordArray(records) {
    if (!Array.isArray(records)) {
      return false;
    }
    return records.every(
      (record) => typeof record === "object" && record !== null && !Array.isArray(record) && typeof record.id === "string" && record.id.length > 0 && record.id.length <= 4096
    );
  }
  isParsedChildLessons(children) {
    if (!Array.isArray(children)) {
      return false;
    }
    const ids = /* @__PURE__ */ new Set();
    for (const value of children) {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
      }
      const child = value;
      const childId = child.id;
      const records = child.records;
      const sections = child.sections;
      if (typeof childId !== "string" || !/^[a-f0-9]{64}$/u.test(childId) || typeof child.name !== "string" || !child.name.trim() || child.name.length > 256 || !this.isParsedRecordArray(records) || sections !== void 0 && (!Array.isArray(sections) || !sections.every((section) => typeof section === "string" && isChildLessonSectionId(section)) || new Set(sections).size !== sections.length) || ids.has(childId)) {
        return false;
      }
      ids.add(childId);
      if (!records.every(
        (record) => record.context?.childId === childId && (record.format !== "html" || record.childSection === void 0 || isChildLessonSectionId(record.childSection))
      )) {
        return false;
      }
    }
    return true;
  }
  isParsedChildTimetables(children) {
    if (!Array.isArray(children)) {
      return false;
    }
    const ids = /* @__PURE__ */ new Set();
    const recordIds = /* @__PURE__ */ new Set();
    for (const value of children) {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
      }
      const child = value;
      const childId = child.id;
      const records = child.records;
      if (typeof childId !== "string" || !/^[a-f0-9]{64}$/u.test(childId) || !this.isParsedRecordArray(records) || ids.has(childId)) {
        return false;
      }
      const childRecordIds = /* @__PURE__ */ new Set();
      for (const record of records) {
        if (record.format !== "html" || record.section !== "own" || record.context?.childId !== childId || recordIds.has(record.id) || childRecordIds.has(record.id)) {
          return false;
        }
        childRecordIds.add(record.id);
      }
      ids.add(childId);
      for (const recordId of childRecordIds) {
        recordIds.add(recordId);
      }
    }
    return true;
  }
  async readChildPathMapping() {
    const state = await this.getStateAsync(`${STUDENTS_BASE}.pathMapping`);
    if (typeof state?.val !== "string") {
      return /* @__PURE__ */ new Map();
    }
    try {
      const value = JSON.parse(state.val);
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return /* @__PURE__ */ new Map();
      }
      return new Map(
        Object.entries(value).filter(
          (entry) => /^[a-f0-9]{64}$/u.test(entry[0]) && typeof entry[1] === "string" && SAFE_READABLE_PATH_PATTERN.test(entry[1])
        )
      );
    } catch {
      return /* @__PURE__ */ new Map();
    }
  }
  async writeChildPathMapping(mapping) {
    const value = Object.fromEntries(
      [...mapping].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    );
    await this.setAckState(`${STUDENTS_BASE}.pathMapping`, JSON.stringify(value));
  }
  async readPendingChildTimetablePaths() {
    const state = await this.getStateAsync(`${STUDENTS_BASE}.pendingTimetablePaths`);
    if (typeof state?.val !== "string") {
      return /* @__PURE__ */ new Map();
    }
    try {
      const value = JSON.parse(state.val);
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return /* @__PURE__ */ new Map();
      }
      const paths = /* @__PURE__ */ new Map();
      for (const [sourceId, sourcePaths] of Object.entries(value)) {
        if (!/^[a-f0-9]{64}$/u.test(sourceId) || !Array.isArray(sourcePaths)) {
          continue;
        }
        paths.set(
          sourceId,
          [
            ...new Set(
              sourcePaths.filter(
                (path) => typeof path === "string" && SAFE_READABLE_PATH_PATTERN.test(path)
              )
            )
          ].sort()
        );
      }
      return paths;
    } catch {
      return /* @__PURE__ */ new Map();
    }
  }
  async writePendingChildTimetablePaths(paths) {
    const value = Object.fromEntries(
      [...paths].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0).map(([sourceId, sourcePaths]) => [sourceId, [...new Set(sourcePaths)].sort()])
    );
    await this.setAckState(`${STUDENTS_BASE}.pendingTimetablePaths`, JSON.stringify(value));
  }
  async readRecordPathMapping(base) {
    const state = await this.getStateAsync(`${base}.recordPaths`);
    if (typeof state?.val !== "string") {
      return /* @__PURE__ */ new Map();
    }
    try {
      const value = JSON.parse(state.val);
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return /* @__PURE__ */ new Map();
      }
      const paths = /* @__PURE__ */ new Map();
      for (const [sourceId, sourcePaths] of Object.entries(value)) {
        if (!RECORD_ID_PATTERN.test(sourceId)) {
          continue;
        }
        const candidates = typeof sourcePaths === "string" ? [sourcePaths] : sourcePaths;
        if (!Array.isArray(candidates)) {
          continue;
        }
        const validPaths = [
          ...new Set(
            candidates.filter(
              (path) => typeof path === "string" && SAFE_READABLE_RECORD_PATH_PATTERN.test(path)
            )
          )
        ];
        if (validPaths.length > 0) {
          paths.set(sourceId, validPaths);
        }
      }
      return paths;
    } catch {
      return /* @__PURE__ */ new Map();
    }
  }
  async writeRecordPathMapping(base, mapping) {
    const value = Object.fromEntries(
      [...mapping].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0).map(([sourceId, paths]) => [sourceId, [...new Set(paths)]])
    );
    await this.setAckState(`${base}.recordPaths`, JSON.stringify(value));
  }
  async hasKnownTimetableChildren(children) {
    const knownIds = new Set(await this.readRecordManifest(`${STUDENTS_BASE}.recordIds`));
    for (const sourceId of (await this.readPendingChildTimetablePaths()).keys()) {
      knownIds.add(sourceId);
    }
    return children.every((child) => knownIds.has(child.id));
  }
  async hasConfirmedTimetableData(base) {
    const [status, count, lastUpdate, json] = await Promise.all([
      this.getStateAsync(`${base}.status`),
      this.getStateAsync(`${base}.count`),
      this.getStateAsync(`${base}.lastUpdate`),
      this.getStateAsync(`${base}.json`)
    ]);
    if ((status?.val === "complete" || status?.val === "complete-cleanup-pending") && typeof lastUpdate?.val === "number" && lastUpdate.val > 0) {
      return true;
    }
    if (typeof count?.val === "number" && count.val > 0) {
      return true;
    }
    if ((await this.readRecordManifest(`${base}.recordIds`)).length > 0) {
      return true;
    }
    if (typeof json?.val === "string" && json.val !== "[]") {
      return true;
    }
    const timetableDays = ["today", "tomorrow", ...import_portal_parser.TIMETABLE_WEEKDAY_IDS.map((day) => `week.${day}`)];
    for (const day of timetableDays) {
      if ((await this.readRecordManifest(`${base}.${day}.lessons.recordIds`)).length > 0) {
        return true;
      }
    }
    return false;
  }
  async removeUnconfirmedEmptyTimetableDefaults(base) {
    try {
      const defaults = { count: 0, lastUpdate: 0, json: "[]", recordIds: "[]", recordPaths: "{}" };
      const [status, candidates] = await Promise.all([
        this.getStateAsync(`${base}.status`),
        Promise.all(
          Object.entries(defaults).map(async ([stateId, expected]) => {
            const id = `${base}.${stateId}`;
            return { id, expected, state: await this.getStateAsync(id) };
          })
        )
      ]);
      if (status?.val === "complete" || status?.val === "complete-cleanup-pending" || candidates.some(({ state, expected }) => state && state.val !== expected)) {
        return;
      }
      for (const { id, state } of candidates) {
        if (!state) {
          continue;
        }
        try {
          await this.deleteObjectPreservingCustom(id);
        } catch {
          this.log.debug("Could not remove unconfirmed timetable defaults.");
        }
      }
    } catch {
      this.log.debug("Could not inspect timetable defaults.");
    }
  }
  async updateKnownChildTimetableStatuses(status) {
    try {
      const childPaths = await this.readChildPathMapping();
      const childIds = new Set(await this.readRecordManifest(`${STUDENTS_BASE}.recordIds`));
      for (const childId of (await this.readPendingChildTimetablePaths()).keys()) {
        childIds.add(childId);
      }
      for (const childId of childIds) {
        try {
          const childBase = `${STUDENTS_BASE}.${childPaths.get(childId) ?? childId}`;
          const child = await this.getObjectAsync(childBase);
          if (child?.type !== "channel") {
            continue;
          }
          const timetableBase = `${childBase}.timetable`;
          await this.removeUnconfirmedEmptyTimetableDefaults(timetableBase);
          await this.ensureChannel(timetableBase, "Timetable");
          await this.ensureState(`${timetableBase}.status`, "Data area status", "string", "text", status);
          await this.setAckState(`${timetableBase}.status`, status);
        } catch {
          this.log.debug("Could not update a child timetable status.");
        }
      }
    } catch {
      this.log.debug("Could not read verified child channels for timetable status updates.");
    }
  }
  async commitChildTimetables(children) {
    const pendingCleanup = [];
    const cleanupByChild = new Map(children.map(({ child }) => [child.id, false]));
    const updatedAt = Date.now();
    for (const { child, childPath, buckets } of children) {
      const timetableBase = `${STUDENTS_BASE}.${childPath}.timetable`;
      await this.createResourceTree("timetable", "not-updated", timetableBase, "Timetable");
      const previousIds = await this.readRecordManifest(`${timetableBase}.recordIds`);
      const currentRecordIds = child.records.map((record) => (0, import_dynamic_record_sync.toSafeDynamicRecordId)(record.id));
      const resourcePlan = (0, import_dynamic_record_sync.planDynamicRecordSync)(previousIds, currentRecordIds, true);
      if (!resourcePlan) {
        throw new Error("Could not plan complete timetable record update");
      }
      const dataJson = JSON.stringify(child.records);
      if (typeof dataJson !== "string") {
        throw new Error("Invalid timetable JSON data");
      }
      await this.setAckState(
        `${timetableBase}.recordIds`,
        JSON.stringify([.../* @__PURE__ */ new Set([...previousIds, ...resourcePlan.currentIds])].sort())
      );
      await this.setAckState(`${timetableBase}.json`, dataJson);
      await this.ensureChannel(`${timetableBase}.week`, "Week");
      const dayGroups = [
        { id: "today", name: "Today", records: buckets.today },
        { id: "tomorrow", name: "Tomorrow", records: buckets.tomorrow }
      ];
      for (const day of import_portal_parser.TIMETABLE_WEEKDAY_IDS) {
        dayGroups.push({
          id: `week.${day}`,
          name: `${day[0].toUpperCase()}${day.slice(1)}`,
          records: buckets.week[day]
        });
      }
      for (const day of dayGroups) {
        const dayBase = `${timetableBase}.${day.id}`;
        await this.ensureChannel(dayBase, day.name);
        await this.ensureState(`${dayBase}.lessonCount`, "Lesson count", "number", "value", 0);
        await this.setAckState(`${dayBase}.lessonCount`, day.records.length);
        await this.ensureState(`${dayBase}.hasLessons`, "Has lessons", "boolean", "indicator", false);
        await this.setAckState(`${dayBase}.hasLessons`, day.records.length > 0);
        const schoolHours = getTimetableSchoolHours(day.records);
        await this.ensureState(`${dayBase}.schoolStart`, "School start", "string", "text", "");
        await this.setAckState(`${dayBase}.schoolStart`, schoolHours.schoolStart);
        await this.ensureState(`${dayBase}.schoolEnd`, "School end", "string", "text", "");
        await this.setAckState(`${dayBase}.schoolEnd`, schoolHours.schoolEnd);
        const lessonsBase = `${dayBase}.lessons`;
        await this.ensureChannel(lessonsBase, "Lessons");
        await this.ensureState(
          `${lessonsBase}.recordIds`,
          "Internal lesson manifest (JSON)",
          "string",
          "json",
          "[]"
        );
        const previousLessonIds = await this.readRecordManifest(`${lessonsBase}.recordIds`);
        const lessonIds = getTimetableLessonIds(day.records);
        const lessonPlan = (0, import_dynamic_record_sync.planDynamicRecordSync)(previousLessonIds, lessonIds, true);
        if (!lessonPlan) {
          throw new Error("Could not plan complete timetable lesson update");
        }
        await this.setAckState(
          `${lessonsBase}.recordIds`,
          JSON.stringify([.../* @__PURE__ */ new Set([...previousLessonIds, ...lessonPlan.currentIds])].sort())
        );
        for (let index = 0; index < day.records.length; index++) {
          const record = day.records[index];
          const lessonId = lessonIds[index];
          if (record && lessonId) {
            const recordSourceId = (0, import_dynamic_record_sync.toSafeDynamicRecordId)(record.id);
            const legacyRecordIds = [
              `${timetableBase}.${recordSourceId}`,
              `${timetableBase}.records.${recordSourceId}`
            ];
            const failed = await this.commitRecordChannel(
              lessonsBase,
              record,
              lessonId,
              legacyRecordIds,
              false,
              "timetable"
            );
            if (failed) {
              cleanupByChild.set(child.id, true);
            }
          }
        }
        pendingCleanup.push({ base: lessonsBase, childId: child.id, ...lessonPlan });
      }
      pendingCleanup.push({ base: timetableBase, childId: child.id, ...resourcePlan });
    }
    for (const plan of pendingCleanup) {
      const failed = await this.cleanStaleRecordChannels(plan.base, plan);
      cleanupByChild.set(plan.childId, Boolean(cleanupByChild.get(plan.childId)) || failed);
    }
    const failedChildPathCleanup = await this.cleanPendingChildTimetablePaths(children);
    for (const { child, childPath } of children) {
      const timetableBase = `${STUDENTS_BASE}.${childPath}.timetable`;
      try {
        await this.cleanLegacyRecordContainer(`${timetableBase}.records`);
      } catch {
        cleanupByChild.set(child.id, true);
      }
      if (failedChildPathCleanup.has(child.id)) {
        cleanupByChild.set(child.id, true);
      }
      const childCleanupPending = cleanupByChild.get(child.id) ?? false;
      await this.setAckState(
        `${timetableBase}.status`,
        childCleanupPending ? "complete-cleanup-pending" : "complete"
      );
      await this.setAckState(`${timetableBase}.count`, child.records.length);
      await this.setAckState(`${timetableBase}.lastUpdate`, updatedAt);
    }
    return [...cleanupByChild.values()].some(Boolean);
  }
  async cleanPendingChildTimetablePaths(children) {
    const childBase = STUDENTS_BASE;
    const currentChildIds = new Set(await this.readRecordManifest(`${childBase}.recordIds`));
    const mapping = await this.readChildPathMapping();
    const pendingPaths = await this.readPendingChildTimetablePaths();
    const failedCleanup = /* @__PURE__ */ new Set();
    for (const { child, childPath } of children) {
      const remainingPaths = [];
      for (const oldPath of pendingPaths.get(child.id) ?? []) {
        if (oldPath === childPath) {
          continue;
        }
        const usedByAnotherChild = [...mapping].some(
          ([sourceId, path]) => sourceId !== child.id && path === oldPath
        );
        if (usedByAnotherChild) {
          remainingPaths.push(oldPath);
          failedCleanup.add(child.id);
          continue;
        }
        try {
          await this.deleteOwnedPortalTree(`${childBase}.${oldPath}`, true);
        } catch {
          remainingPaths.push(oldPath);
          failedCleanup.add(child.id);
        }
      }
      if (!currentChildIds.has(child.id) && remainingPaths.length === 0) {
        try {
          await this.deleteOwnedPortalTree(`${childBase}.${childPath}`, true);
          mapping.delete(child.id);
          pendingPaths.delete(child.id);
          continue;
        } catch {
          remainingPaths.push(childPath);
          failedCleanup.add(child.id);
        }
      }
      if (remainingPaths.length > 0) {
        pendingPaths.set(child.id, [...new Set(remainingPaths)].sort());
      } else {
        pendingPaths.delete(child.id);
      }
    }
    await this.writePendingChildTimetablePaths(pendingPaths);
    await this.writeChildPathMapping(mapping);
    return failedCleanup;
  }
  getUnreadMessageCount(records) {
    return records.filter((record) => {
      if (record.format !== "json" || typeof record.fields !== "object" || record.fields === null || Array.isArray(record.fields)) {
        return false;
      }
      const fields = record.fields;
      return fields.unread === true && fields.hidden !== true;
    }).length;
  }
  async commitMessageCategories(records) {
    const base = getResourceBase("messages");
    await this.createResourceTree("messages", "not-updated", base, "Inbox", true);
    const categorized = { read: [], unread: [] };
    for (const record of records) {
      if (record.format !== "json" || typeof record.fields !== "object" || record.fields === null || Array.isArray(record.fields)) {
        continue;
      }
      const unread = record.fields.unread;
      if (unread === true) {
        categorized.unread.push(record);
      } else if (unread === false) {
        categorized.read.push(record);
      }
    }
    const updatedAt = Date.now();
    let cleanupPending = false;
    for (const category of INBOX_CATEGORIES) {
      const categoryBase = `${base}.${category}`;
      const categoryCleanupPending = await this.commitCompleteResource(
        "messages",
        categorized[category],
        categoryBase
      );
      cleanupPending ||= categoryCleanupPending;
      await this.setAckState(
        `${categoryBase}.status`,
        categoryCleanupPending ? "complete-cleanup-pending" : "complete"
      );
      await this.setAckState(`${categoryBase}.count`, categorized[category].length);
      await this.setAckState(`${categoryBase}.lastUpdate`, updatedAt);
    }
    const dataJson = JSON.stringify(records);
    if (typeof dataJson !== "string") {
      throw new Error("Invalid message header JSON");
    }
    await this.setAckState(`${base}.count`, records.length);
    await this.setAckState(`${base}.unreadCount`, this.getUnreadMessageCount(records));
    await this.setAckState(`${base}.lastUpdate`, updatedAt);
    await this.setAckState(`${base}.json`, dataJson);
    return cleanupPending;
  }
  async commitChildLessons(children) {
    const base = STUDENTS_BASE;
    const manifestId = `${base}.recordIds`;
    const existingManifest = await this.getStateAsync(manifestId);
    if (children.length === 0 && typeof existingManifest?.val !== "string") {
      return false;
    }
    await this.ensureChannel(base, "Children");
    await this.ensureState(manifestId, "Internal child manifest (JSON)", "string", "json", "[]");
    await this.ensureState(`${base}.pathMapping`, "Internal child path mapping (JSON)", "string", "json", "{}");
    await this.ensureState(
      `${base}.pendingTimetablePaths`,
      "Internal pending timetable paths (JSON)",
      "string",
      "json",
      "{}"
    );
    const previousIds = await this.readRecordManifest(manifestId);
    const previousPaths = await this.readChildPathMapping();
    const previousPendingPaths = await this.readPendingChildTimetablePaths();
    const plan = (0, import_dynamic_record_sync.planDynamicRecordSync)(
      previousIds,
      children.map((child) => child.id),
      true
    );
    if (!plan) {
      return false;
    }
    const pathEntries = children.map((child) => ({ sourceId: child.id, displayName: child.name }));
    const pathReservations = /* @__PURE__ */ new Map();
    for (const path of ["timetable", "lessons", "recordIds", "pathMapping", "pendingTimetablePaths"]) {
      pathReservations.set(`reserved:${path}`, { ownerId: `reserved:${path}`, path, fixed: true });
    }
    const addPathReservation = async (sourceId, path) => {
      if (this.isOwnedChildChannel(`${base}.${path}`, await this.getObjectAsync(`${base}.${path}`))) {
        pathReservations.set(`${sourceId}:${path}`, { ownerId: sourceId, path });
      }
    };
    for (const [sourceId, path] of previousPaths) {
      await addPathReservation(sourceId, path);
    }
    for (const sourceId of previousIds) {
      if (!previousPaths.has(sourceId)) {
        await addPathReservation(sourceId, sourceId);
      }
    }
    for (const [sourceId, paths] of previousPendingPaths) {
      for (const path of paths) {
        await addPathReservation(sourceId, path);
      }
    }
    for (const child of children) {
      if (!previousPaths.has(child.id)) {
        await addPathReservation(child.id, child.id);
      }
    }
    const knownChildren = /* @__PURE__ */ new Map();
    for (const reservation of pathReservations.values()) {
      if (!reservation.fixed && typeof (await this.getObjectAsync(`${base}.${reservation.path}`))?.native?.portalChildDisplayName === "string") {
        knownChildren.set(reservation.path, reservation.ownerId);
      }
    }
    for (const reservation of await this.reserveUnownedRecordPaths(base, knownChildren)) {
      if (![...pathReservations.values()].some(
        (existing) => existing.fixed && existing.path.toLowerCase() === reservation.path.toLowerCase()
      )) {
        pathReservations.set(`unowned:${reservation.path}`, reservation);
      }
    }
    const childPaths = allocateSegmentsWithReservations(pathEntries, [...pathReservations.values()]);
    let cleanupPending = false;
    for (const child of children) {
      const childPath = childPaths.get(child.id);
      const oldPath = previousPaths.get(child.id) ?? child.id;
      const legacyChildBase = oldPath === childPath ? void 0 : `${base}.${oldPath}`;
      const childBase = `${base}.${childPath}`;
      await this.ensureChildChannel(childBase, child.name, legacyChildBase);
      const updatedAt = Date.now();
      const infoBase = `${childBase}.info`;
      await this.ensureChannel(infoBase, "Student information");
      await this.ensureState(`${infoBase}.id`, "Readable student ID", "string", "text", "");
      await this.ensureState(`${infoBase}.name`, "Student name", "string", "text", "");
      await this.ensureState(`${infoBase}.status`, "Student data status", "string", "text", "not-updated");
      await this.ensureTimestampState(`${infoBase}.lastUpdate`, "Last successful student update");
      await this.setAckState(`${infoBase}.id`, childPath);
      await this.setAckState(`${infoBase}.name`, child.name);
      const timetableBase = `${childBase}.timetable`;
      await this.createResourceTree("timetable", "not-updated", timetableBase, "Timetable", false);
      if ((await this.getStateAsync(`${timetableBase}.status`))?.val === "feature-unavailable") {
        await this.setAckState(`${timetableBase}.status`, "not-updated");
      }
      await this.removeUnconfirmedEmptyTimetableDefaults(timetableBase);
      const lessonsBase = `${childBase}.lessons`;
      await this.createResourceTree("lessons", "not-updated", lessonsBase, "Lessons and assignments");
      const childCleanupPending = await this.commitCompleteResource("lessons", child.records, lessonsBase);
      const status = childCleanupPending ? "complete-cleanup-pending" : "complete";
      await this.setAckState(`${lessonsBase}.status`, status);
      await this.setAckState(`${lessonsBase}.count`, child.records.length);
      await this.setAckState(`${lessonsBase}.lastUpdate`, updatedAt);
      const sectionRecords = /* @__PURE__ */ new Map();
      for (const section of child.sections ?? []) {
        if (isChildLessonSectionId(section)) {
          sectionRecords.set(section, []);
        }
      }
      for (const record of child.records) {
        const section = getChildLessonSection(record);
        const records = sectionRecords.get(section) ?? [];
        records.push(record);
        sectionRecords.set(section, records);
      }
      const sectionManifestId = `${lessonsBase}.sectionIds`;
      await this.ensureState(
        sectionManifestId,
        "Internal lesson-section manifest (JSON)",
        "string",
        "json",
        "[]"
      );
      const previousSections = (await this.readRecordManifest(sectionManifestId)).filter(isChildLessonSectionId);
      const sectionPlan = (0, import_dynamic_record_sync.planDynamicRecordSync)(previousSections, [...sectionRecords.keys()], true);
      let sectionCleanupPending = false;
      if (!sectionPlan) {
        sectionCleanupPending = true;
      } else {
        await this.setAckState(
          sectionManifestId,
          JSON.stringify([.../* @__PURE__ */ new Set([...previousSections, ...sectionPlan.currentIds])].sort())
        );
        for (const [section, records] of sectionRecords) {
          const sectionBase = `${lessonsBase}.${section}`;
          await this.createResourceTree(
            "lessons",
            "not-updated",
            sectionBase,
            CHILD_LESSON_SECTION_NAMES[section]
          );
          const sectionNeedsCleanup = await this.commitCompleteResource("lessons", records, sectionBase);
          await this.setAckState(
            `${sectionBase}.status`,
            sectionNeedsCleanup ? "complete-cleanup-pending" : "complete"
          );
          await this.setAckState(`${sectionBase}.count`, records.length);
          await this.setAckState(`${sectionBase}.lastUpdate`, updatedAt);
          sectionCleanupPending ||= sectionNeedsCleanup;
        }
        const failedSectionDeletions = [];
        for (const section of sectionPlan.staleIds) {
          try {
            await this.deleteOwnedPortalTree(`${lessonsBase}.${section}`);
          } catch {
            failedSectionDeletions.push(section);
          }
        }
        await this.setAckState(
          sectionManifestId,
          JSON.stringify([...sectionPlan.currentIds, ...failedSectionDeletions].sort())
        );
        sectionCleanupPending ||= failedSectionDeletions.length > 0;
      }
      const childHasCleanupPending = childCleanupPending || sectionCleanupPending;
      cleanupPending ||= childHasCleanupPending;
      await this.setAckState(
        `${infoBase}.status`,
        childHasCleanupPending ? "complete-cleanup-pending" : "complete"
      );
      await this.setAckState(`${infoBase}.lastUpdate`, updatedAt);
    }
    const childIds = new Set(plan.currentIds);
    const nextPathMapping = /* @__PURE__ */ new Map();
    const nextPendingPaths = /* @__PURE__ */ new Map();
    const previousSourceIds = /* @__PURE__ */ new Set([
      ...previousIds,
      ...previousPaths.keys(),
      ...previousPendingPaths.keys(),
      ...plan.currentIds
    ]);
    for (const sourceId of previousSourceIds) {
      const currentPath = childPaths.get(sourceId);
      const oldPaths = new Set(previousPendingPaths.get(sourceId) ?? []);
      const mappedPath = previousPaths.get(sourceId);
      if (mappedPath) {
        oldPaths.add(mappedPath);
      } else if ((previousIds.includes(sourceId) || childIds.has(sourceId)) && this.isOwnedChildChannel(`${base}.${sourceId}`, await this.getObjectAsync(`${base}.${sourceId}`))) {
        oldPaths.add(sourceId);
      }
      const pendingForSource = [];
      for (const oldPath of oldPaths) {
        if (oldPath === currentPath || !this.isOwnedChildChannel(`${base}.${oldPath}`, await this.getObjectAsync(`${base}.${oldPath}`))) {
          continue;
        }
        const oldChildBase = `${base}.${oldPath}`;
        const alreadyPending = (previousPendingPaths.get(sourceId) ?? []).includes(oldPath);
        const preserveTimetable = alreadyPending || await this.hasConfirmedTimetableData(`${oldChildBase}.timetable`);
        if (preserveTimetable) {
          pendingForSource.push(oldPath);
          for (const suffix of ["info", "lessons"]) {
            try {
              await this.deleteOwnedPortalTree(`${oldChildBase}.${suffix}`);
            } catch {
              cleanupPending = true;
            }
          }
          continue;
        }
        try {
          await this.deleteOwnedPortalTree(oldChildBase, true);
        } catch {
          pendingForSource.push(oldPath);
          cleanupPending = true;
        }
      }
      if (currentPath) {
        nextPathMapping.set(sourceId, currentPath);
      } else if (pendingForSource.length > 0) {
        nextPathMapping.set(sourceId, mappedPath ?? pendingForSource[0]);
      }
      if (pendingForSource.length > 0) {
        nextPendingPaths.set(sourceId, [...new Set(pendingForSource)].sort());
      }
    }
    await this.writePendingChildTimetablePaths(nextPendingPaths);
    await this.writeChildPathMapping(nextPathMapping);
    await this.setAckState(manifestId, JSON.stringify(plan.currentIds));
    return cleanupPending || [...nextPendingPaths.keys()].some((sourceId) => !childIds.has(sourceId));
  }
  isOwnedRecordChannel(object) {
    return !!object && (object.type === "channel" || !object.type) && (typeof object.native?.portalRecordDisplayName === "string" || Array.isArray(object.native?.portalRecordFieldIds));
  }
  async reserveUnownedRecordPaths(base, known) {
    const prefix = `${this.namespace}.${base}.`;
    const { rows } = await this.getObjectListAsync({ startkey: prefix, endkey: `${prefix}\uFFFF` });
    const reservations = /* @__PURE__ */ new Map();
    const owned = new Set(
      rows.filter(
        (row) => row.id.startsWith(prefix) && !row.id.slice(prefix.length).includes(".") && this.isOwnedRecordChannel(row.value)
      ).map((row) => row.id.slice(prefix.length))
    );
    for (const { id } of rows) {
      if (!id.startsWith(prefix)) {
        continue;
      }
      const path = id.slice(prefix.length).split(".")[0];
      if (known.has(path) || owned.has(path)) {
        continue;
      }
      reservations.set(path.toLowerCase(), { ownerId: `unowned:${path}`, path, fixed: true });
    }
    return [...reservations.values()];
  }
  async deleteOwnedRecordChannel(id) {
    const object = await this.getObjectAsync(id);
    if (!object || !this.isOwnedRecordChannel(object)) {
      return;
    }
    const fullId = `${this.namespace}.${id}`;
    const { rows } = await this.getObjectListAsync({ startkey: fullId, endkey: `${fullId}.\uFFFF` });
    if (rows.some(
      (row) => row.id !== fullId && row.id.startsWith(`${fullId}.`) && (row.value.type !== "state" || typeof row.value.native?.portalRecordFieldDisplayName !== "string")
    )) {
      await this.cleanTrackedRecordFields(
        id,
        Array.isArray(object.native?.portalRecordFieldIds) ? object.native.portalRecordFieldIds : []
      );
      return;
    }
    await this.deleteObjectPreservingCustom(id, { recursive: true });
  }
  async commitRecordChannel(base, record, recordSegment, legacyObjectIds = [], compact = false, resource, pathReassigned = false, preferredLegacyName, preferredFieldMetadata) {
    const channelId = `${base}.${recordSegment}`;
    const displayName = getReadableRecordName(record);
    const generatedDisplayName = resource === "timetable" && record.format === "html" && record.section === "own" ? displayName.replace(/^Personal timetable — /u, "") : displayName;
    const existing = await this.getObjectAsync(channelId);
    if (existing && !this.isOwnedRecordChannel(existing)) {
      throw new Error("Unowned record channel collision");
    }
    let objectName = preferredLegacyName ?? generatedDisplayName;
    if (preferredLegacyName === void 0 && (!existing || pathReassigned)) {
      for (const legacyObjectId of legacyObjectIds) {
        if (legacyObjectId === channelId) {
          continue;
        }
        const legacyObject = await this.getObjectAsync(legacyObjectId);
        const legacyPath = legacyObjectId.startsWith(`${base}.`) ? legacyObjectId.slice(base.length + 1) : "";
        const isReservedFixedObject = !legacyPath.includes(".") && (resource === "substitutions" && isSubstitutionDayAlias(legacyPath) || getFixedResourceChildPaths(resource ?? "file-metadata", base).some(
          (path) => path.toLowerCase() === legacyPath.toLowerCase()
        ));
        const hasRecordMetadata = typeof legacyObject?.native?.portalRecordDisplayName === "string" || Array.isArray(legacyObject?.native?.portalRecordFieldIds);
        const legacyName = !hasRecordMetadata || isReservedFixedObject && !this.isOwnedRecordChannel(legacyObject) ? void 0 : legacyObject?.common?.name;
        if (isStringOrTranslated(legacyName) && legacyName !== legacyObject?.native?.portalRecordDisplayName && legacyName !== `Record ${record.id}`) {
          objectName = legacyName;
          break;
        }
      }
    }
    if (!existing) {
      await this.setObjectNotExistsAsync(channelId, {
        type: "channel",
        common: { name: objectName },
        native: { portalRecordDisplayName: generatedDisplayName, portalRecordFieldIds: [] }
      });
    }
    const existingName = existing?.common?.name;
    const nameUpdate = existing ? pathReassigned ? preferredLegacyName ?? objectName : (0, import_dynamic_record_sync.getGeneratedObjectNameUpdate)(
      existingName,
      existing.native?.portalRecordDisplayName,
      generatedDisplayName
    ) ?? (existingName === `Record ${record.id}` ? generatedDisplayName : null) : null;
    const hasValidName = isStringOrTranslated(existingName);
    await this.extendObjectAsync(channelId, {
      type: "channel",
      common: { name: nameUpdate ?? (hasValidName ? existingName : objectName) },
      native: { portalRecordDisplayName: generatedDisplayName }
    });
    let descriptors;
    if (compact) {
      const serializedRecord = JSON.stringify(record);
      if (typeof serializedRecord !== "string") {
        throw new Error("Invalid JSON record");
      }
      descriptors = [
        {
          id: "record_json",
          name: "Complete record (JSON)",
          value: serializedRecord,
          type: "string",
          role: "json"
        }
      ];
    } else {
      descriptors = getRecordFieldDescriptors(record, resource);
    }
    const previousFieldIds = Array.isArray(existing?.native?.portalRecordFieldIds) ? existing.native.portalRecordFieldIds.filter(
      (value) => typeof value === "string" && RECORD_ID_PATTERN.test(value)
    ) : [];
    const currentFieldIds = descriptors.map((field) => field.id);
    for (const descriptor of descriptors) {
      const previousId = descriptor.previousId;
      const legacyId = previousId && previousFieldIds.includes(previousId) && !currentFieldIds.includes(previousId) ? `${channelId}.${previousId}` : void 0;
      await this.commitRecordFieldState(
        `${channelId}.${descriptor.id}`,
        descriptor,
        legacyId,
        preferredFieldMetadata?.get(descriptor.id),
        pathReassigned
      );
    }
    const failedFieldDeletions = [];
    for (const fieldId of previousFieldIds) {
      if (currentFieldIds.includes(fieldId)) {
        continue;
      }
      try {
        const field = await this.getObjectAsync(`${channelId}.${fieldId}`);
        if (field?.type === "state" && typeof field.native?.portalRecordFieldDisplayName === "string") {
          await this.deleteObjectPreservingCustom(`${channelId}.${fieldId}`);
        }
      } catch {
        failedFieldDeletions.push(fieldId);
      }
    }
    await this.extendObjectAsync(channelId, {
      native: {
        portalRecordDisplayName: generatedDisplayName,
        portalRecordFieldIds: [.../* @__PURE__ */ new Set([...currentFieldIds, ...failedFieldDeletions])].sort()
      }
    });
    return failedFieldDeletions.length > 0;
  }
  async commitRecordFieldState(id, descriptor, legacyId, preferredMetadata, pathReassigned = false) {
    const existing = await this.getObjectAsync(id);
    if (existing && (existing.type !== "state" || typeof existing.native?.portalRecordFieldDisplayName !== "string")) {
      throw new Error("Unowned record field collision");
    }
    if (!existing) {
      const legacy = legacyId ? await this.getObjectAsync(legacyId) : void 0;
      const ownedLegacy = legacy?.type === "state" && typeof legacy.native?.portalRecordFieldDisplayName === "string";
      const previousName = ownedLegacy ? legacy.common.name : void 0;
      const previousGeneratedName = legacy?.native?.portalRecordFieldDisplayName;
      const custom = ownedLegacy ? legacy.common.custom : void 0;
      const legacyCustom = typeof custom === "object" && custom !== null && !Array.isArray(custom) ? custom : void 0;
      const name = preferredMetadata?.name ?? (isStringOrTranslated(previousName) && previousName !== previousGeneratedName ? previousName : descriptor.name);
      await this.setObjectNotExistsAsync(id, {
        type: "state",
        common: {
          name,
          type: descriptor.type,
          role: descriptor.role,
          read: true,
          write: false,
          ...preferredMetadata?.custom === void 0 && legacyCustom === void 0 ? {} : { custom: preferredMetadata?.custom ?? legacyCustom }
        },
        native: { portalRecordFieldDisplayName: descriptor.name }
      });
    } else {
      const generatedNameUpdate = (0, import_dynamic_record_sync.getGeneratedObjectNameUpdate)(
        existing.common.name,
        existing.native?.portalRecordFieldDisplayName,
        descriptor.name
      );
      const nameUpdate = pathReassigned ? preferredMetadata?.name ?? descriptor.name : preferredMetadata?.name ?? generatedNameUpdate;
      if (pathReassigned && existing.type === "state") {
        const common = { ...existing.common, name: nameUpdate };
        delete common.custom;
        if (preferredMetadata?.custom !== void 0) {
          common.custom = preferredMetadata.custom;
        }
        await this.setObjectAsync(id, {
          ...existing,
          type: "state",
          common: {
            ...common,
            type: descriptor.type,
            role: descriptor.role,
            read: true,
            write: false
          },
          native: { ...existing.native, portalRecordFieldDisplayName: descriptor.name }
        });
      } else {
        await this.extendObjectAsync(id, {
          common: {
            ...nameUpdate ? { name: nameUpdate } : {},
            ...preferredMetadata?.custom === void 0 ? {} : { custom: preferredMetadata.custom },
            type: descriptor.type,
            role: descriptor.role,
            read: true,
            write: false
          },
          native: { portalRecordFieldDisplayName: descriptor.name }
        });
      }
    }
    await this.setAckState(id, descriptor.value);
  }
  async cleanStaleRecordChannels(base, plan) {
    const failedDeletions = [];
    for (const id of plan.staleIds) {
      try {
        await this.deleteOwnedRecordChannel(`${base}.${id}`);
      } catch {
        failedDeletions.push(id);
      }
    }
    await this.setAckState(`${base}.recordIds`, JSON.stringify([...plan.currentIds, ...failedDeletions].sort()));
    return failedDeletions.length > 0;
  }
  async cleanLegacyFieldsAtFixedPath(id, resource) {
    const fixed = await this.getObjectAsync(id);
    const tracked = fixed?.native?.portalRecordFieldIds;
    if (fixed?.type !== "state" && fixed?.type !== "channel" || !Array.isArray(tracked)) {
      return;
    }
    const protectedFields = fixed.type === "channel" ? new Set(getFixedResourceChildPaths(resource, id).map((path) => path.toLowerCase())) : void 0;
    await this.cleanTrackedRecordFields(id, tracked, protectedFields);
  }
  async cleanLegacyRecordContainer(id) {
    const prefix = `${this.namespace}.${id}.`;
    const { rows } = await this.getObjectListAsync({ startkey: prefix, endkey: `${prefix}\uFFFF` });
    for (const { id: fullId, value } of rows) {
      if (fullId.startsWith(prefix) && !fullId.slice(prefix.length).includes(".") && this.isOwnedRecordChannel(value)) {
        await this.deleteOwnedRecordChannel(fullId.slice(this.namespace.length + 1));
      }
    }
  }
  async cleanTrackedLegacyRecordChannel(id) {
    const channel = await this.getObjectAsync(id);
    const tracked = channel?.native?.portalRecordFieldIds;
    if (channel?.type !== "channel" || channel._id !== `${this.namespace}.${id}` || typeof channel.native?.portalRecordDisplayName !== "string" || !Array.isArray(tracked)) {
      return;
    }
    await this.cleanTrackedRecordFields(id, tracked);
    const prefix = `${this.namespace}.${id}.`;
    const { rows } = await this.getObjectListAsync({ startkey: prefix, endkey: `${prefix}\uFFFF` });
    if (!rows.some((row) => row.id.startsWith(prefix))) {
      await this.deleteObjectPreservingCustom(id);
    }
  }
  async cleanTrackedRecordFields(id, tracked, protectedFields) {
    for (const field of new Set(tracked)) {
      if (typeof field !== "string" || !RECORD_ID_PATTERN.test(field) || protectedFields?.has(field.toLowerCase())) {
        continue;
      }
      const childId = `${id}.${field}`;
      const child = await this.getObjectAsync(childId);
      if (child?.type === "state" && child._id === `${this.namespace}.${childId}` && typeof child.native?.portalRecordFieldDisplayName === "string") {
        await this.deleteObjectPreservingCustom(childId);
      }
    }
  }
  async readLegacyProfileIds(base) {
    const snapshot = await this.getStateAsync(`${base}.json`);
    const legacyIds = /* @__PURE__ */ new Map();
    if (typeof snapshot?.val !== "string") {
      return legacyIds;
    }
    try {
      const records = JSON.parse(snapshot.val);
      if (!this.isParsedRecordArray(records)) {
        return legacyIds;
      }
      const occurrences = /* @__PURE__ */ new Map();
      for (const record of records) {
        if (record.format === "json" && record.fields?.recordType === "profile" && typeof record.fields.label === "string") {
          const currentId = (0, import_portal_parser.getProfileFieldId)(record.fields.label, occurrences);
          if (currentId !== record.id) {
            legacyIds.set((0, import_dynamic_record_sync.toSafeDynamicRecordId)(currentId), (0, import_dynamic_record_sync.toSafeDynamicRecordId)(record.id));
          }
        }
      }
    } catch {
      return /* @__PURE__ */ new Map();
    }
    return legacyIds;
  }
  async commitCompleteResource(resource, records, base = getResourceBase(resource), dateWindow) {
    const substitutionWindow = resource === "substitutions" ? dateWindow ?? (0, import_portal_dates.getPortalDateWindow)() : void 0;
    const manifestId = `${base}.recordIds`;
    const previousIds = await this.readRecordManifest(manifestId);
    const previousPaths = await this.readRecordPathMapping(base);
    const previousPathOwners = /* @__PURE__ */ new Map();
    for (const [sourceId, paths] of previousPaths) {
      for (const path of paths) {
        previousPathOwners.set(path.toLowerCase(), sourceId);
      }
    }
    const pathEntries = records.map((record) => ({
      sourceId: (0, import_dynamic_record_sync.toSafeDynamicRecordId)(record.id),
      displayName: getReadableRecordPathName(resource, record)
    }));
    const plan = (0, import_dynamic_record_sync.planDynamicRecordSync)(
      previousIds,
      pathEntries.map((entry) => entry.sourceId),
      true
    );
    if (!plan) {
      return false;
    }
    const dailyGroups = substitutionWindow ? groupDailySubstitutionRows(records, substitutionWindow) : void 0;
    const substitutionRecordPaths = dailyGroups && substitutionWindow ? getSubstitutionRecordPaths(records, substitutionWindow) : void 0;
    if (substitutionRecordPaths) {
      const used = new Set([...substitutionRecordPaths.values()].map((path) => path.toLowerCase()));
      for (const [sourceId, path] of substitutionRecordPaths) {
        const [parent, segment] = path.split(".");
        const blocked = new Set(
          (await this.reserveUnownedRecordPaths(`${base}.${parent}`, /* @__PURE__ */ new Map())).map(
            (r) => r.path.toLowerCase()
          )
        );
        if (!blocked.has(segment.toLowerCase())) {
          continue;
        }
        let suffix = 2;
        while (blocked.has(`${segment}-${suffix}`) || used.has(`${parent}.${segment}-${suffix}`)) {
          suffix++;
        }
        const replacement = `${parent}.${segment}-${suffix}`;
        used.add(replacement);
        substitutionRecordPaths.set(sourceId, replacement);
      }
    }
    const currentPreviousPaths = /* @__PURE__ */ new Map();
    const reassignedSourceIds = /* @__PURE__ */ new Set();
    if (dailyGroups && substitutionRecordPaths) {
      for (const record of records) {
        const sourceId = (0, import_dynamic_record_sync.toSafeDynamicRecordId)(record.id);
        const activePath = getCurrentSubstitutionRecordPath(previousPaths.get(sourceId) ?? [], record);
        if (activePath) {
          currentPreviousPaths.set(sourceId, activePath);
        }
        const recordPath = substitutionRecordPaths.get(sourceId);
        const previousOwner = recordPath ? previousPathOwners.get(recordPath.toLowerCase()) : void 0;
        if (recordPath !== void 0 && activePath !== void 0 && recordPath !== activePath || previousOwner !== void 0 && previousOwner !== sourceId) {
          reassignedSourceIds.add(sourceId);
        }
      }
    }
    const previousCustomNames = /* @__PURE__ */ new Map();
    if (dailyGroups) {
      for (const record of records) {
        const sourceId = (0, import_dynamic_record_sync.toSafeDynamicRecordId)(record.id);
        const activePath = currentPreviousPaths.get(sourceId);
        if (!reassignedSourceIds.has(sourceId) || !activePath) {
          continue;
        }
        const previousObject = await this.getObjectAsync(`${base}.${activePath}`);
        const previousName = previousObject?.common?.name;
        if (isStringOrTranslated(previousName) && previousName !== previousObject?.native?.portalRecordDisplayName && previousName !== `Record ${record.id}`) {
          previousCustomNames.set(sourceId, previousName);
        }
      }
    }
    const previousFieldMetadata = /* @__PURE__ */ new Map();
    if (dailyGroups) {
      for (const record of records) {
        const sourceId = (0, import_dynamic_record_sync.toSafeDynamicRecordId)(record.id);
        const activePath = currentPreviousPaths.get(sourceId);
        if (!reassignedSourceIds.has(sourceId) || !activePath) {
          continue;
        }
        const priorPaths = [activePath];
        const fields = /* @__PURE__ */ new Map();
        for (const descriptor of getRecordFieldDescriptors(record, resource)) {
          const fieldIds = [
            ...new Set([descriptor.id, descriptor.previousId].filter((id) => !!id))
          ];
          let customName;
          let customSettings;
          let customSourceId;
          for (const path of priorPaths) {
            for (const fieldId of fieldIds) {
              const previousId = `${base}.${path}.${fieldId}`;
              const previousField = await this.getObjectAsync(previousId);
              if (previousField?.type !== "state") {
                continue;
              }
              const previousName = previousField.common.name;
              const generatedName = previousField.native?.portalRecordFieldDisplayName;
              if (customName === void 0 && isStringOrTranslated(previousName) && previousName !== (typeof generatedName === "string" ? generatedName : descriptor.name)) {
                customName = previousName;
              }
              const custom = previousField.common.custom;
              if (customSettings === void 0 && typeof custom === "object" && custom !== null && !Array.isArray(custom)) {
                customSettings = custom;
                customSourceId = previousId;
              }
            }
          }
          if (customName !== void 0 || customSettings !== void 0) {
            fields.set(descriptor.id, {
              ...customName === void 0 ? {} : { name: customName },
              ...customSettings === void 0 ? {} : { custom: customSettings, customSourceId }
            });
          }
        }
        if (fields.size > 0) {
          previousFieldMetadata.set(sourceId, fields);
        }
      }
    }
    const pendingFieldMetadataId = `${base}.pendingRecordFieldMetadata`;
    const pendingRecordMetadata = dailyGroups ? await this.readPendingRecordFieldMetadata(pendingFieldMetadataId, base) : /* @__PURE__ */ new Map();
    if (dailyGroups) {
      for (const record of records) {
        const sourceId = (0, import_dynamic_record_sync.toSafeDynamicRecordId)(record.id);
        const targetPath = substitutionRecordPaths?.get(sourceId);
        const pending = pendingRecordMetadata.get(sourceId);
        if (!targetPath || pending?.appliedPath !== targetPath) {
          continue;
        }
        const targetId = `${base}.${targetPath}`;
        const targetChannel = await this.getObjectAsync(targetId);
        const generatedName = getReadableRecordName(record);
        if (targetChannel?.type !== "channel" || targetChannel.native?.portalRecordDisplayName !== generatedName) {
          continue;
        }
        const targetName = targetChannel.common.name;
        if (isStringOrTranslated(targetName)) {
          if (targetName !== generatedName && targetName !== `Record ${record.id}`) {
            pending.name = targetName;
          } else {
            delete pending.name;
            previousCustomNames.delete(sourceId);
          }
        }
        for (const descriptor of getRecordFieldDescriptors(record, resource)) {
          const fieldId = `${targetId}.${descriptor.id}`;
          const field = await this.getObjectAsync(fieldId);
          if (field?.type !== "state" || field.native?.portalRecordFieldDisplayName !== descriptor.name) {
            continue;
          }
          const metadata = pending.fields.get(descriptor.id) ?? {};
          const fieldName = field.common.name;
          if (isStringOrTranslated(fieldName) && fieldName !== descriptor.name) {
            metadata.name = fieldName;
          } else {
            delete metadata.name;
          }
          const custom = field.common.custom;
          if (typeof custom === "object" && custom !== null && !Array.isArray(custom)) {
            metadata.custom = custom;
          } else {
            delete metadata.custom;
            delete metadata.customSourceId;
          }
          if (metadata.name !== void 0 || metadata.custom !== void 0) {
            pending.fields.set(descriptor.id, metadata);
          } else {
            pending.fields.delete(descriptor.id);
          }
        }
        if (pending.fields.size > 0) {
          previousFieldMetadata.set(sourceId, new Map(pending.fields));
        } else {
          previousFieldMetadata.delete(sourceId);
        }
      }
      for (const [sourceId, metadata] of pendingRecordMetadata) {
        if (metadata.name !== void 0) {
          previousCustomNames.set(sourceId, metadata.name);
        }
        const fields = previousFieldMetadata.get(sourceId) ?? /* @__PURE__ */ new Map();
        for (const [fieldId, fieldMetadata] of metadata.fields) {
          fields.set(fieldId, fieldMetadata);
        }
        if (fields.size > 0) {
          previousFieldMetadata.set(sourceId, fields);
        }
      }
      const metadataSourceIds = /* @__PURE__ */ new Set([...previousFieldMetadata.keys(), ...previousCustomNames.keys()]);
      for (const sourceId of metadataSourceIds) {
        const fields = previousFieldMetadata.get(sourceId) ?? /* @__PURE__ */ new Map();
        const channelName = previousCustomNames.get(sourceId);
        const pending = pendingRecordMetadata.get(sourceId);
        if (pending) {
          pending.name ??= channelName;
          for (const [fieldId, metadata] of fields) {
            if (!pending.fields.has(fieldId)) {
              pending.fields.set(fieldId, metadata);
            }
          }
          for (const [fieldId, metadata] of pending.fields) {
            fields.set(fieldId, metadata);
          }
          if (pending.name !== void 0) {
            previousCustomNames.set(sourceId, pending.name);
          }
        } else {
          pendingRecordMetadata.set(sourceId, {
            ...channelName === void 0 ? {} : { name: channelName },
            fields: new Map(fields)
          });
        }
      }
      if (pendingRecordMetadata.size > 0) {
        await this.ensureState(
          pendingFieldMetadataId,
          "Pending record metadata migration (JSON)",
          "string",
          "json",
          "{}"
        );
        await this.setAckState(pendingFieldMetadataId, serializePendingRecordMetadata(pendingRecordMetadata));
      }
    }
    const previousDailyDates = dailyGroups ? await this.readDailySubstitutionDates(`${base}.dailyJsonDates`) : [];
    const reservedDailyDates = /* @__PURE__ */ new Set([...previousDailyDates, ...dailyGroups?.keys() ?? []]);
    const fixedResourcePaths = new Set(getFixedResourceChildPaths(resource, base));
    const normalizedFixedPaths = new Set([...fixedResourcePaths].map((path) => path.toLowerCase()));
    const reservedFixedPaths = /* @__PURE__ */ new Set([...normalizedFixedPaths, ...reservedDailyDates]);
    const pathReservations = [...reservedFixedPaths].map((path, index) => ({
      ownerId: `fixed:${index}:${path}`,
      path,
      fixed: true
    }));
    const existingChannels = /* @__PURE__ */ new Map();
    for (const sourceId of /* @__PURE__ */ new Set([...previousIds, ...previousPaths.keys()])) {
      const paths = previousPaths.get(sourceId) ?? [sourceId];
      for (const path of paths) {
        const object = await this.getObjectAsync(`${base}.${path}`);
        if (this.isOwnedRecordChannel(object)) {
          pathReservations.push({ ownerId: sourceId, path });
        }
        if (this.isOwnedRecordChannel(object) && !existingChannels.has(path)) {
          existingChannels.set(path, sourceId);
        }
      }
    }
    pathReservations.push(
      ...(await this.reserveUnownedRecordPaths(base, existingChannels)).filter(
        (r) => !reservedFixedPaths.has(r.path.toLowerCase())
      )
    );
    const retainedPaths = /* @__PURE__ */ new Map();
    if (!substitutionWindow) {
      const legacyProfileIds = resource === "account" ? await this.readLegacyProfileIds(base) : void 0;
      for (const [index, record] of records.entries()) {
        const { sourceId } = pathEntries[index];
        const prior = previousPaths.get(sourceId)?.[0];
        if (prior && existingChannels.get(prior) === sourceId && !reservedFixedPaths.has(prior.toLowerCase()) && (await this.getObjectAsync(`${base}.${prior}`))?.native?.portalRecordDisplayName === getReadableRecordName(record)) {
          retainedPaths.set(sourceId, prior);
          reservedFixedPaths.add(prior.toLowerCase());
          continue;
        }
        if (resource !== "account" && (record.format !== "html" || record.childSection || (0, import_portal_parser.canonicalPortalSection)(record.section) === record.section)) {
          continue;
        }
        const ownerId = previousPaths.has(sourceId) ? sourceId : legacyProfileIds?.get(sourceId) ?? sourceId;
        const path = previousPaths.get(ownerId)?.find(
          (candidate) => SAFE_READABLE_PATH_PATTERN.test(candidate) && !reservedFixedPaths.has(candidate) && existingChannels.get(candidate) === ownerId
        );
        if (path) {
          retainedPaths.set(sourceId, path);
          reservedFixedPaths.add(path);
        }
      }
    }
    const currentPaths = substitutionRecordPaths ?? allocateSegmentsWithReservations(
      pathEntries.filter(({ sourceId }) => !retainedPaths.has(sourceId)),
      [...pathReservations, ...[...retainedPaths].map(([ownerId, path]) => ({ ownerId, path, fixed: true }))]
    );
    for (const [sourceId, path] of retainedPaths) {
      currentPaths.set(sourceId, path);
    }
    const currentSegments = new Set([...currentPaths.values()].map((path) => path.toLowerCase()));
    const dataJson = JSON.stringify(records);
    if (typeof dataJson !== "string") {
      throw new Error("Invalid JSON data");
    }
    if (dailyGroups) {
      const parentChannels = /* @__PURE__ */ new Set([
        ...dailyGroups.keys(),
        ...[...currentPaths.values()].map((path) => path.split(".")[0])
      ]);
      for (const parentChannel of parentChannels) {
        await this.ensureChannel(`${base}.${parentChannel}`, getSubstitutionDayChannelName(parentChannel));
      }
    }
    await this.setAckState(manifestId, JSON.stringify([.../* @__PURE__ */ new Set([...previousIds, ...plan.currentIds])].sort()));
    let cleanupPending = false;
    for (const record of records) {
      if (typeof JSON.stringify(record) !== "string") {
        throw new Error("Invalid JSON record");
      }
      const sourceId = (0, import_dynamic_record_sync.toSafeDynamicRecordId)(record.id);
      const recordPath = currentPaths.get(sourceId);
      if (!recordPath) {
        throw new Error("Missing readable record path");
      }
      const legacyObjectIds = [
        `${base}.${sourceId}`,
        ...(previousPaths.get(sourceId) ?? []).filter(
          (path) => !dailyGroups || !currentSegments.has(path.toLowerCase()) || previousPathOwners.get(path.toLowerCase()) === sourceId
        ).map((path) => `${base}.${path}`),
        `${base}.records.${sourceId}`
      ];
      const pathReassigned = dailyGroups !== void 0 && reassignedSourceIds.has(sourceId);
      const recordCleanupPending = await this.commitRecordChannel(
        base,
        record,
        recordPath,
        [...new Set(legacyObjectIds)],
        isCompactRecordResource(resource),
        resource,
        pathReassigned,
        previousCustomNames.get(sourceId),
        previousFieldMetadata.get(sourceId)
      );
      cleanupPending = recordCleanupPending || cleanupPending;
      const pendingMetadata = pendingRecordMetadata.get(sourceId);
      if (dailyGroups && pendingMetadata) {
        pendingMetadata.appliedPath = recordPath;
        await this.setAckState(pendingFieldMetadataId, serializePendingRecordMetadata(pendingRecordMetadata));
      }
    }
    if (dailyGroups) {
      for (const fields of previousFieldMetadata.values()) {
        for (const metadata of fields.values()) {
          if (!metadata.customSourceId || metadata.custom === void 0) {
            continue;
          }
          const relativeId = metadata.customSourceId.slice(base.length + 1);
          const sourcePath = relativeId.slice(0, relativeId.lastIndexOf("."));
          if (currentSegments.has(sourcePath.toLowerCase())) {
            continue;
          }
          try {
            const previousField = await this.getObjectAsync(metadata.customSourceId);
            if (previousField?.type === "state" && JSON.stringify(previousField.common.custom) === JSON.stringify(metadata.custom)) {
              const common = { ...previousField.common };
              delete common.custom;
              await this.setObjectAsync(metadata.customSourceId, { ...previousField, common });
            }
          } catch {
            cleanupPending = true;
          }
        }
      }
      cleanupPending = await this.commitDailySubstitutionJson(base, dailyGroups, previousDailyDates) || cleanupPending;
    }
    await this.setAckState(`${base}.json`, dataJson);
    if (resource === "messages") {
      await this.setAckState(`${base}.unreadCount`, this.getUnreadMessageCount(records));
    }
    const pathsToRemove = /* @__PURE__ */ new Map();
    const sourceIds = /* @__PURE__ */ new Set([...previousIds, ...previousPaths.keys()]);
    for (const sourceId of sourceIds) {
      const currentPath = currentPaths.get(sourceId);
      const oldPaths = new Set(previousPaths.get(sourceId) ?? []);
      if ((previousIds.includes(sourceId) || previousPaths.has(sourceId)) && sourceId !== currentPath) {
        oldPaths.add(sourceId);
      }
      for (const oldPath of oldPaths) {
        const normalizedOldPath = oldPath.toLowerCase();
        const [root, child] = normalizedOldPath.split(".");
        if (currentSegments.has(normalizedOldPath) || child && (normalizedFixedPaths.has(root) || currentSegments.has(root) || currentSegments.has(`${root}.${child}`)) || resource === "substitutions" && (root === "undated" && !child || reservedDailyDates.has(root) && (!child || child === "json"))) {
          continue;
        }
        try {
          const id = `${base}.${oldPath}`;
          if (fixedResourcePaths.has(oldPath)) {
            if (oldPath !== "records") {
              await this.cleanLegacyFieldsAtFixedPath(id, resource);
            }
          } else if (normalizedFixedPaths.has(normalizedOldPath)) {
            if (previousPaths.get(sourceId)?.includes(oldPath) || previousIds.includes(sourceId)) {
              await this.cleanTrackedLegacyRecordChannel(id);
            }
          } else if (reservedDailyDates.has(root)) {
            if (oldPath === `${root}.${child}`) {
              await this.cleanTrackedLegacyRecordChannel(id);
            }
          } else {
            await this.deleteOwnedRecordChannel(id);
          }
        } catch {
          cleanupPending = true;
          const failedPaths = pathsToRemove.get(sourceId) ?? /* @__PURE__ */ new Set();
          failedPaths.add(oldPath);
          pathsToRemove.set(sourceId, failedPaths);
        }
      }
    }
    if (!currentSegments.has("records")) {
      try {
        await this.cleanLegacyRecordContainer(`${base}.records`);
      } catch {
        cleanupPending = true;
      }
    }
    const nextPaths = /* @__PURE__ */ new Map();
    for (const [sourceId, path] of currentPaths) {
      nextPaths.set(sourceId, [path, ...pathsToRemove.get(sourceId) ?? []]);
    }
    for (const [sourceId, paths] of pathsToRemove) {
      if (!currentPaths.has(sourceId)) {
        nextPaths.set(sourceId, [...paths]);
      }
    }
    const staleIdsPendingCleanup = [...pathsToRemove.keys()].filter((sourceId) => !currentPaths.has(sourceId));
    await this.writeRecordPathMapping(base, nextPaths);
    await this.setAckState(
      manifestId,
      JSON.stringify([.../* @__PURE__ */ new Set([...plan.currentIds, ...staleIdsPendingCleanup])].sort())
    );
    if (dailyGroups && pendingRecordMetadata.size > 0) {
      for (const sourceId of plan.currentIds) {
        pendingRecordMetadata.delete(sourceId);
      }
      await this.setAckState(pendingFieldMetadataId, serializePendingRecordMetadata(pendingRecordMetadata));
    }
    return cleanupPending;
  }
  async commitDailySubstitutionJson(base, groups, previousDates) {
    const manifestId = `${base}.dailyJsonDates`;
    for (const [channel, rows] of groups) {
      const stateId = `${base}.${channel}.json`;
      await this.ensureState(stateId, `Substitutions for ${channel} (JSON)`, "string", "json", "[]");
      await this.setAckState(stateId, JSON.stringify(rows));
    }
    const currentDates = [...groups.keys()].filter(isIsoCalendarDate);
    const failedDeletions = [];
    for (const date of previousDates) {
      if (groups.has(date)) {
        continue;
      }
      try {
        await this.deleteOwnedPortalTree(`${base}.${date}`);
      } catch {
        failedDeletions.push(date);
      }
    }
    await this.setAckState(manifestId, JSON.stringify([...currentDates, ...failedDeletions].sort()));
    return failedDeletions.length > 0;
  }
  async readPendingRecordFieldMetadata(id, base) {
    const state = await this.getStateAsync(id);
    if (typeof state?.val !== "string") {
      return /* @__PURE__ */ new Map();
    }
    try {
      const value = JSON.parse(state.val);
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return /* @__PURE__ */ new Map();
      }
      const pending = /* @__PURE__ */ new Map();
      for (const [sourceId, recordValue] of Object.entries(value)) {
        if (!RECORD_ID_PATTERN.test(sourceId) || typeof recordValue !== "object" || recordValue === null || Array.isArray(recordValue)) {
          continue;
        }
        const record = recordValue;
        const name = isStringOrTranslated(record.name) ? record.name : void 0;
        const appliedPath = typeof record.appliedPath === "string" && SAFE_READABLE_RECORD_PATH_PATTERN.test(record.appliedPath) ? record.appliedPath : void 0;
        const fieldsValue = record.fields;
        const fields = /* @__PURE__ */ new Map();
        if (typeof fieldsValue === "object" && fieldsValue !== null && !Array.isArray(fieldsValue)) {
          for (const [fieldId, metadataValue] of Object.entries(fieldsValue)) {
            if (!RECORD_ID_PATTERN.test(fieldId) || typeof metadataValue !== "object" || metadataValue === null || Array.isArray(metadataValue)) {
              continue;
            }
            const metadata = metadataValue;
            const fieldName = isStringOrTranslated(metadata.name) ? metadata.name : void 0;
            const custom = metadata.custom;
            const customSettings = typeof custom === "object" && custom !== null && !Array.isArray(custom) ? custom : void 0;
            const customSourceId = typeof metadata.customSourceId === "string" && metadata.customSourceId.startsWith(`${base}.`) ? metadata.customSourceId : void 0;
            if (fieldName !== void 0 || customSettings !== void 0) {
              fields.set(fieldId, {
                ...fieldName === void 0 ? {} : { name: fieldName },
                ...customSettings === void 0 ? {} : { custom: customSettings, ...customSourceId ? { customSourceId } : {} }
              });
            }
          }
        }
        if (name !== void 0 || fields.size > 0 || appliedPath !== void 0) {
          pending.set(sourceId, {
            ...name === void 0 ? {} : { name },
            fields,
            ...appliedPath === void 0 ? {} : { appliedPath }
          });
        }
      }
      return pending;
    } catch {
      return /* @__PURE__ */ new Map();
    }
  }
  async readDailySubstitutionDates(id) {
    const state = await this.getStateAsync(id);
    if (typeof state?.val !== "string") {
      return [];
    }
    try {
      const value = JSON.parse(state.val);
      return Array.isArray(value) ? [
        ...new Set(
          value.filter((date) => typeof date === "string" && isIsoCalendarDate(date))
        )
      ].sort() : [];
    } catch {
      return [];
    }
  }
  async readRecordManifest(id) {
    const state = await this.getStateAsync(id);
    if (typeof state?.val !== "string") {
      return [];
    }
    try {
      const value = JSON.parse(state.val);
      return Array.isArray(value) ? value.filter((item) => typeof item === "string" && RECORD_ID_PATTERN.test(item)) : [];
    } catch {
      return [];
    }
  }
  responseStatus(classification) {
    const statuses = {
      forbidden: "permission-denied",
      "not-found": "not-available",
      "rate-limited": "rate-limited",
      "session-expired": "authentication-failed",
      "response-too-large": "response-too-large",
      "blocked-redirect": "blocked-redirect",
      "redirect-limit": "redirect-limit",
      "client-error": "request-error",
      "server-error": "server-error",
      redirect: "redirect",
      unknown: "unknown-response"
    };
    return statuses[classification] ?? "request-error";
  }
  isExpectedUnavailable(status) {
    return status === "unavailable" || status === "permission-denied" || status === "feature-unavailable" || status === "not-available";
  }
  async onUnload(callback) {
    this.unloading = true;
    this.schoolSearchAbort.abort();
    this.cancelRefreshTimer();
    for (const session of this.activeSessions) {
      session.close();
    }
    try {
      await this.activeRefresh;
    } catch {
      this.log.debug("An in-progress refresh ended during shutdown.");
    } finally {
      callback();
    }
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  SchulportalHessenAdapter
});
//# sourceMappingURL=adapter.js.map
