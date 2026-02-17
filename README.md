# Email Outreach Dashboard

Full-stack app to:
- Upload lead CSVs
- Build personalized HTML templates (`{{first_name}}`, `{{company}}`, custom CSV columns)
- Send campaigns at randomized intervals (anti-pattern for spam heuristics)
- Run follow-up sequences with editable content and delay timings

## Stack
- Backend: Node.js, Express, SQLite (`better-sqlite3`)
- Frontend: Vanilla HTML/CSS/JS dashboard
- Mail: Nodemailer (SMTP) with simulation mode fallback

## Quick Start

1. Install dependencies:
```bash
npm install
```

2. Copy env file:
```bash
cp .env.example .env
```

3. Optional: configure SMTP values in `.env`.
- If SMTP values are empty, app runs in simulation mode (emails are logged as sent without real delivery).

4. Start app:
```bash
npm run dev
```

5. Open:
```text
http://localhost:3000
```

## Split Deployment: Frontend on Vercel + Backend on AWS

### Backend (AWS VM)
1. Deploy this repo to your AWS machine.
2. Set backend env vars:
```bash
PORT=3000
DB_PATH=./data.sqlite
SCHEDULER_INTERVAL_MS=15000
CORS_ORIGINS=https://your-vercel-app.vercel.app
```
3. Configure SMTP in `.env` for real sending.
4. Run behind Nginx/Caddy with HTTPS, e.g. `https://api.yourdomain.com`.

### Frontend (Vercel)
1. Import this repo into Vercel.
2. Keep project root as repo root (uses `vercel.json` to serve `public/`).
3. Edit `public/config.js` before deploy:
```js
window.APP_CONFIG = {
  API_BASE_URL: "https://api.yourdomain.com"
};
```
4. Deploy.

After deploy, frontend calls `https://api.yourdomain.com/api/*`.

## CSV Format
Required column:
- `email`

Optional common columns:
- `first_name`
- `last_name`
- `company`

Any other columns are stored as custom fields and can be used in templates.

Example:
```csv
email,first_name,company,role
alice@example.com,Alice,Acme,Founder
bob@example.com,Bob,Orbit,Marketing Lead
```

Template usage:
- `Hi {{first_name}}`
- `I noticed {{company}} is hiring for {{role}}`

## Campaign Workflow
1. Upload leads
2. Create template
3. Create campaign with randomized interval (`min`/`max` seconds)
4. Add follow-up steps (delay in minutes + subject + html)
5. Start campaign
6. Update lead status to `replied` or `meeting_booked` to stop follow-ups for that lead

## API Endpoints
- `GET /api/health`
- `POST /api/leads/upload` (multipart: `file`)
- `GET /api/leads`
- `POST /api/leads/:id/status`
- `GET /api/templates`
- `POST /api/templates`
- `PUT /api/templates/:id`
- `GET /api/campaigns`
- `POST /api/campaigns`
- `POST /api/campaigns/:id/start`
- `POST /api/campaigns/:id/pause`
- `GET /api/events?limit=100`

## Notes
- Scheduler runs every `SCHEDULER_INTERVAL_MS` (default 15s)
- Failed sends auto-retry in ~15 minutes + random jitter
- Randomization is applied on campaign start and each follow-up scheduling decision
- `CORS_ORIGINS` accepts comma-separated values when you need multiple frontends
