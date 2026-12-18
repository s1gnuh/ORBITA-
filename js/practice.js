/* ORBITA — speaking and writing practice
 *
 * practice_tasks (migration 004) hold an administrator's prompt and model
 * answer. Students practise and assess themselves:
 *   repeat    listen to the model audio, record yourself, compare
 *   speaking  answer the prompt aloud, record, compare with the model
 *   writing   write in a box that keeps a draft, compare with the model
 *
 * Nothing a student produces leaves the device: recordings live only in the
 * page (a blob URL, gone on reload), drafts and self-ratings sit in
 * localStorage. No AI and no upload, by design.
 */

import { supabase, describeError } from './supabase.js';
import { BUCKETS } from './config.js';
import { icon } from './navigation.js';
import { el, renderParagraphs } from './utils.js';
import { haptic } from './ui.js';

const MAX_RECORDING_MS = 120000;
const DRAFT_PREFIX = 'orbita-draft:';
const RATING_PREFIX = 'orbita-self:';

const KIND = {
  repeat: { label: 'Nghe và nhắc lại', icon: 'headphones' },
  speaking: { label: 'Luyện nói', icon: 'mic' },
  writing: { label: 'Luyện viết', icon: 'pencil' },
};

const RATINGS = [
  { value: 'practice', label: 'Cần luyện thêm' },
  { value: 'close', label: 'Sắp được rồi' },
  { value: 'confident', label: 'Tự tin' },
];

const store = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try {
      if (value === null || value === '') localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch { /* storage off: practice still works, it just is not kept */ }
  },
};

export function practiceSection(tasks, signedUrls) {
  const speaking = tasks.filter((t) => t.kind !== 'writing');
  const writing = tasks.filter((t) => t.kind === 'writing');
  return el('section', {
    className: 'section',
    attrs: { 'aria-labelledby': 'practice-title' },
    children: [
      el('h2', { className: 'section__title section__title--spaced', text: 'Nói và viết', attrs: { id: 'practice-title' } }),
      el('p', {
        className: 'text-muted text-sm practice-note',
        text: 'Hãy luyện tập, so với đáp án mẫu rồi tự đánh giá. Bản ghi âm và bài viết chỉ nằm trên thiết bị này; không có gì được tải lên.',
      }),
      el('div', {
        className: 'stack',
        children: [
          ...speaking.map((task, i) => speakingTask(task, i, signedUrls.get(task.audio_path))),
          ...writing.map((task, i) => writingTask(task, i)),
        ],
      }),
    ],
  });
}

/* Signed URLs for every task's model audio, in one request. */
export async function taskAudioUrls(tasks, seconds) {
  const paths = tasks.map((t) => t.audio_path).filter(Boolean);
  const urls = new Map();
  if (!paths.length) return urls;
  const { data, error } = await supabase.storage.from(BUCKETS.media).createSignedUrls(paths, seconds);
  if (error) throw error;
  for (const row of data) if (row.signedUrl) urls.set(row.path, row.signedUrl);
  return urls;
}

function taskHead(task, index) {
  const kind = KIND[task.kind] ?? KIND.speaking;
  return el('div', {
    className: 'task__head',
    children: [
      el('span', { className: `task__icon task__icon--${task.kind}`, attrs: { 'aria-hidden': 'true' }, children: [icon(kind.icon)] }),
      el('p', { className: 'task__kind', text: `${kind.label} ${index + 1}` }),
    ],
  });
}

function prompt(task) {
  const body = el('div', { className: 'task__prompt prose' });
  renderParagraphs(body, task.prompt);
  return body;
}

function modelAnswer(task, label) {
  if (!task.model_answer?.trim()) return null;
  const body = el('div', { className: 'task__model-body' });
  renderParagraphs(body, task.model_answer);
  return el('details', {
    className: 'task__model',
    children: [el('summary', { text: label }), body],
  });
}

/* Three honest buttons; the choice is remembered on this device. */
function selfRating(task) {
  const key = RATING_PREFIX + task.id;
  let current = store.get(key);
  const group = el('div', {
    className: 'self-rating',
    attrs: { role: 'group', 'aria-label': 'Bạn thấy thế nào?' },
  });
  const buttons = RATINGS.map((rating) => {
    const button = el('button', {
      className: `self-rating__option self-rating__option--${rating.value}`,
      text: rating.label,
      attrs: { type: 'button', 'aria-pressed': String(current === rating.value) },
    });
    button.addEventListener('click', () => {
      current = current === rating.value ? null : rating.value;
      store.set(key, current);
      haptic();
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === button && current !== null));
    });
    return button;
  });
  group.append(...buttons);
  return el('div', {
    className: 'stack stack--tight',
    children: [el('p', { className: 'task__label', text: 'Bạn thấy thế nào?' }), group],
  });
}

/* --- Speaking ---------------------------------------------------------------- */

function speakingTask(task, index, audioUrl) {
  return el('article', {
    className: 'card task stack',
    children: [
      taskHead(task, index),
      prompt(task),
      task.audio_path
        ? audioUrl
          ? el('div', {
              className: 'task__listen',
              children: [
                el('p', { className: 'task__label', text: task.kind === 'repeat' ? 'Nghe trước' : 'Âm thanh mẫu' }),
                el('audio', { className: 'media__audio', attrs: { controls: true, preload: 'none', src: audioUrl } }),
              ],
            })
          : el('p', { className: 'text-muted text-sm', text: 'Không tải được âm thanh mẫu.' })
        : null,
      recorder(),
      modelAnswer(task, task.kind === 'repeat' ? 'Xem văn bản' : 'Xem đáp án mẫu'),
      selfRating(task),
    ],
  });
}

function recordingSupported() {
  return Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
}

/* Record, stop, listen back, record again. The clip is a blob URL in this
 * page only. */
function recorder() {
  const status = el('p', { className: 'recorder__status', attrs: { role: 'status', 'aria-live': 'polite' } });
  if (!recordingSupported()) {
    status.textContent = 'Trình duyệt này không hỗ trợ ghi âm. Hãy đọc to, rồi so với bản mẫu.';
    return el('div', { className: 'recorder', children: [status] });
  }

  const button = el('button', { className: 'btn btn--secondary recorder__button', attrs: { type: 'button' } });
  const playback = el('audio', { className: 'media__audio', attrs: { controls: true, hidden: true } });
  let mediaRecorder = null;
  let stream = null;
  let chunks = [];
  let clipUrl = null;
  let timer = null;
  let limit = null;
  let started = 0;

  const label = (text, iconName) => {
    button.replaceChildren(icon(iconName), el('span', { text }));
  };
  label('Ghi âm giọng của bạn', 'mic');

  const tick = () => {
    const secs = Math.floor((Date.now() - started) / 1000);
    status.textContent = `Đang ghi âm… ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  };

  const stopTracks = () => {
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
  };

  const stop = () => {
    clearInterval(timer);
    clearTimeout(limit);
    if (mediaRecorder?.state === 'recording') mediaRecorder.stop();
  };

  button.addEventListener('click', async () => {
    if (mediaRecorder?.state === 'recording') {
      stop();
      return;
    }
    try {
      button.disabled = true;
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = [];
      mediaRecorder = new MediaRecorder(stream);
      mediaRecorder.addEventListener('dataavailable', (event) => { if (event.data.size) chunks.push(event.data); });
      mediaRecorder.addEventListener('stop', () => {
        stopTracks();
        button.classList.remove('is-recording');
        if (clipUrl) URL.revokeObjectURL(clipUrl);
        clipUrl = chunks.length ? URL.createObjectURL(new Blob(chunks, { type: mediaRecorder.mimeType || 'audio/webm' })) : null;
        playback.hidden = !clipUrl;
        if (clipUrl) playback.src = clipUrl;
        status.textContent = clipUrl ? 'Nghe lại, rồi so với bản mẫu.' : 'Chưa ghi được gì. Hãy thử lại.';
        label('Ghi âm lại', 'mic');
      });
      mediaRecorder.start();
      started = Date.now();
      haptic(15);
      button.classList.add('is-recording');
      label('Dừng', 'stop');
      tick();
      timer = setInterval(tick, 500);
      limit = setTimeout(stop, MAX_RECORDING_MS);
    } catch (error) {
      stopTracks();
      status.textContent = error?.name === 'NotAllowedError'
        ? 'Quyền dùng micro bị từ chối. Hãy cho phép trong cài đặt trình duyệt để ghi âm.'
        : `Không bắt đầu ghi âm được. ${describeError(error)}`;
    } finally {
      button.disabled = false;
    }
  });

  /* Leaving the page stops the microphone. */
  window.addEventListener('pagehide', () => { stop(); stopTracks(); });

  return el('div', { className: 'recorder stack stack--tight', children: [button, status, playback] });
}

/* --- Writing ------------------------------------------------------------------ */

const words = (text) => (text.trim() ? text.trim().split(/\s+/).length : 0);

function writingTask(task, index) {
  const key = DRAFT_PREFIX + task.id;
  const id = `task-${task.id}`;
  const area = el('textarea', {
    className: 'textarea task__answer',
    attrs: { id, rows: 6, maxlength: 8000, placeholder: 'Viết câu trả lời của bạn ở đây', spellcheck: 'true', autocapitalize: 'sentences' },
  });
  area.value = store.get(key) ?? '';
  const count = el('span', { className: 'task__count', attrs: { 'aria-live': 'polite' } });
  const saved = el('span', { className: 'task__saved' });
  const paint = () => {
    const n = words(area.value);
    count.textContent = `${n} từ`;
  };
  let saveTimer = null;
  area.addEventListener('input', () => {
    paint();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      store.set(key, area.value);
      saved.textContent = area.value.trim() ? 'Đã lưu bản nháp trên thiết bị này' : '';
    }, 400);
  });
  paint();
  if (area.value.trim()) saved.textContent = 'Đã lưu bản nháp trên thiết bị này';

  return el('article', {
    className: 'card task stack',
    children: [
      taskHead(task, index),
      prompt(task),
      el('label', { className: 'visually-hidden', text: 'Câu trả lời của bạn', attrs: { for: id } }),
      area,
      el('div', { className: 'task__meta', children: [count, saved] }),
      modelAnswer(task, 'So với đáp án mẫu'),
      selfRating(task),
    ],
  });
}
