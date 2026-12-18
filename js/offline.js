/* ORBITA — flashcards without a connection
 *
 * A deck opened online is kept on the device (IndexedDB): its words, each
 * card's schedule, and how many new cards were started today. Offline, the
 * deck opens from that copy and studying carries on. Each answer that could
 * not reach the server waits in a queue and is sent when the connection is
 * back; nothing is lost if the tab is closed first.
 *
 * What is kept is only what the student could already read: words from their
 * own courses and their own card schedule. It is wiped on sign-out. Where
 * IndexedDB is unavailable (some private modes) every function degrades to
 * "nothing saved" and the app behaves as it did before.
 *
 * Conflicts: a queued answer is sent unless the server already holds a later
 * review of the same card (another device studied it meanwhile), in which
 * case the server's version wins.
 */

import { supabase } from './supabase.js';

export { isNetworkError } from './supabase.js';

const DB_NAME = 'orbita-offline';
const STORES = ['decks', 'words', 'cards', 'queue', 'meta'];
const CHUNK = 100;

let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      let request;
      try { request = indexedDB.open(DB_NAME, 1); } catch { resolve(null); return; }
      request.onupgradeneeded = () => {
        for (const name of STORES) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    });
  }
  return dbPromise;
}

/* Runs `work(stores)` inside one transaction; resolves with its result, or
 * with `fallback` when storage is unavailable or the transaction fails. */
async function transact(names, mode, work, fallback) {
  const db = await open();
  if (!db) return fallback;
  return new Promise((resolve) => {
    let result = fallback;
    try {
      const tx = db.transaction(names, mode);
      const stores = Object.fromEntries(names.map((name) => [name, tx.objectStore(name)]));
      Promise.resolve(work(stores, tx)).then((value) => { result = value; }, () => {});
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => resolve(fallback);
      tx.onabort = () => resolve(fallback);
    } catch {
      resolve(fallback);
    }
  });
}

const ask = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const key = (uid, id) => `${uid}|${id}`;
const mine = (uid) => IDBKeyRange.bound(`${uid}|`, `${uid}|￿`);
export const dayOf = (date = new Date()) => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;

export const deckKey = (lessonId, courseId) => (lessonId ? `lesson:${lessonId}` : courseId ? `course:${courseId}` : 'all');

/* --- Decks -------------------------------------------------------------------- */

/* Keeps a deck that was just loaded online. `cards` are the schedule rows the
 * server returned; a card with an answer still waiting in the queue keeps the
 * newer, local schedule. */
export async function saveDeck(uid, deck, { scope, words, cards, introduced }) {
  await transact(['decks', 'words', 'cards', 'queue', 'meta'], 'readwrite', async (s) => {
    const waiting = new Set((await ask(s.queue.getAllKeys(mine(uid)))).map(String));
    s.decks.put({ scope, wordIds: words.map((w) => w.id), savedAt: Date.now() }, key(uid, deck));
    for (const word of words) s.words.put(word, key(uid, word.id));
    for (const row of cards) if (!waiting.has(key(uid, row.vocabulary_id))) s.cards.put(row, key(uid, row.vocabulary_id));
    s.meta.put({ day: dayOf(), count: introduced }, key(uid, 'introduced'));
  }, null);
}

/* → { scope, words, cards: Map(vocabulary_id → row), introduced, savedAt } or null. */
export async function loadDeck(uid, deck) {
  return transact(['decks', 'words', 'cards', 'meta'], 'readonly', async (s) => {
    const saved = await ask(s.decks.get(key(uid, deck)));
    if (!saved) return null;
    const words = (await Promise.all(saved.wordIds.map((id) => ask(s.words.get(key(uid, id)))))).filter(Boolean);
    const rows = await Promise.all(words.map((w) => ask(s.cards.get(key(uid, w.id)))));
    const meta = await ask(s.meta.get(key(uid, 'introduced')));
    return {
      scope: saved.scope,
      savedAt: saved.savedAt,
      words,
      cards: new Map(rows.filter(Boolean).map((row) => [row.vocabulary_id, row])),
      introduced: meta?.day === dayOf() ? meta.count : 0,
    };
  }, null);
}

export async function hasSavedDecks(uid) {
  return transact(['decks'], 'readonly', async (s) => (await ask(s.decks.count(mine(uid)))) > 0, false);
}

/* --- Answers -------------------------------------------------------------------- */

/* Remembers one answer: the card's new schedule always, and, when the server
 * could not be reached, the row to send later. `payload` is exactly what the
 * upsert takes. */
export async function recordAnswer(uid, payload, { wasNew, queued }) {
  const card = {
    vocabulary_id: payload.vocabulary_id, state: payload.state, step: payload.step, ease: payload.ease,
    interval_days: payload.interval_days, due_at: payload.due_at, reps: payload.reps, lapses: payload.lapses,
    last_reviewed_at: payload.last_reviewed_at,
  };
  await transact(['cards', 'queue', 'meta'], 'readwrite', async (s) => {
    s.cards.put(card, key(uid, payload.vocabulary_id));
    if (queued) {
      const earlier = await ask(s.queue.get(key(uid, payload.vocabulary_id)));
      /* A card first answered offline keeps its first-answer time as created_at,
       * so it counts toward the day it was actually started. */
      const startedAt = earlier?.created_at ?? (wasNew ? payload.last_reviewed_at : null);
      s.queue.put(startedAt ? { ...payload, created_at: startedAt } : payload, key(uid, payload.vocabulary_id));
    }
    if (wasNew) {
      const meta = await ask(s.meta.get(key(uid, 'introduced')));
      s.meta.put({ day: dayOf(), count: (meta?.day === dayOf() ? meta.count : 0) + 1 }, key(uid, 'introduced'));
    }
  }, null);
}

export async function pendingAnswers(uid) {
  return transact(['queue'], 'readonly', (s) => ask(s.queue.getAll(mine(uid))), []);
}

/* Answers by vocabulary_id, for putting over rows read from the server. */
export async function pendingCards(uid) {
  const rows = await pendingAnswers(uid);
  return new Map(rows.map((row) => [row.vocabulary_id, row]));
}

/* Sends what is waiting. Never throws: returns { sent, kept, error? }. */
export async function flushPending(uid) {
  if (!uid) return { sent: 0, kept: 0 };
  const rows = await pendingAnswers(uid);
  if (!rows.length) return { sent: 0, kept: 0 };

  try {
    const { data: server, error } = await supabase
      .from('vocabulary_progress')
      .select('vocabulary_id, last_reviewed_at')
      .in('vocabulary_id', rows.map((row) => row.vocabulary_id));
    if (error) throw error;
    const latest = new Map(server.map((row) => [row.vocabulary_id, row.last_reviewed_at]));
    const stale = (row) => latest.get(row.vocabulary_id) && new Date(latest.get(row.vocabulary_id)) > new Date(row.last_reviewed_at);
    const send = rows.filter((row) => !stale(row));

    for (let i = 0; i < send.length; i += CHUNK) {
      const { error: upsertError } = await supabase
        .from('vocabulary_progress')
        .upsert(send.slice(i, i + CHUNK), { onConflict: 'student_id,vocabulary_id' });
      if (upsertError) throw upsertError;
    }
    await transact(['queue'], 'readwrite', (s) => { for (const row of rows) s.queue.delete(key(uid, row.vocabulary_id)); }, null);
    return { sent: send.length, kept: 0 };
  } catch (error) {
    return { sent: 0, kept: rows.length, error };
  }
}

/* --- Sign-out ----------------------------------------------------------------- */

/* Removes everything saved on this device. */
export async function clearOffline() {
  const db = await open();
  dbPromise = null;
  if (!db) return;
  db.close();
  await new Promise((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(DB_NAME);
      request.onsuccess = resolve;
      request.onerror = resolve;
      request.onblocked = resolve;
    } catch { resolve(); }
  });
}
