import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { MapPin } from 'lucide-react';
import { jsonBody, rupees } from './commerce';
import { marketRequest } from './marketTypes';

export function DeliveryCheck() {
  const id = useId();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const result = await marketRequest<{ deliveryFee: number; deliveryDays: number }>('delivery/check', jsonBody({ pin }));
      const days = result.deliveryDays === 1 ? '1 day' : result.deliveryDays + ' days';
      const fee = result.deliveryFee === 0 ? 'Free delivery' : rupees.format(result.deliveryFee / 100) + ' delivery fee';
      setMessage('Delivery is available for ' + pin + '. ' + fee + ' · estimated ' + days + '.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not check delivery right now.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="retail-delivery-check" aria-labelledby={id + '-title'}>
    <div>
      <h2 id={id + '-title'}><MapPin size={19} aria-hidden="true" /> Check delivery</h2>
      <p>See if we deliver to your area and get an estimate before checkout.</p>
    </div>
    <form onSubmit={check}>
      <label htmlFor={id}>Delivery PIN code</label>
      <div>
        <input id={id} inputMode="numeric" autoComplete="postal-code" pattern="[1-9][0-9]{5}" maxLength={6}
          placeholder="6-digit PIN" value={pin} disabled={busy} required
          onChange={event => { setPin(event.target.value.replace(/[^0-9]/g, '')); setMessage(''); }} />
        <button type="submit" disabled={busy}>{busy ? 'Checking…' : 'Check PIN'}</button>
      </div>
      {message && <p role="status">{message}</p>}
    </form>
  </section>;
}
