import { useState } from 'react';

const options = ['Immediately', 'Within 2 weeks', 'Within 30 days', 'Within 60 days', 'After 60 days'];

export function AvailabilitySelect({ value, onChange, required = false }: {
  value: string; onChange: (value: string) => void; required?: boolean;
}) {
  const [otherSelected, setOtherSelected] = useState(false);
  const custom = otherSelected || (value !== '' && !options.includes(value));

  return <>
    <select required={required} value={custom ? 'other' : value} onChange={event => {
      if (event.target.value === 'other') {
        setOtherSelected(true);
        onChange('');
      } else {
        setOtherSelected(false);
        onChange(event.target.value);
      }
    }}>
      <option value="" disabled>Select availability</option>
      {options.map(option => <option key={option} value={option}>{option}</option>)}
      <option value="other">Other — specify</option>
    </select>
    {custom && <input required={required} minLength={2} maxLength={160} value={value} onChange={event => onChange(event.target.value)} placeholder="Tell us when you can start" aria-label="Specify your availability" />}
  </>;
}
