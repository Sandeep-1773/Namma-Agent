.PHONY: backend-install backend-dev backend-test frontend-install frontend-dev frontend-lint

backend-install:
	cd backend && pip install -r requirements.txt

backend-dev:
	cd backend && uvicorn main:app --reload --port 8001 --host 0.0.0.0

backend-test:
	cd backend && pytest

frontend-install:
	cd frontend && npm install

frontend-dev:
	cd frontend && npm run start

frontend-lint:
	cd frontend && npm run lint
