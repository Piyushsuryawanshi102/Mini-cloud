import { useState, useEffect, useCallback } from "react";
import "./App.css";

const API = "";

// ─── tiny helper ────────────────────────────────────────────────────────────
const api = (path, opts = {}) =>
  fetch(API + path, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  }).then((r) => r.json().then((d) => ({ ok: r.ok, status: r.status, data: d })));

// ─── DeploymentCard component ────────────────────────────────────────────────
function DeploymentCard({ dep, onAction }) {
  const [busy, setBusy] = useState(false);
  const isRunning = dep.status === "running";
  const liveUrl = `http://localhost:${dep.port}`;

  const handleAction = async (action) => {
    setBusy(true);
    await onAction(dep.id, action);
    setBusy(false);
  };

  const shortRepo = dep.repoUrl.replace(/^https?:\/\/(www\.)?github\.com\//, "");

  return (
    <div className={`dep-card ${isRunning ? "dep-card--running" : "dep-card--stopped"}`}>
      <div className="dep-card__header">
        {/* Status badge */}
        <span className={`badge ${isRunning ? "badge--running" : "badge--stopped"}`}>
          <span className="badge__dot" />
          {isRunning ? "Running" : "Stopped"}
        </span>

        {/* Action buttons */}
        <div className="dep-card__actions">
          {isRunning ? (
            <button
              id={`stop-${dep.id}`}
              className="action-btn action-btn--stop"
              onClick={() => handleAction("stop")}
              disabled={busy}
              title="Stop container"
            >
              {busy ? <span className="spinner spinner--sm" /> : "⏹ Stop"}
            </button>
          ) : (
            <button
              id={`start-${dep.id}`}
              className="action-btn action-btn--start"
              onClick={() => handleAction("start")}
              disabled={busy}
              title="Start container"
            >
              {busy ? <span className="spinner spinner--sm" /> : "▶ Start"}
            </button>
          )}
        </div>
      </div>

      <div className="dep-card__body">
        <div className="dep-field">
          <span className="dep-field__label">Repo</span>
          <a
            className="dep-field__value dep-field__link"
            href={dep.repoUrl}
            target="_blank"
            rel="noreferrer"
            title={dep.repoUrl}
          >
            {shortRepo}
          </a>
        </div>

        <div className="dep-field">
          <span className="dep-field__label">Live URL</span>
          {isRunning ? (
            <a
              className="dep-field__value dep-field__link dep-field__link--live"
              href={liveUrl}
              target="_blank"
              rel="noreferrer"
            >
              {liveUrl} ↗
            </a>
          ) : (
            <span className="dep-field__value dep-field__value--muted">{liveUrl} (stopped)</span>
          )}
        </div>

        <div className="dep-field">
          <span className="dep-field__label">Container</span>
          <span className="dep-field__value dep-field__mono">{dep.containerId}</span>
        </div>

        <div className="dep-field">
          <span className="dep-field__label">Deployed</span>
          <span className="dep-field__value dep-field__value--muted">
            {new Date(dep.createdAt).toLocaleString()}
          </span>
        </div>
      </div>
    </div>
  );
}

// ─── App ─────────────────────────────────────────────────────────────────────
function App() {
  const [repoUrl, setRepoUrl] = useState("");
  const [notice, setNotice] = useState(null); // { type, message }
  const [deploying, setDeploying] = useState(false);
  const [deployments, setDeployments] = useState([]);
  const [loadingList, setLoadingList] = useState(false);

  // ── fetch deployments list ─────────────────────────────────────────────
  const fetchDeployments = useCallback(async () => {
    setLoadingList(true);
    try {
      const { ok, data } = await api("/deployments");
      if (ok) setDeployments(data.deployments ?? []);
    } catch {
      /* silent – list just stays stale */
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    fetchDeployments();
  }, [fetchDeployments]);

  // ── deploy ─────────────────────────────────────────────────────────────
  const handleDeploy = async () => {
    const trimmed = repoUrl.trim();
    if (!trimmed) {
      setNotice({ type: "error", message: "Please enter a GitHub repository URL." });
      return;
    }
    setDeploying(true);
    setNotice(null);
    try {
      const { ok, data } = await api("/deploy", {
        method: "POST",
        body: JSON.stringify({ repoUrl: trimmed }),
      });
      if (ok) {
        setNotice({ type: "success", message: data.message });
        setRepoUrl("");
        await fetchDeployments();
      } else {
        setNotice({ type: "error", message: data.error || "Deployment failed." });
      }
    } catch {
      setNotice({ type: "error", message: "Could not reach the backend. Is it running on port 5000?" });
    } finally {
      setDeploying(false);
    }
  };

  // ── stop / start ────────────────────────────────────────────────────────
  const handleAction = async (id, action) => {
    try {
      const { ok, data } = await api(`/deployments/${id}/${action}`, { method: "POST" });
      if (ok) {
        setDeployments((prev) =>
          prev.map((d) => (d.id === id ? data.deployment : d))
        );
        setNotice({
          type: "success",
          message: `Container ${action === "stop" ? "stopped" : "started"} successfully.`,
        });
      } else {
        setNotice({ type: "error", message: data.error || `Failed to ${action} container.` });
      }
    } catch {
      setNotice({ type: "error", message: "Network error." });
    }
  };

  return (
    <div className="page">
      <div className="hero-glow" />

      {/* ── Header ── */}
      <header className="header">
        <div className="logo">
          <span className="logo-icon">☁</span>
          <span className="logo-text">mini-cloud</span>
        </div>
        <span className="header-tag">
          {deployments.length} app{deployments.length !== 1 ? "s" : ""} deployed
        </span>
      </header>

      <main className="main">
        {/* ── Deploy card ── */}
        <h1 className="title">Deploy Your App</h1>
        <p className="subtitle">
          Paste a public GitHub repository URL to clone &amp; deploy it instantly.
        </p>

        <div className="card">
          <label className="label" htmlFor="repo-url-input">
            GitHub Repository URL
          </label>
          <input
            id="repo-url-input"
            className="input"
            type="url"
            placeholder="https://github.com/user/repo"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleDeploy()}
            disabled={deploying}
            autoComplete="off"
            spellCheck="false"
          />

          <button
            id="deploy-btn"
            className={`btn ${deploying ? "btn--loading" : ""}`}
            onClick={handleDeploy}
            disabled={deploying}
          >
            {deploying ? (
              <>
                <span className="spinner" />
                Deploying…
              </>
            ) : (
              <>
                <span className="btn-icon">🚀</span>
                Deploy App
              </>
            )}
          </button>

          {notice && (
            <div className={`alert alert--${notice.type}`} role="alert">
              <span className="alert-icon">{notice.type === "success" ? "✅" : "❌"}</span>
              {notice.message}
            </div>
          )}
        </div>

        {/* ── Deployments list ── */}
        <section className="section" aria-labelledby="deployments-heading">
          <div className="section-header">
            <h2 id="deployments-heading" className="section-title">
              Deployed Apps
            </h2>
            <button
              id="refresh-btn"
              className="refresh-btn"
              onClick={fetchDeployments}
              disabled={loadingList}
              title="Refresh list"
            >
              <span className={loadingList ? "spin-icon" : ""}>↻</span>
              Refresh
            </button>
          </div>

          {deployments.length === 0 ? (
            <div className="empty-state">
              <span className="empty-state__icon">📭</span>
              <p>No deployments yet. Deploy your first app above.</p>
            </div>
          ) : (
            <div className="dep-list">
              {deployments.map((dep) => (
                <DeploymentCard key={dep.id} dep={dep} onAction={handleAction} />
              ))}
            </div>
          )}
        </section>
      </main>

      <footer className="footer">
        mini-cloud &mdash; a lightweight self-hosted deployment tool
      </footer>
    </div>
  );
}

export default App;
