# mini-cloud ☁

A lightweight, self-hosted app deployment tool powered by the MERN stack.

## Project Structure

```
mini-cloud/
  frontend/       React + Vite UI
  backend/        Node.js + Express API (port 5000)
  deployments/    Cloned repositories land here
```

## Getting Started

### 1. Start the backend

```bash
cd backend
npm start          # or: npm run dev  (uses node --watch)
```

### 2. Start the frontend

```bash
cd frontend
npm run dev
```

Open **http://localhost:5173** in your browser.

## API

### `POST /deploy`

Clone a public GitHub repository into the `deployments/` folder.

**Request body**
```json
{ "repoUrl": "https://github.com/user/repo" }
```

**Success (200)**
```json
{ "message": "Repository 'repo' deployed successfully.", "path": "..." }
```

**Error responses**
| Status | Reason |
|--------|--------|
| 400 | Missing or invalid `repoUrl` |
| 409 | Repository already deployed |
| 500 | `git clone` failed |

### `GET /health`

Returns `{ "status": "ok" }` — useful for uptime checks.
