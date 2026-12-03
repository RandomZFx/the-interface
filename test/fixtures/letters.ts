import type { DB } from '../../server/db.ts';

// The Messages feature is gone (2026-12) but its saved rows are still exported,
// restored and guarded. These write such rows straight into its tables.

export function claimOwl(db: DB, user: string, portrait: number, name: string, at = new Date()): void {
  db.query('INSERT INTO owlery_owls (user_id, portrait, name, claimed_at) VALUES (?, ?, ?, ?)').run(user, portrait, name, at.toISOString());
}

type Letter = { audience: string; body_text?: string; ink_json?: string; stamps_json?: string; objects_json?: string; voice_media_id?: string; voice_seconds?: number };

let made = 0;
export function sendLetter(db: DB, sender: string, letter: Letter, at = new Date(), flightSeconds = 180): string {
  const id = `ow_fixture_${made += 1}`;
  db.query(
    `INSERT INTO owlery_letters
       (id, sender, audience, body_text, ink_json, stamps_json, voice_media_id, voice_seconds, sent_at, deliver_at, opened_at, objects_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
  ).run(
    id, sender, letter.audience, letter.body_text ?? null, letter.ink_json ?? null, letter.stamps_json ?? null,
    letter.voice_media_id ?? null, letter.voice_seconds ?? null, at.toISOString(),
    new Date(at.getTime() + flightSeconds * 1000).toISOString(), letter.objects_json ?? null,
  );
  return id;
}
