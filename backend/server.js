const express = require("express");
const cors = require("cors");
const path = require("path");
const net = require("net");
const crypto = require("crypto");
const { execSync } = require("child_process");
const fs = require("fs");

const app = express();
const PORT = 5000;

// Resolve the deployments folder (one level up from backend)
const DEPLOYMENTS_DIR = path.resolve(__dirname, "../deployments");

app.use(cors());
app.use(express.json());

// ─────────────────────────────────────────────────────────────────────────────
// In-memory deployments registry
// Each entry: { id, repoUrl, port, containerId, image, clonedAt, status, createdAt }
// ─────────────────────────────────────────────────────────────────────────────
const deployments = [];

// ─────────────────────────────────────────────────────────────────────────────
// Helper: generate a short unique ID (8 hex chars)
// ─────────────────────────────────────────────────────────────────────────────
function generateId() {
  return crypto.randomBytes(4).toString("hex");
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper: find a free TCP port starting from `startPort`
// Skips ports already used by tracked deployments to avoid theoretical races.
// ─────────────────────────────────────────────────────────────────────────────
function findFreePort(startPort = 3001) {
  const usedPorts = new Set(deployments.map((d) => d.port));

  return new Promise((resolve, reject) => {
    const tryPort = (port) => {
      if (port > 4000) {
        return reject(new Error("No free ports available in range 3001-4000."));
      }
      // Skip ports we're already using
      if (usedPorts.has(port)) return tryPort(port + 1);

      const server = net.createServer();
      server.once("error", () => tryPort(port + 1));
      server.once("listening", () => {
        server.close(() => resolve(port));
      });
      server.listen(port, "127.0.0.1");
    };
    tryPort(startPort);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// POST /deploy
// Body: { repoUrl: string }
// Pipeline: clone → Dockerfile check → docker build → docker run → register
// ─────────────────────────────────────────────────────────────────────────────
app.post("/deploy", async (req, res) => {
  const { repoUrl } = req.body;

  if (!repoUrl || typeof repoUrl !== "string" || !repoUrl.trim()) {
    return res.status(400).json({ error: "repoUrl is required." });
  }

  // 1️⃣  Derive a clean repo name from the URL
  let repoName;
  try {
    const url = new URL(repoUrl.trim());
    repoName = path.basename(url.pathname, ".git");
    if (!repoName) throw new Error("Could not derive repo name from URL.");
  } catch {
    return res.status(400).json({ error: "Invalid repoUrl provided." });
  }

  // Pre-generate a unique deployment ID
  const deployId = generateId();
  const timestamp = Date.now();
  const folderName = `${repoName}-${timestamp}`;
  const imageName = `mini-cloud-${repoName}-${timestamp}`.toLowerCase();
  const targetDir = path.join(DEPLOYMENTS_DIR, folderName);

  // 2️⃣  Clone the repository
  try {
    console.log(`📥 [${deployId}] Cloning ${repoUrl} → ${targetDir}`);
    execSync(`git clone "${repoUrl.trim()}" "${targetDir}"`, {
      stdio: "pipe",
      timeout: 120_000,
    });
    console.log(`✅ [${deployId}] Clone complete.`);
  } catch (err) {
    const stderr = err.stderr ? err.stderr.toString() : err.message;
    return res.status(500).json({ error: "Git clone failed.", details: stderr });
  }

  // 3️⃣  Check for a Dockerfile
  const dockerfilePath = path.join(targetDir, "Dockerfile");
  if (!fs.existsSync(dockerfilePath)) {
    return res.status(422).json({
      error: "No Dockerfile found in repository.",
      clonedAt: `/deployments/${folderName}`,
    });
  }

  // 4️⃣  Build the Docker image
  try {
    console.log(`🔨 [${deployId}] Building Docker image: ${imageName}`);
    execSync(`docker build -t ${imageName} "${targetDir}"`, {
      stdio: "pipe",
      timeout: 300_000,
    });
    console.log(`✅ [${deployId}] Docker build complete.`);
  } catch (err) {
    const stderr = err.stderr ? err.stderr.toString() : err.message;
    return res.status(500).json({ error: "Docker build failed.", details: stderr });
  }

  // 5️⃣  Find a free port & run the container
  let hostPort;
  let containerId;
  try {
    hostPort = await findFreePort(3001);

    console.log(`🚀 [${deployId}] Running container on port ${hostPort}...`);
    containerId = execSync(
      `docker run -d -p ${hostPort}:3000 --name ${imageName} ${imageName}`,
      { stdio: "pipe", timeout: 30_000 }
    )
      .toString()
      .trim();
    console.log(`✅ [${deployId}] Container started: ${containerId.slice(0, 12)}`);
  } catch (err) {
    const stderr = err.stderr ? err.stderr.toString() : err.message;
    return res.status(500).json({ error: "Docker run failed.", details: stderr });
  }

  // 6️⃣  Register the deployment in memory
  const record = {
    id: deployId,
    repoUrl: repoUrl.trim(),
    port: hostPort,
    containerId: containerId.slice(0, 12), // short ID
    image: imageName,
    clonedAt: `/deployments/${folderName}`,
    status: "running",
    createdAt: new Date().toISOString(),
  };
  deployments.push(record);
  console.log(`📋 [${deployId}] Deployment registered.`);

  // 7️⃣  Return success
  return res.status(200).json({
    message: `App is live at http://localhost:${hostPort}`,
    deployment: record,
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /deployments → list all tracked deployments
// ─────────────────────────────────────────────────────────────────────────────
app.get("/deployments", (req, res) => {
  return res.status(200).json({
    total: deployments.length,
    deployments,
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /deployments/:id/stop  → docker stop <containerId>
// ─────────────────────────────────────────────────────────────────────────────
app.post("/deployments/:id/stop", (req, res) => {
  const record = deployments.find((d) => d.id === req.params.id);
  if (!record) return res.status(404).json({ error: "Deployment not found." });
  if (record.status === "stopped") {
    return res.status(409).json({ error: "Container is already stopped." });
  }
  try {
    execSync(`docker stop ${record.containerId}`, { stdio: "pipe", timeout: 15_000 });
    record.status = "stopped";
    console.log(`⏹  [${record.id}] Container ${record.containerId} stopped.`);
    return res.status(200).json({ message: `Container stopped.`, deployment: record });
  } catch (err) {
    const stderr = err.stderr ? err.stderr.toString() : err.message;
    return res.status(500).json({ error: "docker stop failed.", details: stderr });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /deployments/:id/start  → docker start <containerId>
// ─────────────────────────────────────────────────────────────────────────────
app.post("/deployments/:id/start", (req, res) => {
  const record = deployments.find((d) => d.id === req.params.id);
  if (!record) return res.status(404).json({ error: "Deployment not found." });
  if (record.status === "running") {
    return res.status(409).json({ error: "Container is already running." });
  }
  try {
    execSync(`docker start ${record.containerId}`, { stdio: "pipe", timeout: 15_000 });
    record.status = "running";
    console.log(`▶  [${record.id}] Container ${record.containerId} started.`);
    return res.status(200).json({ message: `Container started.`, deployment: record });
  } catch (err) {
    const stderr = err.stderr ? err.stderr.toString() : err.message;
    return res.status(500).json({ error: "docker start failed.", details: stderr });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /health
// ─────────────────────────────────────────────────────────────────────────────
app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.listen(PORT, () => {
  console.log(`✅  mini-cloud backend running at http://localhost:${PORT}`);
  console.log(`📁  Deployments folder: ${DEPLOYMENTS_DIR}`);
});
