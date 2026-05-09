# NammaAction

NammaAction is a two-part project:

- `frontend`: Expo React Native app for civic issue reporting and funding checklist discovery.
- `backend`: FastAPI service for civic ticket routing, funding scheme matching, and optional Gemini-assisted enrichment.

## Prerequisites

- Node.js 20+
- Python 3.10+

## Project Structure

- `frontend/App.js`: Mobile UI entrypoint
- `frontend/src/`: Shared frontend config/util modules
- `backend/main.py`: FastAPI application entrypoint
- `backend/tests/`: Backend API tests
- `backend/schemes_db.json`: Seed scheme dataset
- `backend/complaints.json`: Complaint datastore (JSON-based runtime store)

## Environment Variables

### Backend (`backend/.env`)

- `GEMINI_API_KEY` (or `GOOGLE_API_KEY`): optional, enables Gemini tool calls
- `ALLOW_ORIGINS`: comma-separated CORS origins (defaults to localhost/dev + Expo)

### Frontend (`frontend/.env`)

- `EXPO_PUBLIC_API_BASE_URL`: backend base URL (for example, `http://127.0.0.1:8000`)

## Local Development

### 1) Backend

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

### 2) Frontend

```bash
cd frontend
npm install
npm run start
```

## Quality Commands

### Backend

```bash
cd backend
pytest
```

### Frontend

```bash
cd frontend
npm run lint
```

## Notes

- The backend currently uses JSON files for persistence. For production, migrate to SQLite/PostgreSQL.
- `backend/uploads` is runtime-generated and ignored by git.
- CORS is now environment-driven through `ALLOW_ORIGINS`.
