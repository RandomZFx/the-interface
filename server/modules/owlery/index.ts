import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import { getMedia } from '../../media.ts';
import { exactKeys, fileText, jsonArray, textOrNull } from '../../lib/restore.ts';
import type { BurrowModule, ExportFile, RestorePeople, ViewCtx } from '../../module.ts';
import { dayKey } from '../scriptorium/day.ts';
import { exportNote, NOTE_ROUTES, notePanelApi, noteView, restoreNote } from './note.ts';

/**
 * The house note board (note.ts), and the saved letters of the old Messages
 * feature, removed in 2026-12: their tables stay and are still exported,
 * restored, and guarded at the media door, but nothing sends or shows one.
 */

export type LetterRow = {
  id: string;
  sender: string;
  audience: string;
  body_text: string | null;
  ink_json: string | null;
  stamps_json: string | null;
  objects_json: string | null;
  voice_media_id: string | null;
  voice_seconds: number | null;
  sent_at: string;
  deliver_at: string;
  opened_at: string | null;
  carried_by: string;
};

/**
 * The one read gate. Its `l` alias is part of the contract: every query that
 * returns letter content composes this exact clause.
 */
export function readableBy(
  db: DB,
  userId: string,
  at = new Date(),
): { clause: string; params: string[] } {
  const admin =
    // guests: returns no other person's name: identity or authorization lookup
    db.query<{ role: string }, [string]>('SELECT role FROM users WHERE id = ?').get(userId)?.role ===
    'admin';
  if (admin) return { clause: '1 = 1', params: [] };
  return {
    clause: "l.sender=? OR ((l.audience=? OR l.audience='everyone') AND l.deliver_at<=?)",
    params: [userId, userId, at.toISOString()],
  };
}

type ExportLetterRow = Omit<LetterRow, 'carried_by'> & {
  sender_name: string;
  audience_name: string;
  owl_name: string;
};

function exportOwlery(db: DB): ExportFile[] {
  const letters = db
    // guests: export/restore/migration: household-readable durable content preserves authors
    .query<ExportLetterRow, []>(
      `SELECT l.id, l.sender, l.audience, l.body_text, l.ink_json, l.stamps_json, l.objects_json,
              l.voice_media_id, l.voice_seconds, l.sent_at, l.deliver_at, l.opened_at,
              sender.name AS sender_name,
              CASE WHEN l.audience = 'everyone' THEN 'Everyone' ELSE recipient.name END
                AS audience_name,
              owl.name AS owl_name
         FROM owlery_letters l
         JOIN users sender ON sender.id = l.sender
         LEFT JOIN users recipient ON recipient.id = l.audience
         JOIN owlery_owls owl ON owl.user_id = l.sender
        ORDER BY l.sent_at, l.id`,
    )
    .all();
  const owls = db
    // guests: export/restore/migration: household-readable durable content preserves authors
    .query<
      { user_id: string; portrait: number; name: string; claimed_at: string },
      []
    >(
      `SELECT o.user_id, o.portrait, o.name, o.claimed_at
         FROM owlery_owls o
         JOIN users u ON u.id = o.user_id
        ORDER BY u.sort, u.name`,
    )
    .all();
  const care = db
    // guests: export/restore/migration: household-readable durable content preserves authors
    .query<
      {
        user: string;
        fed_at: string | null;
        preened_at: string | null;
        feeds: number;
        preens: number;
      },
      []
    >(
      `SELECT u.name AS user, c.fed_at, c.preened_at, c.feeds, c.preens
         FROM owlery_care c
         JOIN users u ON u.id = c.user_id
        ORDER BY u.sort, u.name`,
    )
    .all();

  const markdown = letters
    .map((letter, index) => {
      const layers = [
        letter.body_text,
        letter.ink_json ? '(a drawing)' : null,
        letter.voice_media_id ? `(her voice, ${letter.voice_seconds}s)` : null,
      ].filter((part): part is string => part !== null);
      return (
        `## Letter ${index + 1}\n\n` +
        `By ${letter.owl_name} · ${letter.sender_name} → ${letter.audience_name} · ` +
        `${dayKey(new Date(letter.sent_at))}\n\n${layers.join('\n\n')}`
      );
    })
    .join('\n\n');

  const json = letters.map((letter) => ({
    id: letter.id,
    sender: letter.sender,
    audience: letter.audience,
    body_text: letter.body_text,
    ink_json: letter.ink_json,
    stamps_json: letter.stamps_json,
    ...(letter.objects_json ? { objects_json: letter.objects_json } : {}),
    voice_media_id: letter.voice_media_id,
    voice_seconds: letter.voice_seconds,
    sent_at: letter.sent_at,
    deliver_at: letter.deliver_at,
    opened: letter.opened_at !== null,
  }));
  const files: ExportFile[] = [
    {
      path: 'owlery/letters.md',
      content: `# The Owlery\n${markdown ? `\n${markdown}\n` : ''}`,
    },
    {
      path: 'owlery/letters.json',
      content: JSON.stringify(json, null, 2) + '\n',
    },
    {
      path: 'owlery/owls.json',
      content: JSON.stringify(owls, null, 2) + '\n',
    },
    {
      path: 'owlery/care.json',
      content: JSON.stringify(care, null, 2) + '\n',
    },
  ];

  const exportedMedia = new Set<string>();
  for (const letter of letters) {
    if (!letter.voice_media_id || exportedMedia.has(letter.voice_media_id)) continue;
    const media = getMedia(db, letter.voice_media_id);
    files.push({
      path: `owlery/media/${media.row.id}.${media.row.ext}`,
      bytes: media.bytes,
    });
    exportedMedia.add(letter.voice_media_id);
  }
  return files;
}

/**
 * The Owlery's half of a restore (#126): owls, then care (which needs the
 * owls), then letters. The voice bytes are already in: the core media step
 * reads `owlery/media` as well as `media/`, so `files` holds only the text.
 * Owls and letters carry raw user ids; care names its person, who must have
 * an owl. `opened` comes back as `opened_at = deliver_at`, since an export
 * never says when a letter was read.
 */
function restoreOwlery(db: DB, files: readonly ExportFile[], people: RestorePeople): void {
  const owlsPath = 'owlery/owls.json';
  const carePath = 'owlery/care.json';
  const lettersPath = 'owlery/letters.json';
  const has = (path: string) => files.some((file) => file.path === path);
  const read = (path: string): string => {
    const content = fileText(files, path);
    if (content === undefined) throw new Error(`${path} is not a plain file`);
    return content;
  };

  if (has(owlsPath)) {
    const parsed = jsonArray(read(owlsPath), owlsPath);
    for (const [i, value] of parsed.entries()) {
      if (!value || typeof value !== 'object') {
        throw new Error(`owlery/owls.json row ${i} is malformed`);
      }
      const row = value as Record<string, unknown>;
      const expectedKeys = ['claimed_at', 'name', 'portrait', 'user_id'];
      const actualKeys = Object.keys(row).sort();
      if (
        actualKeys.length !== expectedKeys.length ||
        actualKeys.some((key, keyIndex) => key !== expectedKeys[keyIndex])
      ) {
        throw new Error(
          `owlery/owls.json row ${i} must contain exactly ${expectedKeys.join(', ')}`,
        );
      }
      if (
        typeof row.user_id !== 'string' ||
        typeof row.name !== 'string' ||
        typeof row.claimed_at !== 'string' ||
        !Number.isInteger(row.portrait)
      ) {
        throw new Error(`owlery/owls.json row ${i} is malformed`);
      }
      db.query(
        `INSERT INTO owlery_owls (user_id, portrait, name, claimed_at)
         VALUES (?, ?, ?, ?)`,
      ).run(row.user_id, row.portrait as number, row.name, row.claimed_at);
    }
  }

  if (has(carePath)) {
    db.transaction(() => {
      const parsed = jsonArray(read(carePath), carePath);
      for (const [i, value] of parsed.entries()) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
          throw new Error(`owlery/care.json row ${i} is malformed`);
        }
        const row = value as Record<string, unknown>;
        const expectedKeys = ['fed_at', 'feeds', 'preened_at', 'preens', 'user'];
        if (!exactKeys(row, expectedKeys)) {
          throw new Error(
            `owlery/care.json row ${i} must contain exactly ${expectedKeys.join(', ')}`,
          );
        }
        const nullableCanonicalIso = (value: unknown): value is string | null => {
          if (value === null) return true;
          if (typeof value !== 'string') return false;
          const parsedValue = new Date(value);
          return !Number.isNaN(parsedValue.getTime()) && parsedValue.toISOString() === value;
        };
        if (
          typeof row.user !== 'string' ||
          !row.user.trim() ||
          !nullableCanonicalIso(row.fed_at) ||
          !nullableCanonicalIso(row.preened_at) ||
          !Number.isInteger(row.feeds) ||
          (row.feeds as number) < 0 ||
          !Number.isInteger(row.preens) ||
          (row.preens as number) < 0
        ) {
          throw new Error(`owlery/care.json row ${i} is malformed`);
        }
        const userId = people.byName(row.user);
        const hasOwl = userId
          ? db
              .query<{ one: number }, [string]>(
                'SELECT 1 AS one FROM owlery_owls WHERE user_id = ?',
              )
              .get(userId)
          : null;
        if (!userId || !hasOwl) {
          throw new Error(`owlery/care.json row ${i} does not name a restored person with an owl`);
        }
        db.query(
          `INSERT INTO owlery_care (user_id, fed_at, preened_at, feeds, preens)
           VALUES (?, ?, ?, ?, ?)`,
        ).run(
          userId,
          row.fed_at as string | null,
          row.preened_at as string | null,
          row.feeds as number,
          row.preens as number,
        );
      }
    }).immediate();
  }

  if (has(lettersPath)) {
    const parsed = jsonArray(read(lettersPath), lettersPath);
    for (const [i, value] of parsed.entries()) {
      if (!value || typeof value !== 'object') {
        throw new Error(`owlery/letters.json row ${i} is malformed`);
      }
      const row = value as Record<string, unknown>;
      // `objects_json` (the Phase 12 canvas) is OPTIONAL because the exporter
      // spreads it only onto letters that carry placed objects. Its restore
      // branch was never written when the column landed; the drill refused a
      // real family export on the first objects letter — 2026-08-16, caught
      // at Phase-18 baseline, exactly the loud failure the drill exists for.
      const expectedKeys = [
        'audience',
        'body_text',
        'deliver_at',
        'id',
        'ink_json',
        'opened',
        'sender',
        'sent_at',
        'stamps_json',
        'voice_media_id',
        'voice_seconds',
      ];
      const actualKeys = Object.keys(row)
        .filter((key) => key !== 'objects_json')
        .sort();
      if (
        actualKeys.length !== expectedKeys.length ||
        actualKeys.some((key, keyIndex) => key !== expectedKeys[keyIndex])
      ) {
        throw new Error(
          `owlery/letters.json row ${i} must contain exactly ${expectedKeys.join(', ')} (plus optional objects_json)`,
        );
      }
      if (
        typeof row.id !== 'string' ||
        typeof row.sender !== 'string' ||
        typeof row.audience !== 'string' ||
        !textOrNull(row.body_text) ||
        !textOrNull(row.ink_json) ||
        !textOrNull(row.stamps_json) ||
        (row.objects_json !== undefined && typeof row.objects_json !== 'string') ||
        !textOrNull(row.voice_media_id) ||
        (row.voice_seconds !== null && typeof row.voice_seconds !== 'number') ||
        typeof row.sent_at !== 'string' ||
        typeof row.deliver_at !== 'string' ||
        typeof row.opened !== 'boolean'
      ) {
        throw new Error(`owlery/letters.json row ${i} is malformed`);
      }
      db.query(
        `INSERT INTO owlery_letters
           (id, sender, audience, body_text, ink_json, stamps_json, objects_json,
            voice_media_id, voice_seconds, sent_at, deliver_at, opened_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        row.id,
        row.sender,
        row.audience,
        row.body_text as string | null,
        row.ink_json as string | null,
        row.stamps_json as string | null,
        (row.objects_json as string | undefined) ?? null,
        row.voice_media_id as string | null,
        row.voice_seconds as number | null,
        row.sent_at,
        row.deliver_at,
        row.opened ? row.deliver_at : null,
      );
    }
  }
}

/**
 * MAY THIS ACTOR HEAR THESE VOICE BYTES? (ISC-533)
 *
 * The core content-addressed door at `/api/media/:id` promised, in its own
 * comment, "the strictest visibility of every module reference to the shared
 * hash" — and enforced only the School's. A voice letter's `voice_media_id` is
 * a media id like any other, so every actor holding `core:read` could listen to
 * any child's recorded letter, guests included, without ever touching this
 * module's routes.
 *
 * The answer is not a second opinion about who may read a letter: it is THE
 * SAME opinion. `readableBy` is the module's one read gate and this runs its
 * clause verbatim, so the voice and the words it carries can never disagree —
 * including its delivery timing (a letter still in flight is not yet the
 * recipient's) and its Keeper branch.
 *
 * Returns `null` when this module does not reference the id at all, which is
 * how a module abstains rather than voting to allow.
 */
export function mayHearVoice(db: DB, actor: Actor, mediaId: string): boolean | null {
  const carried = db
    .query<{ n: number }, [string]>(
      'SELECT COUNT(*) AS n FROM owlery_letters WHERE voice_media_id = ?',
    )
    .get(mediaId)!.n;
  if (carried === 0) return null;

  // An agent is not a person: it hears exactly what the person it is bound to
  // hears, and an unbound token hears nothing (ISC-532's rule, applied to bytes).
  const person =
    actor.kind === 'user' ? actor.user.id : actor.kind === 'agent' ? actor.user_id : null;
  if (!person) return false;

  const gate = readableBy(db, person);
  const readable = db
    .query<{ n: number }, (string | number)[]>(
      `SELECT COUNT(*) AS n FROM owlery_letters l
        WHERE l.voice_media_id = ? AND (${gate.clause})`,
    )
    .get(mediaId, ...gate.params)!.n;
  // Any one letter this person may read is enough to entitle them to the bytes
  // it carries — the same "some" this module's own mailbox uses.
  return readable > 0;
}

export const owlery: BurrowModule = {
  id: 'owlery',
  title: 'Notes',
  nav: { label: 'Notes', glyph: '✎', href: '/wall-settings', order: 40 },

  migrations: [
    { name: 'owlery/001_schema.sql', sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8') },
    {
      name: 'owlery/002_objects.sql',
      sql: readFileSync(join(import.meta.dir, '002_objects.sql'), 'utf8'),
    },
    {
      name: 'owlery/003_care.sql',
      sql: readFileSync(join(import.meta.dir, '003_care.sql'), 'utf8'),
    },
    // The family's note board on the kitchen wall (note.ts; the name lane E holds in reserved-migrations.ts).
    {
      name: 'owlery/004_note.sql',
      sql: readFileSync(join(import.meta.dir, '004_note.sql'), 'utf8'),
    },
  ],

  routes: NOTE_ROUTES,
  // The house note board (note.ts): the home board shows it small.
  widget: () => null,
  panel: (ctx: ViewCtx) => ({ note: noteView(ctx.db) }),
  panelApi: notePanelApi,

  exportContent: (db) => [...exportOwlery(db), ...exportNote(db)],
  restore: (db, files, people) => {
    restoreOwlery(db, files, people);
    restoreNote(db, files);
  },
};
