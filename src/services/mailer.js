import nodemailer from "nodemailer";
import { config } from "../config.js";

let transport = null;

function hasSmtpConfig() {
  return Boolean(config.smtpHost && config.smtpUser && config.smtpPass);
}

function getTransport() {
  if (!hasSmtpConfig()) {
    return null;
  }

  if (!transport) {
    transport = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpSecure,
      auth: {
        user: config.smtpUser,
        pass: config.smtpPass
      }
    });
  }

  return transport;
}

export async function sendEmail({ to, subject, html }) {
  const tx = getTransport();

  if (!tx) {
    return {
      ok: true,
      simulated: true,
      messageId: `sim-${Date.now()}`
    };
  }

  const result = await tx.sendMail({
    from: config.smtpFrom,
    to,
    subject,
    html
  });

  return {
    ok: true,
    simulated: false,
    messageId: result.messageId
  };
}

export function isSimulationMode() {
  return !hasSmtpConfig();
}
