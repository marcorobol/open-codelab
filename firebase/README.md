# Community features on Firebase

The `community` option turns on enrollment, chat, questions and announcements for a
course, backed by a Firebase project. This folder holds what you deploy to that project:
the security rules, and — optionally — the Cloud Function that e-mails announcements.

The site itself talks to Firebase from the browser (the SDK is loaded from Google's CDN
at runtime, so the course installs no extra dependency). Everything here is what you set
up **once**, in the Firebase console and with the CLI.

The core flow — sign in, ask to join, get approved, use chat, questions and announcements
— needs **no Cloud Function and no Blaze plan**: the security rules read each user's
record directly. Only the announcement e-mail is a Cloud Function, and it is optional.

## 1. Create the project and connect it

1. In the [Firebase console](https://console.firebase.google.com), create a project.
2. **Authentication → Sign-in method → Google**: enable it.
3. **Authentication → Settings → Authorized domains**: add `<project>.firebaseapp.com`
   and the site's domain (e.g. `<owner>.github.io`). Sign-in uses a popup, so the
   community pages must not send COOP/COEP headers (the engine only isolates the pages
   that embed StackBlitz).
4. **Firestore Database**: create it (production mode is fine; the rules below govern it).
5. **Project settings → General → Your apps → Web app**: register a web app and copy its
   config into the course's `open-codelab.config.mjs`:
   ```js
   community: {
     firebase: {
       apiKey: '…', authDomain: '…', projectId: '…',
       storageBucket: '…', appId: '…',
     },
     chat: true, qa: true, announcements: true,
   },
   ```
   These values are public by design; what they can do is limited by the rules below.

## 2. Deploy the rules

From a checkout of this package:

```bash
firebase deploy --only firestore:rules          # firebase/firestore.rules
```

That is all the core flow needs.

## 3. Bootstrap the first teacher

A user is a **teacher** when their record `enrollmentRequests/{uid}` has `role:
'teacher'`; every other record is a student. Once one teacher exists, that teacher makes
other teachers from the site's *Account* page (**Users** panel → *Make teacher*), so this
step is done exactly once:

1. Sign in on the site and **Request access** (this creates your record).
2. In the Firebase console → **Firestore Database** → `enrollmentRequests` → open the
   document named after your uid → add the field `role` with value `'teacher'` → publish.
   (Approve yourself too, by setting `status` to `'approved'` — or leave that to the
   panel once you are a teacher.)

Alternatively, set the `role: "teacher"` **custom claim** on your account — the rules
honour it as well, only for this bootstrap:

```bash
GOOGLE_APPLICATION_CREDENTIALS=./service-account.json \
  node firebase/set-teacher.js teacher@unitn.it
```

(Admin credentials: a service-account key, or Application Default Credentials.)

## 4. Optionally, e-mail the announcements

Announcements are always published on the site. To also e-mail them to enrolled
students, deploy the Cloud Function — this needs the **Blaze** plan (Cloud Functions v2
use Cloud Build):

```bash
cd firebase/functions && npm install && cd -
firebase deploy --only functions                # firebase/functions/index.js
```

Then set the SMTP credentials of the account the announcements go out from, as function
secrets (or env vars):

```bash
firebase functions:secrets:set SMTP_HOST       # e.g. smtp.unitn.it
firebase functions:secrets:set SMTP_PORT       # 465 (SMTPS) or 587 (STARTTLS)
firebase functions:secrets:set SMTP_USER
firebase functions:secrets:set SMTP_PASS
firebase functions:secrets:set SMTP_FROM       # the From: address
```

The server must be reachable from the public internet (a Cloud Function cannot reach a
host that is only inside the university network).

## How the pieces fit

| Piece | Where | What it does |
|---|---|---|
| User record | `enrollmentRequests/{uid}` | `{ email, name, status, role }` — a student asks to join (`pending`), a teacher decides; `role` is `student` or `teacher` |
| Chat | `messages` | a real-time feed; everyone in the course posts as themselves |
| Questions | `questions` | teachers ask; everyone in the course answers (only the `answers` field may change) |
| Announcements | `announcements` | teachers post; everyone in the course reads |
| Announcement e-mail | `onAnnouncement` function (optional) | e-mails a new announcement to the enrolled students |

"Everyone in the course" means an enrolled student or a teacher: the rules read the
caller's own record, so a teacher needs no enrollment of their own. The rules live in
`firestore.rules`; tighten them there if a course needs more.
