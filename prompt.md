# ORBITA — ENGLISH LEARNING PWA

**YOUR KNOWLEDGE. YOUR ORBIT.**

*A personal English learning space.*

## 1. PROJECT OBJECTIVE

Build ORBITA, a mobile-first Progressive Web Application (PWA) designed for structured English learning.

ORBITA allows users to learn English through administrator-provided educational materials, organized courses, lessons, vocabulary, grammar, exercises, and assessments.

The application must provide a simple, modern, and intuitive learning experience, primarily optimized for smartphones.

### Core principles
- Content-driven learning.
- Mobile-first design.
- Simple and intuitive navigation.
- Structured learning paths.
- Reliable progress tracking.
- Administrator-controlled educational content.
- Scalable database architecture.

### Strict requirements
- No AI integration.
- No AI chatbot or AI Agent.
- No external AI APIs.
- No automatically generated learning content.
- No social networking features.
- No payment or subscription system.
- No unnecessary gamification.
- No unnecessary features outside the MVP scope.

Build a fully functional application, not a static prototype.

---

## 2. TECHNOLOGY STACK

Use the following technologies:

### Frontend
- HTML5
- CSS3
- Vanilla JavaScript (ES6+)
- Responsive CSS
- CSS Flexbox and Grid

Do not use React, Next.js, Vue, Angular, or other frontend frameworks.

Use modular JavaScript to organize application logic.

### Backend and Database
- Supabase PostgreSQL
- Supabase Authentication
- Supabase Storage
- Supabase Row Level Security (RLS)

### Hosting and Deployment
- Vercel
- GitHub
- Automatic deployment through GitHub integration.

### PWA
- Web App Manifest
- Service Worker
- Application Icons
- Installable Application
- Offline Fallback
- Static Asset Caching

---

## 3. BRAND IDENTITY

Brand Name: ORBITA

Main Slogan: YOUR KNOWLEDGE. YOUR ORBIT.

Brand Description: A personal English learning space.

Design ORBITA as a premium, minimal, and modern educational product.

The visual identity should communicate:
- Knowledge.
- Personal growth.
- Focus.
- Simplicity.
- Consistency.

Avoid excessive gradients, unnecessary animations, cluttered layouts, and overly decorative elements.

---

## 4. USER ROLES

Implement two user roles.

### Administrator

Administrators can:
- Manage student accounts.
- Create and manage English levels.
- Create, edit, and delete courses.
- Organize modules and lessons.
- Upload educational materials.
- Manage vocabulary and grammar.
- Create exercises and tests.
- View student learning progress.
- Monitor examination results.

### Student

Students can:
- Register and log in.
- Browse available courses.
- Enroll in courses.
- Access lessons.
- Read learning materials.
- Listen to audio materials.
- Review vocabulary.
- Complete exercises.
- Take tests.
- View examination results.
- Track learning progress.

Implement secure role-based access control.

---

## 5. ENGLISH LEARNING STRUCTURE

Use the CEFR framework.

Support these proficiency levels:

- Pre-A1
- A1 — Beginner
- A2 — Elementary
- B1 — Intermediate
- B2 — Upper Intermediate
- C1 — Advanced
- C2 — Proficiency

Organize educational content using this hierarchy:

**Level → Course → Module → Lesson → Exercise**

Each level can contain multiple courses.

Each course can contain multiple modules.

Each module can contain multiple lessons.

Each lesson can contain learning materials and optional exercises.

Administrators must be able to manage this structure dynamically through the application.

---

## 6. CORE LEARNING FEATURES

### 6.1 Course Management

Each course must contain:
- Course title.
- Course description.
- CEFR level.
- Cover image.
- Learning objectives.
- Estimated duration.
- Modules.
- Publication status.

Students can browse published courses and enroll in available courses.

### 6.2 Lesson Management

Each lesson must support:
- Lesson title.
- Lesson description.
- Text-based educational content.
- Images.
- PDF attachments.
- Audio attachments.
- Vocabulary.
- Grammar explanations.
- Exercises.

Provide clear lesson navigation with Previous Lesson and Next Lesson controls.

Allow administrators to reorder lessons and modules.

### 6.3 Vocabulary Learning

Each vocabulary entry must support:
- English word or phrase.
- Phonetic transcription.
- Pronunciation.
- Part of speech.
- English definition.
- Vietnamese meaning.
- Example sentence.
- Associated level.
- Associated lesson.

Implement a simple flashcard interface.

Allow students to mark vocabulary as Learned or Unlearned.

### 6.4 Grammar Learning

Each grammar topic must support:
- Topic title.
- Grammar explanation.
- Grammar rules.
- Examples.
- Associated CEFR level.
- Associated lesson.

Display grammar content in a clean and readable format.

### 6.5 Reading and Listening

Reading:
- Reading passages.
- Images.
- Comprehension questions.
- Related vocabulary.

Listening:
- Audio player.
- Playback controls.
- Audio transcripts when available.
- Listening comprehension questions.

Use native HTML audio controls where appropriate.

---

## 7. EXERCISE AND TEST SYSTEM

Support the following question types:

1. Multiple choice.
2. True / False.
3. Fill in the blanks.
4. Matching.
5. Short answer.

Essential functionality:
- Display questions.
- Allow students to submit answers.
- Automatically grade objective questions.
- Calculate examination scores.
- Save test attempts.
- Display results.
- Allow students to review answers.

Administrators must be able to:
- Create exercises.
- Create questions.
- Define correct answers.
- Assign exercises to lessons.
- Configure test duration.
- Set passing scores.

Students must not be able to modify their own scores or correct answers.

---

## 8. STUDENT DASHBOARD

Create a simple and functional student dashboard.

Display:
- Welcome message.
- Current courses.
- Continue Learning.
- Course progress.
- Recently accessed lessons.
- Completed lessons.
- Latest examination results.

All displayed information must come from actual database records.

Avoid unnecessary statistics and decorative dashboard widgets.

---

## 9. ADMINISTRATOR DASHBOARD

Create a separate administration interface.

Essential sections:

### Overview
- Total students.
- Total courses.
- Total lessons.
- Recent learning activity.

### Content Management
- English levels.
- Courses.
- Modules.
- Lessons.
- Learning materials.
- Vocabulary.
- Grammar.
- Exercises and tests.

### Student Management
- Student list.
- Account status.
- Enrolled courses.
- Learning progress.
- Examination results.

Implement fully functional CRUD operations (Create, Read, Update, Delete).

Administrators must be able to upload files directly to Supabase Storage and associate them with specific lessons.

---

## 10. DATABASE ARCHITECTURE

Use Supabase PostgreSQL.

Create the following core tables:

### User Management
- profiles

Use Supabase Authentication for registration, login, and session management.

### Learning Structure
- levels
- courses
- course_modules
- lessons
- course_enrollments

### Learning Content
- lesson_attachments
- vocabulary
- grammar_topics

### Assessment
- exercises
- questions
- question_options
- exercise_attempts
- exercise_answers

### Student Progress
- lesson_progress
- bookmarks

Database requirements:
- UUID primary keys.
- Foreign key relationships.
- Appropriate indexes.
- Database constraints.
- Created and updated timestamps.
- Proper cascading behavior where appropriate.

Avoid duplicated and unnecessary data.

Store uploaded files in Supabase Storage. Store only their metadata and storage paths in PostgreSQL.

---

## 11. MOBILE-FIRST UI/UX DESIGN

Mobile experience is the highest design priority.

Create a responsive interface optimized for smartphones.

### Student Navigation

Use a fixed bottom navigation bar with four sections:

1. Home
2. Explore
3. My Learning
4. Profile

### Administrator Navigation

Provide a separate administration navigation interface with access to all management functions.

### Mobile Design Requirements
- Single-column layouts where appropriate.
- Touch-friendly buttons.
- Comfortable spacing.
- Readable typography.
- Full-width learning content.
- Responsive course cards.
- Simple lesson navigation.
- Fixed bottom navigation.
- Appropriate mobile input sizes.

### Desktop and Tablet
- Responsive content containers.
- Sidebar navigation where appropriate.
- Optimized learning workspace.
- Consistent visual hierarchy.

The interface must feel like a real mobile application rather than a desktop website compressed into a phone screen.

---

## 12. PROGRESSIVE WEB APP REQUIREMENTS

Implement a complete PWA configuration.

Required files:
- manifest.json
- service-worker.js
- Application icons
- Offline fallback page

Manifest configuration:
- Name: ORBITA
- Short name: ORBITA
- Display: standalone
- Theme color: Brand theme
- Background color: Application background
- Start URL: Application home page

PWA functionality:
- Installable on supported Android and iOS browsers.
- Application shell caching.
- Static asset caching.
- Offline fallback.
- Network status handling.
- Appropriate update handling.

Cache static resources such as CSS, JavaScript, icons, and fonts.

Do not cache private user information or authenticated API responses in shared caches.

Do not claim that learning materials are available offline unless they have actually been downloaded and cached.

---

## 13. SECURITY

Implement:
- Supabase Authentication.
- Role-based authorization.
- Row Level Security.
- Protected administrator routes.
- Secure Storage policies.
- Input validation.
- File type validation.
- File size limits.
- Secure session handling.

Never expose the Supabase service_role key in frontend code.

Only use the Supabase publishable key in the browser, protected by properly configured RLS policies.

Students must only access their own private learning records.

Students must not be able to change examination scores or access other students' private data.

---

## 14. PROJECT STRUCTURE

Use a clean and maintainable project structure.

Suggested structure:

/
- index.html
- manifest.json
- service-worker.js
- vercel.json
- assets/
  - icons/
  - images/
  - fonts/
- css/
  - reset.css
  - variables.css
  - global.css
  - components.css
  - responsive.css
- js/
  - app.js
  - config.js
  - supabase.js
  - auth.js
  - navigation.js
  - courses.js
  - lessons.js
  - vocabulary.js
  - exercises.js
  - progress.js
  - admin.js
  - utils.js
- pages/
  - login.html
  - register.html
  - dashboard.html
  - explore.html
  - course.html
  - lesson.html
  - vocabulary.html
  - exercise.html
  - profile.html
  - admin.html
- sql/
  - schema.sql
  - policies.sql

You may adjust the structure when necessary, but maintain clear separation of responsibilities.

---

## 15. DEVELOPMENT PHASES

Build the application incrementally.

### Phase 1 — Foundation
- Project setup.
- Brand identity.
- Mobile-first UI.
- Supabase connection.
- Database schema.
- Authentication.
- User roles.

### Phase 2 — Content Management
- Level management.
- Course management.
- Module management.
- Lesson management.
- Document uploads.

### Phase 3 — Learning Experience
- Course catalog.
- Course enrollment.
- Lesson viewing.
- Vocabulary flashcards.
- Grammar content.
- Reading and listening.

### Phase 4 — Assessment and Progress
- Exercise system.
- Test system.
- Automatic grading.
- Result storage.
- Lesson progress tracking.
- Student dashboard.

### Phase 5 — PWA and Deployment
- Web App Manifest.
- Service Worker.
- Offline fallback.
- Application icons.
- Vercel deployment.
- Production testing.

Complete and test each phase before moving to the next.

---

## 16. FINAL ACCEPTANCE CRITERIA

The MVP is complete when:

1. ORBITA works correctly on mobile browsers.
2. Users can install ORBITA as a PWA.
3. Users can register and log in.
4. Administrators can manage levels, courses, modules, and lessons.
5. Administrators can upload educational materials.
6. Students can browse and enroll in courses.
7. Students can access and complete lessons.
8. Students can complete exercises and tests.
9. Examination results are correctly calculated and stored.
10. Learning progress is saved in Supabase.
11. Role-based permissions work correctly.
12. The application works on desktop and mobile.
13. The application can be successfully deployed through Vercel.

## FINAL DEVELOPMENT INSTRUCTION

Build ORBITA as a real, functional, mobile-first English learning PWA.

Use HTML5, CSS3, and Vanilla JavaScript for the frontend.

Use Supabase for PostgreSQL, authentication, and file storage.

Use Vercel for deployment.

Prioritize simplicity, reliability, maintainability, and an excellent mobile learning experience.

Do not add features outside the defined MVP scope without explicit approval.

Do not use mock functionality where real database functionality is required.

Start with the project structure, database schema, Supabase configuration, and mobile UI foundation.

Implement and test each phase before proceeding to the next.