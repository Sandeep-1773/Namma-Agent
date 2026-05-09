import requests
import json

base_url = "http://127.0.0.1:8001"

def test_auth():
    # Signup
    print("Testing Signup...")
    signup_data = {"username": "testuser", "password": "testpass"}
    res = requests.post(f"{base_url}/auth/signup", json=signup_data)
    print(f"Signup Response: {res.status_code} {res.text}")

    # Login
    print("\nTesting Login...")
    login_data = {"username": "testuser", "password": "testpass"}
    res = requests.post(f"{base_url}/auth/login", json=login_data)
    print(f"Login Response: {res.status_code} {res.text}")
    
    if res.status_code == 200:
        token = res.json()["access_token"]
        print(f"Token: {token}")
        
        # Profile
        print("\nTesting Profile...")
        headers = {"Authorization": f"Bearer {token}"}
        res = requests.get(f"{base_url}/profile", headers=headers)
        print(f"Profile Response: {res.status_code} {res.text}")

if __name__ == "__main__":
    test_auth()
