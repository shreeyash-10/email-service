import db, { nowIso } from "../db.js";
import { sendEmail } from "./mailer.js";
import { personalizeText, safeJson } from "../utils/personalize.js";
import { addMinutes, addSeconds, randomIntInclusive } from "../utils/time.js";

let timer = null;
let inFlight = false;

const dueRowsStmt = db.prepare(`
SELECT
  cl.id AS campaign_lead_id,
  cl.last_sent_step,
  cl.next_send_at,
  cl.state AS campaign_lead_state,
  c.id AS campaign_id,
  c.name AS campaign_name,
  c.random_min_seconds,
  c.random_max_seconds,
  c.followups_json,
  l.id AS lead_id,
  l.email,
  l.first_name,
  l.last_name,
  l.company,
  l.custom_fields,
  l.status AS lead_status,
  t.subject AS template_subject,
  t.html AS template_html
FROM campaign_leads cl
JOIN campaigns c ON c.id = cl.campaign_id
JOIN leads l ON l.id = cl.lead_id
JOIN templates t ON t.id = c.template_id
WHERE c.status = 'active'
  AND cl.state = 'pending'
  AND cl.next_send_at IS NOT NULL
  AND cl.next_send_at <= ?
ORDER BY cl.next_send_at ASC
LIMIT 25
`);

const insertEventStmt = db.prepare(`
INSERT INTO email_events (
  campaign_id,
  lead_id,
  step,
  subject,
  html,
  scheduled_at,
  sent_at,
  result,
  error,
  created_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

const updateLeadStateStmt = db.prepare(`
UPDATE campaign_leads
SET last_sent_step = ?, next_send_at = ?, state = ?, updated_at = ?
WHERE id = ?
`);

function stepPayload(row, step) {
  if (step === 0) {
    return {
      subject: row.template_subject,
      html: row.template_html,
      delayMinutesForNext: null
    };
  }

  const followups = safeJson(row.followups_json, []);
  const followup = followups[step - 1];
  if (!followup) {
    return null;
  }

  return {
    subject: followup.subject || "",
    html: followup.html || "",
    delayMinutesForNext: Number(followup.delay_minutes || 0)
  };
}

function nextDelayForStep(row, sentStep) {
  const followups = safeJson(row.followups_json, []);
  const nextStepConfig = followups[sentStep];
  if (!nextStepConfig) {
    return null;
  }

  return Number(nextStepConfig.delay_minutes || 0);
}

function calculateNextSend(row, baseDelayMinutes) {
  const jitterSeconds = randomIntInclusive(
    Number(row.random_min_seconds || 0),
    Number(row.random_max_seconds || 0)
  );

  const afterDelay = addMinutes(new Date(), baseDelayMinutes);
  return addSeconds(afterDelay, jitterSeconds).toISOString();
}

async function processRow(row) {
  const now = nowIso();

  if (row.lead_status !== "active") {
    updateLeadStateStmt.run(row.last_sent_step, null, "halted", now, row.campaign_lead_id);
    return;
  }

  const step = Number(row.last_sent_step) + 1;
  const payload = stepPayload(row, step);

  if (!payload) {
    updateLeadStateStmt.run(row.last_sent_step, null, "completed", now, row.campaign_lead_id);
    return;
  }

  const personalizedSubject = personalizeText(payload.subject, row);
  const personalizedHtml = personalizeText(payload.html, row);

  try {
    await sendEmail({
      to: row.email,
      subject: personalizedSubject,
      html: personalizedHtml
    });

    insertEventStmt.run(
      row.campaign_id,
      row.lead_id,
      step,
      personalizedSubject,
      personalizedHtml,
      row.next_send_at,
      now,
      "sent",
      null,
      now
    );

    const nextDelayMinutes = nextDelayForStep(row, step);
    if (nextDelayMinutes === null) {
      updateLeadStateStmt.run(step, null, "completed", now, row.campaign_lead_id);
      return;
    }

    const nextSendAt = calculateNextSend(row, nextDelayMinutes);
    updateLeadStateStmt.run(step, nextSendAt, "pending", now, row.campaign_lead_id);
  } catch (err) {
    const retryMinutes = 15;
    const nextSendAt = calculateNextSend(row, retryMinutes);

    insertEventStmt.run(
      row.campaign_id,
      row.lead_id,
      step,
      personalizedSubject,
      personalizedHtml,
      row.next_send_at,
      null,
      "failed",
      String(err?.message || err),
      now
    );

    updateLeadStateStmt.run(row.last_sent_step, nextSendAt, "pending", now, row.campaign_lead_id);
  }
}

async function tick() {
  if (inFlight) {
    return;
  }

  inFlight = true;
  try {
    const rows = dueRowsStmt.all(nowIso());
    for (const row of rows) {
      await processRow(row);
    }
  } finally {
    inFlight = false;
  }
}

export function startScheduler(intervalMs) {
  if (timer) {
    return;
  }

  timer = setInterval(() => {
    tick().catch((err) => {
      console.error("Scheduler tick failed:", err);
    });
  }, intervalMs);

  tick().catch((err) => {
    console.error("Initial scheduler tick failed:", err);
  });
}

export function stopScheduler() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
