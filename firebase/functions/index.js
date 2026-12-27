// Cloud Functions for the open-codelab community features. Deploy them to the
// course's Firebase project (see firebase/README.md). They run with Admin
// credentials, so they bypass the security rules on purpose.
//
// The core flow (sign in, ask to join, get approved, use chat, questions and
// announcements) needs no function: the security rules read each user's record
// directly. This is the only function, and it is optional.
//
//   onAnnouncement        a teacher posted an announcement → send it by e-mail to
//                         every enrolled student, through the course's SMTP server.

import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import nodemailer from 'nodemailer';

initializeApp();

// The SMTP credentials come from the environment (set them as function secrets or
// env vars: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM).
export const onAnnouncement = onDocumentCreated('announcements/{id}', async (event) => {
  const announcement = event.data?.data();
  if (!announcement) return;
  const approved = await getFirestore().collection('enrollmentRequests').where('status', '==', 'approved').get();
  const recipients = approved.docs.map((d) => d.data().email).filter(Boolean);
  if (!recipients.length) return;

  const port = Number(process.env.SMTP_PORT ?? 465);
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465, // true for 465 (SMTPS), false for 587 (STARTTLS)
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  await transporter.sendMail({
    from: process.env.SMTP_FROM ?? process.env.SMTP_USER,
    bcc: recipients, // one message, each student's address hidden from the others
    subject: announcement.title ?? 'Announcement',
    text: announcement.body ?? '',
  });
});
