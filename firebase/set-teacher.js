// Gives a user the `role: "teacher"` custom claim — an alternative way to bootstrap
// the FIRST teacher of a course. The rules honour this claim, but every other teacher
// is made from the site's Account page (the `role` field of their record), and the first
// one can also be bootstrapped by editing that field in the Firebase console. Run once,
// from the repository root, with Admin credentials (a service-account key, or
// Application Default Credentials):
//
//   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json \
//     node firebase/set-teacher.js teacher@unitn.it
//
// The claim takes effect the next time that user's ID token is refreshed.

import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const email = process.argv[2];
if (!email) {
  console.error('usage: node firebase/set-teacher.js <email>');
  process.exit(1);
}

initializeApp({ credential: applicationDefault() });
const user = await getAuth().getUserByEmail(email);
await getAuth().setCustomUserClaims(user.uid, { role: 'teacher' });
console.log(`set role=teacher on ${email} (${user.uid})`);
