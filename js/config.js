/* ORBITA — configuration
 *
 * The publishable key is designed to run in the browser and is safe to commit:
 * it grants nothing on its own, because every table is guarded by the RLS
 * policies in sql/policies.sql. The service_role key must never appear here, or
 * anywhere else in this directory.
 */

export const SUPABASE_URL = 'https://vltbhkerasdfocpuhfoc.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_0KC9HL_sf8lcqsqYA0QHRA_3B_QQlol';

export const APP = {
  name: 'ORBITA',
  slogan: 'Your knowledge. Your orbit.',
};

/* Storage buckets, mirroring sql/schema.sql. The path builders encode the
 * conventions the storage policies depend on, so uploads stay readable. */
export const BUCKETS = {
  covers: 'course-covers',
  media: 'lesson-media',
};

export const STORAGE_PATH = {
  cover: (courseId, fileName) => `courses/${courseId}/${fileName}`,
  lesson: (lessonId, fileName) => `lessons/${lessonId}/${fileName}`,
  vocabAudio: (vocabularyId, fileName) => `vocabulary/${vocabularyId}/${fileName}`,
  /* under the lesson's folder, so the enrolment storage policy covers it */
  taskAudio: (lessonId, fileName) => `lessons/${lessonId}/tasks/${fileName}`,
};

export const UPLOAD_LIMITS = {
  cover: { bytes: 5 * 1024 * 1024, mime: ['image/png', 'image/jpeg', 'image/webp'] },
  image: { bytes: 5 * 1024 * 1024, mime: ['image/png', 'image/jpeg', 'image/webp'] },
  pdf: { bytes: 20 * 1024 * 1024, mime: ['application/pdf'] },
  audio: {
    bytes: 50 * 1024 * 1024,
    mime: ['audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/webm'],
  },
};

export const CEFR_LEVELS = ['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/* A lesson's place in a topic's sequence (lessons.skill, migration 004), in
 * the suggested order. Admins choose and reorder freely. */
export const SKILLS = [
  { key: 'vocabulary', label: 'Vocabulary', long: 'Vocabulary introduction', icon: 'cards' },
  { key: 'practice', label: 'Practice', long: 'Vocabulary practice', icon: 'star' },
  { key: 'grammar', label: 'Grammar', long: 'Grammar in context', icon: 'grammar' },
  { key: 'listening', label: 'Listening', long: 'Listening', icon: 'headphones' },
  { key: 'reading', label: 'Reading', long: 'Reading', icon: 'learning' },
  { key: 'speaking', label: 'Speaking', long: 'Speaking', icon: 'mic' },
  { key: 'writing', label: 'Writing', long: 'Writing', icon: 'pencil' },
  { key: 'review', label: 'Review', long: 'Review and assessment', icon: 'target' },
];

export const skillInfo = (key) => SKILLS.find((skill) => skill.key === key) ?? null;

export const ROUTES = {
  home: '/pages/dashboard.html',
  explore: '/pages/explore.html',
  myLearning: '/pages/my-learning.html',
  profile: '/pages/profile.html',
  login: '/pages/login.html',
  register: '/pages/register.html',
  forgotPassword: '/pages/forgot-password.html',
  resetPassword: '/pages/reset-password.html',
  admin: '/pages/admin.html',
  course: '/pages/course.html',
  lesson: '/pages/lesson.html',
  vocabulary: '/pages/vocabulary.html',
  exercise: '/pages/exercise.html',
};
