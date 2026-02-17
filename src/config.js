import dotenv from "dotenv";

dotenv.config();

function parseList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export const config = {
  port: Number(process.env.PORT || 3000),
  dbPath: process.env.DB_PATH || "./data.sqlite",
  schedulerIntervalMs: Number(process.env.SCHEDULER_INTERVAL_MS || 15000),
  corsOrigins: parseList(process.env.CORS_ORIGINS),
  smtpHost: process.env.SMTP_HOST || "",
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure: String(process.env.SMTP_SECURE || "false").toLowerCase() === "true",
  smtpUser: process.env.SMTP_USER || "",
  smtpPass: process.env.SMTP_PASS || "",
  smtpFrom: process.env.SMTP_FROM || "Campaign Bot <noreply@example.com>"
};
