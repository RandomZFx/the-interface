/**
 * The client talks to exactly the same HTTP API an agent would (ISC-43).
 * There is no privileged path in here — no direct database access, no special
 * header the UI gets and a token holder does not.
 */

import { musicFailure, MusicRequestError } from './music-errors.ts';
import { ANSWERED_AS_HEADER } from '../../shared/answered-as.ts';
import {
  admit, arrived, captured, capturing, carriesOwnCredential, documentRetired, identityEpoch, refused, sending, sessionWriteEnded,
  settled, setRefresher, ticket, unreachable, wrote, type Sending,
} from './kept.ts';
import type { TaskRule } from '../../shared/tasks-words.ts';
import type { ChristmasPanelBlock, ChristmasWidget, SeasonPayload } from '../../shared/christmas.ts';
export type AnkiStatus = {
  state: 'not_connected' | 'offline' | 'ok';
  url?: string;
  due?: { new: number; learn: number; review: number };
};
type GCState = Record<string, unknown>;
type GCErrorCode = string;
import type { CardNode } from '../../server/modules/scriptorium/study/sanitize.ts';
import type { GuidedView } from '../../server/modules/scriptorium/guided/store.ts';
import type { Answer as GuidedAnswer } from '../../server/modules/scriptorium/guided/rules.ts';
import type { DinnerResult } from '../../server/modules/map/dinner.ts';
export type { GuidedView, TaskView as GuidedTask } from '../../server/modules/scriptorium/guided/store.ts';
export type { Answer as GuidedAnswer } from '../../server/modules/scriptorium/guided/rules.ts';
export type Person = {
  id: string;
  name: string;
  username: string;
  glyph: string;
  role: 'admin' | 'member' | 'guest';
  auth_kind: 'password' | 'pin';
  anki?: 'switching' | 'on';
  /** Present once the Remembrall has switched to the new decks (P10b); `anki` is then never sent. */
  remembrall?: 'decks';
  birthday?: string | null;
  blurb?: string | null;
};

export type DevotionNarration = {
  state: 'dormant' | 'none' | 'ready' | 'absent' | 'over_cap' | 'too_long';
  tts_live: boolean;
  audio?: string;
  message?: string;
};

export type WellnessDay = {
  day: string;
  sleep_score: number | null;
  activity_score: number | null;
  steps: number | null;
  stress: string | null;
};

/** The complete `/api/people` row; session and picker people are intentionally smaller. */
export type FamilyPerson = Person & {
  slug: string;
  birthday: string | null;
  blurb: string | null;
  sort: number;
  created_at: string;
  wellness?: WellnessDay[];
};

export type NavItem = { label: string; glyph: string; href: string; order: number };

/**
 * Prayers this week (2026-09-30): how many prayers each family member
 * prayed on each of the last seven family days, oldest first, ending today.
 * `count` is null for a day before counting began, which is not the same as 0.
 */
export type PrayerWeekDay = { day: string; count: number | null };
export type PrayerWeek = {
  today: string;
  counting_began: string;
  people: Array<{ person: string; days: PrayerWeekDay[] }>;
};

export type HouseBranding = {
  houseName: string;
  dailyTitle: string;
  coinName: string;
};

export type SessionPayload = {
  user: Person | null;
  nav?: NavItem[];
  /** The house season and this person's theme in it; signed in only (D-season). */
  season?: SeasonPayload;
  branding?: HouseBranding;
  impersonating?: {
    as: { id: string; name: string; glyph: string };
    real: { id: string; name: string };
  };
};

export type NoteKind = 'basic' | 'basic_reversed' | 'cloze' | 'verse';
export type MediaSlot = { image?: string; audio?: string };
export type NoteMedia = { front?: MediaSlot; back?: MediaSlot };

export type Deck = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  created_by: string | null;
  notes: number;
  members: number;
  /** SQLite returns 0/1 for EXISTS, not a boolean. */
  studying: number;
  learn_in_order: boolean;
};

export type BrowserNote = {
  id: string;
  kind: NoteKind;
  reference: string | null;
  text: string;
  prompt: string | null;
  tags: string | null;
  media: string | null;
  masks?: string | null;
  extras?: string | null;
  cards: number;
};

export type MediaRow = { id: string; kind: 'image' | 'audio'; mime: string; ext: string; bytes: number };
export type AiImageModel = 'nano-banana-2' | 'gpt-image-2.6-sunburst';
export type AiImageOutcome = 'unavailable' | 'cap' | 'failed';
export type IllustrateResult = { media_id: string } | { outcome: AiImageOutcome };

export type IlluminatorAiStatus = 'ok' | 'unavailable' | 'declined' | 'failed' | 'cap';
export type IlluminatorPassage = {
  canonical: string;
  verses: { n: number; text: string }[];
  existing: { note_id: string; reference: string | null } | null;
};
export type IlluminatorComponentKind =
  | 'recite'
  | 'ladder'
  | 'first-letters'
  | 'chain'
  | 'scramble'
  | 'illumination'
  | 'question';
export type IlluminatorComponent = {
  id: string;
  kind: IlluminatorComponentKind;
  template: string;
  prompt: string;
  answer: string;
  text: string;
  caption: string;
  set_aside: boolean;
  edited: boolean;
};
export type IlluminatorLearner = {
  id: string;
  name: string;
  glyph: string;
  checked: boolean;
  member: boolean;
};
export type IlluminatorDraft = {
  id: string;
  reference: string;
  status: 'draft' | 'approved';
  created_by: string;
  created_at: string;
  updated_at: string;
  payload: {
    version: 1;
    passage: Pick<IlluminatorPassage, 'canonical' | 'verses'>;
    verse: {
      kind: 'verse';
      reference: string;
      text: string;
      masks: number[][];
      extras: Record<string, unknown>;
    };
    components: IlluminatorComponent[];
    learners: IlluminatorLearner[];
    question_status: IlluminatorAiStatus;
    art_status: IlluminatorAiStatus;
    illustration_media_id: string | null;
    image_model: AiImageModel;
    custom_prompt?: string | null;
  };
};
export type IlluminatorDraftPatch = {
  action?: 'regenerate' | 'illustrate';
  model?: AiImageModel;
  component_id?: string;
  set_aside?: boolean;
  prompt?: string;
  answer?: string;
  user_id?: string;
  checked?: boolean;
};
export type IlluminatorApproveResult = {
  id: string;
  status: 'approved';
  notes: string[];
  cards: number;
  learners: string[];
};

export type NoteDraft = {
  kind: NoteKind;
  prompt?: string;
  text: string;
  reference?: string;
  tags?: string;
  media?: NoteMedia;
};

export type NotePreviewDraft = NoteDraft & {
  masks?: number[][];
  extras?: Record<string, unknown>;
};

export type RenderedCard = {
  prompt: string;
  answer: string;
  caption: string;
  hidden: string[];
  /** `read` is the verse ladder's bottom rung: the passage whole, one button. */
  mode: 'recall' | 'name' | 'cloze' | 'basic' | 'scramble' | 'read';
  slips?: string[];
  order?: number[];
  media?: NoteMedia;
};

export type StudiedToday = { reviews: number; minutes: number };
/** `guided`: passages the guided practice would serve from this deck today. */
export type DeckStudy = { id: string; name: string; due: number; fresh: number; guided?: number };

export function formatStudiedToday(today: StudiedToday): string {
  if (today.reviews === 0) return '0 · 0 min';
  if (today.minutes < 1) return `${today.reviews} · under a minute`;
  return `${today.reviews} · ${Math.round(today.minutes)} min`;
}

export function formatDeckStudy(deck: DeckStudy): string {
  const practice = deck.guided ? ` · ${deck.guided} to practise` : '';
  return `${deck.due} due · ${deck.fresh} new${practice}`;
}

export type AnkiWidget = { mode: 'anki'; due: number | null; status: AnkiStatus | { state: 'switching' } };
/** After the switch (tracked issue ISC-18): the sum of her deck list numbers, and the deck list's door. */
export type StudyWidget = { mode: 'study'; decks: number; waiting: number; href: string };
export type ScriptoriumWidget = {
  mode?: undefined;
  due: number;
  mastered: number;
  studied_today: StudiedToday;
  decks: DeckStudy[];
  verses: number;
};

export type PrayerVisibility = 'family' | 'adults' | 'private' | 'people';
export type PrayedBy = { id: string; name: string; glyph: string };
export type PrayerUpdate = {
  id: string;
  request_id: string;
  author: string | null;
  author_name: string | null;
  body: string;
  created_at: string;
  created_on: string;
};
export type PrayerNote = PrayerUpdate;
export type PrayerNoteAuthor = {
  id: string | null;
  name: string;
};
export type PrayerList = 'family' | 'church' | 'friends';
export type PrayerCarried = {
  people: number;
  times: number;
  /** Named counts belong only to answered prayers; guests stay anonymous. */
  by?: Array<{ user_id: string; name: string; times: number }>;
  others_times?: number;
};
export type PrayerBase = {
  you_gap?: { stage: number; next_due: string; reset_day: string | null };
  pin?: { since: string } | null;
  can_pin?: boolean;
  id: string;
  list: PrayerList;
  subject_user_id: string | null;
  subject_name: string | null;
  need: string;
  asked_by: string | null;
  visibility: PrayerVisibility;
  /** These two walls are returned only to the person who asked. */
  readers?: string[];
  subject_can_see?: boolean;
  state: 'active' | 'answered' | 'retired';
  answer: string | null;
  answered_by: string | null;
  answered_on: string | null;
  created_at: string;
  updated_at: string;
  asked_on: string;
  family_today: string;
  asked_days: number;
  /** Asking-to-answer family-day span, present only after an answer. */
  carried_days?: number;
  carried: PrayerCarried;
  you_last_prayed: string | null;
  about_you: boolean;
  you_asked: boolean;
  prayed_today: PrayedBy[];
  /** Set only on a request in a prayer folder (#151): its folder and the name it sits under. */
  folder_id?: string;
  name_id?: string;
};
export type Prayer = PrayerBase & {
  /** The list carries one quiet line, never the full child collection. */
  latest_update: PrayerUpdate | null;
  /** Author presence only: note bodies never ride in a list payload. */
  note_authors: PrayerNoteAuthor[];
};
export type PrayerDetail = PrayerBase & {
  /** The detail read carries the full history, oldest first. */
  updates: PrayerUpdate[];
  notes: PrayerNote[];
};
/** Who passed your house-prayer or ask card "prayed" today, signed in as themselves (Phase 48). Today only. */
export type PrayedFor = { people: PrayedBy[]; when: 'this morning' | 'today' | 'tonight' } | null;
export type PrayerWidget = {
  carrying: number;
  today: { dealt: boolean; cards: number; prayed: number; done: boolean; left?: number };
  /** "<names> prayed for you this morning", as data; null when nobody has today. */
  prayed_for_you?: PrayedFor;
  /** True when this person has no ask: "What can your family pray for you?" */
  ask_prompt?: boolean;
  /** tracked issue: the urgent requests this person can read, newest mark first. Absent when there are none. */
  urgent?: PrayerUrgentItem[];
};
/** One urgent request on Today. `can_change`, `through` and `comes_off_tomorrow` reach only its asker and the parents. */
export type PrayerUrgentItem = {
  id: string; subject_user_id: string | null; subject_name: string | null; subject: string | null; need: string; list: string;
  latest_update: PrayerUpdate | null; prayed: boolean; since: string;
  can_change?: true; through?: string; comes_off_tomorrow?: boolean;
};
export type LetterStamp = { g: string; slot: number };
export type PositionedStamp = {
  id: string;
  type: 'stamp';
  x: number;
  y: number;
  g: string;
  rotation?: number;
};
export type PositionedText = {
  id: string;
  type: 'text';
  x: number;
  y: number;
  text: string;
};
export type LetterObject = PositionedStamp | PositionedText;
export type InkStroke = { p: [number, number][] };
export type LetterInk = { strokes: InkStroke[]; offset?: [number, number] };
export type Letter = {
  id: string;
  sender: string;
  audience: string;
  body_text: string | null;
  ink: LetterInk | null;
  stamps: { placed: LetterStamp[] } | null;
  objects?: { objects: LetterObject[] };
  voice: { media_id: string; seconds: number } | null;
  carried_by: string | null;
  sent_at: string;
  deliver_at: string;
  opened?: boolean;
  opened_day?: string | null;
};
export type OwleryWidget = { sealed: number };
export type CopyworkRep = {
  id: string;
  assignment_id: string;
  n: number;
  completed_at: string;
  duration_ms: number;
  chars: number;
};
export type CopyworkAssignment = {
  id: string;
  user_id: string;
  user_name: string;
  reference: string;
  text: string;
  reps_assigned: number;
  assigned_by: string | null;
  assigned_by_name: string | null;
  created_at: string;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancelled_by_name: string | null;
  reps: CopyworkRep[];
  reps_done: number;
  total_duration_ms: number;
  completed_at: string | null;
  status: 'active' | 'complete' | 'cancelled';
};
export type CopyworkWidget = {
  assignments: Pick<
    CopyworkAssignment,
    'id' | 'reference' | 'text' | 'reps_done' | 'reps_assigned'
  >[];
};
export type MapWidget = { candles: number; quiet: boolean };
export type MapRoom = {
  id: string;
  label: string;
  cx: number;
  cy: number;
  temp?: number;
  motionRecent?: boolean;
  someone?: boolean;
};
export type MapRoomCrop = { x: number; y: number; w: number; h: number };
export type MapRoomArt = {
  crop: MapRoomCrop;
  art: string;
};
export type MapMediaAction = 'play' | 'pause' | 'next' | 'volume_up' | 'volume_down';
export type MapRemoteCommand =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'select'
  | 'menu'
  | 'home'
  | 'play_pause';
export type MapRemoteDriveBy = 'adults' | 'all';
export type MapRemote = {
  entity_id: string;
  drive_by: MapRemoteDriveBy;
  may_drive: boolean;
  now_playing: {
    title: string;
    artist: string;
    state: string;
  } | null;
};
export type MapDevice = {
  entity_id: string;
  kind: 'light' | 'switch' | 'media' | 'camera' | 'door' | 'motion' | 'temp';
  room: string | null;
  floor: 1 | 2 | null;
  x: number | null;
  y: number | null;
  hero: 0 | 1;
  room_x: number | null;
  room_y: number | null;
  display_name: string;
  state: string;
  extra?: {
    title?: string;
    artist?: string;
    open?: boolean;
    remote?: MapRemote;
    artwork?: string | null;
    group_members?: string[];
    speaker?: boolean;
    tv_audio?: boolean;
    unit?: string;
  };
};
export type MapCommandResult =
  | { ok: true; entity?: MapDevice }
  | {
      ok: false;
      reason: string;
      message: string;
      retryAfterMs?: number;
    };
export type MapMappingDevice = Omit<MapDevice, 'state' | 'extra'> & {
  hidden: boolean;
  drive_by?: MapRemoteDriveBy;
  placed_by: string | null;
  named_by: string | null;
  updated_at: string;
};
export type MapRefreshReport = {
  inserted: number;
  existing: number;
  renamed: number;
  missing: string[];
};
export type MapSpellCastBy = 'adults' | 'all';
export type MapSpellVerb =
  | 'scene.turn_on'
  | 'script.turn_on'
  | 'automation.trigger';
export type MapSpell = {
  id: number;
  entity_id: string;
  display_name: string;
  glyph: string;
  sort: number;
  cast_by: MapSpellCastBy;
  zone: string | null;
};
export type MapSpellZone = {
  id: string;
  label: string;
  kind: 'area' | 'room';
};
export type MapSpellCandidate = {
  entity_id: string;
  display_name: string;
  domain: 'scene' | 'script' | 'automation';
};
export type MapSpellPatch = {
  display_name?: string;
  glyph?: string;
  cast_by?: MapSpellCastBy;
  sort?: number;
  zone?: string | null;
};
export type MapMapping = {
  floors: {
    floor: 1 | 2;
    rooms: MapRoom[];
  }[];
  devices: MapMappingDevice[];
  roomArt: Record<string, MapRoomArt>;
  spells: MapSpell[];
  spellZones: MapSpellZone[];
  spellEntities: MapSpellCandidate[];
};
export type MapMappingPatch = {
  entity_id: string;
  room?: string | null;
  floor?: 1 | 2 | null;
  x?: number | null;
  y?: number | null;
  hero?: 0 | 1;
  room_x?: number | null;
  room_y?: number | null;
  hidden?: boolean;
  display_name?: string;
  drive_by?: MapRemoteDriveBy;
};
export type MapLiveState = {
  floors: {
    floor: 1 | 2;
    rooms: MapRoom[];
  }[];
  devices: MapDevice[];
  dogs: {
    room: string;
    at: string | null;
    mode: 'awake' | 'resting' | 'den';
  };
  roomArt: Record<string, MapRoomArt>;
  spells: MapSpell[];
  spellZones: MapSpellZone[];
};
export type MapState = MapLiveState & { dinner?: { ready: boolean } };
export type MapControls = {
  version: 1;
  server_time: string;
  sync: { mode: 'push' | 'poll' | 'offline'; fresh: boolean; last_success: string | null };
  devices: MapDevice[];
  spells: MapSpell[];
  environment: {
    timezone: string;
    sun: { state: string; elevation: number | null; azimuth: number | null; next_rising: string | null; next_setting: string | null } | null;
    weather: { state: string; temperature: number | null; unit: string | null; humidity: number | null; wind_speed: number | null; wind_unit: string | null; observed_at: string | null; source: string; stale: boolean } | null;
  };
  music: { available: boolean; message: string | null; speakers: string[]; topology: string };
};
export type MapMusicItem = { selection: string; title: string; artist: string; type: 'track' | 'playlist' };
export type MapMusicPage = { ok: true; items: MapMusicItem[]; next_offset: number | null };
export type MapMusicResult = { ok: true; outcome: 'confirmed' | 'unknown' | 'partial'; affected: string[]; message?: string }
  | { ok: false; message: string; reason: string; retryAfterMs?: number };
export function isMapSpeakerCandidate(id: string): boolean {
  return ['unnamed_room_2', 'tv_speaker', 'master_bedroom', 'kitchen', 'study', 'unnamed_room', 'unnamed_room_3'].some(name => id === `media_player.${name}`);
}
/** One day ahead on the wall (run ISA wall-kit F3, ISC-31): the sky in a word, the high and the low. */
export type MapWeatherDay = { day: string; condition: string; high: number | null; low: number | null };
/** The wall's weather (F3, ISC-30 to ISC-33): now, with its age, and the days ahead. Lane D3 fills it. */
export type MapWeather = {
  now: { condition: string; temperature: number | null; unit: string | null; observed_at: string | null; stale: boolean } | null;
  forecast: MapWeatherDay[];
  /** When the house gave the forecast, or null with none; the wall withholds a forecast held over two hours (ISC-32). */
  forecast_at: string | null;
};
export type MapPanelBlock = MapLiveState & { weather?: MapWeather };
export type SchoolBook = {
  id: string;
  title: string;
  author: string | null;
  source_hint: string | null;
};
export type SchoolAssessment = {
  id: string;
  narration_id: string;
  grade: string;
  feedback: string;
  reading_resolved: string | null;
  source_confidence: 'declared' | 'tagged' | 'inferred' | null;
  mismatch: number;
  graded_by: string;
  graded_at: string;
  override_grade: string | null;
  override_note: string | null;
  overridden_by: string | null;
  overridden_at: string | null;
};
export type SchoolNarrationStatus = 'recorded' | 'transcribed' | 'graded' | 'stt_failed';
export type SchoolNarrationRecord = {
  id: string;
  user_id: string;
  book_id: string | null;
  declared_reading: string | null;
  mode: 'oral' | 'typed';
  media_id: string | null;
  status: SchoolNarrationStatus;
  transcript: string | null;
  stt_meta: string | null;
  retake_of: string | null;
  created_at: string;
  transcribed_at: string | null;
  graded_at: string | null;
};
export type SchoolNarration = SchoolNarrationRecord & {
  assessment: SchoolAssessment | null;
  effective_grade: string | null;
};
export type SchoolState = {
  enabled: boolean;
  stt_live: boolean;
  narrations: SchoolNarration[];
  books: SchoolBook[];
  doctrine: { version: number } | null;
  oldest_ungraded_at: string | null;
};
export type SchoolDraft = {
  book_id: string | null;
  declared_reading: string | null;
  body: string;
  rev: number;
  updated_at: string;
};
export class SchoolDraftConflictError extends Error {
  readonly status = 409;

  constructor(
    message: string,
    readonly draft: SchoolDraft | null,
  ) {
    super(message);
    this.name = 'SchoolDraftConflictError';
  }
}
export type SchoolWidget = {
  enabled: boolean;
  admin?: boolean;
  latest_grade: {
    grade: string;
    student_name: string;
    reading: string;
    graded_at: string;
  } | null;
};
export type TrainingWidget = { session: string };
export type GroceryWidget = { needs: number };

/** Watch (server/modules/watch): YouTube videos sent to the kitchen wall. */
export type WatchItem = { id: string; video_id: string; title: string; channel: string | null; added_by: string | null; added_at: string; problem: string | null };
export type WatchStatus = 'idle' | 'playing' | 'paused';
export type WatchState = {
  player: { status: WatchStatus; seq: number; current: WatchItem | null };
  queue: WatchItem[];
  recent: WatchItem[];
};
export type WatchAction = 'play' | 'pause' | 'resume' | 'next' | 'stop' | 'ended' | 'failed';
export type WatchWidget = { status: WatchStatus; current: WatchItem | null; queued: number };

/** Tasks: the household's shared list (server/modules/todo). */
export type TodoPerson = { id: string; name: string; initial: string };
export type TodoRow = { id: string; name: string; note: string; who: string[]; rule: TaskRule; repeat: string; due: string; late: boolean; done: boolean };
export type TodoState = { day: string; people: TodoPerson[]; today: TodoRow[]; upcoming: TodoRow[]; done: { id: string; name: string; day: string }[] };
export type TodoFields = { name: string; note: string; who: string[]; rule: TaskRule };

/** Music from Jellyfin (server/modules/listen). */
export type MusicEntry = {
  id: string; kind: 'album' | 'artist' | 'song'; name: string; by: string;
  album?: string; albumId?: string; year?: number | null; seconds?: number | null; art: string | null;
};
export type MusicKind = 'album' | 'artist' | 'song';
export type ListenBrowse = { connected: boolean; kind: MusicKind; items: MusicEntry[]; total: number; problem?: string };
export type ListenStatus = 'idle' | 'playing' | 'paused';
export type ListenState = {
  connected: boolean;
  player: { status: ListenStatus; seq: number; position: number | null; current: MusicEntry | null };
  queue: MusicEntry[];
};
export type ListenAction = 'pause' | 'resume' | 'next' | 'previous' | 'stop' | 'ended' | 'jump';
export type ListenPlay = { album?: string; artist?: string; songs?: MusicEntry[]; start?: number };

// ── The Calendar (module `calendar`) — THE SHARED CONTRACT. The server module and both client
// lanes build against exactly these shapes; change them here first, never in a lane. ──
export type CalendarFeedId = 'family' | 'work';
export type CalendarFeedState = 'not_connected' | 'connected' | 'disconnected' | 'paused';
export type CalendarFeed = {
  id: CalendarFeedId;
  /** 'Family' for the family feed; the bound person's label for work, e.g. 'Dad · work'. */
  label: string;
  /** The work feed is bound to a person; the family feed belongs to the house. */
  person: { id: string; name: string } | null;
  state: CalendarFeedState;
  account_email: string | null;
  /** ISO. null until the first successful sync. */
  last_synced_at: string | null;
  last_error: string | null;
  /** No successful sync within STALE_AFTER (2 h), or never synced. */
  stale: boolean;
};
export type CalendarEvent = {
  /** `${feed}:${googleEventId}` */
  id: string;
  feed: CalendarFeedId;
  title: string;
  location: string | null;
  all_day: boolean;
  /** ISO instants for timed events; null for all-day. */
  start: string | null;
  end: string | null;
  /** YYYY-MM-DD for all-day events (end_date EXCLUSIVE, as Google sends it); null for timed. */
  start_date: string | null;
  end_date: string | null;
  /** Every BURROW_TZ-local calendar day the event touches, ascending. The grid places by this. */
  days: string[];
  /** Clock labels in BURROW_TZ, e.g. '2:00 PM'; null for all-day. */
  start_label: string | null;
  end_label: string | null;
  /**
   * Who added it at the kitchen wall, by the name the viewer calls them; absent
   * on an event the wall did not add (run ISA wall-kit, ISC-62).
   */
  added_by?: { name: string } | null;
};
/** One countdown on the wall (run ISA wall-kit F4). */
export type CalendarCountdown = {
  id: string;
  /** What it counts to, in words: "Maya's birthday", "Summer Trip". Never an age or a year (ISC-106). */
  label: string;
  /** The day it counts to, YYYY-MM-DD in BURROW_TZ. */
  date: string;
  /** Whole house days from today to `date`: 0 is today (ISC-39). */
  days_left: number;
  /** The time left in words: "4 days", "Tomorrow", "Today!" (ISC-37). */
  words: string;
  /** Found by itself (a birthday, Christmas Day) rather than added by a parent or Pat (ISC-34, ISC-35). */
  auto: boolean;
};
/**
 * Whether the wall may add an event now (ISC-144), how many more this hour
 * (ISC-126), how many earlier adds are still not sure (ISC-141), and why not.
 */
export type CalendarWallAdds = { allowed: boolean; left_this_hour: number; not_sure: number; why_not: string | null };

/** The parents' view (the calendar's `/wall` route): the adding, and the wall's Google account in words. */
export type CalendarWallState = CalendarWallAdds & {
  /** The parents' switch itself, "the wall may add events", whatever else stops an add (H2). */
  switch_on: boolean;
  writer: { state: 'not_set_up' | 'unchecked' | 'ready' | 'refused' | 'busy'; reason: string | null; role: string | null };
};
export type CalendarPill = {
  kind: 'busy' | 'free' | 'unknown';
  /** The work feed's person label, e.g. 'Dad'. */
  label: string;
  /** ISO end of the current busy stretch (latest end across overlapping timed events). */
  until: string | null;
  until_label: string | null;
  /** 'Dad is busy until 3:00 PM' · 'Dad is free' · 'Not sure about Dad — last checked 9:40 AM' */
  text: string;
};
export type CalendarDayView = {
  /** YYYY-MM-DD in BURROW_TZ. */
  date: string;
  /** That day's events: all-day first, then by start. */
  events: CalendarEvent[];
  pill: CalendarPill;
  /** Oldest last_synced_at across connected feeds; null when nothing is connected. */
  synced_at: string | null;
  stale: boolean;
  feeds: CalendarFeed[];
  /** The wall panel only, never the widget or `/today`: the day's countdowns, nearest first. */
  countdowns?: CalendarCountdown[];
  /** The wall panel only: the wall's adding, on or off. */
  adds?: CalendarWallAdds;
};
export type CalendarState = {
  feeds: CalendarFeed[];
  now: string;
  tz: string;
  synced_at: string | null;
  stale: boolean;
  stale_after_ms: number;
};
export type CalendarRange = {
  from: string;
  to: string;
  tz: string;
  events: CalendarEvent[];
  synced_at: string | null;
  stale: boolean;
  feeds: CalendarFeed[];
};
// ── The Telly (module `telly`) — THE SHARED CONTRACT. The server module and every client
// lane build against exactly these shapes; change them here first, never in a lane. ──
/** The category is the Plex LIBRARY, never a label or a per-title curation. */
export type TellyCategory = 'family' | 'educational' | 'movies' | 'shows' | 'other';
export type TellyDaypart = 'weekday' | 'weekend';
export type TellyBudgetKind = 'pool' | 'person';
export type TellyPlayerState = 'playing' | 'paused' | 'buffering';
export type TellyWindow = {
  daypart: TellyDaypart;
  /** HH:MM in BURROW_TZ. */
  open_at: string;
  close_at: string;
  /** '7:00 AM' / '7:30 PM' — the same clock the rest of the house reads. */
  open_label: string;
  close_label: string;
  /** Whether the window is open at the instant this payload was built. */
  open: boolean;
  /**
   * True while these are still the HOUSE hours nobody has changed (D).
   *
   * `set_by IS NULL` is the whole definition: seeding writes the house default
   * with no author, and any save records one. So this answers "has a grown-up
   * ever touched this window", which is what an editor wants to show — not
   * "does it happen to equal the default today", which would flicker as the
   * default changed.
   */
  inherited?: boolean;
};
/**
 * What is left of one category today. `remaining_minutes` is a SERVER fact —
 * rule + tonight's grants − minutes already played — never arithmetic a client
 * is trusted to repeat. `null` on a minute field means unlimited.
 */
export type TellyRemaining = {
  category: TellyCategory;
  /** 'family videos' · 'shows' — the family's word for the category. */
  label: string;
  unlimited: boolean;
  /** The rule's own minutes; null when the rule is unlimited. */
  limit_minutes: number | null;
  /** Minutes added by tonight's grants. */
  granted_minutes: number;
  remaining_minutes: number | null;
};
/**
 * One rule row, for the Keeper's editor. The family surfaces only ever need
 * today's number; a Keeper needs both halves of the week at once.
 */
export type TellyRule = {
  daypart: TellyDaypart;
  category: TellyCategory;
  /** null is unlimited. */
  limit_minutes: number | null;
};
export type TellyBudgetView = {
  id: string;
  kind: TellyBudgetKind;
  name: string;
  /**
   * Whose budget this is — id, name and glyph, so a desk can show a face (A).
   * A POOL belongs to the house and carries none.
   */
  person?: { id: string; name: string; glyph: string };
  /** Today's window. */
  window: TellyWindow | null;
  categories: TellyRemaining[];
  /**
   * BOTH dayparts, present on Keeper surfaces only and absent everywhere else.
   * `open` in `windows` answers "is the clock inside these hours right now",
   * whichever daypart today happens to be, so an editor can show it.
   */
  rules?: TellyRule[];
  windows?: TellyWindow[];
};
/**
 * One live Plex session, as the family may see it. There is deliberately no
 * account and no person here: the pool is watched together, and attributing it
 * to whoever's profile was picked would invent a fact.
 */
export type TellyNowPlaying = {
  device_id: string;
  device: string;
  title: string;
  subtitle: string | null;
  category: TellyCategory;
  label: string;
  state: TellyPlayerState;
  budget_id: string | null;
  /** Five minutes or less left, or five minutes before the window closes. */
  warning: boolean;
  remaining_minutes: number | null;
};
export type TellyPlexStatus = {
  configured: boolean;
  reachable: boolean;
  /**
   * ISO, and its clock label, from the FIRST failed poll of the current outage.
   * Named `_at`, not `_since`: the Daily Bread's ISC-492 sweep reserves the
   * substring `since` across the shared home and panel payloads.
   */
  unreachable_at: string | null;
  unreachable_at_label: string | null;
};
export type TellyState = {
  now: string;
  day: string;
  tz: string;
  plex: TellyPlexStatus;
  budgets: TellyBudgetView[];
  now_playing: TellyNowPlaying[];
  /** The one line the home tile shows. */
  line: string;
};
export type TellyPanelBlock = {
  now: string;
  day: string;
  playing: {
    device: string;
    title: string;
    category: TellyCategory;
    label: string;
    /** Five minutes or less left, or five before closing — the countdown. */
    warning?: boolean;
    remaining_minutes?: number | null;
  }[];
  /** The shared television's remaining minutes; null when no pool exists. */
  pool: TellyBudgetView | null;
  plex: TellyPlexStatus;
  /** Never blank: 'Nothing on', or why. */
  line: string;
};
export type MarginsWidget = {
  this_week: number;
  latest: {
    reference: string;
    author_name: string | null;
    written_at: string;
  } | null;
};
export type TaskPart = 'anytime' | 'morning' | 'afternoon' | 'evening';
export type TaskItem = {
  id: string; name: string; picture: string; part: TaskPart; day: string;
  done: boolean; state: 'done' | 'sent_back' | 'to_do';
  steps: { id: string; name: string; done: boolean }[]; note: string | null;
  habit: boolean; streak: number | null; your_turn: boolean; repeat: string;
  /** What a tick pays her now in whole Burrow Koin (wall beats F9, ISC-121); null when it pays nothing or she does not earn. Her own list only, never the board. */
  pays?: number | null;
  /** A habit another module keeps (the Remembrall task): it ticks itself, and tapping it opens this page. */
  href?: string;
};
export type TasksToday = { day: string; current_part: TaskPart; user_id: string; read_aloud: boolean; items: TaskItem[] };
/**
 * A child's Burrow Koin on the wall's board (run ISA wall-kit F9, ISC-79, ISC-80, ISC-88, ISC-152):
 * her balance (below zero when she owes), what her open requests hold, and her newest row only when it is an earn.
 */
export type TasksKoinBoard = { balance: number; waiting: number; newest: { seq: number; kind: 'earn'; amount: number } | null };
/** `koin` is lane G's: absent until it ships, null for someone who does not earn. */
export type TasksBoard = { day: string; current_part: TaskPart; lists: { id: string; name: string; glyph: string; items: (Omit<TaskItem, 'streak'> & { flame: boolean })[]; koin?: TasksKoinBoard | null }[] };
export type TypingBoardRow = {
  user: { id: string; name: string; glyph: string };
  best: number | null;
  previous: number | null;
  gain: number | null;
  status: 'gain' | 'new' | 'none';
  accuracy: number | null;
};
export type TypingWidget = {
  on_board: boolean;
  best_this_week: number | null;
  gain: number | null;
  status: TypingBoardRow['status'];
};
export type TypingPanelBlock = {
  week: string;
  top: { name: string; gain: number | null }[];
};
export type CopyworkPanelAssignment = {
  id: string;
  user_id: string;
  name: string;
  glyph: string;
  reps_done: number;
  reps_assigned: number;
};
export type CopyworkPanelBlock = {
  assignments: CopyworkPanelAssignment[];
};
export type GroceryPanelItem = {
  id: string;
  name: string;
  qty_note: string | null;
};
/** One day's dinner, one line (run ISA wall-kit F10, ISC-91 to ISC-93). */
export type GroceryDinner = { day: string; dish: string };
export type GroceryPanelBlock = {
  needs: number;
  /** Lane D10's: the dinners set for today and the next 7 days, by day; a day with none is absent. */
  dinner?: GroceryDinner[];
};
export type GroceryPanelState = {
  needs: number;
  items: GroceryPanelItem[];
};
export type GroceryItem = {
  id: string;
  name: string;
  qty_note: string | null;
  added_by_name: string;
  requesters: string[];
  created_at: string;
};
export type GroceryState = {
  viewer: { user_id: string };
  items: GroceryItem[];
  history_names: string[];
};
export type CopyworkPassage = { reference: string; text: string };
/**
 * THE DAILY BREAD — one reading for the whole house.
 *
 * The payload shapes mirror the module's own serializers: shared plan and day,
 * per-person read-mark, and a faces row that only ever describes today.
 * `question_draft` appears in the Keeper types alone — it never rides a
 * family-facing payload, so no family-facing type here carries it.
 */
export type DevotionPlanSource = 'bundled' | 'authored' | 'ai';
export type DevotionFace = { id: string; name: string; glyph: string; read: boolean };
export type DevotionVerse = { n: number; text: string };
/** The day view only: how many margin notes THIS viewer may see on this verse. */
export type DevotionReadingVerse = DevotionVerse & { notes: number };
export type DevotionReadingRef = {
  reference: string;
  display: string;
  book: string;
  chapter: number;
  verses: DevotionReadingVerse[];
};
export type DevotionPlanLabel = { id: string; name: string; source: DevotionPlanSource };
/** No plan is on the table; the faces row still names the house. */
export type DevotionTodayEmpty = { plan: null; faces: DevotionFace[] };
/** The plan ran out. There is no passage, so there is nothing to mark. */
export type DevotionTodayFinished = {
  plan: DevotionPlanLabel;
  day: number;
  of: number;
  finished: true;
  paused: boolean;
  read: boolean;
  faces: DevotionFace[];
};
/**
 * The plan is on the table but its first morning has not come. There is no
 * passage yet, so there is no day, no question and nothing to mark — the only
 * honest thing this shape can say is when the house starts.
 */
export type DevotionTodayPending = {
  plan: DevotionPlanLabel;
  of: number;
  starts_tomorrow: true;
  paused: boolean;
  faces: DevotionFace[];
  read: false;
};
export type DevotionTodayReading = {
  plan: DevotionPlanLabel;
  day: number;
  of: number;
  finished: false;
  paused: boolean;
  refs: DevotionReadingRef[];
  /** The approved question, or nothing — an unapproved day serves the passage alone. */
  question: string | null;
  thought: string | null;
  read: boolean;
  faces: DevotionFace[];
  /** The day's text could not be served; `refs` is empty rather than wrong. */
  problem: boolean;
};
export type DevotionToday =
  | DevotionTodayEmpty
  | DevotionTodayFinished
  | DevotionTodayPending
  | DevotionTodayReading;
export type DevotionsWidget =
  | { plan: null }
  | {
      plan: string;
      day: number;
      of: number;
      finished: boolean;
      display: string | null;
      read: boolean;
      /** Set out, not started: `display` is null and `day` is 1. */
      starts_tomorrow?: true;
    };
export type DevotionsPanelBlock = {
  plan: string;
  day: number;
  of: number;
  display: string;
  question: string | null;
  faces: DevotionFace[];
  paused: boolean;
};

export type Perch = {
  letters: number;
  prayers: { count: number; fresh: boolean };
  copywork: { count: number; fresh: boolean };
  devotions: { count: number; fresh: boolean };
};
export type OwleryPanelBlock = {
  flights: { to: string }[];
  broadcasts: {
    sender: string;
    body_text: string | null;
    ink: LetterInk | null;
    stamps: { placed: LetterStamp[] } | null;
    objects?: { objects: LetterObject[] };
    carried_by: string;
    day: string;
  }[];
  /** Lane E's: the family's note board, in Owlery ink, or null when there is none (run ISA wall-kit F6). */
  note?: OwleryNote | null;
};
/** The family's one shared note on the wall (F6, ISC-52 to ISC-56): its strokes and when it last changed. */
export type OwleryNote = { ink: LetterInk; updated_at: string };

export type QueueCard = {
  card_id: string;
  note_id: string;
  template: string;
  deck: string;
  state: number;
  reps: number;
  /** Failed over and over. Flagged for the grown-ups, never hidden from her. */
  leech: boolean;
  render: RenderedCard;
  previews: { again: string; hard: string; good: string; easy: string };
  /**
   * Which scheduler owns this prompt, and therefore how it is answered.
   *
   * A `verse` is answered by NOTE — the server knows which rung it served, and
   * a rung chosen by the screen is a rung a stale tab can rewind. A `card` is
   * answered by id exactly as it always was.
   */
  kind: 'card' | 'verse';
  /** The rung on screen, and the top of the ladder. Both 0 for a card. */
  level: number;
  max_level: number;
};

/**
 * What is actually happening today, in numbers.
 *
 * `waiting` is the passages held back so a verse is not read to you and then
 * tested on; `growing` is fresh cards held behind the ladder gate; `backlog`
 * is what did not fit under the daily ceiling. None is an error, and all have
 * to be sayable — a count that silently shrinks reads as a bug in the count.
 */
export type DayCounts = {
  review: number;
  fresh: number;
  backlog: number;
  waiting: number;
  growing: number;
  leeches: number;
  catchingUp: boolean;
  budgetSpent: boolean;
  total: number;
};

export type CardAction = 'suspend' | 'unsuspend' | 'bury' | 'due' | 'forget' | 'unleech';

/** The verse twin of `CardAction`: the same five moves, done to the verse. */
export type VerseAction = CardAction;

export type DayLoad = 0 | 1 | 2;

export type SchedulerPrefs = {
  user_id: string;
  desired_retention: number;
  new_per_day: number;
  /** How many verses she may MEET for the first time today. A grown-up's dial. */
  new_verses_per_day: number;
  max_reviews_per_day: number;
  easy_days: DayLoad[];
  leech_threshold: number;
  gate_days: number;
  params_id: string | null;
};

export type GuidedPrefs = SchedulerPrefs & { guided_learning: boolean; guided_minutes: number };
export type ReviewQueue = { user: string; cards: QueueCard[]; day: DayCounts; guided?: GuidedView };

/**
 * One step of a verse's ladder: how hard the prompt is, and whether she is
 * past it, on it, or not there yet.
 *
 * `status` is a pure function of the verse's level — there are no bars and no
 * blockers any more, because a verse is one row with one schedule. Index 0 is
 * always the read-through.
 */
export type LadderRung = {
  index: number;
  /** The rung's card template, or `read` for the bottom rung. */
  template: string;
  label: string;
  fraction: number;
  status: 'done' | 'current' | 'ahead';
};

/**
 * What answering did.
 *
 * The card path returns the due date and the card's new state; the verse path
 * adds where she now stands on the ladder and whether the verse comes back
 * later in this same sitting. Everything the verse path adds is optional, so
 * one type reads both answers honestly.
 */
export type ReviewResult = {
  due: string;
  state: number;
  remaining: number;
  level?: number;
  max_level?: number;
  again_later?: boolean;
  leech?: true;
  duplicate?: true;
};

export type LadderPassage = {
  user: { id: string; name: string; glyph: string };
  passage_key: string;
  deck: { id: string; name: string };
  reference: string;
  note_id: string;
  level: number;
  max_level: number;
  rungs: LadderRung[];
  /** Met at all — read through, or answered. */
  started: boolean;
  leech: boolean;
  due: string;
  state: number;
  waiting_for?: {
    note_id: string;
    reference: string | null;
    level: number;
    needs: number;
    reason: 'halfway' | 'supported' | 'tomorrow';
  };
};

export function waitingLine(waiting: NonNullable<LadderPassage['waiting_for']>): string {
  return waiting.reason === 'tomorrow'
    ? 'Opens tomorrow'
    : waiting.reason === 'supported'
      ? `Opens when ${waiting.reference ?? 'the previous part'} is ready to practise with first letters`
      : `Opens when ${waiting.reference ?? 'the previous part'} is halfway learned`;
}

export type RetentionBucket = { reviewed: number; passed: number; retention: number | null };

export type Stats = {
  target: number;
  retention: {
    mature: RetentionBucket;
    young: RetentionBucket;
    all: RetentionBucket;
    learning: RetentionBucket;
    relearning: RetentionBucket;
  };
  forecast: { day: string; due: number; household: number }[];
  effort: { day: string; reviews: number; minutes: number }[];
  shelf: { new: number; learning: number; review: number; mastered: number; suspended: number; leech: number };
};

export type StuckCard = {
  user_id: string;
  person: string;
  card_id: string;
  reference: string;
  template: string;
  lapses: number;
  since: string | null;
  days: number;
};

/**
 * PENSIEVE — the family's photos, read through the Burrow from the house photo
 * server (run ISA burrow-pensieve, § API contract). Every URL in these payloads
 * is a Burrow route; the client never learns the photo server's address or key.
 */
export type PensieveStatus = 'ok' | 'stale' | 'not_connected' | 'offline';
export type PensieveItem = {
  id: string;
  kind: 'image' | 'video';
  year: number;
  /** Local date-time as the photo server gives it: the wall-clock time it was taken. */
  takenAt: string;
  people: string[];
  place: string | null;
  durationSec: number | null;
  w: number;
  h: number;
  thumb: string;
  preview: string;
  video: string | null;
};
/** One year of today: `count` photos and videos in all, `videos` of them videos; `items` is up to twelve to show. */
export type PensieveYear = { year: number; ago: string; count: number; videos: number; items: PensieveItem[] };
/** The library's years, newest first; `first`/`last` are its oldest and newest year (the year rail). */
export type PensieveLibrary = {
  status: PensieveStatus;
  asOf: string | null;
  first: number | null;
  last: number | null;
  years: { year: number; count: number }[];
};
/** One page of one year, newest first, up to 96; `nextPage` when there are more. */
export type PensieveYearPage = { status: PensieveStatus; year: number; page: number; items: PensieveItem[]; nextPage: number | null };
/** "+N more": every photo and video of one year on the day the chapters show. */
export type PensieveDay = { status: PensieveStatus; date: string; year: number; ago: string; items: PensieveItem[] };
export type PensieveToday = { status: PensieveStatus; asOf: string | null; date: string; total: number; years: PensieveYear[] };
export type PensievePerson = { id: string; name: string; immichName: string; userId: string | null; face: string };
export type PensieveSearch = { query: string; status: PensieveStatus; items: PensieveItem[] };
export type PensievePeople = { status: PensieveStatus; people: PensievePerson[] };
export type PensievePersonPhotos = { person: PensievePerson; status: PensieveStatus; items: PensieveItem[] };
/**
 * The home widget: one image per year, at most eight years. `dayYears` is
 * every year of today's set, newest first, so the home and the page count
 * the same years even when a year holds only a video.
 */
export type PensieveWidget = {
  status: PensieveStatus;
  asOf: string | null;
  total: number;
  dayYears: number[];
  years: { year: number; ago: string; item: PensieveItem }[];
};
/** The kitchen wall: images only, each `src` a panel route for today's set. */
/** `taken` (YYYY-MM-DD) marks a shuffle photo from anywhere in the library, shown on a day with no memories (2026-12). */
export type PensieveSlide = { year: number; ago: string; people: string[]; place: string | null; src: string; taken?: string };
/**
 * One family member wherever the wall shows a person (run ISA wall-kit F1, ISC-10, ISC-12):
 * `names` are the first name and the nicknames a parent listed, `face` a wall route to their photo or null for the letter.
 */
export type WallPerson = { id: string; name: string; names: string[]; face: string | null };
/**
 * The Daily Burrow's settings (F5, ISC-49, ISC-113, ISC-154): the night hours as HH:MM in the house's zone,
 * and which of today's slides move, each with its wall-only motion route.
 */
export type PensieveFront = { rest: { from: string; to: string }; live: { src: string; motion: string; slide?: PensieveSlide }[] };
export type PensievePanelBlock = {
  status: PensieveStatus;
  asOf: string | null;
  slides: PensieveSlide[];
  /** Lane C's: the eight family members in family order. */
  people?: WallPerson[];
  /** Lane F's. */
  front?: PensieveFront;
};
/** The wall's memories viewer: one photo of the stored set, by the wall's own routes. */
export type PensieveWallPhoto = { id: string; people: string[]; place: string | null; src: string; thumb: string };
/** One year of this day on the wall. `photos` counts every photo of the year's day, which may be more than `items` holds. */
export type PensieveWallYear = { year: number; ago: string; photos: number; items: PensieveWallPhoto[] };
export type PensieveWallDay = { status: PensieveStatus; asOf: string | null; date: string; years: PensieveWallYear[] };
/** Every photo of one year's day, for the wall's "+N more". */
export type PensieveWallYearDay = { status: PensieveStatus; date: string; year: number; ago: string; items: PensieveWallPhoto[] };

/** Every module's home widget, keyed by module id. A missing key is a module this person cannot read. */
export type HomeWidgets = {
  christmas?: ChristmasWidget;
  pensieve?: PensieveWidget;
  gringotts?: GringottsWidget | null;
  music?: { room: MusicRoom | null };
  videos?: VideosWidget;
  scriptorium?: ScriptoriumWidget | AnkiWidget | StudyWidget;
  prayer?: PrayerWidget;
  owlery?: OwleryWidget;
  copywork?: CopyworkWidget;
  map?: MapWidget;
  training?: TrainingWidget | null;
  devotions?: DevotionsWidget;
  school?: SchoolWidget | null;
  tasks?: TasksToday & { koin_asks_waiting?: number };
  grocery?: GroceryWidget;
  watch?: WatchWidget;
  todo?: TodoState;
  margins?: MarginsWidget;
  calendar?: CalendarDayView;
  telly?: TellyState;
  typing?: TypingWidget | null;
};

export type GringottsWidget = {
  status: 'not_connected' | 'never_synced' | 'disconnected' | 'stale' | 'synced';
  month: string;
  month_name: string;
  days_left: number;
  days_left_label: string;
  stale: boolean;
  stale_date: string | null;
  month_mismatch: boolean;
  aligned: boolean;
  category_name: string | null;
  spent_cents: number | null;
  budget_cents: number | null;
  spent_dollars: number | null;
  budget_dollars: number | null;
  pace: 'none' | 'over' | 'at' | 'ahead' | 'pace' | null;
  diff_dollars: number | null;
};

export type MusicItem = { id: string; type: 'track' | 'album' | 'artist' | 'playlist'; title: string; subtitle: string; art: string | null };
export type MusicRoom = {
  id: string; name: string; player?: string | null; state: 'Playing' | 'Paused' | 'Idle' | 'TV audio' | 'Offline'; symbol: string;
  playable: boolean; reason: string | null; title: string; artist: string; art: string | null; position: number; duration: number;
  volume: number; muted: boolean; shuffle: boolean; repeat: string; members: string[]; group_names: string[];
  item?: MusicItem | null;
};
export type MusicRooms = { rooms: MusicRoom[]; target: string | null };
export type MusicBrowse = { favorites: MusicItem[]; recents: MusicItem[]; playlists: MusicItem[]; message?: string | null };
export type MusicSections = { songs: MusicItem[]; artists: MusicItem[]; albums: MusicItem[]; playlists: MusicItem[] };
export type MusicQueueItem = { queue_item_id: string; name: string; media_item?: { name?: string; uri?: string }; item?: MusicItem | null };
export type MusicQueue = { source: 'ma' | 'spotify'; items: number; current_index: number; current_item: MusicQueueItem | null; next_item: MusicQueueItem | null; shuffle_enabled: boolean; repeat_mode: string };
export type MusicQuestion = { people: { room: string; name: string; title: string; tv: boolean }[]; rooms: string[]; grouped_message: string | null; requested?: string; action?: 'add' | 'replace' };
export type MusicResult = { outcome: 'confirmed' | 'unknown'; affected: string[]; message?: string }
  | { outcome: 'takeover'; confirmation: string; question: MusicQuestion }
  | { ok: false; reason: string; message: string; retryAfterMs?: number };
export type MusicPlay = { room: string; rooms?: string[]; item: MusicItem; enqueue?: 'replace' | 'play' | 'next' | 'add'; shuffle?: boolean; confirmation?: string };
export type MusicGroup = { room: string; rooms?: string[]; ungroup?: boolean; confirmation?: string };
export type VideosWidget = {
  videos: { id: string; title: string; owner_name: string; ready_at: string }[];
};

export type PanelProgress = Progress | (Pick<Progress, 'id' | 'name' | 'glyph'> & AnkiWidget);
export type Progress = {
  id: string;
  name: string;
  glyph: string;
  due: number;
  mastered: number;
  studied_today: StudiedToday;
};

export type AdminPerson = Omit<FamilyPerson, 'created_at'> & {
  disabled_at: string | null;
  /** Fills the house prayer: her/her by default, him/his (Phase 48). */
  pronoun: 'her' | 'him';
  /** The girls' word for this person (Daddy, Mommy); only the desk sees it. */
  called: string | null;
  grants: string[];
  has_secret: boolean;
  locked: boolean;
};

export type AdminPersonDraft = {
  name: string;
  username: string;
  glyph: string;
  role: Person['role'];
  birthday?: string | null;
  blurb?: string | null;
  sort?: number;
  pronoun?: 'her' | 'him';
  called?: string | null;
};

export type AdminSession = {
  id: string;
  name: string;
  user_agent: string | null;
  created_at: string;
  expires_at: string;
};

export type AuditRow = {
  id: number;
  at: string;
  actor: string;
  action: string;
  target: string | null;
  meta: string | null;
};

export type ActivityWeek = {
  start: string;
  reviews: number;
  minutes: number;
  letters: number;
  copywork: number;
  map: number;
  other: number;
};

export type ActivityPerson = {
  user_id: string;
  name: string;
  glyph: string;
  weeks: ActivityWeek[];
  totals: Omit<ActivityWeek, 'start'>;
  prayer_all_time: number;
};

export type ActivityOverview = {
  week_starts: string[];
  people: ActivityPerson[];
};

export type ActivityLogItem = {
  id: string;
  when: string;
  user_id: string;
  name: string;
  glyph: string;
  feature: 'memory' | 'letters' | 'copywork' | 'map' | 'other';
  what: string;
};

export type ActivityLogPage = {
  page: number;
  limit: number;
  has_more: boolean;
  items: ActivityLogItem[];
};

export type AgentToken = {
  id: string;
  name: string;
  scopes: string[];
  user_id: string | null;
  user_name: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

export type ScopeOption = { scope: string; label: string; family_only?: boolean };

export type AdminOverview = Progress & {
  leeches: number;
  retention: Stats['retention'];
  last_review: string | null;
};

export type AdminIlluminator = {
  image_daily_cap: number;
  usage: {
    user_id: string;
    name: string;
    glyph: string;
    generated: number;
  }[];
};

export type AdminBulkAction =
  | 'forget-deck'
  | 'forget-all'
  | 'unsuspend-all'
  | 'clear-leeches'
  | 'unbury-all';

/** One house speaker as the kitchen wall reads it (`server/modules/music/wall.ts`). */
export type WallMusicRoom = {
  id: string;
  name: string;
  state: 'Offline' | 'TV audio' | 'Playing' | 'Paused' | 'Idle';
  playable: boolean;
  reason: string | null;
  title: string;
  artist: string;
  volume: number;
  members: string[];
  group_names: string[];
};
export type WallMusicList = { id: string; type: 'playlist' | 'album'; title: string; subtitle: string };
export type WallMusicState = { connected: boolean; rooms: WallMusicRoom[]; lists: WallMusicList[]; home: string };
export type WallMusicAction = 'play' | 'pause' | 'next' | 'back' | 'volume';
/** What a wall music command answers: confirmed, sent but unconfirmed, refused for a moment, or a question first. */
export type WallMusicResult =
  | { outcome: 'confirmed'; affected: string[] }
  | { outcome: 'unknown'; affected: string[]; message: string }
  | { outcome: 'takeover'; confirmation: string; question: { people: { room: string; name: string; title: string; tv: boolean }[]; requested?: string; rooms: string[]; grouped_message: string | null } }
  | { ok: false; reason: string; message?: string };

class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string, readonly body?: unknown) {
    super(message);
  }
}

/**
 * The window event `call` sends after each successful write it made (any
 * method but GET and HEAD), with the path as its `detail`. It is how a part
 * of the page learns that one of her own writes went through (the Christmas
 * stickers ask again, so a sticker behind an action appears the moment she
 * does it) without wrapping or patching `fetch`.
 */
export const WRITE_EVENT = 'burrow:write';
export type WriteEventDetail = { path: string; method: string };

/** Send `WRITE_EVENT` for a successful write. Where there is no window to tell (the server, a test's stand-in), nothing is sent. */
function announceWrite(path: string, method: string): void {
  if (method === 'GET' || method === 'HEAD') return;
  if (documentRetired()) return;                         // S4: a retired document reports nothing
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function' || typeof CustomEvent === 'undefined') return;
  window.dispatchEvent(new CustomEvent<WriteEventDetail>(WRITE_EVENT, { detail: { path, method } }));
}

/** A promise that never settles: the answer for a seed's capture and for a read whose person has gone. A fresh one
 *  each time, so nothing that awaits it is held in memory once its caller is gone. */
function never<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

/**
 * The one HTTP path every screen uses.
 *
 * The kept store (smooth pass, `kept.ts`) rides on it in this order (CONTRACT.md §1.2): a seed's capture sends
 * nothing; a GET is ticketed, and a refusal (401/403) is decided on its status before its body is read; a GET whose
 * person changed while it was out never settles; a GET a write or a new house day overtook is sent again, at most
 * three times in all; and every write marks the kept pages it may have changed exactly once, whatever its transport
 * did, before its event is sent. While no document is open in the store, it behaves exactly as it always did.
 *
 * Round 3 (ISA Decisions 2026-11-12 19:40 S1-S9, 19:50 A1-A7): the server names who every answer is for, and `admit`
 * reads that stamp before anything else is done with an answer, whatever its status. An answer for anyone else retires
 * the document, and so does a 2xx to one of the four session writes; a retired document sends nothing and settles
 * nothing again, so its caller's promise never settles. A request with its own credential is outside both (S5). A send
 * older than an answer already delivered for its address resolves with that newer answer (ruling v), and a refusal is
 * marked so a screen's catch can tell it from a failure (`isRefusal`, ruling iv).
 */
export async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  if (capturing()) {                                     // 1. a seed: record the address, send nothing
    captured(path, method);
    return never<T>();
  }
  const write = method !== 'GET' && method !== 'HEAD';
  const own = carriesOwnCredential(init.headers);        // S5: never kept, outside the stamp check
  let t = method === 'GET' && !own ? ticket(path) : null;   // 2. null unless a document is open, and for the session
  let outcome: number | null = null;                     // the write's answer status; null for a network error
  let reported = false;
  const report = () => {
    if (reported) return;
    reported = true;
    wrote(path, method);
  };
  const stop = (): Promise<T> => {
    if (t) settled(t);
    return never<T>();
  };
  try {
    for (let sends = 1; ; sends += 1) {
      const sent = sending(path, method, init.headers);  // S6: marked the moment it is sent
      if (!sent) return stop();
      let res: Response;
      try {
        res = await fetch(path, {
          credentials: 'same-origin',
          headers: init.body ? { 'content-type': 'application/json' } : {},
          ...init,
        });
      } catch (error) {                                  // 3. the fetch rejected
        if (documentRetired()) return stop();
        if (write) { report(); throw error; }
        if (t && init.signal?.aborted) { settled(t); throw error; }
        if (t && t.epoch !== identityEpoch()) { settled(t); return never<T>(); }
        if (t) unreachable(t);
        throw error;
      }
      outcome = res.status;
      const verdict = admit(sent, res.headers.get(ANSWERED_AS_HEADER), res.status);   // S3: before anything else
      if (verdict === 'stop') return stop();
      const refusal = method === 'GET' && (res.status === 401 || res.status === 403);
      if (refusal) {                                     // 4. lost authorization, decided before the body is read
        if (t && t.epoch !== identityEpoch()) { settled(t); return never<T>(); }
        if (!own) refused(t, path, res.status as 401 | 403);
      }
      let text: string;
      let body: any;
      try {
        text = await res.text();
        body = text ? JSON.parse(text) : null;
      } catch (error) {                                  // 5. the body could not be read or parsed
        if (documentRetired()) return stop();
        if (write) { report(); throw error; }
        if (refusal && typeof error === 'object' && error !== null) refusals.add(error);
        if (t && !refusal) {
          if (t.epoch !== identityEpoch()) { settled(t); return never<T>(); }
          unreachable(t);
        }
        throw error;
      }
      if (documentRetired()) return stop();              // retired while the body was arriving
      if (!res.ok) {                                     // 6. any other error status
        if (write) report();
        else if (t && !refusal) {
          if (t.epoch !== identityEpoch()) { settled(t); return never<T>(); }
          unreachable(t);
        }
        throw new ApiError(res.status, body?.message ?? 'something went wrong', body?.error, body);
      }
      if (write) {                                       // 7. the marks land before the event
        report();
        announceWrite(path, method);
        return body as T;
      }
      if (!t) return body as T;
      const arrival = arrived(t, text, verdict === 'match');   // 8. the answer, if it is still the truth
      if (arrival.landing === 'deliver') return (arrival.text === text ? body : JSON.parse(arrival.text)) as T;
      if (arrival.landing === 'abandon') return never<T>();
      init.signal?.throwIfAborted();
      if (sends >= 3) throw new StaleReadError('That page changed while it was opening. Try again.');
      t = ticket(path, t.origin);
      if (!t) return never<T>();
    }
  } finally {
    if (write) report();                                 // exactly once, whatever the transport did (quiet once retired)
    if (write) sessionWriteEnded(path, method, outcome); // S7/A6: tell the other tabs, never after a definite no
  }
}

setRefresher((address) => call(address));

/** A5: an answer to a `fetch` made outside `call` passes the same check and the same retired gate. Returns false when
 *  the answer must go nowhere (the document is retired, or it just retired on this answer): the caller then returns
 *  `never()` and touches no state. `sent` is what `sending` returned just before the fetch; null means it was never
 *  sent. A request with its own credential is never checked (S5). */
function admitted(sent: Sending | null, res: Response): boolean {
  if (sent === null) return false;
  return admit(sent, res.headers.get(ANSWERED_AS_HEADER), res.status) !== 'stop';
}

/** The errors `call` threw for a GET refused with 401 or 403 whose body was not JSON (an HTML page from a proxy, an
 *  empty body, a body whose read failed): today's error object, remembered so `isRefusal` can still tell. */
const refusals = new WeakSet<object>();

/** Was this error a refusal for lost authorization (401 or 403)? A screen's catch keeps what it shows only when it
 *  was not (smooth pass ruling iv, ISC-94): a refused page comes down, any other failure keeps its content. */
export function isRefusal(error: unknown): boolean {
  if (error instanceof ApiError) return error.status === 401 || error.status === 403;
  return typeof error === 'object' && error !== null && refusals.has(error);
}

/** A GET re-sent three times and still overtaken by a write or a day change (§5, row 1). */
export class StaleReadError extends Error {}

/** Bare writes outside call report here (ISC-88), EXACTLY ONCE per write on every transport outcome, from a
 *  `finally` (the report shape, smooth pass CONTRACT.md §1.2). ok=true: drop marks AND dispatch WRITE_EVENT exactly as `call` does today
 *  (detail { path, method }, same no-window guard as `announceWrite`). ok=false (an error status, a rejected fetch, an
 *  aborted request, a lost answer): drop marks only, no event. extra.none: no marks and no event (an upload chunk). */
export function reportWrite(path: string, method: string, ok: boolean,
  extra?: { readonly also?: readonly string[]; readonly none?: true }): void {
  if (extra?.none) return;
  wrote(path, method, extra);
  if (ok) announceWrite(path, method.toUpperCase());
}

async function musicCall<T>(path: string, init: RequestInit = {}): Promise<T> {
  const contexts: Record<string, Parameters<typeof musicFailure>[0]> = { rooms: 'rooms', browse: 'browse', search: 'search', collection: 'collection', queue: 'queue', target: 'target', favorites: 'heart', keeper: 'keeper', 'home-speaker': 'keeper' };
  const context = contexts[path.split('/')[4]!.split('?')[0]!] ?? 'command';
  try { return await call<T>(path, init); }
  catch (error) {
    if (init.signal?.aborted) throw error;
    if (error instanceof ApiError && (error.status >= 400 && error.status < 500 || error.status === 503)
      && typeof (error.body as { message?: unknown } | null)?.message === 'string' && error.message.trim()) throw new MusicRequestError(error.message);
    throw new MusicRequestError(musicFailure(context));
  }
}

export class GuidedConflictError extends Error {
  constructor(readonly current: GuidedView | null) {
    super('The saved task changed. Here is where you are now.');
  }
}

async function guidedCall(path: string, body?: unknown): Promise<GuidedView> {
  try {
    return await call<GuidedView>(`/api/m/scriptorium/guided/${path}`, {
      cache: 'no-store',
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      throw new GuidedConflictError((error.body as { current?: GuidedView })?.current ?? null);
    }
    throw error;
  }
}

/** GC needs domain conflicts and current health without changing other API callers. */
export class GCApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: GCErrorCode, readonly state?: GCState) {
    super(message);
  }
}

// ── The new Remembrall, like Anki : the study routes under /api/m/scriptorium/study/* ──
//
// Every type below matches `server/modules/scriptorium/study/routes.ts`, field for field. The calls
// marked "ahead of the server" are typed from the build plan (P7a, P7b) before their routes exist;
// the piece that writes each route keeps this file in step. Every route answers 409 `not_switched`
// until the switch marker exists, so nothing here does anything on the live Burrow before then.

/** A card field as a node tree (study/sanitize.ts): rendered as React elements, never as HTML. */
export type StudyCardNode = CardNode;
export type StudyCounts = { new: number; learn: number; due: number };
export type StudyDeckKind = 'verses' | 'plain';
export type StudyNoteKind = 'basic' | 'basic_reversed' | 'cloze';
export type StudyPileKind = 'words' | 'phrases' | 'whole' | 'reversed' | 'meaning';
export type StudyFields = { front: CardNode[]; back: CardNode[] } | { text: CardNode[]; extra: CardNode[] };
export type StudyGrade = 1 | 2 | 3 | 4;
export type StudyCardActionId = 'bury' | 'suspend' | 'forget' | 'set_due';
export type StudyDeckRef = { id: string; slug: string; name: string };
/** An action the server lists for the screen, by id and Anki's label; the screen picks its own route. */
export type StudyListAction = { id: string; label: string };

export type StudyDeckRow = StudyDeckRef & {
  kind: StudyDeckKind;
  counts: StudyCounts;
  /** Edit shows on the study screen only to whoever may edit this deck's cards (ISC-32, ISC-96). */
  may_edit_cards: boolean;
  may_change_options: boolean;
};
export type StudyDeckList = {
  user: string;
  columns: readonly string[];
  decks: StudyDeckRow[];
  empty: { text: string; link: string; after: string } | null;
  actions: { top: StudyListAction[]; below: StudyListAction[] };
  may_create_decks: boolean;
};

export type StudyButton = { rating: StudyGrade; label: string; time: string };
export type StudyCard = {
  id: string;
  note_id: string;
  ord: number;
  queue: 'new' | 'learning' | 'review';
  note: { kind: StudyNoteKind; fields: StudyFields; pile_kind: StudyPileKind | null };
  leech: boolean;
  buttons: StudyButton[];
};
export type StudyNext = {
  user: string;
  deck: StudyDeckRef;
  counts: StudyCounts;
  congratulations: boolean;
  card: StudyCard | null;
  more: readonly { id: StudyCardActionId; label: string }[];
  may_edit: boolean;
  /** How many steps Undo can take back today. */
  undo: number;
};
export type StudyAnswerReply = { duplicate: boolean; label: string; finished_day: boolean; next: StudyNext };
export type StudyUndoReply = { undone: { kind: string; card_id: string | null } | null; next: StudyNext | null };
export type StudyActReply = { action: string; next: StudyNext };

export type StudyOptions = {
  preset_name: string;
  new_per_day: number;
  reviews_per_day: number;
  learning_steps: number[];
  relearning_steps: number[];
  leech_threshold: number;
  leech_action: 'tag' | 'suspend';
  desired_retention: number;
  bury_new: boolean;
  bury_reviews: boolean;
  bury_interday: boolean;
  max_interval_days: number;
  weights: number[] | null;
  updated_at: string;
};
export type StudyOptionsChange = Partial<Omit<StudyOptions, 'updated_at'>>;
/** One person who studies a deck, with her own new-cards number on it (a parent's read only). */
export type StudyOptionsPerson = {
  id: string;
  name: string;
  parent: boolean;
  new_per_day: number;
  own_new_per_day: number | null;
  limit: { method: 'PUT'; path: string };
};
export type StudyOptionsReply = {
  deck: StudyDeckRef;
  options: StudyOptions;
  user: string;
  new_per_day_for_user: number;
  own_new_per_day: number | null;
  may_change: boolean;
  /** Everyone who studies the deck, for a parent; empty for anyone else. */
  people: StudyOptionsPerson[];
};
export type StudyBrowseDeck = StudyDeckRef & {
  kind: StudyDeckKind;
  notes: number;
  cards: number;
  members: number;
  studying: boolean;
  may_edit_cards: boolean;
  may_change_options: boolean;
};
export type StudyNoteType = { kind: StudyNoteKind; label: string; fields: string[] };
export type StudyBrowse = { user: string; decks: StudyBrowseDeck[]; may_create_decks: boolean; note_types: StudyNoteType[] };
export type StudyFamilyDay = { day: string; cards: number; ms: number; minutes: number; again: number; again_share: number | null };
export type StudyFamily = {
  days: string[];
  girls: Array<{
    id: string;
    name: string;
    days: StudyFamilyDay[];
    decks: Array<{ slug: string; name: string; new_per_day: number; own_new_per_day: number | null; limit: { method: 'PUT'; path: string } }>;
  }>;
};

// Add a verse and Add a card (P7a), meaning drafts (P7b): typed from study/routes.ts and study/pile.ts.
/** A run of the verse's words by position, both ends included (study/pile.ts `Span`). */
export type StudySpan = { from: number; to: number };
/** One note of a verse's pile, as the builder proposes it and Save writes it (study/pile.ts `PileItem`). */
export type StudyPileItem =
  | { pile: 'words' | 'phrases'; blanks: StudySpan[] }
  | { pile: 'whole'; picture: string | null; reverse: boolean }
  | { pile: 'reversed'; shows: StudySpan };
/** One card's two faces as text: `[...]` for its blank, `[img:<id>]` for a picture (study/import.ts `faceText`). */
export type StudyFaceText = { front: string; back: string };
export type StudyPictureStatus = 'ok' | 'not_asked' | 'parents_only' | 'cap' | 'unavailable' | 'failed' | 'declined';
export type StudyPictureChoice = 'accept' | 'repaint' | 'remove';
/** POST /study/piles/build: the proposed (or the editor's own) pile, and each card's faces note by note. */
export type StudyPile = {
  reference: string;
  text: string;
  words: string[];
  pile: StudyPileItem[];
  faces: StudyFaceText[][];
  picture: { status: StudyPictureStatus; media_id: string | null; choices: StudyPictureChoice[] };
};
/** A note as the edit routes return it (study/edit.ts `notePayload`). */
export type StudyNotePayload = {
  id: string;
  deck_id: string;
  verse_id: string | null;
  kind: StudyNoteKind;
  fields: StudyFields;
  pile_kind: StudyPileKind | null;
  place: number;
  cards: Array<{ id: string; ord: number; empty: boolean }>;
};
export type StudyVersePayload = { id: string; deck_id: string; reference: string; text: string; position: number; status: 'live' | 'waiting' };
export type StudyMeaningDraft = {
  id: string;
  verse_id: string;
  reference: string | null;
  question: string;
  answer: string;
  status: 'draft' | 'approved' | 'deleted';
  origin: string;
  drafted_at: string;
  edited_by: string | null;
  approved_by: string | null;
  approved_at: string | null;
  approved_through: string | null;
  note_id: string | null;
};
/** What the writer did with a verse's meaning questions: its status and the drafts it left waiting. */
export type StudyMeaningDrafting = { status: 'ok' | 'unavailable' | 'declined' | 'failed'; drafts: StudyMeaningDraft[] };
export type StudySavedVerse = { verse: StudyVersePayload; notes: StudyNotePayload[]; meaning: StudyMeaningDrafting };
export type StudyVerseOrderRow = { id: string; reference: string; position: number; status: 'live' | 'waiting'; cards: number };
export type StudyVerseOrder = { deck: StudyDeckRef; verses: StudyVerseOrderRow[]; may_change: boolean };
export type StudyVerseMoved = { deck: StudyDeckRef; moved: boolean; from: number; to: number; verses: StudyVerseOrderRow[] };

const STUDY = '/api/m/scriptorium/study';
const enc = encodeURIComponent;
/** Whose cards: a parent (or a Keeper's agent) may name someone; everyone else studies her own. */
function studyFor(path: string, user?: string | null): string {
  return user ? `${path}${path.includes('?') ? '&' : '?'}user=${enc(user)}` : path;
}
const studyWrite = <T,>(path: string, method: string, body: unknown = {}) =>
  call<T>(path, { method, body: JSON.stringify(body) });

export const api = {
  studyDecks: (user?: string | null) => call<StudyDeckList>(studyFor(`${STUDY}/decks`, user)),
  studyCreateDeck: (name: string) => studyWrite<StudyDeckRef>(`${STUDY}/decks`, 'POST', { name }),
  studyNext: (slug: string, user?: string | null) => call<StudyNext>(studyFor(`${STUDY}/decks/${enc(slug)}/next`, user)),
  /** One answer id per card shown (ISC-125): the same id sent twice is one answer. */
  studyAnswer: (input: { card_id: string; rating: StudyGrade; answer_id: string; duration_ms: number | null }, user?: string | null) =>
    studyWrite<StudyAnswerReply>(studyFor(`${STUDY}/answer`, user), 'POST', input),
  studyUndo: (user?: string | null) => studyWrite<StudyUndoReply>(studyFor(`${STUDY}/undo`, user), 'POST'),
  studyCardAct: (cardId: string, action: StudyCardActionId | 'unsuspend', days?: number, user?: string | null) =>
    studyWrite<StudyActReply>(studyFor(`${STUDY}/cards/${enc(cardId)}/act`, user), 'POST', days === undefined ? { action } : { action, days }),
  studyOptions: (slug: string, user?: string | null) => call<StudyOptionsReply>(studyFor(`${STUDY}/decks/${enc(slug)}/options`, user)),
  studySetOptions: (slug: string, change: StudyOptionsChange) =>
    studyWrite<{ deck: StudyDeckRef; options: StudyOptions }>(`${STUDY}/decks/${enc(slug)}/options`, 'PATCH', change),
  studySetStudying: (slug: string, studying: boolean, user?: string | null) =>
    studyWrite<{ studying: boolean; list: StudyDeckList }>(studyFor(`${STUDY}/decks/${enc(slug)}/members`, user), 'POST', { studying }),
  studyBrowse: (user?: string | null) => call<StudyBrowse>(studyFor(`${STUDY}/browse`, user)),
  studyFamily: () => call<StudyFamily>(`${STUDY}/family`),

  // Add a verse and Add a card (P7a), and parent edits.
  /** The proposed pile; with `pile`, the faces of the editor's own; with `paint`, a parent's painted picture. */
  studyBuildPile: (input: { reference: string; text: string; pile?: StudyPileItem[]; paint?: boolean; replaces?: string | null }) =>
    studyWrite<StudyPile>(`${STUDY}/piles/build`, 'POST', input),
  studySaveVerse: (slug: string, input: { reference: string; text: string; pile: StudyPileItem[] }) =>
    studyWrite<StudySavedVerse>(`${STUDY}/decks/${enc(slug)}/verses`, 'POST', input),
  /** Typed text, as Anki's Add takes it: `front` and `back`, or `text` (with `{{c1::...}}`) and `extra`. */
  studyAddNote: (slug: string, input: { kind: StudyNoteKind; fields: Record<string, string> }) =>
    studyWrite<StudyNotePayload>(`${STUDY}/decks/${enc(slug)}/notes`, 'POST', input),
  // Meaning drafts, parents only (P7b).
  studyMeaningDrafts: (slug: string) => call<{ deck: StudyDeckRef; drafts: StudyMeaningDraft[] }>(`${STUDY}/decks/${enc(slug)}/meaning`),
  studyEditMeaningDraft: (id: string, input: { question?: string; answer?: string }) =>
    studyWrite<StudyMeaningDraft>(`${STUDY}/meaning/${enc(id)}`, 'PATCH', input),
  studyDeleteMeaningDraft: (id: string) => call<StudyMeaningDraft>(`${STUDY}/meaning/${enc(id)}`, { method: 'DELETE' }),
  studyApproveMeaningDraft: (id: string) =>
    studyWrite<{ draft: StudyMeaningDraft; note: StudyNotePayload }>(`${STUDY}/meaning/${enc(id)}/approve`, 'POST'),
  /** Draft again: a parent asks for a verse's meaning questions when none is waiting. */
  studyDraftMeaning: (verseId: string) =>
    studyWrite<{ verse: StudyVersePayload; meaning: StudyMeaningDrafting }>(`${STUDY}/verses/${enc(verseId)}/meaning`, 'POST'),
  // Verse order, P7b's real routes: anyone reads it, a parent moves one verse to place `to` (0 is the front).
  studyVerseOrder: (slug: string) => call<StudyVerseOrder>(`${STUDY}/decks/${enc(slug)}/order`),
  studySetVerseOrder: (slug: string, input: { verse_id: string; to: number }) =>
    studyWrite<StudyVerseMoved>(`${STUDY}/decks/${enc(slug)}/order`, 'PATCH', input),
  musicRooms: (signal?: AbortSignal) => musicCall<MusicRooms>('/api/m/music/rooms', { signal }),
  musicBrowse: (signal?: AbortSignal) => musicCall<MusicBrowse>('/api/m/music/browse', { signal }),
  musicSearch: (query: string, signal?: AbortSignal) => musicCall<{ sections: MusicSections; message: string | null }>(`/api/m/music/search?q=${encodeURIComponent(query)}`, { signal }),
  musicCollection: (item: MusicItem, signal?: AbortSignal) => musicCall<{ tracks: MusicItem[]; message: string }>(`/api/m/music/collection?id=${encodeURIComponent(item.id)}&title=${encodeURIComponent(item.title)}`, { signal }),
  musicQueue: (room: string, signal?: AbortSignal) => musicCall<{ queue: MusicQueue | null }>(`/api/m/music/queue?room=${encodeURIComponent(room)}`, { signal }),
  musicPlay: (body: MusicPlay) => musicCall<MusicResult>('/api/m/music/play', { method: 'POST', body: JSON.stringify(body) }),
  musicControl: (body: { room: string; action: string; value?: unknown }) => musicCall<MusicResult>('/api/m/music/control', { method: 'POST', body: JSON.stringify(body) }),
  musicGroup: (body: MusicGroup) => musicCall<MusicResult>('/api/m/music/group', { method: 'POST', body: JSON.stringify(body) }),
  musicTarget: (room: string) => musicCall<{ ok: true }>('/api/m/music/target', { method: 'POST', body: JSON.stringify({ room }) }),
  musicHeart: (item: MusicItem, saved: boolean) => musicCall<{ favorites: MusicItem[] }>('/api/m/music/favorites', { method: 'POST', body: JSON.stringify({ item, saved }) }),
  musicKeeper: () => musicCall<{ people: { id: string; name: string; room: string | null }[]; rooms: Record<string, string> }>('/api/m/music/keeper'),
  musicHomeSpeaker: (user_id: string, room: string) => musicCall<{ ok: true }>('/api/m/music/home-speaker', { method: 'POST', body: JSON.stringify({ user_id, room }) }),
  session: () => call<SessionPayload>('/api/session'),
  signIn: (username: string, secret: string) =>
    call<Person>('/api/session', { method: 'POST', body: JSON.stringify({ username, secret }) }),
  signOut: () => call<{ ok: true }>('/api/session', { method: 'DELETE' }),
  impersonate: (userId: string) =>
    call<{ ok: true; as: { id: string; name: string } }>(
      `/api/admin/impersonate/${encodeURIComponent(userId)}`,
      { method: 'POST' },
    ),
  endImpersonation: () =>
    call<{ ok: true }>('/api/admin/impersonate', { method: 'DELETE' }),
  perch: () => call<Perch>('/api/perch'),
  home: () => call<{ nav: NavItem[]; widgets: HomeWidgets }>('/api/home'),
  pensieveToday: (signal?: AbortSignal) => call<PensieveToday>('/api/m/pensieve/today', { signal }),
  pensieveSearch: (query: string, signal?: AbortSignal) =>
    call<PensieveSearch>(`/api/m/pensieve/search?q=${encodeURIComponent(query)}`, { signal }),
  pensievePeople: (signal?: AbortSignal) => call<PensievePeople>('/api/m/pensieve/people', { signal }),
  pensieveYears: (signal?: AbortSignal) => call<PensieveLibrary>('/api/m/pensieve/years', { signal }),
  pensieveYear: (year: number, page: number, signal?: AbortSignal) =>
    call<PensieveYearPage>(`/api/m/pensieve/year/${encodeURIComponent(String(year))}?page=${encodeURIComponent(String(page))}`, { signal }),
  pensieveDay: (year: number, signal?: AbortSignal) =>
    call<PensieveDay>(`/api/m/pensieve/today/${encodeURIComponent(String(year))}`, { signal }),
  pensievePerson: (id: string, signal?: AbortSignal) =>
    call<PensievePersonPhotos>(`/api/m/pensieve/person/${encodeURIComponent(id)}`, { signal }),
  people: () => call<FamilyPerson[]>('/api/people'),
  prayers: (state: Prayer['state'] = 'active') =>
    call<{ requests: Prayer[] }>(`/api/m/prayer/requests?state=${state}`),
  prayer: (id: string) => call<PrayerDetail>(`/api/m/prayer/requests/${id}`),
  prayed: (id: string) =>
    call<{ ok: true; marked: boolean }>(`/api/m/prayer/requests/${id}/prayed`, {
      method: 'POST',
    }),
  mapState: () => call<MapState>('/api/m/map/state'),
  callDinner: () => call<DinnerResult>('/api/m/map/dinner', { method: 'POST' }),
  mapControls: (signal?: AbortSignal) => call<MapControls>('/api/m/map/controls', { signal }),
  mapMusicLibrary: (offset = 0, signal?: AbortSignal) => call<MapMusicPage>(`/api/m/map/music/library?offset=${offset}`, { signal }),
  mapMusicSearch: (query: string, offset = 0, signal?: AbortSignal) => call<MapMusicPage>(`/api/m/map/music/search?q=${encodeURIComponent(query)}&offset=${offset}`, { signal }),
  mapMusicPlay: (body: { entity_id: string; selection: string; target: 'room' | 'all'; topology: string; include_tv?: boolean }, signal?: AbortSignal) =>
    call<MapMusicResult>('/api/m/map/music/play', { method: 'POST', body: JSON.stringify(body), signal }),
  mapMusicControl: (body: { entity_id: string; action: 'play' | 'pause'; topology: string }, signal?: AbortSignal) =>
    call<MapMusicResult>('/api/m/map/music/control', { method: 'POST', body: JSON.stringify(body), signal }),
  mapMapping: () => call<MapMapping>('/api/m/map/mapping'),
  updateMapMapping: (patch: MapMappingPatch) =>
    call<MapMappingDevice>('/api/m/map/mapping', {
      method: 'POST',
      body: JSON.stringify(patch),
    }),
  refreshMapMapping: () =>
    call<MapRefreshReport>('/api/m/map/mapping/refresh', { method: 'POST' }),
  addMapSpell: (input: {
    entity_id: string;
    display_name?: string;
    glyph?: string;
    cast_by?: MapSpellCastBy;
  }) =>
    call<MapSpell>('/api/m/map/spells', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateMapSpell: (id: number, patch: MapSpellPatch) =>
    call<MapSpell>(`/api/m/map/spells/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  removeMapSpell: (id: number) =>
    call<{ ok: true }>(`/api/m/map/spells/${id}`, { method: 'DELETE' }),
  castMapSpell: (entity_id: string, verb: MapSpellVerb) =>
    call<Record<string, unknown>>('/api/m/map/spells/cast', {
      method: 'POST',
      body: JSON.stringify({ entity_id, verb }),
    }),
  mapDeviceToggle: (entity_id: string) =>
    call<MapCommandResult>('/api/m/map/toggle', {
      method: 'POST',
      body: JSON.stringify({ entity_id }),
    }),
  tasksRequest: <T,>(path: string, method='GET', body?: unknown) => call<T>(`/api/m/tasks${path}`, {method,...(body === undefined ? {} : {body:JSON.stringify(body)})}),
  /** from/to are YYYY-MM-DD inclusive, at most 62 days apart. */
  calendarRange: (from: string, to: string) =>
    call<CalendarRange>(
      `/api/m/calendar/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    ),
  calendarAdd: (body: Record<string, unknown>) => call<{ state: string; words: string }>('/api/m/calendar/events', { method: 'POST', body: JSON.stringify(body) }),
  calendarChange: (id: string, body: Record<string, unknown>) => call<{ state: string; words: string }>(`/api/m/calendar/events/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  calendarRemove: (id: string) => call<{ state: string; words: string }>(`/api/m/calendar/events/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Keeper only. */
  calendarKeeper: () => call<CalendarState>('/api/m/calendar/keeper'),
  /** Keeper only: pause clears the feed's events and stops syncing; resume syncs at once. */
  calendarFeedAction: (id: CalendarFeedId, action: 'pause' | 'resume' | 'sync') =>
    call<CalendarFeed>(`/api/m/calendar/feeds/${id}/${action}`, { method: 'POST' }),
  watchState: () => call<WatchState>('/api/m/watch/state'),
  watchAdd: (url: string, play: boolean) =>
    call<WatchState>('/api/m/watch/add', { method: 'POST', body: JSON.stringify({ url, play }) }),
  watchControl: (action: WatchAction, id?: string) =>
    call<WatchState>('/api/m/watch/control', { method: 'POST', body: JSON.stringify(id ? { action, id } : { action }) }),
  watchRemove: (id: string) =>
    call<WatchState>('/api/m/watch/remove', { method: 'POST', body: JSON.stringify({ id }) }),
  /** The shared list, from the wall (no sign-in, home network) or the portal. */
  todo: (at: 'wall' | 'portal', path = '/state', method = 'GET', body?: unknown) =>
    call<TodoState>(`${at === 'wall' ? '/api/panel/m/todo' : '/api/m/todo'}${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),
  listenState: () => call<ListenState>('/api/m/listen/state'),
  listenBrowse: (kind: MusicKind, q = '', start = 0) =>
    call<ListenBrowse>(`/api/m/listen/browse?${new URLSearchParams({ kind, q, start: String(start) })}`),
  listenTracks: (parent: { album?: string; artist?: string }) =>
    call<{ songs: MusicEntry[] }>(`/api/m/listen/tracks?${new URLSearchParams(parent as Record<string, string>)}`),
  listenPlay: (what: ListenPlay) => call<ListenState>('/api/m/listen/play', { method: 'POST', body: JSON.stringify(what) }),
  listenControl: (action: ListenAction, position?: number) =>
    call<ListenState>('/api/m/listen/control', { method: 'POST', body: JSON.stringify(position === undefined ? { action } : { action, position }) }),
  panelListenState: () => call<ListenState>('/api/panel/m/listen/state'),
  panelListenBrowse: (kind: MusicKind, q = '', start = 0) =>
    call<ListenBrowse>(`/api/panel/m/listen/browse?${new URLSearchParams({ kind, q, start: String(start) })}`),
  panelListenTracks: (parent: { album?: string; artist?: string }) =>
    call<{ songs: MusicEntry[] }>(`/api/panel/m/listen/tracks?${new URLSearchParams(parent as Record<string, string>)}`),
  panelListenPlay: (what: ListenPlay) => call<ListenState>('/api/panel/m/listen/play', { method: 'POST', body: JSON.stringify(what) }),
  panelListenControl: (action: ListenAction, position?: number) =>
    call<ListenState>('/api/panel/m/listen/control', { method: 'POST', body: JSON.stringify(position === undefined ? { action } : { action, position }) }),
  panelWatchState: () => call<WatchState>('/api/panel/m/watch/state'),
  panelWatchControl: (action: WatchAction, id?: string, code?: number) =>
    call<WatchState>('/api/panel/m/watch/control', { method: 'POST', body: JSON.stringify({ action, ...(id ? { id } : {}), ...(code !== undefined ? { code } : {}) }) }),
  groceryState: () => call<GroceryState>('/api/m/grocery/state'),
  addGroceryItem: (name: string, qty_note?: string) =>
    call<GroceryItem>('/api/m/grocery/items', {
      method: 'POST',
      body: JSON.stringify(qty_note === undefined ? { name } : { name, qty_note }),
    }),
  checkOffGroceryItem: (id: string) =>
    call<GroceryItem>(
      `/api/m/grocery/items/${encodeURIComponent(id)}/done`,
      { method: 'POST' },
    ),
  controlMapMedia: (entity_id: string, action: 'play' | 'pause') =>
    call<MapCommandResult>('/api/m/map/media', {
      method: 'POST',
      body: JSON.stringify({ entity_id, action }),
    }),
  controlMapRemote: (entity_id: string, command: MapRemoteCommand) =>
    call<MapCommandResult>('/api/m/map/remote', {
      method: 'POST',
      body: JSON.stringify({ entity_id, command }),
    }),
  panelMapState: () => call<MapPanelBlock>('/api/panel/m/map/state'),
  /** The wall's memories viewer: every photo of today's stored set. Answers only the wall's own networks; anywhere else it is a 404. */
  panelPensieveMemories: () => call<PensieveWallDay>('/api/panel/m/pensieve/memories'),
  /** One year's whole day for the wall's memories viewer. The wall's own networks only, as the read above. */
  panelPensieveMemoriesYear: (year: number) => call<PensieveWallYearDay>(`/api/panel/m/pensieve/memories/${year}`),
  panelGroceryState: () =>
    call<GroceryPanelState>('/api/panel/m/grocery/state'),
  panelAddGroceryItem: (name: string, qty_note?: string) =>
    call<GroceryPanelItem>('/api/panel/m/grocery/items', {
      method: 'POST',
      body: JSON.stringify(
        qty_note === undefined ? { name } : { name, qty_note },
      ),
    }),
  panelCastMapSpell: (entity_id: string, verb: MapSpellVerb) =>
    call<Record<string, unknown>>('/api/panel/m/map/spells/cast', {
      method: 'POST',
      body: JSON.stringify({ entity_id, verb }),
    }),
  panelMapPower: (entity_id: string, state: 'on' | 'off') =>
    call<MapCommandResult>('/api/panel/m/map/toggle', {
      method: 'POST',
      body: JSON.stringify({ entity_id, state }),
    }),
  panelMapMedia: (entity_id: string, action: 'play' | 'pause') =>
    call<MapCommandResult>('/api/panel/m/map/media', {
      method: 'POST',
      body: JSON.stringify({ entity_id, action }),
    }),
  /** The kitchen wall's TV remote (run ISA burrow-wall-map ISC-23): the phone's remote at kid level. */
  panelMapRemote: (entity_id: string, command: MapRemoteCommand) =>
    call<MapCommandResult>('/api/panel/m/map/remote', {
      method: 'POST',
      body: JSON.stringify({ entity_id, command }),
    }),
  /** The kitchen wall's music (run ISA burrow-wall-command-center F5): every room and everyone's hearted lists. */
  panelMusicState: () => call<WallMusicState>('/api/panel/m/music/state'),
  panelMusicControl: (room: string, action: WallMusicAction, value?: number) =>
    call<WallMusicResult>('/api/panel/m/music/control', { method: 'POST', body: JSON.stringify({ room, action, value }) }),
  panelMusicPlay: (id: string, rooms: string[] | undefined, confirmation?: string) =>
    call<WallMusicResult>('/api/panel/m/music/play', { method: 'POST', body: JSON.stringify({ id, rooms, confirmation }) }),
  panelMusicGroup: (room: string, rooms: string[], confirmation?: string) =>
    call<WallMusicResult>('/api/panel/m/music/group', { method: 'POST', body: JSON.stringify({ room, rooms, confirmation }) }),
  async panelMapSnapshot(entityId: string): Promise<Blob> {
    const sent = sending(`/api/panel/m/map/snapshot/${encodeURIComponent(entityId)}`, 'GET');
    if (!sent) return never<Blob>();
    const res = await fetch(
      `/api/panel/m/map/snapshot/${encodeURIComponent(entityId)}`,
      { credentials: 'same-origin' },
    );
    if (!admitted(sent, res)) return never<Blob>();
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new ApiError(res.status, body?.message ?? 'that eye could not see');
    }
    return res.blob();
  },
  panel: () =>
    call<{
      today: string;
      /** The house season; the wall follows a parent's switch on its next read. */
      season?: SeasonPayload;
      branding?: HouseBranding;
      blocks: {
        christmas?: ChristmasPanelBlock;
        scriptorium?: { people: PanelProgress[]; verse: { reference: string; text: string } | null };
        owlery?: OwleryPanelBlock;
        copywork?: CopyworkPanelBlock;
        tasks?: TasksBoard;
        grocery?: GroceryPanelBlock;
        watch?: WatchState;
        todo?: TodoState;
        listen?: ListenState;
        map?: MapPanelBlock;
        /** null whenever no plan is on the table, or the plan has finished. */
        devotions?: DevotionsPanelBlock | null;
        calendar?: CalendarDayView;
        telly?: TellyPanelBlock;
        typing?: TypingPanelBlock;
        pensieve?: PensievePanelBlock;
      };
    }>('/api/panel'),

  // The family-facing name is The Remembrall. This machine-facing mount stays
  // `/api/m/scriptorium/*` because scopes, tokens, exports and audit history
  // all derive from the frozen module id.
  queue: (limit = 40, deckId?: string) =>
    call<ReviewQueue>(
      `/api/m/scriptorium/queue?limit=${limit}${
        deckId ? `&deck=${encodeURIComponent(deckId)}` : ''
      }`,
    ),
  guidedCurrent: (deckId?: string) =>
    guidedCall(`current${deckId ? `?deck=${encodeURIComponent(deckId)}` : ''}`),
  guidedStart: (deckId?: string) =>
    guidedCall(`start${deckId ? `?deck=${encodeURIComponent(deckId)}` : ''}`, {}),
  // The deck rides every step, so a deck session stays on its deck after the
  // first answer (2026-11-12).
  guidedReveal: (revision: number | null, deckId?: string) =>
    guidedCall(`reveal${deckId ? `?deck=${encodeURIComponent(deckId)}` : ''}`, { revision }),
  guidedAnswer: (revision: number | null, key: string, outcome: GuidedAnswer, deckId?: string) =>
    guidedCall(`answer${deckId ? `?deck=${encodeURIComponent(deckId)}` : ''}`, { revision, key, outcome }),
  guidedContinue: (revision: number | null, deckId?: string) =>
    guidedCall(`continue${deckId ? `?deck=${encodeURIComponent(deckId)}` : ''}`, { revision }),
  guidedFinish: () => guidedCall('finish', {}),
  guidedPrefs: (user?: string) =>
    call<GuidedPrefs>(`/api/m/scriptorium/prefs?guided=1${user ? `&user=${encodeURIComponent(user)}` : ''}`),
  setGuidedPrefs: (patch: Partial<Omit<GuidedPrefs, 'user_id'>>, user?: string) =>
    call<GuidedPrefs>(`/api/m/scriptorium/prefs?guided=1${user ? `&user=${encodeURIComponent(user)}` : ''}`, {
      method: 'PATCH', body: JSON.stringify(patch),
    }),
  undo: () =>
    call<{ undone: { card_id: string; template: string; reference: string | null } | null; remaining: number }>(
      '/api/m/scriptorium/undo',
      { method: 'POST' },
    ),
  cardAct: (card_id: string, action: CardAction, days?: number) =>
    call<{ ok: true; due?: string; remaining: number }>(`/api/m/scriptorium/cards/${card_id}/act`, {
      method: 'POST',
      body: JSON.stringify({ action, days }),
    }),
  // Parking, burying, postponing and starting over happen to the VERSE, because
  // since tracked issue that is what holds the schedule. `/cards/:id/act` REFUSES a
  // verse card, so the screen must pick the route by `kind`.
  verseAct: (note_id: string, action: VerseAction, days?: number) =>
    call<{ ok: true; due?: string; remaining: number }>(
      `/api/m/scriptorium/verses/${note_id}/act`,
      {
        method: 'POST',
        body: JSON.stringify({ action, days }),
      },
    ),
  prefs: (user?: string) =>
    call<SchedulerPrefs>(`/api/m/scriptorium/prefs${user ? `?user=${user}` : ''}`),
  setPrefs: (patch: Partial<Omit<SchedulerPrefs, 'user_id'>>, user?: string) =>
    call<SchedulerPrefs>(`/api/m/scriptorium/prefs${user ? `?user=${user}` : ''}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  stats: (user?: string) => call<Stats>(`/api/m/scriptorium/stats${user ? `?user=${user}` : ''}`),
  stuck: () => call<{ stuck: StuckCard[] }>('/api/m/scriptorium/stuck'),
  ladder: (user?: string) =>
    call<{ ladder: LadderPassage[] }>(
      user
        ? `/api/m/scriptorium/ladder?user=${encodeURIComponent(user)}`
        : '/api/m/scriptorium/ladder',
    ),
  /**
   * Answer one prompt.
   *
   * TWO SHAPES, and which one you send says which scheduler answers. Pass a
   * card id (a plain string) for the card path, exactly as before; pass
   * `{ note_id }` for a verse. Rating 0 is "I read it" and is only ever sent
   * from the read rung — the server refuses it anywhere else.
   */
  review: (
    target: string | { note_id: string },
    rating: 0 | 1 | 2 | 3 | 4,
    duration_ms?: number,
  ) =>
    call<ReviewResult>('/api/m/scriptorium/review', {
      method: 'POST',
      body: JSON.stringify({
        ...(typeof target === 'string' ? { card_id: target } : { note_id: target.note_id }),
        rating,
        duration_ms,
      }),
    }),
  progress: () => call<Progress[]>('/api/m/scriptorium/progress'),
  adminOverview: () => call<AdminOverview[]>('/api/m/scriptorium/overview'),
  adminBulk: (user: string, action: AdminBulkAction, deck?: string) =>
    call<{ acted: number }>('/api/m/scriptorium/bulk', {
      method: 'POST',
      body: JSON.stringify({ user, action, ...(deck ? { deck } : {}) }),
    }),

  // ── keeper's desk ──
  myActivity: () => call<ActivityPerson>('/api/me/activity'),
  adminActivityOverview: () => call<ActivityOverview>('/api/admin/stats/overview'),
  adminActivityLog: (page = 1, limit = 25) =>
    call<ActivityLogPage>(`/api/admin/stats/log?page=${page}&limit=${limit}`),
  adminPeople: () => call<AdminPerson[]>('/api/admin/people'),
  adminCreatePerson: (person: AdminPersonDraft & { auth_kind: 'password'; secret: string }) =>
    call<AdminPerson>('/api/admin/people', {
      method: 'POST',
      body: JSON.stringify(person),
    }),
  adminUpdatePerson: (id: string, patch: Partial<AdminPersonDraft>) =>
    call<AdminPerson>(`/api/admin/people/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  adminResetSecret: (id: string, secret: string) =>
    call<{ ok: true }>(`/api/admin/people/${encodeURIComponent(id)}/secret`, {
      method: 'POST',
      body: JSON.stringify({ secret }),
    }),
  adminSetGrants: (id: string, grants: string[]) =>
    call<AdminPerson>(`/api/admin/people/${encodeURIComponent(id)}/grants`, {
      method: 'PUT',
      body: JSON.stringify({ grants }),
    }),
  adminDisablePerson: (id: string) =>
    call<AdminPerson>(`/api/admin/people/${encodeURIComponent(id)}/disable`, {
      method: 'POST',
    }),
  adminEnablePerson: (id: string) =>
    call<AdminPerson>(`/api/admin/people/${encodeURIComponent(id)}/enable`, {
      method: 'POST',
    }),
  adminUnlock: (id: string) =>
    call<{ ok: true }>(`/api/admin/people/${encodeURIComponent(id)}/unlock`, {
      method: 'POST',
    }),
  adminSessions: () => call<AdminSession[]>('/api/admin/sessions'),
  adminEndSession: (id: string) =>
    call<{ ok: true }>(`/api/admin/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  adminAudit: (filters: { limit?: number; action?: string; actor?: string } = {}) => {
    const params = new URLSearchParams();
    if (filters.limit) params.set('limit', String(filters.limit));
    if (filters.action?.trim()) params.set('action', filters.action.trim());
    if (filters.actor?.trim()) params.set('actor', filters.actor.trim());
    const query = params.toString();
    return call<AuditRow[]>(`/api/admin/audit${query ? `?${query}` : ''}`);
  },
  adminTokens: () => call<AgentToken[]>('/api/admin/tokens'),
  adminMintToken: (name: string, scopes: string[], userId?: string) =>
    call<{ token: string }>('/api/admin/tokens', {
      method: 'POST',
      body: JSON.stringify({ name, scopes, ...(userId ? { user_id: userId } : {}) }),
    }),
  adminRevokeToken: (id: string) =>
    call<{ ok: true }>(`/api/admin/tokens/${encodeURIComponent(id)}/revoke`, {
      method: 'POST',
    }),
  adminScopes: () => call<ScopeOption[]>('/api/admin/scopes'),
  adminIlluminator: () => call<AdminIlluminator>('/api/admin/illuminator'),
  adminSetIlluminatorCap: (image_daily_cap: number) =>
    call<AdminIlluminator>('/api/admin/illuminator', {
      method: 'PATCH',
      body: JSON.stringify({ image_daily_cap }),
    }),

  // ── authoring ──
  decks: () => call<Deck[]>('/api/m/scriptorium/decks'),
  updateDeckOrder: (slug: string, learn_in_order: boolean) =>
    call<Pick<Deck, 'id' | 'slug' | 'name' | 'description' | 'learn_in_order'>>(
      `/api/m/scriptorium/decks/${encodeURIComponent(slug)}`, {
        method: 'PATCH',
        body: JSON.stringify({ learn_in_order }),
      },
    ),
  createDeck: (name: string, description?: string) =>
    call<{ id: string; slug: string }>('/api/m/scriptorium/decks', {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    }),
  study: (slug: string, studying: boolean) =>
    call<{ ok: true; studying: boolean; due: number }>(`/api/m/scriptorium/decks/${slug}/study`, {
      method: 'POST',
      body: JSON.stringify({ studying }),
    }),
  deckNotes: (slug: string, q = '') =>
    call<{ deck: { id: string; slug: string; name: string; description: string | null }; notes: BrowserNote[]; can_change: boolean; can_delete_verse: boolean; delete_everywhere: boolean }>(
      `/api/m/scriptorium/decks/${slug}/notes${q ? `?q=${encodeURIComponent(q)}` : ''}`,
    ),
  createNote: (slug: string, draft: NoteDraft) =>
    call<{ id: string; cards: number }>(`/api/m/scriptorium/decks/${slug}/notes`, {
      method: 'POST',
      body: JSON.stringify(draft),
    }),
  updateNote: (id: string, draft: Partial<NoteDraft>) =>
    call<{ id: string; cards: number }>(`/api/m/scriptorium/notes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(draft),
    }),
  previewNote: (draft: NotePreviewDraft) =>
    call<RenderedCard[]>('/api/m/scriptorium/preview', {
      method: 'POST',
      body: JSON.stringify(draft),
    }),
  deleteNote: (id: string) =>
    call<{ ok: true }>(`/api/m/scriptorium/notes/${id}`, { method: 'DELETE' }),
  illustrate: (body: { prompt: string; model: AiImageModel; raw: boolean }) =>
    call<IllustrateResult>('/api/m/scriptorium/illustrate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  passage: (reference: string) =>
    call<IlluminatorPassage>(
      `/api/m/scriptorium/passage?ref=${encodeURIComponent(reference)}`,
    ),
  generateIlluminatorSet: (reference: string) =>
    call<IlluminatorDraft>('/api/m/scriptorium/generate-set', {
      method: 'POST',
      body: JSON.stringify({ ref: reference }),
    }),
  updateIlluminatorDraft: (id: string, patch: IlluminatorDraftPatch) =>
    call<IlluminatorDraft>(`/api/m/scriptorium/draft/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  approveIlluminatorDraft: (id: string, userIds: string[]) =>
    call<IlluminatorApproveResult>(
      `/api/m/scriptorium/draft/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({ user_ids: userIds }),
      },
    ),

  /** Multipart, so it deliberately does not go through `call`. */
  async uploadMedia(file: File): Promise<MediaRow> {
    const form = new FormData();
    form.append('file', file);
    let ok = false;
    try {
      const sent = sending('/api/media', 'POST');                            // A5: the same gate as `call`
      if (!sent) return never<MediaRow>();
      const res = await fetch('/api/media', { method: 'POST', credentials: 'same-origin', body: form });
      if (!admitted(sent, res)) return never<MediaRow>();
      ok = res.ok;
      const body = await res.json().catch(() => null);
      if (documentRetired()) return never<MediaRow>();
      if (!res.ok) throw new ApiError(res.status, body?.message ?? 'that file did not go');
      return body as MediaRow;
    } finally {
      reportWrite('/api/media', 'POST', ok);
    }
  },
};

export { ApiError };

export function mapCameraStreamUrl(entityId: string): string {
  return `/api/m/map/stream/${encodeURIComponent(entityId)}`;
}

export function mapCameraSnapshotUrl(
  entityId: string,
  revision: number,
): string {
  return `/api/m/map/snapshot/${encodeURIComponent(entityId)}?refresh=${revision}`;
}

function mapCameraJpegMarker(
  bytes: Uint8Array,
  first: number,
  second: number,
  from: number,
): number {
  for (let index = from; index < bytes.length - 1; index += 1) {
    if (bytes[index] === first && bytes[index + 1] === second) return index;
  }
  return -1;
}

export async function readMapCameraStream(
  entityId: string,
  onFrame: (frame: Blob) => void,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const response = await fetcher(mapCameraStreamUrl(entityId), {
    credentials: 'same-origin',
    signal,
  });
  if (!response.ok || !response.body) {
    throw new ApiError(response.status, 'That eye could not open a live view.');
  }

  const reader = response.body.getReader();
  let pending = new Uint8Array();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;

      const combined = new Uint8Array(pending.length + value.length);
      combined.set(pending);
      combined.set(value, pending.length);
      pending = combined;

      while (true) {
        const start = mapCameraJpegMarker(pending, 0xff, 0xd8, 0);
        if (start < 0) {
          pending = pending.slice(Math.max(0, pending.length - 1));
          break;
        }
        const end = mapCameraJpegMarker(pending, 0xff, 0xd9, start + 2);
        if (end < 0) {
          pending = pending.slice(start);
          break;
        }
        onFrame(new Blob([pending.slice(start, end + 2)], { type: 'image/jpeg' }));
        pending = pending.slice(end + 2);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
