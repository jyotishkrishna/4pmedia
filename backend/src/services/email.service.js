import nodemailer from "nodemailer";
import { env } from "../config/env.js";

let transporter;

export function isEmailConfigured() {
  return env.email.isConfigured;
}

export async function sendEmail({ to, subject, text }) {
  if (!isEmailConfigured()) {
    throw Object.assign(new Error("SMTP email is not configured"), { code: "EMAIL_NOT_CONFIGURED" });
  }
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.email.smtpHost,
      port: env.email.smtpPort,
      secure: env.email.smtpSecure,
      ...(env.email.smtpUser
        ? { auth: { user: env.email.smtpUser, pass: env.email.smtpPassword } }
        : {}),
    });
  }
  await transporter.sendMail({
    from: env.email.from,
    to,
    subject,
    text,
  });
}
