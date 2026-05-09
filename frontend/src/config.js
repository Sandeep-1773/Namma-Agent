import { Platform } from "react-native";

// 10.0.2.2 = Android emulator → host machine
// 192.168.137.245 = real Android device on same WiFi → host machine
export const DEFAULT_API_BASE_URL = "http://10.0.2.2:8000";

export const API_BASE_URL =
  (typeof process !== "undefined" && process.env && process.env.EXPO_PUBLIC_API_BASE_URL) ||
  DEFAULT_API_BASE_URL;

export const DEFAULT_COORDS = { latitude: 12.9716, longitude: 77.5946 };
export const REQUEST_TIMEOUT_MS = 9000;

export const DEFAULT_CIVIC_OPTIONS = [
  "Pothole or road damage",
  "Garbage overflow",
  "Streetlight not working",
  "Water leakage",
  "Sewage overflow",
  "Blocked storm drain",
  "Footpath obstruction",
  "Illegal dumping",
  "Traffic signal issue",
  "Electrical hazard",
  "Other",
];

export const DEFAULT_INDUSTRIES = [
  "AI",
  "SaaS",
  "Food Processing",
  "Retail",
  "Manufacturing",
  "Services",
  "AgriTech",
  "HealthTech",
  "Education",
  "Mobility",
  "Climate",
  "Textiles",
  "Trading",
  "Other",
];

export const DEFAULT_STAGES = ["Idea", "Prototype", "MVP", "Revenue", "Scaling", "MSME", "Street Vendor", "Other"];
export const DEFAULT_COMPANY_TYPES = ["Startup", "MSME", "Sole Proprietor", "Partnership", "Private Limited", "SHG", "FPO", "Other"];
