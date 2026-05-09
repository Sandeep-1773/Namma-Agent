/**
 * NammaAction Local Backend (v2.0 - Governance Edition)
 * Includes Role-Based Access, Admin Analytics, and Help Bar Q&A.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import { GROQ_API_KEY } from "./secrets";

const GROQ_BASE_URL = "https://api.groq.com/openai/v1/chat/completions";

const VISION_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct";
const TEXT_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct";


const USERS_KEY = "namma_users";
const TOKENS_KEY = "namma_tokens";
const ISSUES_KEY = "namma_issues";

const ADMIN_SECRET = "1773";

// ── Storage helpers ───────────────────────────────────────────────────────────

async function readStorage(key, defaultValue) {
  try {
    const raw = await AsyncStorage.getItem(key);
    const data = raw ? JSON.parse(raw) : defaultValue;
    if (Array.isArray(defaultValue) && !Array.isArray(data)) return defaultValue;
    return data;
  } catch (e) {
    return defaultValue;
  }
}

async function writeStorage(key, data) {
  await AsyncStorage.setItem(key, JSON.stringify(data));
}

function now() {
  return new Date().toISOString();
}

// ── Groq Cloud helper ────────────────────────────────────────────────────────
/**
 * Calls Groq Cloud API for text or vision analysis.
 * Format is OpenAI-compatible.
 */
async function callGroq(prompt, fallback, base64Image = null) {
  try {
    const model = base64Image ? VISION_MODEL : TEXT_MODEL;
    
    const messages = [
      {
        role: "user",
        content: base64Image 
          ? [
              { type: "text", text: prompt },
              { 
                type: "image_url", 
                image_url: { 
                  url: `data:image/jpeg;base64,${base64Image.replace(/^data:image\/\w+;base64,/, "")}` 
                } 
              }
            ]
          : prompt
      }
    ];

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    const response = await fetch(GROQ_BASE_URL, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${GROQ_API_KEY}`
      },
      body: JSON.stringify({
        model: model,
        messages: messages,
        temperature: 0.1
      })
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`API_ERROR_${response.status}`);
    }

    const data = await response.json();
    return data?.choices?.[0]?.message?.content?.trim() || fallback;
  } catch (e) {
    console.log("Groq Error:", e.message);
    return fallback;
  }
}

// ── Auth ─────────────────────────────────────────────────────────────────────

export async function localSignup(userData) {
  const users = await readStorage(USERS_KEY, []);
  if (users.find((u) => u.username === userData.username)) throw new Error("Username already exists");
  
  const providedCode = userData.secret || userData.adminCode;
  const role = providedCode === ADMIN_SECRET ? "admin" : "user";
  
  const newUser = {
    ...userData,
    id: "u_" + Date.now(),
    role,
    password: userData.password, 
    created_at: now(),
  };
  users.push(newUser);
  await writeStorage(USERS_KEY, users);
  return { status: "success", role };
}

export async function localLogin(creds) {
  const users = await readStorage(USERS_KEY, []);
  const user = users.find((u) => u.username === creds.username && u.password === creds.password);
  if (!user) throw new Error("Invalid credentials");
  
  const token = Math.random().toString(36).slice(2) + Date.now();
  const tokens = await readStorage(TOKENS_KEY, {});
  tokens[token] = user.username;
  await writeStorage(TOKENS_KEY, tokens);
  return { access_token: token, role: user.role };
}

export async function localGetProfile(token) {
  const tokens = await readStorage(TOKENS_KEY, {});
  const username = tokens[token];
  if (!username) throw new Error("Unauthorized");
  const users = await readStorage(USERS_KEY, []);
  return users.find((u) => u.username === username);
}

export async function localUpdateProfile(token, profileData) {
  const tokens = await readStorage(TOKENS_KEY, {});
  const username = tokens[token];
  if (!username) throw new Error("Unauthorized");
  const users = await readStorage(USERS_KEY, []);
  const idx = users.findIndex((u) => u.username === username);
  if (idx === -1) throw new Error("User not found");
  users[idx] = { ...users[idx], ...profileData };
  await writeStorage(USERS_KEY, users);
  return users[idx];
}


// ── Civic Command Logic ──────────────────────────────────────────────────────

const DRAFT_TEMPLATES = {
  "Road Damage": [
    "To the Ward Engineer, I am writing to report significant road damage. The attached visual audit shows deep craters and loose asphalt which is posing a severe risk to commuters. Requesting immediate patchwork and resurfacing.",
    "Dear BBMP, urgent attention is required for the damaged road stretch at this location. As documented, the deteriorating road surface is causing traffic bottlenecks and safety hazards. Please dispatch a repair team.",
    "Attention Maintenance Team: A hazardous road condition has been identified. The surface is severely broken, making transit dangerous for two-wheelers. Please include this in the next maintenance cycle."
  ],
  "Garbage Overflow": [
    "To the SWM Department, garbage has been left unattended and is overflowing at this spot. The visual evidence shows a mounting health hazard and pedestrian blockage. Requesting immediate clearance and sanitization.",
    "Complaint regarding illegal dumping and waste overflow. The area has become a breeding ground for pests as documented in the photo. Kindly ensure regular clearance of this black spot.",
    "Request for immediate waste clearance. The garbage bins are overflowing onto the main road, causing foul odors and blocking the sidewalk. Please prioritize this ward's collection."
  ],
  "Streetlight Failure": [
    "To BESCOM Maintenance, multiple streetlights are non-functional at this location. This has created a security risk and poor visibility for evening commuters. Requesting bulb replacement and wiring check.",
    "Reporting a streetlight outage. The lack of illumination at this junction is hazardous for pedestrians and vehicles alike. Please restore lighting as per safety standards.",
    "Dear BESCOM, street lighting has been consistently failing in this area. Attached is the visual audit of the unlit poles. Requesting urgent inspection and repair."
  ],
  "Water Issue": [
    "To the BWSSB Officer, a major water leak has been detected. Fresh water is being wasted on the road due to a suspected pipe burst. Requesting immediate technical intervention.",
    "Complaint regarding contaminated water supply and pipe leakage. The surrounding area is getting flooded due to this breach. Please inspect and repair the line immediately.",
    "Urgent report of water stagnation and pipe damage. This is affecting the local supply and causing wastage. Kindly dispatch a plumber to resolve this at the earliest."
  ],
  "Other": [
    "To the relevant Civic Agency, a citizen audit has identified a public infrastructure issue at this location. Requesting an official inspection and appropriate remedial action.",
    "Official Civic Report: Documenting a neighborhood issue that requires municipal attention. Please review the attached photo and take the necessary steps to resolve this.",
    "Notice of civic concern. I am reporting an infrastructure problem that is affecting public convenience. Requesting a site visit from the ward officer."
  ]
};

export async function localAnalyzeCivic({ category, description, latitude, longitude, photo_url, base64_photo, username }) {
  const issues = await readStorage(ISSUES_KEY, []);
  
  let aiResponse = "";
  try {
    const prompt = `Act as a professional Bengaluru Civic Audit Officer. 
    Analyze this ${category} issue. 
    User Description: ${description}
    Location: Lat ${latitude.toFixed(4)}, Lon ${longitude.toFixed(4)}
    
    Task:
    1. Provide a factual 1-2 sentence visual audit.
    2. Write a professional 3-sentence complaint letter to the relevant agency. 
    3. DO NOT use any placeholders like [Your Name], [Date], or [Location]. Use the provided details.
    4. Sign as "Regards, ${username || "NammaAction Citizen"}".
    
    Format: AUDIT: [Desc] DRAFT: [Letter]`;
    
    aiResponse = await callGroq(prompt, null, base64_photo);
    
    // If it didn't return a proper draft format, trigger the catch block
    if (!aiResponse || !aiResponse.includes("DRAFT:")) {
      throw new Error("INVALID_FORMAT");
    }
  } catch (e) {
    // Clean Randomized Fallback
    const templates = DRAFT_TEMPLATES[category] || DRAFT_TEMPLATES["Other"];
    const randomTemplate = templates[Math.floor(Math.random() * templates.length)];
    aiResponse = `AUDIT: Internal Audit for ${category}. DRAFT: ${randomTemplate}`;
  }

  const ticketId = "CIV-" + Date.now().toString(36).toUpperCase();
  const newIssue = {
    ticket_id: ticketId,
    category,
    description,
    latitude,
    longitude,
    photo_url,
    status: "Dispatched",
    created_at: now(),
    reported_by: username,
    image_analysis: aiResponse.split("DRAFT:")[0].replace("AUDIT:", "").trim(),
    complaint_draft: (aiResponse.split("DRAFT:")[1] || aiResponse).trim(),
    agency: category.toLowerCase().includes("electrical") ? "BESCOM" : "BBMP",
    urgency: "Medium",
    chat: [],
    resolved_at: null,
    offline_mode: !aiResponse.includes("AUDIT:"),
    photo_uri: photo_url 
  };

  issues.push(newIssue);
  await writeStorage(ISSUES_KEY, issues);
  return newIssue;
}

export async function localUpdateOfflineIssue(id, updates) {
  const issues = await readStorage(ISSUES_KEY, []);
  const idx = issues.findIndex(i => (i.ticket_id === id || i.id === id));
  if (idx !== -1) {
    issues[idx] = { ...issues[idx], ...updates, offline_mode: false };
    await writeStorage(ISSUES_KEY, issues);
  }
}

const REALISTIC_SCHEMES = {
  "AI": {
    title: "Elevate Karnataka (Idea2PoC) - IT/BT",
    about: "A prestigious grant-in-aid scheme by the Govt of Karnataka to support early-stage startups in deep-tech and AI.",
    eligibility: "Karnataka-registered startup, DPIIT registered, and working on innovative technology solutions.",
    steps: [
      "Register on Startup Karnataka Portal & Submit AI-focused Pitch Deck",
      "Apply for Idea2PoC Grant (up to ₹50 Lakhs) & Pitch to KITS Panel",
      "Execute MoU with Dept. of IT/BT and claim first fund tranche"
    ]
  },
  "SaaS": {
    title: "Karnataka Startup Policy - SaaS Incentive",
    about: "Financial incentives including marketing and patent cost reimbursements specifically for SaaS companies in Karnataka.",
    eligibility: "Registered Karnataka startup with a live SaaS product and at least 3 months of revenue traction.",
    steps: [
      "Obtain Karnataka Startup Registration & Verify SaaS Revenue Traction",
      "Apply for Marketing/GST/Patent Reimbursement (up to ₹2 Lakhs)",
      "Activate Cloud Credits via Govt Partner (AWS/Azure/Google)"
    ]
  },
  "AgriTech": {
    title: "Raitha Siri & Agri-Startup Scheme",
    about: "A scheme focused on promoting technological innovation in agriculture and supporting startups that benefit farmers.",
    eligibility: "Agri-based MSMEs or startups registered in Karnataka with a clear farmer-impact roadmap.",
    steps: [
      "Register as Agri-MSME and apply for Incubation via UAS Bengaluru",
      "Submit Project Report on Farmer Impact for Seed Funding via Dept of Agri",
      "Complete Unit Verification by Assistant Horticulture Officer (AHO)"
    ]
  },
  "Manufacturing": {
    title: "MSME Policy 2020-25 - Investment Subsidy",
    about: "The primary industrial policy offering massive capital subsidies and power concessions for manufacturing units.",
    eligibility: "New or expanding manufacturing units in Karnataka with valid Udyam registration.",
    steps: [
      "Obtain Udyam Registration & Submit Detailed Project Report (DPR) to DIC",
      "Apply for 25% Capital Investment Subsidy & Power Tariff Concession",
      "Secure Interest Subsidy on Term Loans via State MSME Dept"
    ]
  },
  "Textiles": {
    title: "Suvarna Vastra Neethi 2019-24",
    about: "Comprehensive support for the textile industry including technology upgrade grants and wage subsidies.",
    eligibility: "Handloom or powerloom textile units registered in Karnataka textile clusters.",
    steps: [
      "Register with Dept. of Textiles & Submit Weaving/Processing Plan",
      "Apply for Tech Upgradation Grant & Credit-Linked Capital Subsidy",
      "Claim Power Subsidy for dedicated Textile Unit production"
    ]
  },
  "Food Processing": {
    title: "PMFME Scheme (ODOP - Karnataka)",
    about: "Central and State backed scheme to formalize micro food processing units under the One District One Product initiative.",
    eligibility: "Existing or new micro food processing enterprises, SHGs, and FPOs in Karnataka.",
    steps: [
      "Identify District ODOP & Register as Micro-Enterprise/SHG/FPO",
      "Submit Loan Application for 35% Credit-Linked Capital Subsidy",
      "Attend Mandatory Skill Training at NIFTEM or CSIR-CFTRI"
    ]
  },
  "HealthTech": {
    title: "Elevate HealthTech (Dept of IT/BT)",
    about: "Specialized funding for health and wellness startups focusing on clinical validation and medical hardware.",
    eligibility: "DPIIT registered startups in Karnataka with a focus on healthcare innovation.",
    steps: [
      "Register with DPIIT & Startup Karnataka and Submit Validation Roadmap",
      "Pitch for Seed Funding at Bengaluru Tech Summit/Elevate Womaniya",
      "Integrate with KDEM (Karnataka Digital Economy Mission) for Pilot"
    ]
  },
  "Mobility": {
    title: "Karnataka Electric Vehicle Policy 2023",
    about: "Incentives for the EV ecosystem to make Karnataka the electric mobility capital of India.",
    eligibility: "EV component manufacturers, charging station operators, and EV startups in Karnataka.",
    steps: [
      "Register as EV Manufacturer & Submit ARAI/ICAT Certifications",
      "Apply for Capital Subsidy on Fixed Assets & Stamp Duty Waiver",
      "Claim Electricity Tax Reimbursement for EV Charging/Production"
    ]
  },
  "Climate": {
    title: "Green Startup Support - KITS",
    about: "Support for environmental sustainability startups focusing on carbon footprint reduction and clean energy.",
    eligibility: "GreenTech startups registered in Karnataka with measurable environmental impact metrics.",
    steps: [
      "Register as Sustainability Startup & Submit Carbon Impact Assessment",
      "Apply for R&D Clean Energy Grant & Govt-Backed Incubation",
      "Compete in Green Innovation Challenges for additional grants"
    ]
  },
  "Education": {
    title: "Unnati (Social Impact Funding)",
    about: "A social impact fund for EdTech and rural education startups to bridge the digital divide in Karnataka.",
    eligibility: "Registered startups with products specifically benefiting rural or marginalized students in Karnataka.",
    steps: [
      "Register as Social Enterprise & Submit Tier-2/3 Impact Proof",
      "Apply for Grant via Social Welfare Dept & Demonstrate Scalability",
      "Execute MoU for Pilot Project Implementation in Govt Schools"
    ]
  },
  "Services": {
    title: "MSME Service Sector Credit Linkage",
    about: "Access to collateral-free credit and interest subventions for service-based businesses like IT/Consulting.",
    eligibility: "Service sector MSMEs with active Udyam registration and 2+ years of operation in Karnataka.",
    steps: [
      "Obtain Udyam Certificate & Register on MSME Sambandh Portal",
      "Apply for CGTMSE Collateral-Free Credit & 3-Year Projections",
      "Claim Interest Subvention for qualified Service-Sector MSMEs"
    ]
  },
  "Retail": {
    title: "Karnataka MSME - Retail Credit Support",
    about: "Credit support and digital transformation incentives for local retail businesses and small shops.",
    eligibility: "Retail MSMEs in Karnataka with valid trade license and GST registration (if applicable).",
    steps: [
      "Ensure GST/Udyam Certification & Trade License are active",
      "Apply for Mudra Kishore Loan & CGTMSE Credit Guarantee",
      "Onboard with ONDC for Digital Expansion and Govt Incentives"
    ]
  },
  "Trading": {
    title: "Export Incentive Scheme (Vishwa)",
    about: "Incentives for local artisans and traders to export 'Made in Karnataka' products globally.",
    eligibility: "Traders and artisans with an Import-Export Code (IEC) registered in Karnataka.",
    steps: [
      "Obtain IEC Code & Register with Export Promotion Council",
      "Apply for Vishwa Scheme Freight Subsidy & Trade Fair Support",
      "Participate in International Trade Expo via KCTU support"
    ]
  },
  "Other": {
    title: "Prime Minister's Employment Generation (PMEGP)",
    about: "A credit-linked subsidy program for setting up new micro-enterprises in both rural and urban areas.",
    eligibility: "Individuals above 18 years, VIII standard pass, and residing in Karnataka.",
    steps: [
      "Prepare Aadhaar-linked Project Application & Submit via KVIC Portal",
      "Complete Mandatory 10-day EDP Training Program",
      "Pass District Task Force Committee Verification for 15-35% Subsidy"
    ]
  }
};

export async function localFindFunding(data) {
  const industry = data.industry || "Other";
  try {
    const prompt = `Suggest ONE relevant Karnataka government funding scheme for a ${industry} business. 
    Return EXACTLY: 
    SCHEME: [Name] 
    ABOUT: [2-sentence purpose]
    ELIGIBILITY: [3-4 criteria]
    CHECKLIST: [Step 1, Step 2, ...]`;
    const aiResponse = await callGroq(prompt, null);
    
    if (aiResponse && aiResponse.includes("CHECKLIST:")) {
      const parts = aiResponse.split("CHECKLIST:");
      const headerPart = parts[0];
      
      let scheme_title = "Karnataka Govt Scheme";
      let about = "A specialized scheme for industrial growth in Karnataka.";
      let eligibility = "Karnataka-based entity with valid registration.";
      
      if (headerPart.includes("SCHEME:")) {
        scheme_title = headerPart.split("SCHEME:")[1].split("ABOUT:")[0]?.trim() || "Karnataka Scheme";
      }
      if (headerPart.includes("ABOUT:")) {
        about = headerPart.split("ABOUT:")[1].split("ELIGIBILITY:")[0]?.trim() || "";
      }
      if (headerPart.includes("ELIGIBILITY:")) {
        eligibility = headerPart.split("ELIGIBILITY:")[1]?.trim() || "";
      }

      return {
        scheme_title,
        about,
        eligibility,
        checklist_items: parts[1].trim().split(/,|\n/).map(s => s.replace(/^[-*•\d. ]+/, "").trim()).filter(Boolean)
      };
    }
  } catch (e) {
    console.log("Funding AI Error:", e.message);
  }
  
  // High-Quality Local Fallback
  const fallback = REALISTIC_SCHEMES[industry] || REALISTIC_SCHEMES["Other"];
  return {
    scheme_title: fallback.title,
    about: fallback.about,
    eligibility: fallback.eligibility,
    checklist_items: fallback.steps,
    offline_mode: true
  };
}


export async function localGetIssues() {
  return await readStorage(ISSUES_KEY, []);
}

export async function localResolveIssue(ticketId, currentUser) {
  const issues = await readStorage(ISSUES_KEY, []);
  const idx = issues.findIndex(i => i.ticket_id === ticketId);
  if (idx === -1) throw new Error("Issue not found");
  
  const issue = issues[idx];
  const username = currentUser?.username;
  const role = currentUser?.role;

  if (role === "admin" || issue.reported_by === username) {
    issues[idx].status = "Resolved";
    issues[idx].resolved_at = now();
    issues[idx].chat.push({
      sender: "admin",
      senderName: username || "System",
      text: "✅ This issue has been officially marked as RESOLVED. Thank you for your civic contribution.",
      time: now()
    });
    await writeStorage(ISSUES_KEY, issues);
    return { status: "success" };
  }
  throw new Error("You do not have permission to resolve this report.");
}

export async function localPostChatMessage(ticketId, username, role, text) {
  const issues = await readStorage(ISSUES_KEY, []);
  const idx = issues.findIndex(i => i.ticket_id === ticketId);
  if (idx !== -1) {
    issues[idx].chat.push({
      sender: role,
      senderName: username,
      text,
      time: now()
    });
    await writeStorage(ISSUES_KEY, issues);
    return issues[idx].chat;
  }
}

export async function localDeleteIssue(ticketId, currentUser) {
  const issues = await readStorage(ISSUES_KEY, []);
  const issue = issues.find(i => i.ticket_id === ticketId);
  if (currentUser.role === "admin" || issue.reported_by === currentUser.username) {
    const filtered = issues.filter(i => i.ticket_id !== ticketId);
    await writeStorage(ISSUES_KEY, filtered);
    return true;
  }
  throw new Error("You do not have permission to delete this report.");
}

// ── Admin Dashboard Analytics ────────────────────────────────────────────────

export async function localGetAdminStats() {
  const issues = await readStorage(ISSUES_KEY, []);
  
  const stats = {
    total: issues.length,
    resolved: issues.filter(i => i.status === "Resolved").length,
    pending: issues.filter(i => i.status !== "Resolved").length,
    departments: {},
    trends: {},
    hotspots: {}
  };

  issues.forEach(iss => {
    // Dept Load
    stats.departments[iss.agency] = (stats.departments[iss.agency] || 0) + 1;
    
    // Trends (By Date)
    const date = iss.created_at.split("T")[0];
    stats.trends[date] = (stats.trends[date] || 0) + 1;
    
    // Recurring Zones (By Category + Proximity Mock)
    const zoneKey = `${iss.category} Zone`;
    stats.hotspots[zoneKey] = (stats.hotspots[zoneKey] || 0) + 1;
  });

  return stats;
}

export function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}
