import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import { config } from "./config.js";
import router from "./routes.js";
import { startScheduler } from "./services/scheduler.js";
import "./db.js";

const app = express();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, "..", "public");
const allowAllOrigins = config.corsOrigins.length === 0;
const corsOptions = {
  origin(origin, callback) {
    if (allowAllOrigins) {
      callback(null, true);
      return;
    }

    // Allow non-browser clients such as curl/postman with no Origin header.
    if (!origin) {
      callback(null, true);
      return;
    }

    if (config.corsOrigins.includes(origin)) {
      callback(null, true);
      return;
    }

    callback(null, false);
  }
};

app.use(cors(corsOptions));
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);
app.use(express.static(publicDir));

app.get("*", (_, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

app.listen(config.port, () => {
  console.log(`Server running on http://localhost:${config.port}`);
  startScheduler(config.schedulerIntervalMs);
});
