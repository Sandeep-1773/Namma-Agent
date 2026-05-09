from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import uvicorn
import os
import json
import uuid
import base64
from datetime import datetime
from dotenv import load_dotenv
# AI integration using Groq Cloud (Llama 4 Scout)

import httpx

load_dotenv()

app = FastAPI()

# Enable CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Groq Config (FREE)
GROQ_API_KEY = os.getenv("GROQ_API_KEY")
GROQ_BASE_URL = "https://api.groq.com/openai/v1/chat/completions"
VISION_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct"

# Load / Save helpers
def load_db(filename, default):
    if not os.path.exists(filename):
        return default
    with open(filename, "r") as f:
        try:
            return json.load(f)
        except:
            return default

def save_db(filename, data):
    with open(filename, "w") as f:
        json.dump(data, f, indent=2)

COMPLAINTS_FILE = "complaints.json"
SCHEMES_FILE = "schemes_db.json"

@app.get("/civic-issues")
async def get_issues():
    return load_db(COMPLAINTS_FILE, [])

@app.post("/analyze-civic")
async def analyze_civic(
    category: str = Form(...),
    description: str = Form(...),
    latitude: float = Form(...),
    longitude: float = Form(...),
    photo: UploadFile = File(...)
):
    try:
        # Read photo
        content = await photo.read()
        photo_base64 = base64.b64encode(content).decode("utf-8")

        if not GROQ_API_KEY:
            raise Exception("GROQ_API_KEY not configured in backend .env")

        # Groq Vision Analysis
        prompt = f"""Analyze this civic issue in Bengaluru.
Category: {category}
User Description: {description}
Location: Lat {latitude}, Lon {longitude}

Task:
1. Provide a factual 1-2 sentence visual audit of the photo.
2. Write a professional 3-sentence complaint letter to the relevant authority (BBMP/BESCOM/BWSSB).
3. DO NOT use any placeholders like [Your Name] or [Location]. Fill in all details using the information provided.
4. Sign as "Regards, NammaAgent Citizen".

Format:
AUDIT: [Description]
DRAFT: [Letter]
"""
        messages = [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {
                        "type": "image_url",
                        "image_url": {
                            "url": f"data:image/jpeg;base64,{photo_base64}"
                        }
                    }
                ]
            }
        ]

        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(
                GROQ_BASE_URL,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {GROQ_API_KEY}"
                },
                json={
                    "model": VISION_MODEL,
                    "messages": messages,
                    "temperature": 0.1
                }
            )
            
            if response.status_code != 200:
                error_data = response.json()
                raise Exception(f"Groq API Error: {error_data.get('error', {}).get('message', 'Unknown Error')}")

            data = response.json()
            ai_text = data["choices"][0]["message"]["content"].strip()

        parts = ai_text.split("DRAFT:")
        audit = parts[0].replace("AUDIT:", "").strip()
        draft = parts[1].strip() if len(parts) > 1 else ai_text

        new_issue = {
            "id": str(uuid.uuid4()),
            "ticket_id": f"BBMP-{str(uuid.uuid4())[:6].upper()}",
            "category": category,
            "description": description,
            "urgency": "High" if any(x in description.lower() for x in ["danger", "urgent", "risk"]) else "Medium",
            "complaint_draft": draft,
            "image_analysis": audit,
            "latitude": latitude,
            "longitude": longitude,
            "photo_base64": photo_base64,
            "created_at": datetime.now().isoformat()
        }

        db = load_db(COMPLAINTS_FILE, [])
        db.insert(0, new_issue)
        save_db(COMPLAINTS_FILE, db[:50])

        return new_issue

    except Exception as e:
        print(f"Backend Error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/find-funding")
async def find_funding(data: dict):
    industry = data.get("industry", "General")
    stage = data.get("business_stage", "Startup")
    company_type = data.get("company_type", "Private Limited")
    
    try:
        if not GROQ_API_KEY:
            raise Exception("GROQ_API_KEY not configured")

        prompt = f"""Suggest a relevant Karnataka government funding scheme, grant, or subsidy for a business with these details:
Industry: {industry}
Business Stage: {stage}
Company Type: {company_type}

Task:
1. Identify the best-fit Karnataka state or MSME central scheme.
2. Provide a 2-sentence purpose of the scheme.
3. List 3 key eligibility criteria.
4. Provide a 3-4 step actionable application checklist.

Format:
SCHEME: [Name]
ABOUT: [Description]
ELIGIBILITY: [Criteria]
CHECKLIST:
- [Step 1]
- [Step 2]
- [Step 3]
"""
        messages = [{"role": "user", "content": prompt}]

        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(
                GROQ_BASE_URL,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {GROQ_API_KEY}"
                },
                json={
                    "model": VISION_MODEL, 
                    "messages": messages,
                    "temperature": 0.1
                }
            )
            
            if response.status_code != 200:
                raise Exception("Groq API Error")

            ai_text = response.json()["choices"][0]["message"]["content"].strip()

        if "CHECKLIST:" in ai_text:
            parts = ai_text.split("CHECKLIST:")
            header_part = parts[0]
            checklist = [s.strip().replace("- ", "") for s in parts[1].strip().split("\n") if s.strip()]
            
            scheme_title = "Karnataka Govt Scheme"
            about = "A specialized scheme for industrial growth in Karnataka."
            eligibility = "Karnataka-based entity with valid registration."
            
            if "SCHEME:" in header_part:
                scheme_title = header_part.split("SCHEME:")[1].split("ABOUT:")[0].strip()
            if "ABOUT:" in header_part:
                about = header_part.split("ABOUT:")[1].split("ELIGIBILITY:")[0].strip()
            if "ELIGIBILITY:" in header_part:
                eligibility = header_part.split("ELIGIBILITY:")[1].strip()

            return {
                "scheme_title": scheme_title,
                "about": about,
                "eligibility": eligibility,
                "checklist_items": checklist
            }
        else:
            return {
                "scheme_title": f"Karnataka {industry} Support",
                "about": "Strategic financial support for registered businesses in Karnataka.",
                "eligibility": "Karnataka residence/registration and active MSME status.",
                "checklist_items": ["Register on State Portal", "Submit business plan", "Verify via District Office"]
            }

    except Exception as e:
        print(f"Funding Error: {str(e)}")
        # Fallback
        return {
            "scheme_title": f"Karnataka {industry} Support Scheme (Fallback)",
            "checklist_items": [
                "Register on Startup Karnataka portal",
                "Obtain Udyam Registration",
                "Prepare business pitch deck",
                "Apply via relevant department portal"
            ]
        }

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run(app, host="0.0.0.0", port=port)
