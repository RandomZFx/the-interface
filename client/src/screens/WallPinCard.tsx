import { useEffect, useState, type FormEvent } from 'react';
import { api, type TasksKeeperPayload } from '../api.ts';

/**
 * A person's four-digit wall PIN, on their card in Admin (2026-12). The wall
 * asks for it to open their task list and to add a calendar event. It is
 * write-only: the house keeps a hash and can say only whether one is set.
 */
export function WallPinCard({ id, name }: { id: string; name: string }) {
  const [set, setSet] = useState<boolean | null>(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let live = true;
    api.tasksRequest<TasksKeeperPayload>(`/keeper?user=${encodeURIComponent(id)}`).then((p) => { if (live) setSet(p.pin_set); }).catch(() => undefined);
    return () => { live = false; };
  }, [id]);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const value = pin;
    setPin('');
    setBusy(true);
    try {
      await api.tasksRequest(`/people/${encodeURIComponent(id)}/pin`, 'POST', { pin: value });
      setSet(true);
      setMessage('PIN saved. It works on the wall now.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The PIN could not be saved.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="card ad-card ad-form" onSubmit={(event) => void save(event)} data-wall-pin={id}>
      <div className="ad-card-title"><div><p className="label">Wall PIN</p><h2>{name}</h2></div></div>
      <p className="meta">{set === null ? '' : set ? 'A PIN is set. Type a new one to change it.' : 'No PIN yet.'} The wall asks for it to open {name}&rsquo;s tasks and to add calendar events.</p>
      <div className="ad-fields">
        <label className="ad-field"><span>Four digits, different for each person</span>
          <input type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{4}" minLength={4} maxLength={4} required
            value={pin} onChange={(event) => { setPin(event.currentTarget.value.replace(/\D/g, '')); setMessage(''); }} />
        </label>
      </div>
      <div className="ad-actions"><button className="ad-button ad-button-primary btn" type="submit" disabled={busy || pin.length !== 4}>{busy ? 'Saving…' : set ? 'Change PIN' : 'Set PIN'}</button></div>
      <p className="meta" role="status">{message}</p>
    </form>
  );
}
