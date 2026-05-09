from fastapi.testclient import TestClient

from main import app


client = TestClient(app)


def test_health_endpoint():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_civic_options_endpoint():
    response = client.get("/civic-options")
    assert response.status_code == 200
    payload = response.json()
    assert "issues" in payload
    assert isinstance(payload["issues"], list)
    assert payload["issues"]


def test_analyze_civic_without_photo_creates_dispatch():
    response = client.post(
        "/analyze-civic",
        data={
            "category": "Pothole or road damage",
            "description": "Large pothole near bus stop",
            "latitude": "12.97",
            "longitude": "77.59",
        },
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "DISPATCHED"
    assert "ticket_id" in payload
    assert payload["action_type"] == "civic_dispatch"


def test_find_funding_returns_checklist():
    response = client.post(
        "/find-funding",
        json={
            "age": 27,
            "sector": "AI",
            "industry": "AI",
            "business_stage": "MVP",
            "company_type": "Startup",
        },
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "CHECKLIST_READY"
    assert "steps" in payload
    assert isinstance(payload["steps"], list)


def test_auth_flow():
    # Signup
    username = "testuser_pytest"
    password = "testpassword"
    response = client.post(
        "/auth/signup",
        json={"username": username, "password": password}
    )
    assert response.status_code == 200
    
    # Login
    response = client.post(
        "/auth/login",
        json={"username": username, "password": password}
    )
    assert response.status_code == 200
    token = response.json()["access_token"]
    
    # Profile
    response = client.get(
        "/profile",
        headers={"Authorization": f"Bearer {token}"}
    )
    assert response.status_code == 200
    assert response.json()["username"] == username
