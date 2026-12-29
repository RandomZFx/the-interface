import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type TodoFields, type TodoRow, type TodoState } from '../api.ts';
import { useHouseChange } from '../live.ts';

/**
 * The shared list as one screen holds it. A tick shows at once and is put back
 * if the house refuses it; every answer is the whole list, so two people at two
 * screens agree within seconds. An answer asked for before the last change
 * never lands over it.
 */
const POLL_MS = 10_000;

export type Todo = {
  state: TodoState | null;
  problem: string;
  tick: (row: TodoRow) => void;
  save: (fields: TodoFields, id?: string) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
};

export function useTodo(at: 'wall' | 'portal', initial?: TodoState | null): Todo {
  const [state, setState] = useState<TodoState | null>(initial ?? null);
  const [problem, setProblem] = useState('');
  const turn = useRef(0), live = useRef(true);

  const read = useCallback(async () => {
    const mine = turn.current;
    // A list that has not changed is kept as it is, so a quiet read draws nothing again.
    try { const next = await api.todo(at); if (live.current && mine === turn.current) setState((was) => (was && JSON.stringify(was) === JSON.stringify(next) ? was : next)); } catch { /* the last list stays; the next read tries again */ }
  }, [at]);
  useEffect(() => {
    live.current = true;
    void read();
    const id = window.setInterval(read, POLL_MS);
    const seen = () => { if (document.visibilityState === 'visible') void read(); };
    document.addEventListener('visibilitychange', seen);
    return () => { live.current = false; window.clearInterval(id); document.removeEventListener('visibilitychange', seen); };
  }, [read]);
  useHouseChange(at, () => void read());

  const change = useCallback(async (path: string, method: string, body?: unknown): Promise<boolean> => {
    const mine = ++turn.current;
    try {
      const next = await api.todo(at, path, method, body);
      if (live.current && mine === turn.current) setState(next);
      if (live.current) setProblem('');
      return true;
    } catch (error) {
      if (live.current) setProblem(error instanceof Error ? error.message : 'That did not save. Try again.');
      turn.current++;
      void read();
      return false;
    }
  }, [at, read]);

  const tick = useCallback((row: TodoRow) => {
    const done = !row.done;
    setState((was) => was && { ...was, today: was.today.map((one) => (one.id === row.id ? { ...one, done, late: !done && one.due < was.day } : one)) });
    void change(`/items/${row.id}/done`, 'POST', { due: row.due, done });
  }, [change]);
  const save = useCallback((fields: TodoFields, id?: string) => change(id ? `/items/${id}` : '/items', id ? 'PATCH' : 'POST', fields), [change]);
  const remove = useCallback((id: string) => change(`/items/${id}`, 'DELETE'), [change]);
  return { state, problem, tick, save, remove };
}
