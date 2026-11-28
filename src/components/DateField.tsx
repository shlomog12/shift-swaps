import { useRef } from 'react';
import { formatLongDate } from '../lib/dates';
import { CalendarIcon } from './Icons';

/**
 * A date field that shows the date with the month's name ("יום שני, 4 בינואר 2027"). The browser's own date
 * box follows the device's locale, so 4 January can show as 01/04 and be read as 1 April. The native input
 * still sits on top (transparent), so tapping opens the device's date picker.
 */
export function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <label className="date-field">
      <span>{label}</span>
      <span className="date-box">
        <span className="date-text">{value ? formatLongDate(value) : 'בחירת תאריך'}</span>
        <CalendarIcon size={18} />
        <input
          ref={ref}
          type="date"
          value={value}
          aria-label={value ? `${label}: ${formatLongDate(value)}` : label}
          onChange={(e) => onChange(e.target.value)}
          onClick={() => {
            // On a computer, clicking the box should open the calendar, not edit a hidden digit.
            try {
              ref.current?.showPicker?.();
            } catch {
              // Some browsers refuse showPicker outside a direct click; the native behaviour still works.
            }
          }}
        />
      </span>
    </label>
  );
}
