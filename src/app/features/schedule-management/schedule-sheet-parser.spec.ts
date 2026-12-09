import { SheetCell } from '../../core/utils/xlsx-reader';
import { parseScheduleFile, parseScheduleRows, parseSheetDate, parseSheetTime } from './schedule-sheet-parser';

const c = (value: SheetCell['value'], format: SheetCell['format'] = null): SheetCell => ({ value, format });
const row = (...v: SheetCell['value'][]) => v.map((x) => c(x));

describe('schedule-sheet-parser', () => {
  it('keeps Date and Day separate (Day is never used as the date)', () => {
    const r = parseScheduleRows([
      row('Date', 'Day', 'Start Time', 'End Time', 'Activity', 'Category'),
      row('2026-12-07', 'Monday', '09:00 AM', '10:00 AM', 'HMIS project work', 'Work'),
      row('2026-12-08', 'Tuesday', '01:30 PM', '03:00 PM', 'Angular practice', 'Learning'),
    ]);
    expect(r.columns).toEqual(['Date', 'Day', 'Start Time', 'End Time', 'Activity', 'Category']);
    expect(r.entries).toEqual([
      { date: '2026-12-07', start_time: '09:00', end_time: '10:00', activity: 'HMIS project work', notes: null },
      { date: '2026-12-08', start_time: '13:30', end_time: '15:00', activity: 'Angular practice', notes: null },
    ]);
    expect(r.rejected.length).toBe(0);
    expect(r.warnings.length).toBe(0);
  });

  it('works with header names in any order and case', () => {
    const r = parseScheduleRows([row('ACTIVITY', 'end time', 'Start_Time', 'DATE'), row('Study', '8:00 PM', '6:00 PM', '07-12-2026')]);
    expect(r.entries[0]).toEqual({ date: '2026-12-07', start_time: '18:00', end_time: '20:00', activity: 'Study', notes: null });
  });

  it('reads Excel date cells, serial numbers and time fractions', () => {
    expect(parseSheetDate(c(46363, 'date')).date).toBe('2026-12-07');
    expect(parseSheetDate(c(46363)).date).toBe('2026-12-07');
    expect(parseSheetDate(c('Mon, 7 Dec 2026')).date).toBe('2026-12-07');
    expect(parseSheetDate(c('December 7, 2026')).date).toBe('2026-12-07');
    expect(parseSheetTime(c(0.375, 'time')).time).toBe('09:00');
    expect(parseSheetTime(c(46363.5625, 'datetime')).time).toBe('13:30');
    expect(parseSheetTime(c('12:00 PM')).time).toBe('12:00');
    expect(parseSheetTime(c('12:30 AM')).time).toBe('00:30');
  });

  it('gives meaningful reasons for invalid rows', () => {
    const r = parseScheduleRows([
      row('Date', 'Start Time', 'End Time', 'Activity'),
      row('Monday', '09:00 AM', '10:00 AM', 'Day instead of date'),
      row('2026-12-07', '10:00 AM', '09:00 AM', 'Reversed'),
      row('2026-12-07', '25:00', '26:00', 'Bad time'),
      row('2026-02-30', '09:00', '10:00', 'Not a real date'),
      row('2026-12-07', '09:00', '10:00', ''),
    ]);
    const reasons = r.rejected.map((x) => x.reason);
    expect(reasons[0]).toContain('day name, not a date');
    expect(reasons[1]).toBe('End time 09:00 must be after start time 10:00');
    expect(reasons[2]).toContain('Start time');
    expect(reasons[3]).toContain('not a real calendar date');
    expect(reasons[4]).toBe('Missing activity');
    expect(r.entries.length).toBe(0);
  });

  it('rejects in-file duplicates, flags overlaps and Day/Date mismatches', () => {
    const r = parseScheduleRows([
      row('Date', 'Day', 'Start Time', 'End Time', 'Activity'),
      row('2026-12-07', 'Tuesday', '9:00 AM', '10:00 AM', 'A'),
      row('2026-12-07', 'Monday', '9:00 AM', '10:00 AM', 'A'),
      row('2026-12-07', 'Monday', '9:30 AM', '10:30 AM', 'B'),
    ]);
    expect(r.rejected.map((x) => x.reason)).toEqual(['Duplicate row within the document']);
    expect(r.warnings.some((w) => w.includes('Day says “Tuesday”'))).toBeTrue();
    expect(r.warnings.some((w) => w.includes('overlaps'))).toBeTrue();
  });

  it('supports a single Time range column and blank dates continuing the previous one', () => {
    const r = parseScheduleRows([row('Date', 'Time', 'Activity'), row('2026-12-07', '9 - 10 AM', 'A'), row('', '11 AM - 12 PM', 'B')]);
    expect(r.entries.map((e) => [e.date, e.start_time, e.end_time])).toEqual([
      ['2026-12-07', '09:00', '10:00'],
      ['2026-12-07', '11:00', '12:00'],
    ]);
  });

  it('parses CSV files the same way and ignores other file types', async () => {
    const csv = 'Date,Day,Start Time,End Time,Activity\n2026-12-07,Monday,09:00 AM,10:00 AM,"Project, phase 1"\n';
    const r = (await parseScheduleFile(new File([csv], 'week.csv')))!;
    expect(r.entries[0]).toEqual({ date: '2026-12-07', start_time: '09:00', end_time: '10:00', activity: 'Project, phase 1', notes: null });
    expect(await parseScheduleFile(new File(['x'], 'plan.pdf'))).toBeNull();
  });
});
