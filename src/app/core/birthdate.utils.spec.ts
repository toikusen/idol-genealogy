import { birthDaysInMonth, composeBirthdate, daysUntilBirthday, formatBirthdate, hasBirthDay } from './birthdate.utils';

describe('formatBirthdate', () => {
  it('renders a full MM-DD or legacy YYYY-MM-DD birthdate unchanged', () => {
    expect(formatBirthdate('06-05')).toBe('6月5日');
    expect(formatBirthdate('1995-01-24')).toBe('1月24日');
  });

  it('renders only the month when the day is unknown (00)', () => {
    expect(formatBirthdate('06-00')).toBe('6月');
    expect(formatBirthdate('1995-06-00')).toBe('6月');
  });

  it('returns the fallback for empty or unparsable values', () => {
    expect(formatBirthdate(null)).toBe('—');
    expect(formatBirthdate('')).toBe('—');
    expect(formatBirthdate('June')).toBe('—');
    expect(formatBirthdate('June', 'June')).toBe('June');
  });
});

describe('hasBirthDay', () => {
  it('is true only when both month and day are known', () => {
    expect(hasBirthDay('06-05')).toBeTrue();
    expect(hasBirthDay('1995-06-05')).toBeTrue();
    expect(hasBirthDay('06-00')).toBeFalse();
    expect(hasBirthDay(null)).toBeFalse();
    expect(hasBirthDay('June')).toBeFalse();
  });
});

describe('daysUntilBirthday', () => {
  const today = new Date(2027, 4, 20); // 2027-05-20 local midnight

  it('counts days to the next occurrence of a full birthdate', () => {
    expect(daysUntilBirthday('05-20', today)).toBe(0);
    expect(daysUntilBirthday('06-01', today)).toBe(12);
    expect(daysUntilBirthday('1995-05-21', today)).toBe(1);
  });

  it('rolls over to next year once the date has passed', () => {
    expect(daysUntilBirthday('05-19', today)).toBe(365);
  });

  it('returns null when the day is unknown, instead of reading 06-00 as May 31', () => {
    expect(daysUntilBirthday('06-00', today)).toBeNull();
  });

  it('returns null for unparsable values', () => {
    expect(daysUntilBirthday('June', today)).toBeNull();
  });
});

describe('composeBirthdate', () => {
  it('builds MM-DD from month and day selectors', () => {
    expect(composeBirthdate(6, 5)).toBe('06-05');
    expect(composeBirthdate('12', '31')).toBe('12-31');
  });

  it('keeps a month-only birthdate as MM-00 so editing other fields does not erase it', () => {
    expect(composeBirthdate(6, 0)).toBe('06-00');
    expect(composeBirthdate('6', '0')).toBe('06-00');
  });

  it('returns null when no month is chosen', () => {
    expect(composeBirthdate(0, 0)).toBeNull();
    expect(composeBirthdate(0, 5)).toBeNull();
  });
});

describe('birthDaysInMonth', () => {
  it('gives the days of the month for numbers and select strings, Feb with 29', () => {
    expect([1, 2, 4, 6, 9, 11, 12].map(birthDaysInMonth)).toEqual([31, 29, 30, 30, 30, 30, 31]);
    expect(birthDaysInMonth('2')).toBe(29);
    expect(birthDaysInMonth('4')).toBe(30);
  });
});

describe('composeBirthdate with a day past the month end', () => {
  it('treats the leftover day as unchosen instead of saving 02-31', () => {
    expect(composeBirthdate('2', '31')).toBe('02-00');
    expect(composeBirthdate(4, 31)).toBe('04-00');
    expect(composeBirthdate('2', '29')).toBe('02-29');
  });
});
