// The community features (enrollment, chat, questions, announcements) talk to a
// Firebase project.
//
// Firebase is loaded from the official CDN at runtime, not bundled: the community
// mount is part of every page's script, and a bundled `firebase` import would make
// it a build dependency of every course. With the CDN the SDK is downloaded only
// when a community page actually runs, and courses need no extra dependency.
//
// The data model (Firestore):
//   enrollmentRequests/{uid}  { email, name, status, requestedAt, decidedAt }
//   messages/{id}             { uid, name, text, createdAt }
//   questions/{id}            { uid, name, title, body, answers: [{ uid, name, body, at }], createdAt }
//   announcements/{id}        { title, body, authorUid, authorName, createdAt }
//
// Access is enforced by the security rules (see firebase/), not here: chat,
// questions and announcements require the `enrolled` custom claim, which a Cloud
// Function sets when a teacher approves an enrollment request.

import course from 'virtual:open-codelab/course';

// Pinned Firebase JS SDK version, served as ES modules by Google's CDN.
const CDN = 'https://www.gstatic.com/firebasejs/13.5.1';

let ready = null;

/** Loads Firebase once (lazily, from the CDN) and resolves the app, auth and database handles. */
export function firebase() {
  if (!ready) {
    ready = (async () => {
      // `@vite-ignore`: the specifier is a runtime URL, so the bundler leaves it alone
      const [appMod, authMod, storeMod] = await Promise.all([
        import(/* @vite-ignore */ `${CDN}/firebase-app.js`),
        import(/* @vite-ignore */ `${CDN}/firebase-auth.js`),
        import(/* @vite-ignore */ `${CDN}/firebase-firestore.js`),
      ]);
      const config = course.community?.firebase;
      if (!config) throw new Error('open-codelab: community is not configured');
      const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(config);
      return { appMod, authMod, storeMod, auth: authMod.getAuth(app), db: storeMod.getFirestore(app) };
    })();
  }
  return ready;
}

// ---- auth ------------------------------------------------------------------

/** Calls `cb(user|null)` whenever the signed-in user changes. Returns the unsubscribe. */
export async function onAuth(cb) {
  const { auth, authMod } = await firebase();
  return authMod.onAuthStateChanged(auth, cb);
}

/** Starts the Google sign-in in a popup. The community pages send no COOP/COEP headers
 *  (which would sever the opener); the popup flow also keeps the pending event on the
 *  app's own origin rather than on the auth handler's storage, where the full-page
 *  redirect flow proved unreliable. Resolves the signed-in user. */
export async function signIn() {
  const { auth, authMod } = await firebase();
  const cred = await authMod.signInWithPopup(auth, new authMod.GoogleAuthProvider());
  return cred.user;
}

export async function signOut() {
  const { auth, authMod } = await firebase();
  await authMod.signOut(auth);
}

/** Whether the user carries the `role: "teacher"` custom claim. */
export async function isTeacher(user) {
  if (!user) return false;
  try {
    const { claims } = await user.getIdTokenResult();
    return claims?.role === 'teacher';
  } catch {
    return false;
  }
}

// ---- enrollment ------------------------------------------------------------

const ENROLLMENTS = 'enrollmentRequests';

/** The enrollment request of a user, or null if they never asked. */
export async function enrollment(uid) {
  const { db, storeMod } = await firebase();
  const snap = await storeMod.getDoc(storeMod.doc(db, ENROLLMENTS, uid));
  return snap.exists() ? snap.data() : null;
}

/** Asks to join the course: creates the record as a `pending` student, or asks again. */
export async function requestEnrollment(user) {
  const { db, storeMod } = await firebase();
  const ref = storeMod.doc(db, ENROLLMENTS, user.uid);
  if ((await storeMod.getDoc(ref)).exists()) {
    // ask again: the role stays, only the status goes back to pending
    await storeMod.updateDoc(ref, { status: 'pending', requestedAt: storeMod.serverTimestamp() });
  } else {
    await storeMod.setDoc(ref, {
      email: user.email ?? '',
      name: user.displayName || user.email || '',
      status: 'pending',
      role: 'student',
      requestedAt: storeMod.serverTimestamp(),
    });
  }
}

/** Every user record, for the teacher's panel (the rules let only teachers read them all). */
export async function allEnrollments() {
  const { db, storeMod } = await firebase();
  const snap = await storeMod.getDocs(storeMod.collection(db, ENROLLMENTS));
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
}

/** Approves or rejects a request. */
export async function decideEnrollment(uid, status) {
  const { db, storeMod } = await firebase();
  await storeMod.updateDoc(storeMod.doc(db, ENROLLMENTS, uid), {
    status,
    decidedAt: storeMod.serverTimestamp(),
  });
}

/** Makes a user a teacher or a student (only a teacher can, by the rules). */
export async function setRole(uid, role) {
  const { db, storeMod } = await firebase();
  await storeMod.updateDoc(storeMod.doc(db, ENROLLMENTS, uid), { role });
}

// ---- chat ------------------------------------------------------------------

const MESSAGES = 'messages';

/** Subscribes to the recent chat messages. Returns the unsubscribe. */
export async function onMessages(cb) {
  const { db, storeMod } = await firebase();
  const q = storeMod.query(storeMod.collection(db, MESSAGES), storeMod.orderBy('createdAt'), storeMod.limitToLast(100));
  return storeMod.onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))));
}

export async function postMessage(user, text) {
  const { db, storeMod } = await firebase();
  await storeMod.addDoc(storeMod.collection(db, MESSAGES), {
    uid: user.uid,
    name: user.displayName || user.email || 'anonymous',
    text,
    createdAt: storeMod.serverTimestamp(),
  });
}

// ---- questions (Q&A) -------------------------------------------------------

const QUESTIONS = 'questions';

/** Subscribes to the questions, most recent first. Returns the unsubscribe. */
export async function onQuestions(cb) {
  const { db, storeMod } = await firebase();
  const q = storeMod.query(storeMod.collection(db, QUESTIONS), storeMod.orderBy('createdAt', 'desc'), storeMod.limit(100));
  return storeMod.onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))));
}

export async function postQuestion(user, title, body) {
  const { db, storeMod } = await firebase();
  await storeMod.addDoc(storeMod.collection(db, QUESTIONS), {
    uid: user.uid,
    name: user.displayName || user.email || 'anonymous',
    title,
    body,
    answers: [],
    createdAt: storeMod.serverTimestamp(),
  });
}

export async function postAnswer(user, questionId, body) {
  const { db, storeMod } = await firebase();
  await storeMod.updateDoc(storeMod.doc(db, QUESTIONS, questionId), {
    answers: storeMod.arrayUnion({
      uid: user.uid,
      name: user.displayName || user.email || 'anonymous',
      body,
      at: Date.now(),
    }),
  });
}

// ---- announcements ---------------------------------------------------------

const ANNOUNCEMENTS = 'announcements';

/** Subscribes to the announcements, most recent first. Returns the unsubscribe. */
export async function onAnnouncements(cb) {
  const { db, storeMod } = await firebase();
  const q = storeMod.query(storeMod.collection(db, ANNOUNCEMENTS), storeMod.orderBy('createdAt', 'desc'), storeMod.limit(50));
  return storeMod.onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))));
}

export async function postAnnouncement(user, title, body) {
  const { db, storeMod } = await firebase();
  await storeMod.addDoc(storeMod.collection(db, ANNOUNCEMENTS), {
    title,
    body,
    authorUid: user.uid,
    authorName: user.displayName || user.email || 'teacher',
    createdAt: storeMod.serverTimestamp(),
  });
}
