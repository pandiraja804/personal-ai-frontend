import {
  extractTimes,
  isAffirmative,
  isNegative,
  matchTargets,
  parseScheduleCommand,
  resolveSelection,
} from './schedule-language';

const items = [
  { id: 1, activity: 'Angular Development', start_time: '09:00', end_time: '10:00' },
  { id: 2, activity: 'Python Learning', start_time: '15:00', end_time: '16:00' },
  { id: 3, activity: 'Study', start_time: '18:00', end_time: '20:00' },
  { id: 4, activity: 'Gym', start_time: '19:00', end_time: '20:00' },
  { id: 5, activity: 'Evening walk', start_time: '17:30', end_time: '18:00' },
];

describe('schedule-language', () => {
  describe('times', () => {
    it('reads 12h, 24h and ranges with a shared meridiem', () => {
      expect(extractTimes('6 PM').times.map((t) => t.hhmm)).toEqual(['18:00']);
      expect(extractTimes('18:30').times.map((t) => t.hhmm)).toEqual(['18:30']);
      expect(extractTimes('6-8 pm').times.map((t) => t.hhmm)).toEqual(['18:00', '20:00']);
      expect(extractTimes('11-1 pm').times.map((t) => t.hhmm)).toEqual(['11:00', '13:00']);
      expect(extractTimes('9:30 am').times.map((t) => t.hhmm)).toEqual(['09:30']);
    });
    it('ignores durations and reports invalid times instead of guessing', () => {
      expect(extractTimes('move it 2 hours later').times.length).toBe(0);
      expect(extractTimes('25:00').errors.length).toBe(1);
      expect(extractTimes('13 PM').errors.length).toBe(1);
      expect(extractTimes('6:75 pm').errors.length).toBe(1);
    });
  });

  describe('yes / no', () => {
    it('recognises confirmations in English and Tanglish', () => {
      for (const t of ['yes', 'Yes!', 'ok', 'confirm', 'save it', 'change it', 'go ahead', 'seri', 'ok pannu', 'yes please']) {
        expect(isAffirmative(t)).withContext(t).toBeTrue();
      }
      for (const t of ['no', 'No.', 'cancel', 'vendam', 'keep it', 'never mind', 'illa']) {
        expect(isNegative(t)).withContext(t).toBeTrue();
      }
      expect(isAffirmative('yes move gym to 8')).toBeFalse();
      expect(isNegative('no idea what to do')).toBeFalse();
    });
  });

  describe('commands', () => {
    it('range to range change', () => {
      const c = parseScheduleCommand('Change my study schedule from 6 PM–8 PM to 6 PM–7 PM')!;
      expect(c.kind).toBe('update');
      expect(c.targetRange).toEqual({ start: '18:00', end: '20:00' });
      expect([c.newStart, c.newEnd]).toEqual(['18:00', '19:00']);
      expect(matchTargets(c, items).matches.map((i) => i.id)).toEqual([3]);
    });
    it('activity to new start time', () => {
      const c = parseScheduleCommand('Change my study time to 6 PM')!;
      expect(c.activityHint).toBe('study');
      expect(c.newStart).toBe('18:00');
    });
    it('time to time without an activity', () => {
      for (const t of ['Move my 7 PM task to 8 PM', 'Change 7 PM to 8 PM']) {
        const c = parseScheduleCommand(t)!;
        expect(c.targetTime).withContext(t).toBe('19:00');
        expect(c.newStart).withContext(t).toBe('20:00');
      }
    });
    it('a time that two activities share is ambiguous (never guessed)', () => {
      const c = parseScheduleCommand('Change 7 PM to 8 PM')!;
      // Gym starts at 19:00 exactly → matched; Study only covers 19:00.
      expect(matchTargets(c, items).matches.map((i) => i.id)).toEqual([4]);
      const c2 = parseScheduleCommand('move my 7:30 pm task to 9 pm')!;
      expect(matchTargets(c2, items).matches.map((i) => i.id).sort()).toEqual([3, 4]);
    });
    it('relative shift', () => {
      const c = parseScheduleCommand('Move my study schedule one hour earlier')!;
      expect(c.shiftMinutes).toBe(-60);
      expect(parseScheduleCommand('push gym by 30 minutes later')!.shiftMinutes).toBe(30);
    });
    it('create with a range', () => {
      const c = parseScheduleCommand('Add dinner time from 7 PM to 8 PM')!;
      expect(c.kind).toBe('create');
      expect([c.activity, c.start, c.end]).toEqual(['Dinner', '19:00', '20:00']);
    });
    it('cancel by period matches several items', () => {
      const c = parseScheduleCommand('Cancel my evening schedule')!;
      expect(c.kind).toBe('cancel');
      expect(c.period).toBe('evening');
      expect(matchTargets(c, items).matches.length).toBeGreaterThan(1);
    });
    it('vague requests ask for details', () => {
      expect(parseScheduleCommand("Change today's plan")!.vague).toBeTrue();
    });
    it('questions and chat are not commands', () => {
      for (const t of ["What's my plan today?", 'What should I do next?', 'Motivate me', 'Help me focus', 'make me laugh', 'today plan']) {
        expect(parseScheduleCommand(t)).withContext(t).toBeNull();
      }
    });
    it('Tanglish change', () => {
      const c = parseScheduleCommand('Python learning-a 5 PM ku maathu')!;
      expect(c.newStart).toBe('17:00');
      expect(matchTargets(c, items).matches.map((i) => i.id)).toEqual([2]);
    });
    it('uses the focused item for "it"', () => {
      const c = parseScheduleCommand('I want to move it to 3 PM')!;
      expect(c.pronoun).toBeTrue();
      expect(matchTargets(c, items, [items[0]]).matches.map((i) => i.id)).toEqual([1]);
    });
  });

  describe('selection replies', () => {
    const opts = [items[2], items[3]];
    it('accepts numbers, ordinals, names and times', () => {
      expect(resolveSelection('2', opts)!.map((i) => i.id)).toEqual([4]);
      expect(resolveSelection('the first one', opts)!.map((i) => i.id)).toEqual([3]);
      expect(resolveSelection('gym', opts)!.map((i) => i.id)).toEqual([4]);
      expect(resolveSelection('both', opts)!.length).toBe(2);
      expect(resolveSelection('Study (6:00 PM)', opts, ['Study (6:00 PM)', 'Gym (7:00 PM)'])!.map((i) => i.id)).toEqual([3]);
      expect(resolveSelection('banana', opts)).toBeNull();
    });
  });
});
