import { Router } from "express";
import multer from "multer";
import { parse } from "csv-parse/sync";
import db, { nowIso } from "./db.js";
import { isSimulationMode } from "./services/mailer.js";
import { addSeconds, randomIntInclusive } from "./utils/time.js";

const router = Router();
const upload = multer({ storage: multer.memoryStorage() });

const insertOrUpdateLeadStmt = db.prepare(`
INSERT INTO leads (email, first_name, last_name, company, custom_fields, status, created_at, updated_at)
VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
ON CONFLICT(email) DO UPDATE SET
  first_name = excluded.first_name,
  last_name = excluded.last_name,
  company = excluded.company,
  custom_fields = excluded.custom_fields,
  updated_at = excluded.updated_at
`);

router.get("/health", (_, res) => {
  res.json({ ok: true, simulation_mode: isSimulationMode() });
});

router.get("/leads", (_, res) => {
  const rows = db.prepare(`
    SELECT id, email, first_name, last_name, company, status, created_at, updated_at
    FROM leads
    ORDER BY id DESC
  `).all();
  res.json(rows);
});

router.post("/leads/upload", upload.single("file"), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "CSV file is required in form field 'file'" });
  }

  let records = [];
  try {
    records = parse(req.file.buffer.toString("utf8"), {
      columns: true,
      skip_empty_lines: true,
      trim: true
    });
  } catch (err) {
    return res.status(400).json({ error: `Failed to parse CSV: ${String(err.message || err)}` });
  }

  const knownKeys = new Set(["email", "first_name", "last_name", "company"]);
  const now = nowIso();
  let inserted = 0;

  const tx = db.transaction((rows) => {
    for (const row of rows) {
      const email = String(row.email || "").trim().toLowerCase();
      if (!email) {
        continue;
      }

      const custom = {};
      for (const [key, value] of Object.entries(row)) {
        if (!knownKeys.has(key) && value !== undefined && value !== null && String(value).trim() !== "") {
          custom[key] = value;
        }
      }

      insertOrUpdateLeadStmt.run(
        email,
        String(row.first_name || ""),
        String(row.last_name || ""),
        String(row.company || ""),
        JSON.stringify(custom),
        now,
        now
      );
      inserted += 1;
    }
  });

  tx(records);
  return res.json({ ok: true, processed_rows: records.length, upserted_rows: inserted });
});

router.post("/leads/:id/status", (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body?.status || "").trim();
  const allowed = new Set(["active", "replied", "meeting_booked", "unsubscribed", "bounced"]);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: "Invalid lead id" });
  }

  if (!allowed.has(status)) {
    return res.status(400).json({ error: `Invalid status. Allowed: ${Array.from(allowed).join(", ")}` });
  }

  const result = db.prepare("UPDATE leads SET status = ?, updated_at = ? WHERE id = ?").run(status, nowIso(), id);
  if (result.changes === 0) {
    return res.status(404).json({ error: "Lead not found" });
  }

  return res.json({ ok: true });
});

router.get("/templates", (_, res) => {
  const rows = db.prepare("SELECT id, name, subject, html, created_at, updated_at FROM templates ORDER BY id DESC").all();
  res.json(rows);
});

router.post("/templates", (req, res) => {
  const name = String(req.body?.name || "").trim();
  const subject = String(req.body?.subject || "").trim();
  const html = String(req.body?.html || "").trim();

  if (!name || !subject || !html) {
    return res.status(400).json({ error: "name, subject, and html are required" });
  }

  const now = nowIso();
  const result = db
    .prepare("INSERT INTO templates (name, subject, html, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
    .run(name, subject, html, now, now);

  const row = db.prepare("SELECT id, name, subject, html, created_at, updated_at FROM templates WHERE id = ?").get(result.lastInsertRowid);
  return res.status(201).json(row);
});

router.put("/templates/:id", (req, res) => {
  const id = Number(req.params.id);
  const name = String(req.body?.name || "").trim();
  const subject = String(req.body?.subject || "").trim();
  const html = String(req.body?.html || "").trim();

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: "Invalid template id" });
  }

  if (!name || !subject || !html) {
    return res.status(400).json({ error: "name, subject, and html are required" });
  }

  const result = db
    .prepare("UPDATE templates SET name = ?, subject = ?, html = ?, updated_at = ? WHERE id = ?")
    .run(name, subject, html, nowIso(), id);

  if (result.changes === 0) {
    return res.status(404).json({ error: "Template not found" });
  }

  const row = db.prepare("SELECT id, name, subject, html, created_at, updated_at FROM templates WHERE id = ?").get(id);
  return res.json(row);
});

router.get("/campaigns", (_, res) => {
  const rows = db.prepare(`
    SELECT
      c.id,
      c.name,
      c.template_id,
      c.random_min_seconds,
      c.random_max_seconds,
      c.followups_json,
      c.status,
      c.created_at,
      c.updated_at,
      t.name AS template_name,
      COUNT(cl.id) AS total_leads,
      SUM(CASE WHEN cl.state = 'completed' THEN 1 ELSE 0 END) AS completed_leads,
      SUM(CASE WHEN cl.state = 'pending' THEN 1 ELSE 0 END) AS pending_leads
    FROM campaigns c
    JOIN templates t ON t.id = c.template_id
    LEFT JOIN campaign_leads cl ON cl.campaign_id = c.id
    GROUP BY c.id
    ORDER BY c.id DESC
  `).all();

  res.json(
    rows.map((row) => ({
      ...row,
      followups: JSON.parse(row.followups_json || "[]")
    }))
  );
});

router.post("/campaigns", (req, res) => {
  const name = String(req.body?.name || "").trim();
  const templateId = Number(req.body?.template_id);
  const randomMin = Number(req.body?.random_min_seconds);
  const randomMax = Number(req.body?.random_max_seconds);
  const followups = Array.isArray(req.body?.followups) ? req.body.followups : [];

  if (!name) {
    return res.status(400).json({ error: "Campaign name is required" });
  }
  if (!Number.isInteger(templateId) || templateId <= 0) {
    return res.status(400).json({ error: "Valid template_id is required" });
  }
  if (!Number.isFinite(randomMin) || !Number.isFinite(randomMax) || randomMin < 0 || randomMax < 0) {
    return res.status(400).json({ error: "random_min_seconds and random_max_seconds must be numbers >= 0" });
  }

  const template = db.prepare("SELECT id FROM templates WHERE id = ?").get(templateId);
  if (!template) {
    return res.status(404).json({ error: "Template not found" });
  }

  let normalizedFollowups = [];
  try {
    normalizedFollowups = followups.map((item, index) => {
      const delayMinutes = Number(item?.delay_minutes);
      const subject = String(item?.subject || "").trim();
      const html = String(item?.html || "").trim();

      if (!Number.isFinite(delayMinutes) || delayMinutes < 0 || !subject || !html) {
        throw new Error(`Invalid follow-up at position ${index + 1}`);
      }

      return {
        delay_minutes: delayMinutes,
        subject,
        html
      };
    });
  } catch (err) {
    return res.status(400).json({ error: String(err.message || err) });
  }

  const now = nowIso();
  let result;
  try {
    result = db
      .prepare(
        `INSERT INTO campaigns (
          name,
          template_id,
          random_min_seconds,
          random_max_seconds,
          followups_json,
          status,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)`
      )
      .run(name, templateId, randomMin, randomMax, JSON.stringify(normalizedFollowups), now, now);
  } catch (err) {
    return res.status(400).json({ error: String(err.message || err) });
  }

  const row = db.prepare("SELECT * FROM campaigns WHERE id = ?").get(result.lastInsertRowid);
  return res.status(201).json({ ...row, followups: normalizedFollowups });
});

router.post("/campaigns/:id/start", (req, res) => {
  const campaignId = Number(req.params.id);
  if (!Number.isInteger(campaignId) || campaignId <= 0) {
    return res.status(400).json({ error: "Invalid campaign id" });
  }

  const campaign = db
    .prepare("SELECT id, random_min_seconds, random_max_seconds FROM campaigns WHERE id = ?")
    .get(campaignId);

  if (!campaign) {
    return res.status(404).json({ error: "Campaign not found" });
  }

  const leads = db.prepare("SELECT id FROM leads WHERE status = 'active' ORDER BY id ASC").all();
  if (leads.length === 0) {
    return res.status(400).json({ error: "No active leads available" });
  }

  const upsertCampaignLeadStmt = db.prepare(`
    INSERT INTO campaign_leads (campaign_id, lead_id, last_sent_step, next_send_at, state, created_at, updated_at)
    VALUES (?, ?, -1, ?, 'pending', ?, ?)
    ON CONFLICT(campaign_id, lead_id) DO UPDATE SET
      last_sent_step = -1,
      next_send_at = excluded.next_send_at,
      state = 'pending',
      updated_at = excluded.updated_at
  `);

  const now = nowIso();
  const runTx = db.transaction(() => {
    let scheduleCursor = new Date();

    for (const lead of leads) {
      const jitter = randomIntInclusive(campaign.random_min_seconds, campaign.random_max_seconds);
      scheduleCursor = addSeconds(scheduleCursor, jitter);
      upsertCampaignLeadStmt.run(campaignId, lead.id, scheduleCursor.toISOString(), now, now);
    }

    db.prepare("UPDATE campaigns SET status = 'active', updated_at = ? WHERE id = ?").run(now, campaignId);
  });

  runTx();

  return res.json({ ok: true, campaign_id: campaignId, scheduled_leads: leads.length });
});

router.post("/campaigns/:id/pause", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: "Invalid campaign id" });
  }

  const result = db.prepare("UPDATE campaigns SET status = 'paused', updated_at = ? WHERE id = ?").run(nowIso(), id);
  if (result.changes === 0) {
    return res.status(404).json({ error: "Campaign not found" });
  }

  return res.json({ ok: true });
});

router.get("/events", (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit || 100), 1), 500);
  const rows = db.prepare(`
    SELECT
      e.id,
      e.campaign_id,
      c.name AS campaign_name,
      e.lead_id,
      l.email,
      e.step,
      e.subject,
      e.scheduled_at,
      e.sent_at,
      e.result,
      e.error,
      e.created_at
    FROM email_events e
    JOIN campaigns c ON c.id = e.campaign_id
    JOIN leads l ON l.id = e.lead_id
    ORDER BY e.id DESC
    LIMIT ?
  `).all(limit);

  return res.json(rows);
});

export default router;
