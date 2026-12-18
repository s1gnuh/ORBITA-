/* ORBITA — Supabase client
 *
 * One client for the whole app. supabase-js is vendored as a single bundled
 * ES module (see tools/README.md), so it is served from our own origin, cached
 * by the service worker with the rest of the shell, and allowed by a CSP of
 * script-src 'self'. The version is in the file name because /assets/ is
 * cached as immutable.
 */

import { createClient } from '../assets/vendor/supabase-js-2.120.0.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, BUCKETS } from './config.js';
import { setMessage } from './utils.js';

/* Reads that fail for lack of a connection are retried by supabase-js after
 * 1, 2 and 4 seconds, so a page opened offline would wait seven seconds per
 * request before saying so. When the browser already knows it is offline
 * there is nothing to wait for: fail at once, with an AbortError, the one
 * kind of failure the retry logic gives up on immediately. */
function fetchUnlessOffline(input, init) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const error = new TypeError('Failed to fetch');
    error.name = 'AbortError';
    return Promise.reject(error);
  }
  return fetch(input, init);
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  global: { fetch: fetchUnlessOffline },
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

/* Postgres error codes surface as jargon. Translate the handful a student or
 * admin can actually trigger, and pass anything else through. */
const MESSAGES = {
  '23505': 'Bản ghi này đã tồn tại.',
  '23503': 'Mục này vẫn đang được dùng ở nơi khác.',
  '42501': 'Bạn không có quyền thực hiện thao tác này.',
  'PGRST116': 'Không tìm thấy bản ghi này.',
};

/* Messages raised by the SQL functions are written in English; show the
 * Vietnamese wording without having to re-run the SQL. */
const SERVER_MESSAGES = [
  [/^This exercise is not available to you\./, 'Bài tập này hiện không dành cho bạn.'],
  [/^You have used all (\d+) attempts for this exercise\./, (m) => `Bạn đã dùng hết ${m[1]} lượt làm bài tập này.`],
  [/^This exercise has no questions yet\./, 'Bài tập này chưa có câu hỏi.'],
  [/^That attempt could not be found\./, 'Không tìm thấy lượt làm bài này.'],
  [/^This attempt has not been submitted yet\./, 'Lượt làm bài này chưa được nộp.'],
  [/^Sign in first\./, 'Hãy đăng nhập trước.'],
  /* Supabase Auth */
  [/user already registered/i, 'Email này đã được đăng ký. Hãy đăng nhập hoặc dùng email khác.'],
  [/email not confirmed/i, 'Email chưa được xác nhận. Hãy mở hộp thư và bấm vào liên kết xác nhận.'],
  [/password should be at least/i, 'Mật khẩu quá ngắn. Hãy dùng ít nhất 8 ký tự.'],
  [/new password should be different/i, 'Mật khẩu mới phải khác mật khẩu cũ.'],
  [/rate limit|only request this after|too many requests/i, 'Bạn thao tác quá nhanh. Hãy đợi một lát rồi thử lại.'],
  [/auth session missing|invalid refresh token|jwt expired/i, 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.'],
  [/unable to validate email|invalid format/i, 'Địa chỉ email không hợp lệ.'],
  [/^Only an administrator may change role or status/, 'Chỉ quản trị viên mới được đổi vai trò hoặc trạng thái.'],
  [/^The final assessment must be an exercise in one of this topic's lessons\./, 'Bài đánh giá cuối phải là một bài tập thuộc một bài học trong chủ đề này.'],
  [/^Run sql\/migrations\//, 'Cơ sở dữ liệu chưa được cập nhật. Hãy chạy migration SQL tương ứng trước.'],
];

/* Why a request failed: no connection, as opposed to the server refusing.
 * supabase-js reports a failed fetch as "TypeError: Failed to fetch" (REST) or
 * AuthRetryableFetchError (Auth); the wording differs by browser. */
export function isNetworkError(error) {
  if (!error) return false;
  if (error.name === 'AuthRetryableFetchError') return true;
  return /failed to fetch|load failed|networkerror|network request failed|fetch failed/i.test(String(error.message ?? ''));
}

export function describeError(error) {
  if (!error) return '';
  if (error.code && MESSAGES[error.code]) return MESSAGES[error.code];
  if (isNetworkError(error)) {
    return 'Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.';
  }
  for (const [pattern, text] of SERVER_MESSAGES) {
    const match = String(error.message ?? '').match(pattern);
    if (match) return typeof text === 'function' ? text(match) : text;
  }
  return error.message || 'Đã xảy ra lỗi. Vui lòng thử lại.';
}

/* Covers sit in a public bucket, so this is a plain URL with no expiry.
 * Lesson media is private and goes through createSignedUrl instead. */
export function coverUrl(path) {
  if (!path) return '';
  return supabase.storage.from(BUCKETS.covers).getPublicUrl(path).data.publicUrl;
}

/* Opens the window synchronously so the popup blocker treats it as a user
 * action, then points it at a short-lived signed URL once that arrives. Used
 * for private lesson files (PDFs) on both the student and admin side. */
export async function openSigned(bucket, path, message) {
  const win = window.open('about:blank', '_blank');
  if (win) win.opener = null;
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 600);
  if (error) {
    win?.close();
    setMessage(message, describeError(error));
    return;
  }
  if (win) win.location.href = data.signedUrl;
  else window.location.assign(data.signedUrl);
}

