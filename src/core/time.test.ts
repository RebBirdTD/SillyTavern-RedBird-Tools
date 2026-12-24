import { describe, expect, it } from 'vitest';
import { addedTime, parseTime } from './time';

describe('addedTime', () => {
  it('uses the import date, not the last time the card file changed', () => {
    expect(addedTime({ create_date: '2023-05-12T10:00:00.000Z', date_added: Date.UTC(2026, 11, 24) })).toBe(Date.UTC(2023, 4, 12, 10));
  });
  it('reads the old SillyTavern date format', () => {
    expect(addedTime({ create_date: '2023-5-12 @10h 20m 30s 574ms', date_added: 5 })).toBe(new Date(2023, 4, 12, 10, 20, 30).getTime());
  });
  it('falls back to the file date when the card has no usable date', () => {
    expect(addedTime({ create_date: '', date_added: 5 })).toBe(5);
    expect(addedTime({ create_date: 'unknown', date_added: 5 })).toBe(5);
    expect(parseTime(undefined)).toBe(0);
  });
});
