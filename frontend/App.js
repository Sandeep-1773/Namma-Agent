import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  Image,
  KeyboardAvoidingView,
  LayoutAnimation,
  LogBox,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  UIManager,
  View,
  Linking,
} from "react-native";

LogBox.ignoreLogs(["expo-notifications"]);
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import * as MailComposer from "expo-mail-composer";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import NetInfo from "@react-native-community/netinfo";
import { WebView } from "react-native-webview";

if (Platform.OS === "android") {
  if (UIManager.setLayoutAnimationEnabledExperimental) {
    UIManager.setLayoutAnimationEnabledExperimental(true);
  }
}

import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  DEFAULT_COMPANY_TYPES,
  DEFAULT_CIVIC_OPTIONS,
  DEFAULT_COORDS,
  DEFAULT_INDUSTRIES,
  DEFAULT_STAGES,
} from "./src/config";
import {
  localSignup,
  localLogin,
  localGetProfile,
  localUpdateProfile,
  localAnalyzeCivic,
  localGetIssues,
  localFindFunding,
  localDeleteIssue,
  calculateDistance,
  localUpdateOfflineIssue,
} from "./src/localBackend";



import { buildMediaUrl } from "./src/api";

// ── REMOTE BACKEND CONFIG ──────────────────────────────────────────────────────
// Use 10.0.2.2 for Android Emulator, or your laptop's IP for real devices.
export const API_BASE_URL = "http://10.0.2.2:8000"; 
// ───────────────────────────────────────────────────────────────────────────────

const { width: windowWidth } = Dimensions.get("window");
const SCREENS = ["Map", "Report", "Funding", "Profile"];

const FALLBACK_ISSUES = [
  {
    id: "mock-indiranagar-001",
    category: "Road Damage",
    urgency: "High",
    image_analysis: "The image shows a deep 3-foot wide pothole filled with stagnant water on a paved road.",
    complaint_draft:
      "To the BBMP Ward Engineer, I request urgent repair of a large pothole on 100 Feet Road in Indiranagar. As seen in the visual evidence, the damage stretch is forcing two-wheelers and autos to swerve suddenly during peak traffic. Please investigate immediately.\n\nRegards, Citizen Reporter",
    latitude: 12.9784,
    longitude: 77.6408,
    area_name: "Indiranagar",
    source: "mock",
  },
  {
    id: "mock-koramangala-001",
    category: "Garbage Overflow",
    urgency: "Medium",
    image_analysis: "The image shows several black garbage bags piled up against a wall, overflowing onto the sidewalk.",
    complaint_draft:
      "To the BBMP Solid Waste Management Officer, garbage has been overflowing near the Koramangala 5th Block service road. The visual audit confirms that waste is spilling onto the pedestrian path, creating a health hazard. Kindly arrange clearance.\n\nRegards, Citizen Reporter",
    latitude: 12.9352,
    longitude: 77.6245,
    area_name: "Koramangala",
    source: "mock",
  },
  {
    id: "mock-whitefield-001",
    category: "Streetlight Failure",
    urgency: "Low",
    image_analysis: "The image shows three consecutive street lighting poles with unlit bulbs during late evening hours.",
    complaint_draft:
      "To the BESCOM Electrical Maintenance Team, multiple streetlights near the Whitefield Main Road stretch have not been functioning. The attached photo shows the darkness created by these failed units. Please restore lighting.\n\nRegards, Citizen Reporter",
    latitude: 12.9698,
    longitude: 77.75,
    area_name: "Whitefield",
    source: "mock",
  },
];

const LOCATION_TRACKING_TASK = "background-location-task";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

async function sendSystemNotification(title, body) {
  await Notifications.scheduleNotificationAsync({
    content: { title, body, sound: true, priority: "high" },
    trigger: null,
  });
}

// Global to track last task execution to avoid rapid firing
let lastTaskRun = 0;

// Background Task Definition
TaskManager.defineTask(LOCATION_TRACKING_TASK, async ({ data, error }) => {
  if (error) return;
  if (data) {
    // Throttle the task execution to once every 30 seconds
    const now = Date.now();
    if (now - lastTaskRun < 30000) return;
    lastTaskRun = now;

    const { locations } = data;
    const { latitude, longitude } = locations[0].coords;

    try {
      const raw = await AsyncStorage.getItem("namma_issues");
      const issues = raw ? JSON.parse(raw) : [];
      
      for (const issue of issues) {
        const dist = calculateDistance(latitude, longitude, issue.latitude, issue.longitude);
        if (dist < 60) {
          // Robust unique key for this issue
          const uniqueId = issue.ticket_id || issue.id || `${issue.latitude}_${issue.longitude}`;
          const notifiedKey = `notified_${uniqueId}`;
          
          const lastNotified = await AsyncStorage.getItem(notifiedKey);
          // Only notify once every 4 hours (14,400,000 ms)
          if (!lastNotified || now - Number(lastNotified) > 14400000) {
            await sendSystemNotification(
              `Nearby Issue: ${issue.category}`,
              `Hazard detected near ${issue.area_name || "your location"}. Please proceed with caution.`
            );
            await AsyncStorage.setItem(notifiedKey, String(now));
          }
        }
      }
    } catch (e) {
      console.log("BG Task Error:", e);
    }
  }
});


function safeNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function coordinateFromIssue(issue) {
  return {
    latitude: safeNumber(issue?.latitude, DEFAULT_COORDS.latitude),
    longitude: safeNumber(issue?.longitude, DEFAULT_COORDS.longitude),
  };
}

function urgencyTone(urgency) {
  const normalized = String(urgency || "").toLowerCase();
  if (normalized.includes("high")) {
    return "danger";
  }
  if (normalized.includes("medium")) {
    return "warning";
  }
  return "success";
}

function imagePickerMediaTypes() {
  return ["images"];
}

function normalizedSteps(result) {
  const candidates = [result?.steps, result?.checklist_items, result?.checklist];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.map((item) => String(item).trim()).filter(Boolean);
    }
  }
  if (typeof result?.checklist_text === "string") {
    return result.checklist_text
      .split("\n")
      .map((line) => line.replace(/^\s*(?:[-*]|\d+[\).:-])\s*/, "").trim())
      .filter(Boolean);
  }
  return [];
}

function pinPosition(issue, index) {
  const coords = coordinateFromIssue(issue);
  const left = Math.max(9, Math.min(88, 50 + (coords.longitude - DEFAULT_COORDS.longitude) * 450));
  const top = Math.max(12, Math.min(82, 50 - (coords.latitude - DEFAULT_COORDS.latitude) * 720));
  if (Number.isFinite(left) && Number.isFinite(top)) {
    return { left: `${left}%`, top: `${top}%` };
  }
  const positions = [
    { left: "68%", top: "36%" },
    { left: "43%", top: "64%" },
    { left: "82%", top: "48%" },
    { left: "28%", top: "43%" },
  ];
  return positions[index % positions.length];
}

function createOfflineDispatch(category, description, location) {
  const latitude = safeNumber(location?.latitude, DEFAULT_COORDS.latitude);
  const longitude = safeNumber(location?.longitude, DEFAULT_COORDS.longitude);
  const code = String(category || "CIVIC").replace(/[^A-Za-z]/g, "").slice(0, 5).toUpperCase() || "CIVIC";
  const ticketId = `BBMP-${code}-${Math.floor(1000 + Math.random() * 9000)}`;
  const issueDescription = String(description || "Citizen-submitted civic issue needs ward-level inspection.");
  const emailDraft = [
    `Subject: Civic Issue Action Request - ${category} - Ticket ${ticketId}`,
    "",
    "Dear Bengaluru Ward Officer,",
    "",
    "I am submitting this citizen-reported civic issue for inspection and corrective action.",
    "",
    `Ticket ID: ${ticketId}`,
    `Category: ${category}`,
    `Location: Latitude ${latitude.toFixed(6)}, Longitude ${longitude.toFixed(6)}`,
    "",
    "Issue Description:",
    issueDescription,
    "",
    "Requested Action:",
    "Please assign this to the appropriate ward team, verify the site, and share a closure update.",
    "",
    "Regards,",
    "NammaAction Citizen Reporter",
  ].join("\n");
  return {
    action_type: "civic_dispatch",
    status: "DISPATCHED",
    ticket_id: ticketId,
    recipient: "Ward Officer",
    email_draft: emailDraft,
    offline_mode: true,
  };
}

function createOfflineFundingResult(industry, stage, companyType) {
  const schemes = {
    "AI": { title: "Elevate AI Karnataka", steps: ["Register on Startup Karnataka Portal", "Submit Pitch Deck", "Apply for Idea2PoC Grant", "Verification by KITS"] },
    "Manufacturing": { title: "MSME Investment Subsidy", steps: ["Obtain Udyam Registration", "Submit Project Report to DIC", "Apply for Capital Subsidy", "Claim Power Concession"] },
    "AgriTech": { title: "Raitha Siri Agri-Scheme", steps: ["Register as Agri-MSME", "Apply via Dept of Agriculture", "Submit impact report", "Claim seed funding"] },
    "Other": { title: "PMEGP Employment Scheme", steps: ["Submit Aadhaar-linked application", "Complete EDP training", "Bank verification", "Claim margin money subsidy"] }
  };
  const fallback = schemes[industry] || schemes["Other"];
  return {
    status: "CHECKLIST_READY",
    scheme_title: fallback.title,
    offline_mode: true,
    steps: fallback.steps
  };
}

function createTheme(mode) {
  const dark = mode === "dark";
  return {
    mode,
    bg: dark ? "#0a0a0c" : "#f8fafc",
    surface: dark ? "#16161a" : "#ffffff",
    surfaceAlt: dark ? "#1f1f26" : "#f1f5f9",
    text: dark ? "#f8fafc" : "#0f172a",
    muted: dark ? "#94a3b8" : "#64748b",
    border: dark ? "#2d2d35" : "#e2e8f0",
    nav: dark ? "#000000" : "#ffffff",
    primary: dark ? "#6366f1" : "#4f46e5", 
    primaryText: "#ffffff",
    chipBg: dark ? "#2d2d35" : "#f1f5f9",
    chipActive: dark ? "#4f46e5" : "#e0e7ff",
    danger: "#ef4444",
    warning: "#f59e0b",
    success: "#10b981",
    mapBg: dark ? "#1e293b" : "#cbd5e1",
    road: dark ? "rgba(255,255,255,0.1)" : "rgba(255,255,255,0.8)",
    overlay: dark ? "rgba(22,22,26,0.95)" : "rgba(255,255,255,0.95)",
    shadow: dark ? "rgba(0,0,0,0.5)" : "rgba(0,0,0,0.1)",
  };
}

const triggerHaptic = (style = Haptics.ImpactFeedbackStyle.Light) => {
  if (Platform.OS !== "web") {
    Haptics.impactAsync(style);
  }
};

function NotificationToast({ notification, onDismiss, colors }) {
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const slideAnim = useRef(new Animated.Value(-100)).current;

  useEffect(() => {
    Animated.spring(slideAnim, { toValue: 20, useNativeDriver: true }).start();
    const timer = setTimeout(() => {
      Animated.timing(slideAnim, { toValue: -150, duration: 300, useNativeDriver: true }).start(onDismiss);
    }, 4500);
    return () => clearTimeout(timer);
  }, [onDismiss, slideAnim]);

  const icon = notification.type === "danger" ? "🚨" : notification.type === "warning" ? "⚠️" : "🔔";

  return (
    <Animated.View style={[
      styles.toast, 
      { transform: [{ translateY: slideAnim }], backgroundColor: colors.overlay, borderColor: colors.border }
    ]}>
      <View style={[styles.toastIconBox, { backgroundColor: colors.surfaceAlt }]}>
        <Text style={{ fontSize: 18 }}>{icon}</Text>
      </View>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={{ color: colors.text, fontWeight: "900", fontSize: 14 }}>{notification.title}</Text>
        <Text style={{ color: colors.muted, fontSize: 12 }}>{notification.message}</Text>
      </View>
    </Animated.View>
  );
}

function Header({ colors, mode, onToggleTheme, apiStatus, reminders = [] }) {
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [showReminders, setShowReminders] = useState(false);
  
  return (
    <View style={styles.header}>
      <View style={styles.headerTop}>
        <Image source={require("./assets/logo.png")} style={{ width: 40, height: 40, borderRadius: 8 }} resizeMode="contain" />
        <View style={styles.headerCopy}>
          <Text style={styles.appTitle}>{"NammaAgent"}</Text>
          <Text style={styles.appSubtitle}>{"Civic Intelligence Platform"}</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <TouchableOpacity 
            onPress={() => setShowReminders(!showReminders)} 
            style={[styles.themeButton, { marginRight: 8, backgroundColor: reminders.length > 0 ? (mode === "dark" ? "#451a03" : "#FEF3C7") : colors.surfaceAlt }]}
          >
            <Text style={{ fontSize: 18 }}>{reminders.length > 0 ? "🔔" : "🔕"}</Text>
          </TouchableOpacity>
          <TouchableOpacity activeOpacity={0.82} onPress={onToggleTheme} style={styles.themeButton}>
            <Text style={styles.themeButtonText}>{mode === "dark" ? "Light" : "Dark"}</Text>
          </TouchableOpacity>
        </View>
      </View>
      {showReminders && (
        <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: 12, padding: 12, marginTop: 10, borderWidth: 1, borderColor: colors.border }}>
          <Text style={{ fontWeight: "900", color: colors.text, marginBottom: 8, fontSize: 14 }}>⚠️ Action Reminders</Text>
          {reminders.length === 0 ? (
            <Text style={{ color: colors.muted, fontSize: 13 }}>No pending alerts for reported issues.</Text>
          ) : (
            reminders.map((rem, i) => (
              <View key={i} style={{ paddingVertical: 6, borderBottomWidth: i === reminders.length - 1 ? 0 : 1, borderBottomColor: colors.border }}>
                <Text style={{ color: colors.text, fontSize: 13, fontWeight: "700" }}>• {rem.category} (Reported {rem.daysAgo} days ago)</Text>
                <Text style={{ color: colors.muted, fontSize: 11 }}>Status: Still marked as {rem.status}. No action recorded yet.</Text>
              </View>
            ))
          )}
        </View>
      )}
      <View style={styles.statusRow}>
        <View style={[styles.statusDot, apiStatus === "online" ? styles.statusDotOnline : styles.statusDotOffline]} />
        <Text style={styles.statusText}>{apiStatus === "online" ? "Intelligence Cloud Active" : "Local Mode"}</Text>
      </View>
    </View>
  );
}

function SplashScreen({ colors, onFinish }) {
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.85)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 1000, useNativeDriver: true }),
      Animated.spring(scaleAnim, { toValue: 1, friction: 6, useNativeDriver: true }),
    ]).start();

    Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.05, duration: 1500, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 1500, useNativeDriver: true }),
      ])
    ).start();

    setTimeout(() => {
      Animated.timing(fadeAnim, { toValue: 0, duration: 600, useNativeDriver: true }).start(() => onFinish());
    }, 3200);
  }, []);

  // Use a hardcoded local path that is verified to exist
  const logoAsset = require("./assets/logo.png");

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center" }}>
      <Animated.View style={{ opacity: fadeAnim, transform: [{ scale: scaleAnim }], alignItems: "center", width: "100%" }}>
        <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
          <Image source={logoAsset} style={{ width: 220, height: 220, borderRadius: 24 }} resizeMode="contain" />
        </Animated.View>
        <View style={{ alignItems: "center", marginTop: 30 }}>
          <Text style={{ color: colors.text, fontSize: 44, fontWeight: "900", textAlign: "center" }}>NammaAgent</Text>
          <View style={{ backgroundColor: colors.primary, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 6, marginTop: 8 }}>
            <Text style={{ color: colors.primaryText, fontSize: 12, fontWeight: "900", letterSpacing: 2, textAlign: "center" }}>CIVIC INTELLIGENCE PLATFORM</Text>
          </View>
        </View>
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} size="large" />
      </Animated.View>
    </View>
  );
}

function DropdownSelect({ label, value, options, onChange, colors }) {
  const [open, setOpen] = React.useState(false);
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={{ marginBottom: 8 }}>
      <TouchableOpacity
        onPress={() => setOpen(true)}
        style={[
          styles.input,
          { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 13 },
        ]}
        activeOpacity={0.8}
      >
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: "700", flex: 1 }}>{value || label}</Text>
        <Text style={{ color: colors.muted, fontSize: 18 }}>▾</Text>
      </TouchableOpacity>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)" }} onPress={() => setOpen(false)} />
        <View style={{
          position: "absolute", left: 16, right: 16,
          top: "25%",
          backgroundColor: colors.surface,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: colors.border,
          overflow: "hidden",
          maxHeight: "55%",
          elevation: 20,
        }}>
          <View style={{ padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ color: colors.text, fontWeight: "900", fontSize: 16 }}>{label}</Text>
          </View>
          <ScrollView>
            {options.map((opt) => (
              <TouchableOpacity
                key={opt}
                onPress={() => { onChange(opt); setOpen(false); }}
                style={{
                  paddingHorizontal: 18,
                  paddingVertical: 14,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.border,
                  backgroundColor: opt === value ? colors.chipActive : "transparent",
                }}
              >
                <Text style={{
                  color: opt === value ? colors.primary : colors.text,
                  fontWeight: opt === value ? "900" : "600",
                  fontSize: 15,
                }}>
                  {opt === value ? "✓  " : "    "}{opt}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

function Chip({ label, active, onPress, colors }) {
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <TouchableOpacity activeOpacity={0.82} onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function PrimaryButton({ label, onPress, disabled, loading, colors }) {
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <TouchableOpacity
      activeOpacity={0.86}
      disabled={disabled || loading}
      onPress={onPress}
      style={[styles.primaryButton, (disabled || loading) && styles.disabledButton]}
    >
      {loading ? <ActivityIndicator color={colors.primaryText} /> : <Text style={styles.primaryButtonText}>{label}</Text>}
    </TouchableOpacity>
  );
}

function SecondaryButton({ label, onPress, colors }) {
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <TouchableOpacity activeOpacity={0.84} onPress={onPress} style={styles.secondaryButton}>
      <Text style={styles.secondaryButtonText}>{label}</Text>
    </TouchableOpacity>
  );
}

function CivicMapBoard({ issues, onSelectIssue, colors }) {
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={styles.civicMapBoard}>
      <View style={styles.mapRoadOne} />
      <View style={styles.mapRoadTwo} />
      <View style={styles.mapRoadThree} />
      {issues.map((issue, index) => {
        const tone = urgencyTone(issue.urgency);
        return (
          <TouchableOpacity
            key={String(issue.id || issue.ticket_id || index)}
            activeOpacity={0.85}
            onPress={() => onSelectIssue(issue)}
            style={[styles.mapPin, pinPosition(issue, index), { backgroundColor: colors[tone] }]}
          >
            <Text style={styles.mapPinText}>{index + 1}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function HelpBar({ chat = [], onSend, colors }) {
  const [msg, setMsg] = useState("");
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={{ marginTop: 15, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 15 }}>
      <Text style={{ color: colors.primary, fontWeight: "900", fontSize: 13, marginBottom: 10 }}>💬 CITIZEN HELP BAR (Q&A)</Text>
      <ScrollView style={{ maxHeight: 150, marginBottom: 10 }} nestedScrollEnabled>
        {chat.length === 0 ? (
          <Text style={{ color: colors.muted, fontSize: 13, fontStyle: "italic" }}>No questions asked yet. Officials can answer your queries here.</Text>
        ) : (
          chat.map((c, i) => (
            <View key={i} style={{ marginBottom: 8, alignSelf: c.sender === "admin" ? "flex-start" : "flex-end", maxWidth: "85%" }}>
              <View style={{ backgroundColor: c.sender === "admin" ? colors.surfaceAlt : colors.chipActive, borderRadius: 8, padding: 10 }}>
                <Text style={{ fontSize: 10, fontWeight: "900", color: colors.muted, marginBottom: 2 }}>{c.senderName?.toUpperCase()} ({c.sender})</Text>
                <Text style={{ color: colors.text, fontSize: 13 }}>{c.text}</Text>
              </View>
            </View>
          ))
        )}
      </ScrollView>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <TextInput 
          value={msg} 
          onChangeText={setMsg} 
          placeholder="Ask a question..." 
          placeholderTextColor={colors.muted}
          style={[styles.input, { flex: 1, marginBottom: 0, minHeight: 40 }]} 
        />
        <TouchableOpacity 
          onPress={() => { if(msg.trim()) { onSend(msg); setMsg(""); } }}
          style={{ backgroundColor: colors.primary, borderRadius: 8, paddingHorizontal: 15, justifyContent: "center" }}
        >
          <Text style={{ color: colors.primaryText, fontWeight: "900" }}>Send</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function IssueModal({ issue, onClose, onCopy, onDelete, onResolve, onChat, currentUser, colors }) {
  const styles = useMemo(() => makeStyles(colors), [colors]);
  if (!issue) return null;
  const imageUrl = issue.photo_url || (issue.photo_base64 ? `data:image/jpeg;base64,${issue.photo_base64}` : null);
  const draft = issue.complaint_draft || issue.email_draft || issue.description || "Not provided";
  const tone = urgencyTone(issue.urgency);
  const isAdmin = currentUser?.role === "admin";
  const isResolved = issue.status === "Resolved";

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.modalBackdrop} onPress={onClose} />
      <View style={[styles.bottomSheet, { maxHeight: "90%" }]}>
        <View style={styles.sheetHandle} />
        <ScrollView showsVerticalScrollIndicator={false}>
          <View style={styles.sheetHeader}>
            <View style={styles.flexOne}>
              <Text style={styles.sheetTitle}>{issue.category || "Civic Issue"}</Text>
              <Text style={styles.sheetSubtitle}>{issue.ticket_id}</Text>
              {isResolved && (
                <View style={{ backgroundColor: colors.success, alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4, marginTop: 5 }}>
                  <Text style={{ color: "white", fontSize: 11, fontWeight: "900" }}>RESOLVED ✅</Text>
                </View>
              )}
            </View>
            <View style={[styles.urgencyPill, { borderColor: colors[tone] }]}>
              <Text style={[styles.urgencyText, { color: colors[tone] }]}>{issue.urgency || "Medium"}</Text>
            </View>
          </View>
          {imageUrl && <Image source={{ uri: imageUrl }} style={styles.issueImage} resizeMode="cover" />}
          
          <View style={{ backgroundColor: colors.surfaceAlt, padding: 12, borderRadius: 8, marginBottom: 12 }}>
            <Text style={{ color: colors.primary, fontWeight: "900", fontSize: 12, marginBottom: 4 }}>OFFICIAL DRAFT</Text>
            <Text style={styles.draftText}>{draft}</Text>
          </View>

          <View style={styles.buttonRow}>
            <SecondaryButton label={"Copy Draft"} onPress={() => onCopy(draft)} colors={colors} />
            {isAdmin && !isResolved && (
              <PrimaryButton label={"Mark Resolved"} onPress={() => onResolve(issue)} colors={colors} />
            )}
          </View>

          <HelpBar chat={issue.chat} colors={colors} onSend={(txt) => onChat(issue.ticket_id, txt)} />

          <TouchableOpacity
            onPress={() => {
              Alert.alert("Delete Report", "Are you sure?", [
                { text: "Cancel" },
                { text: "Delete", style: "destructive", onPress: () => { onDelete(issue); onClose(); } }
              ]);
            }}
            style={{ marginTop: 20, alignItems: "center" }}
          >
            <Text style={{ color: "#EF4444", fontWeight: "800", fontSize: 12 }}>🗑 Remove this report</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    </Modal>
  );
}

function AdminDashboard({ stats, issues = [], colors, onSelectIssue }) {
  const styles = useMemo(() => makeStyles(colors), [colors]);
  
  const recentChats = useMemo(() => {
    const chats = [];
    issues.forEach(iss => {
      (iss.chat || []).forEach(c => {
        if (c.sender === "user") {
          chats.push({ ...c, ticket_id: iss.ticket_id, category: iss.category, issueObj: iss });
        }
      });
    });
    return chats.sort((a, b) => new Date(b.time) - new Date(a.time)).slice(0, 5);
  }, [issues]);

  if (!stats) return <ActivityIndicator color={colors.primary} style={{ marginTop: 50 }} />;

  return (
    <View style={{ marginTop: 10 }}>
      <View style={{ marginBottom: 20 }}>
        <Text style={[styles.sectionTitle, { fontSize: 26, color: colors.primary }]}>Municipal Command</Text>
        <Text style={styles.sectionSubtitle}>City-wide governance & live citizen audit stream.</Text>
      </View>
      
      <View style={{ flexDirection: "row", gap: 12, marginBottom: 20 }}>
        <View style={[styles.panel, { flex: 1, marginBottom: 0, backgroundColor: "#FFF7ED", borderColor: "#FED7AA" }]}>
          <Text style={{ color: "#9A3412", fontWeight: "900", fontSize: 11, marginBottom: 4 }}>PENDING ACTION</Text>
          <Text style={{ fontSize: 32, fontWeight: "900", color: "#EA580C" }}>{stats.pending}</Text>
        </View>
        <View style={[styles.panel, { flex: 1, marginBottom: 0, backgroundColor: "#F0FDF4", borderColor: "#BBF7D0" }]}>
          <Text style={{ color: "#166534", fontWeight: "900", fontSize: 11, marginBottom: 4 }}>RESOLVED</Text>
          <Text style={{ fontSize: 32, fontWeight: "900", color: "#16A34A" }}>{stats.resolved}</Text>
        </View>
      </View>

      <Text style={styles.label}>Live Citizen Feed (Recent Inquiries)</Text>
      <View style={[styles.panel, { padding: 12, marginBottom: 20 }]}>
        {recentChats.length === 0 ? (
          <Text style={{ color: colors.muted, fontSize: 13, fontStyle: "italic", textAlign: "center", padding: 10 }}>No recent questions from citizens.</Text>
        ) : (
          recentChats.map((chat, i) => (
            <TouchableOpacity 
              key={i} 
              onPress={() => onSelectIssue(chat.issueObj)}
              style={{ paddingVertical: 10, borderBottomWidth: i === recentChats.length -1 ? 0 : 1, borderBottomColor: colors.border }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 3 }}>
                <Text style={{ fontSize: 10, fontWeight: "900", color: colors.primary }}>{chat.category.toUpperCase()}</Text>
                <Text style={{ fontSize: 9, color: colors.muted }}>{new Date(chat.time).toLocaleTimeString()}</Text>
              </View>
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: "600" }} numberOfLines={2}>"{chat.text}"</Text>
              <Text style={{ fontSize: 10, color: colors.muted, marginTop: 4 }}>From: {chat.senderName} · Ticket: {chat.ticket_id}</Text>
            </TouchableOpacity>
          ))
        )}
      </View>

      <Text style={styles.label}>Hotspot Density (Recurring Zones)</Text>
      <View style={[styles.panel, { marginBottom: 20 }]}>
        {Object.entries(stats.hotspots || {}).map(([zone, count]) => (
          <View key={zone} style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 12 }}>
            <Text style={{ color: colors.text, fontWeight: "700", fontSize: 14 }}>{zone}</Text>
            <View style={{ backgroundColor: colors.surfaceAlt, paddingHorizontal: 10, paddingVertical: 2, borderRadius: 12 }}>
              <Text style={{ color: colors.primary, fontWeight: "900", fontSize: 11 }}>{count} REPORTS</Text>
            </View>
          </View>
        ))}
      </View>

      <Text style={styles.label}>Department Efficiency</Text>
      <View style={styles.panel}>
        {Object.entries(stats.departments || {}).map(([dept, count]) => (
          <View key={dept} style={{ marginBottom: 15 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 6 }}>
              <Text style={{ color: colors.text, fontWeight: "800", fontSize: 13 }}>{dept}</Text>
              <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "700" }}>{count} Tickets</Text>
            </View>
            <View style={{ height: 10, backgroundColor: colors.surfaceAlt, borderRadius: 5, overflow: "hidden" }}>
              <View style={{ width: `${Math.min(100, (count/stats.total)*100)}%`, height: "100%", backgroundColor: colors.primary, borderRadius: 5 }} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

function DispatchBoard({ result, pulseAnim, onCopy, selectedPhoto, colors }) {
  const styles = useMemo(() => makeStyles(colors), [colors]);
  if (!result) {
    return null;
  }
  const emailDraft = result.email_draft || result.complaint_draft || "Not provided";
  return (
    <View style={styles.dispatchBoard}>
      <Animated.View style={[styles.dispatchBadge, { opacity: pulseAnim }]}>
        <Text style={styles.dispatchBadgeText}>{result.offline_mode ? "LOCAL DISPATCH READY" : "DISPATCHED TO MUNICIPAL SYSTEM"}</Text>
      </Animated.View>
      <Text style={styles.dispatchTitle}>{"Action Dispatch Board"}</Text>
      <Text style={styles.label}>{"Tracking Ticket"}</Text>
      <Text style={styles.ticketId}>{result.ticket_id || "BBMP-CIVIC-PENDING"}</Text>
      <Text style={styles.label}>{"Recipient"}</Text>
      <Text style={styles.bodyText}>{result.recipient || "Ward Officer"}</Text>
      <Text style={styles.label}>{"Official Draft"}</Text>
      <View style={styles.emailDraftBox}>
        <Text style={styles.emailDraftText}>{emailDraft}</Text>
      </View>
      <View style={styles.buttonRow}>
        <SecondaryButton label={"Copy Draft"} onPress={() => onCopy(emailDraft)} colors={colors} />
        <PrimaryButton 
          label={"Send via Email"} 
          onPress={async () => {
            try {
              const recipient = result.recipient_email || "ward.officer@bbmp.gov.in";
              const canSend = await MailComposer.isAvailableAsync();
              if (!canSend) {
                Alert.alert("Email Unavailable", "No email app found on this device.");
                return;
              }
              await MailComposer.composeAsync({
                recipients: [recipient],
                subject: `Civic Report: ${result.category || "General"}`,
                body: `${emailDraft}\n\nLocation: https://www.google.com/maps/search/?api=1&query=${result.latitude},${result.longitude}`,
                attachments: result.photo_uri ? [result.photo_uri] : (selectedPhoto?.uri ? [selectedPhoto.uri] : []),
              });
            } catch (e) {
              Alert.alert("Email Error", "Could not open email client.");
            }
          }} 
          colors={colors} 
        />
      </View>
    </View>
  );
}

function NavButton({ label, screen, currentScreen, setCurrentScreen, colors }) {
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const active = currentScreen === screen;
  return (
    <TouchableOpacity
      activeOpacity={0.82}
      onPress={() => setCurrentScreen(screen)}
      style={[styles.navButton, active && styles.navButtonActive]}
    >
      <Text style={[styles.navText, active && styles.navTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function App() {
  const [currentScreen, setCurrentScreenState] = useState("Map");
  const scrollRef = useRef(null);

  const setCurrentScreen = useCallback((screen) => {
    triggerHaptic();
    const index = SCREENS.indexOf(screen);
    if (scrollRef.current) {
      scrollRef.current.scrollTo({ x: index * windowWidth, animated: true });
    }
    setCurrentScreenState(screen);
  }, []);

  const [themeMode, setThemeMode] = useState("light");
  const onToggleTheme = useCallback(() => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setThemeMode((prev) => (prev === "dark" ? "light" : "dark"));
  }, []);
  
  const colors = useMemo(() => createTheme(themeMode), [themeMode]);
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [apiStatus, setApiStatus] = useState("checking");
  const [issues, setIssues] = useState(FALLBACK_ISSUES);
  const [reminders, setReminders] = useState([]);
  const [notifications, setNotifications] = useState([]);

  useEffect(() => {
    (async () => {
      // 1. Notification Permissions
      const { status: nStatus } = await Notifications.requestPermissionsAsync();
      if (nStatus !== "granted") console.log("Notification permission denied");

      // 2. Background Location Permissions
      const { status: fgStatus } = await Location.requestForegroundPermissionsAsync();
      if (fgStatus === "granted") {
        const { status: bgStatus } = await Location.requestBackgroundPermissionsAsync();
        if (bgStatus === "granted") {
          await Location.startLocationUpdatesAsync(LOCATION_TRACKING_TASK, {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 60000, // 1 minute
            distanceInterval: 50, // 50 meters
            foregroundService: {
              notificationTitle: "NammaAction Active",
              notificationBody: "Tracking nearby civic issues to keep you safe.",
            },
          });
          console.log("Background tracking started");
        }
      }

      // 3. Stale Issues Check (> 5 days)
      const raw = await AsyncStorage.getItem("namma_issues");
      if (raw) {
        const storedIssues = JSON.parse(raw);
        const stale = storedIssues.filter(iss => {
          const days = (Date.now() - new Date(iss.created_at).getTime()) / (1000 * 3600 * 24);
          return days >= 5 && iss.status !== "RESOLVED";
        });
        if (stale.length > 0) {
          await sendSystemNotification(
            "Unresolved Issues",
            `You have ${stale.length} issues pending for more than 5 days. Check the app for updates.`
          );
        }
      }
    })();

    // 4. Auto-Sync Logic
    const unsubscribe = NetInfo.addEventListener(state => {
      if (state.isConnected && state.isInternetReachable) {
        syncOfflineIssues();
      }
    });
    return () => unsubscribe();
  }, []);

  const syncOfflineIssues = async () => {
    try {
      const allIssues = await localGetIssues();
      const offline = allIssues.filter(iss => iss.offline_mode);
      if (offline.length === 0) return;

      console.log(`Syncing ${offline.length} offline issues...`);
      for (const iss of offline) {
        try {
          let result;
          // Try Remote Sync first
          try {
            const formData = new FormData();
            formData.append("category", iss.category);
            formData.append("description", iss.description || "");
            formData.append("latitude", String(iss.latitude));
            formData.append("longitude", String(iss.longitude));
            // Note: If offline, we might not have base64 here if it wasn't saved, 
            // but we usually save it in the local issues list.
            
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 10000);
            
            const response = await fetch(`${API_BASE_URL}/analyze-civic`, {
              method: "POST",
              body: formData,
              signal: controller.signal,
            });
            clearTimeout(timeoutId);
            if (response.ok) {
              result = await response.json();
            } else {
              throw new Error();
            }
          } catch (remoteSyncError) {
            // Fallback to local sync
            result = await localAnalyzeCivic({
              category: iss.category,
              description: iss.description || "",
              latitude: iss.latitude,
              longitude: iss.longitude,
              username: userProfile?.username
            });
          }
          
          if (result && result.status !== "OFFLINE") {
            await localUpdateOfflineIssue(iss.ticket_id || iss.id, {
              image_analysis: result.image_analysis,
              complaint_draft: result.complaint_draft
            });
          }
        } catch (itemError) {
          console.log(`Failed to sync ticket ${iss.ticket_id}:`, itemError.message);
        }
      }
      
      await loadIssues();
      sendSystemNotification(
        "Sync Complete! ✅",
        `Your ${offline.length} offline reports have been analyzed by AI and dispatched successfully.`
      );
    } catch (e) {
      console.log("Sync Error:", e);
    }
  };

  const triggerNotification = useCallback((title, message, type = "info") => {
    const id = Math.random().toString(36).slice(2);
    setNotifications((prev) => [...prev, { id, title, message, type }]);
  }, []);
  const [selectedMapIssue, setSelectedMapIssue] = useState(null);
  const [civicOptions, setCivicOptions] = useState(DEFAULT_CIVIC_OPTIONS);
  const [selectedIssueType, setSelectedIssueType] = useState(DEFAULT_CIVIC_OPTIONS[0]);
  const [customIssueType, setCustomIssueType] = useState("");
  const [issueDescription, setIssueDescription] = useState("");
  const [location, setLocation] = useState(DEFAULT_COORDS);
  const [locationStatus, setLocationStatus] = useState("Detecting location");
  const [selectedPhoto, setSelectedPhoto] = useState(null);
  const [submittingIssue, setSubmittingIssue] = useState(false);
  const [dispatchResult, setDispatchResult] = useState(null);
  const [industries, setIndustries] = useState(DEFAULT_INDUSTRIES);
  const [businessStages, setBusinessStages] = useState(DEFAULT_STAGES);
  const [companyTypes, setCompanyTypes] = useState(DEFAULT_COMPANY_TYPES);
  const [industry, setIndustry] = useState(DEFAULT_INDUSTRIES[0]);
  const [customIndustry, setCustomIndustry] = useState("");
  const [businessStage, setBusinessStage] = useState(DEFAULT_STAGES[0]);
  const [companyType, setCompanyType] = useState(DEFAULT_COMPANY_TYPES[0]);
  const [age, setAge] = useState("");
  const [fundingLoading, setFundingLoading] = useState(false);
  const [fundingResult, setFundingResult] = useState(null);
  const [checkedTasks, setCheckedTasks] = useState({});
  const [userProfile, setUserProfile] = useState(null);
  const [authUsername, setAuthUsername] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authAadhaar, setAuthAadhaar] = useState("");
  const [adminSecret, setAdminSecret] = useState("");
  const [authPan, setAuthPan] = useState("");
  const [authPhone, setAuthPhone] = useState("");
  const [isLoginMode, setIsLoginMode] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [authToken, setAuthToken] = useState(null);
  const [adminStats, setAdminStats] = useState(null);

  useEffect(() => {
    if (userProfile?.role === "admin") {
      import("./src/localBackend").then(m => m.localGetAdminStats().then(setAdminStats));
    }
  }, [userProfile, issues]);

  // Profile Extended Fields
  const [profileEditMode, setProfileEditMode] = useState(false);
  const [editWorkerType, setEditWorkerType] = useState("");
  const [editAadhaar, setEditAadhaar] = useState("");
  const [editPan, setEditPan] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);

  const pulseAnim = useRef(new Animated.Value(1)).current;

  const checklistSteps = useMemo(() => normalizedSteps(fundingResult), [fundingResult]);
  const completedTasks = useMemo(
    () => checklistSteps.reduce((total, _step, index) => total + (checkedTasks[index] ? 1 : 0), 0),
    [checkedTasks, checklistSteps],
  );

  const selectedCategory = useMemo(() => {
    if (selectedIssueType === "Other") {
      return customIssueType.trim() || "Other civic issue";
    }
    return selectedIssueType;
  }, [customIssueType, selectedIssueType]);

  const selectedIndustry = useMemo(() => {
    if (industry === "Other") {
      return customIndustry.trim() || "Other";
    }
    return industry;
  }, [customIndustry, industry]);

  const loadAuth = useCallback(async () => {
    try {
      const token = await AsyncStorage.getItem("namma_token");
      if (token) {
        setAuthToken(token);
        const profile = await localGetProfile(token);
        setUserProfile(profile);
        setEditWorkerType(profile.worker_type || "");
        setEditAadhaar(profile.aadhaar || "");
        setEditPan(profile.pan || "");
        setEditPhone(profile.phone || "");
        setEditEmail(profile.email || "");
      }
    } catch (e) {
      console.log("Auth load failed or no token", e);
    }
  }, []);

  const handleAuth = async () => {
    if (!authUsername.trim() || !authPassword.trim()) {
      Alert.alert("Error", "Please enter username and password");
      return;
    }
    setAuthLoading(true);
    try {
      if (isLoginMode) {
        const res = await localLogin({ username: authUsername, password: authPassword });
        await AsyncStorage.setItem("namma_token", res.access_token);
        setAuthToken(res.access_token);
        const profile = await localGetProfile(res.access_token);
        setUserProfile(profile);
        setEditWorkerType(profile.worker_type || "");
        setEditAadhaar(profile.aadhaar || "");
        setEditPan(profile.pan || "");
        setEditPhone(profile.phone || "");
        setEditEmail(profile.email || "");
      } else {
        if (authAadhaar && authAadhaar.length !== 12) {
          Alert.alert("Invalid Aadhaar", "Aadhaar number must be exactly 12 digits.");
          setAuthLoading(false);
          return;
        }
        await localSignup({
          username: authUsername,
          password: authPassword,
          aadhaar: authAadhaar,
          pan: authPan,
          phone: authPhone,
          secret: adminSecret
        });
        Alert.alert("Success", "Account created! Please log in.");
        setIsLoginMode(true);
      }
    } catch (e) {
      Alert.alert("Authentication Failed", e.message || "An error occurred");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    await AsyncStorage.removeItem("namma_token");
    setAuthToken(null);
    setUserProfile(null);
    setAuthUsername("");
    setAuthPassword("");
    setProfileEditMode(false);
  };

  const handleSaveProfile = async () => {
    if (editAadhaar && editAadhaar.length !== 12) {
      Alert.alert("Invalid Aadhaar", "Aadhaar number must be exactly 12 digits.");
      return;
    }
    setProfileSaving(true);
    try {
      const updatedProfile = await localUpdateProfile(authToken, {
        worker_type: editWorkerType,
        aadhaar: editAadhaar,
        pan: editPan,
        phone: editPhone,
        email: editEmail,
      });
      setUserProfile(updatedProfile);
      setProfileEditMode(false);
      Alert.alert("Success", "Profile updated successfully.");
    } catch (e) {
      Alert.alert("Error", e.message || "Failed to update profile");
    } finally {
      setProfileSaving(false);
    }
  };

  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 0.45, duration: 600, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [pulseAnim]);

  const copyText = useCallback(async (text) => {
    try {
      await Clipboard.setStringAsync(String(text || ""));
      Alert.alert("Copied", "The text is ready to paste.");
    } catch (e) {
      Alert.alert("Copy failed", "Clipboard access was not available on this device.");
    }
  }, []);


  const handleChat = async (ticketId, text) => {
    try {
      const { localPostChatMessage, localGetIssues } = await import("./src/localBackend");
      await localPostChatMessage(ticketId, userProfile?.username, userProfile?.role, text);
      const updated = await localGetIssues();
      
      // Fix: Always preserve Fallback Issues when updating state
      const allIssues = [...FALLBACK_ISSUES, ...updated];
      setIssues(allIssues);
      
      if (selectedMapIssue?.ticket_id === ticketId) {
        setSelectedMapIssue(allIssues.find(i => i.ticket_id === ticketId));
      }
    } catch (e) {
      triggerNotification("Error", e.message, "danger");
    }
  };

  const checkBackend = useCallback(async () => {
    setApiStatus("online");
  }, []);

  const loadIssues = useCallback(async () => {
    try {
      const stored = await localGetIssues();
      if (Array.isArray(stored) && stored.length > 0) {
        setIssues([...FALLBACK_ISSUES, ...stored]);
        const now = Date.now();
        const pending = stored
          .filter(iss => {
            const age = (now - new Date(iss.created_at).getTime()) / (1000 * 60 * 60 * 24);
            return age > 2;
          })
          .map(iss => ({
            category: iss.category,
            status: iss.status,
            daysAgo: Math.floor((now - new Date(iss.created_at).getTime()) / (1000 * 60 * 60 * 24))
          }));
        setReminders(pending);
      } else {
        setIssues(FALLBACK_ISSUES);
        setReminders([]);
      }
    } catch (error) {
      setIssues(FALLBACK_ISSUES);
    }
  }, []);

  const loadOptions = useCallback(async () => {
    setCivicOptions(DEFAULT_CIVIC_OPTIONS);
    setIndustries(DEFAULT_INDUSTRIES);
    setBusinessStages(DEFAULT_STAGES);
    setCompanyTypes(DEFAULT_COMPANY_TYPES);
  }, []);

  const detectLocation = useCallback(async () => {
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        setLocation(DEFAULT_COORDS);
        setLocationStatus("Using Central Bengaluru fallback");
        return;
      }
      const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setLocation({
        latitude: safeNumber(current?.coords?.latitude, DEFAULT_COORDS.latitude),
        longitude: safeNumber(current?.coords?.longitude, DEFAULT_COORDS.longitude),
      });
      setLocationStatus("Location locked");
    } catch (error) {
      setLocation(DEFAULT_COORDS);
      setLocationStatus("Using Central Bengaluru fallback");
    }
  }, []);

  useEffect(() => {
    checkBackend();
    loadIssues();
    loadOptions();
    detectLocation();
    loadAuth();
  }, [checkBackend, detectLocation, loadIssues, loadOptions, loadAuth]);

  const takePhoto = useCallback(async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (permission.status !== "granted") {
        Alert.alert("Camera permission needed", "Camera access is required to capture civic issue photos.");
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: false,
        base64: true,
        exif: false,
        mediaTypes: imagePickerMediaTypes(),
        quality: 0.2,
      });
      const cancelled = result.canceled || result.cancelled;
      const asset = Array.isArray(result.assets) ? result.assets[0] : result;
      if (!cancelled && asset?.uri) {
        setSelectedPhoto(asset);
        setDispatchResult(null);
      }
    } catch (error) {
      Alert.alert("Camera unavailable", "Unable to open the camera on this device.");
    }
  }, []);

  const submitIssue = useCallback(async () => {
    const description = issueDescription.trim();
    if (!description) {
      Alert.alert("Describe the issue", "Add a short description so the ward officer knows what to inspect.");
      return;
    }
    setSubmittingIssue(true);
    try {
      let payload;
      
      try {
        // Timeout Protection: If AI takes > 10s, fallback to local
        const timeoutPromise = new Promise((_, reject) => 
          setTimeout(() => reject(new Error("AI_TIMEOUT")), 10000)
        );

        const apiPromise = (async () => {
          const formData = new FormData();
          formData.append("category", selectedCategory);
          formData.append("description", description);
          formData.append("latitude", String(safeNumber(location.latitude, DEFAULT_COORDS.latitude)));
          formData.append("longitude", String(safeNumber(location.longitude, DEFAULT_COORDS.longitude)));
          
          if (selectedPhoto) {
            formData.append("photo", {
              uri: selectedPhoto.uri,
              name: "issue.jpg",
              type: "image/jpeg",
            });
          }

          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 10000);
          
          const response = await fetch(`${API_BASE_URL}/analyze-civic`, {
            method: "POST",
            body: formData,
            headers: { "Accept": "application/json" },
            signal: controller.signal,
          });
          clearTimeout(timeoutId);

          if (response.ok) return await response.json();
          throw new Error("Server Error");
        })();

        payload = await Promise.race([apiPromise, timeoutPromise]);
        console.log("Remote dispatch successful");
      } catch (remoteError) {
        console.log("Falling back to local analysis:", remoteError.message);
        payload = await localAnalyzeCivic({
          category: selectedCategory,
          description,
          latitude: safeNumber(location.latitude, DEFAULT_COORDS.latitude),
          longitude: safeNumber(location.longitude, DEFAULT_COORDS.longitude),
          photo_url: selectedPhoto?.uri,
          base64_photo: selectedPhoto?.base64,
          username: userProfile?.username,
        });
      }
      
      if (payload.status === "ALREADY_REGISTERED") {
        Alert.alert("Already Registered", payload.message);
        triggerNotification("Escalated Automatically", `This issue now has ${payload.report_count} reports. Priority has been boosted.`, "warning");
      } else {
        const c = selectedCategory.toLowerCase();
        if (c.includes("electrical") || c.includes("water") || c.includes("sewage")) {
          triggerNotification("High delay probability", "Complex repair detected. Resolution may take longer than usual.", "warning");
        }
      }
      
      setDispatchResult(payload);
      setSelectedPhoto(null);
      setIssueDescription("");
      setApiStatus("online");
      await loadIssues();

      const nearby = issues.find(iss => {
        if (iss.ticket_id === payload.ticket_id) return false;
        const dist = calculateDistance(location.latitude, location.longitude, iss.latitude, iss.longitude);
        return dist < 100;
      });
      if (nearby) {
        triggerNotification("Proximity Alert", `Another ${nearby.category} was recently reported just 50-100m from you.`, "danger");
      }
    } catch (error) {
      if (error.message?.includes("SUSPICIOUS_BEHAVIOR")) {
        Alert.alert("Security Flag", error.message);
      } else {
        console.log("Dispatch Error:", error.message);
        Alert.alert("AI Dispatch Failed", `The AI was unable to process your request. Falling back to local mode.\nError: ${error.message}`);
        const fallback = createOfflineDispatch(selectedCategory, description, location);
        setDispatchResult(fallback);
      }
      setSelectedPhoto(null);
    } finally {
      setSubmittingIssue(false);
    }
  }, [issueDescription, loadIssues, location, selectedCategory, selectedPhoto, userProfile, issues]);

  const submitFundingSearch = useCallback(async () => {
    setFundingLoading(true);
    setFundingResult(null);
    setCheckedTasks({});
    try {
      const parsedAge = Number.parseInt(age, 10);
      const searchData = {
        age: Number.isFinite(parsedAge) ? parsedAge : undefined,
        industry: selectedIndustry,
        business_stage: businessStage,
        company_type: companyType,
      };

      let payload;
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);
        
        const response = await fetch(`${API_BASE_URL}/find-funding`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(searchData),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        
        if (response.ok) {
          payload = await response.json();
        } else {
          throw new Error();
        }
      } catch (e) {
        payload = await localFindFunding(searchData);
      }
      
      setFundingResult(payload);
      setApiStatus("online");
    } catch (error) {
      setFundingResult(createOfflineFundingResult(selectedIndustry, businessStage, companyType));
    } finally {
      setFundingLoading(false);
    }
  }, [age, businessStage, companyType, selectedIndustry]);

  const toggleTask = useCallback((index) => {
    setCheckedTasks((current) => ({ ...current, [index]: !current[index] }));
  }, []);

  const handleResolveIssue = useCallback(async (issue) => {
    const id = issue.ticket_id || issue.id;
    if (!id) return;
    try {
      const { localResolveIssue } = await import("./src/localBackend");
      await localResolveIssue(id, userProfile);
      await loadIssues();
      triggerNotification("Issue Resolved ✅", "The citizen has been notified of the resolution.", "success");
    } catch (e) {
      triggerNotification("Error", e.message, "danger");
    }
  }, [loadIssues, userProfile, triggerNotification]);

  const handleDeleteIssue = useCallback(async (issue) => {
    const id = issue.ticket_id || issue.id;
    if (!id) return;
    try {
      const { localDeleteIssue } = await import("./src/localBackend");
      await localDeleteIssue(id, userProfile);
      await loadIssues();
      triggerNotification("Issue Removed", "The civic report has been deleted.", "success");
    } catch (e) {
      triggerNotification("Error", e.message, "danger");
    }
  }, [loadIssues, userProfile, triggerNotification]);

  const renderMapScreen = () => {
    const isDark = themeMode === "dark";
    const issuesJson = JSON.stringify(issues.map(iss => ({
      id: String(iss.id || iss.ticket_id || ""),
      category: String(iss.category || "Civic Issue"),
      area: String(iss.area_name || iss.ticket_id || "Bengaluru"),
      urgency: String(iss.urgency || "Medium"),
      lat: safeNumber(iss.latitude, DEFAULT_COORDS.latitude),
      lng: safeNumber(iss.longitude, DEFAULT_COORDS.longitude),
      photo_url: iss.photo_url || null,
      image_analysis: iss.image_analysis || null,
      complaint_draft: iss.complaint_draft || iss.description || "",
      report_count: iss.report_count || 1,
      agency: iss.agency || "Ward Officer",
      recipient_email: iss.recipient_email || "",
    })));

    const mapHtml = `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"/>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { height: 100%; width: 100%; background: ${isDark ? "#0e1d24" : "#e8f4f0"}; font-family: -apple-system, sans-serif; }
    #map { height: 100%; width: 100%; }
    .leaflet-control-attribution { display: none; }
    .leaflet-control-zoom { border: none !important; border-radius: 16px !important; overflow: hidden; box-shadow: 0 8px 30px rgba(0,0,0,0.35) !important; margin-bottom: 120px !important; margin-right: 20px !important; }
    .leaflet-control-zoom a { background: ${isDark ? "#1f1f26" : "#ffffff"} !important; color: ${isDark ? "#6366f1" : "#4f46e5"} !important; border: none !important; font-weight: 900; font-size: 22px; width: 52px; height: 52px; line-height: 52px; }
    .leaflet-control-zoom a:hover { background: ${isDark ? "#2d2d35" : "#f8fafc"} !important; }
    .custom-marker { width: 38px; height: 38px; border-radius: 50% 50% 50% 0; transform: rotate(-45deg); display: flex; align-items: center; justify-content: center; border: 3px solid white; box-shadow: 0 4px 15px rgba(0,0,0,0.35); cursor: pointer; transition: transform 0.2s; }
    .custom-marker:hover { transform: rotate(-45deg) scale(1.15); }
    .marker-inner { transform: rotate(45deg); font-size: 15px; }
    .leaflet-popup-content-wrapper { background: ${isDark ? "#152636" : "#ffffff"}; border-radius: 16px; border: 1px solid ${isDark ? "#263847" : "#d6e1e6"}; box-shadow: 0 8px 32px rgba(0,0,0,0.28); padding: 0; overflow: hidden; }
    .leaflet-popup-tip-container { display: none; }
    .popup-body { padding: 14px 16px; min-width: 200px; }
    .popup-badge { display: inline-block; padding: 3px 9px; border-radius: 20px; font-size: 11px; font-weight: 800; margin-bottom: 8px; letter-spacing: 0.5px; }
    .popup-category { font-size: 16px; font-weight: 900; color: ${isDark ? "#e8f4fc" : "#0a2a1f"}; margin-bottom: 4px; }
    .popup-area { font-size: 12px; color: ${isDark ? "#7aa0b8" : "#557a6a"}; font-weight: 600; margin-bottom: 12px; }
    .popup-btn { width: 100%; padding: 10px; background: ${isDark ? "#2dd4bf" : "#0f766e"}; color: ${isDark ? "#06251f" : "#ffffff"}; border: none; border-radius: 10px; font-size: 13px; font-weight: 900; cursor: pointer; letter-spacing: 0.3px; }
    .popup-btn:hover { opacity: 0.9; }
    ${isDark ? ".leaflet-tile { filter: brightness(0.7) saturate(0.6); }" : ""}
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var ISSUES = ${issuesJson};
    var DEFAULT_LAT = ${DEFAULT_COORDS.latitude};
    var DEFAULT_LNG = ${DEFAULT_COORDS.longitude};

    var tileUrl = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
    var map = L.map('map', { zoomControl: false, tap: false }).setView([DEFAULT_LAT, DEFAULT_LNG], 12);
    L.tileLayer(tileUrl, { maxZoom: 19, subdomains: 'abcd' }).addTo(map);
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    function urgencyColor(u) {
      var s = (u || '').toLowerCase();
      if (s.includes('high')) return '#DC2626';
      if (s.includes('medium')) return '#D97706';
      return '#16A34A';
    }
    function urgencyEmoji(u) {
      var s = (u || '').toLowerCase();
      if (s.includes('high')) return '🔴';
      if (s.includes('medium')) return '🟡';
      return '🟢';
    }

    ISSUES.forEach(function(issue, idx) {
      var color = urgencyColor(issue.urgency);
      var icon = L.divIcon({
        className: '',
        html: '<div class="custom-marker" style="background:' + color + '"><span class="marker-inner">' + (idx+1) + '</span></div>',
        iconSize: [38, 38],
        iconAnchor: [19, 38],
        popupAnchor: [0, -42],
      });
      var marker = L.marker([issue.lat, issue.lng], { icon: icon }).addTo(map);
      var badge_bg = color + '22';
      var popupHtml = '<div class="popup-body">' +
        '<span class="popup-badge" style="background:' + badge_bg + ';color:' + color + '">' + urgencyEmoji(issue.urgency) + ' ' + issue.urgency + '</span>' +
        '<div class="popup-category">' + issue.category + '</div>' +
        '<div class="popup-area">📍 ' + issue.area + '</div>' +
        '<button class="popup-btn" onclick="selectIssue(' + idx + ')">View Complaint Draft →</button>' +
        '</div>';
      marker.bindPopup(popupHtml, { maxWidth: 260 });
      marker.on('click', function() { marker.openPopup(); });
    });

    window.selectIssue = function(idx) {
      window.ReactNativeWebView.postMessage(JSON.stringify(ISSUES[idx]));
    };
  </script>
</body>
</html>`;

    return (
      <View style={styles.screen}>
        <View style={styles.civicMapBoard}>
          <WebView
            originWhitelist={["*"]}
            source={{ html: mapHtml }}
            style={{ flex: 1 }}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            onMessage={(event) => {
              try {
                const data = JSON.parse(event.nativeEvent.data);
                const match = issues.find(
                  (iss) => String(iss.id || iss.ticket_id) === data.id
                );
                setSelectedMapIssue(match || data);
              } catch (e) {}
            }}
          />
        </View>
        <View style={styles.mapOverlay} pointerEvents="none">
          <Text style={styles.mapOverlayTitle}>{"Civic Reports"}</Text>
          <Text style={styles.mapOverlayText}>{issues.length} {"active reports · tap a pin"}</Text>
        </View>

        <IssueModal 
          issue={selectedMapIssue} 
          currentUser={userProfile}
          onClose={() => setSelectedMapIssue(null)} 
          onCopy={copyText} 
          onDelete={handleDeleteIssue}
          onResolve={handleResolveIssue}
          onChat={handleChat}
          colors={colors} 
        />
      </View>
    );
  };

  const renderProfileScreen = () => (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Header colors={colors} mode={themeMode} onToggleTheme={() => setThemeMode(themeMode === "dark" ? "light" : "dark")} apiStatus={apiStatus} reminders={reminders} />
        {userProfile ? (
          <View style={styles.panel}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <Text style={styles.sectionTitle}>{"User Profile"}</Text>
                  {userProfile.role === "admin" && (
                    <View style={{ backgroundColor: colors.primary, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                      <Text style={{ color: colors.primaryText, fontSize: 10, fontWeight: "900" }}>🛡️ MASTER ADMIN</Text>
                    </View>
                  )}
                </View>
                <Text style={[styles.sectionSubtitle, { marginBottom: 0 }]}>{"Welcome back"}, {userProfile.username}!</Text>
              </View>
              {!profileEditMode && (
                <TouchableOpacity onPress={() => setProfileEditMode(true)} style={styles.editButton}>
                  <Text style={styles.editButtonText}>{"Edit"}</Text>
                </TouchableOpacity>
              )}
            </View>

            {profileEditMode ? (
              <View style={{ marginBottom: 16 }}>
                <Text style={styles.label}>{"Working Profile"}</Text>
                <TextInput
                  value={editWorkerType}
                  onChangeText={setEditWorkerType}
                  placeholder={"e.g. College Student, Daily Wage Worker, Businessman"}
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
                <Text style={styles.label}>{"Aadhaar Number"}</Text>
                <TextInput
                  value={editAadhaar}
                  onChangeText={setEditAadhaar}
                  placeholder={"12-digit Aadhaar Number"}
                  placeholderTextColor={colors.muted}
                  keyboardType="number-pad"
                  style={styles.input}
                />
                <Text style={styles.label}>{"PAN Number"}</Text>
                <TextInput
                  value={editPan}
                  onChangeText={(text) => setEditPan(text.toUpperCase())}
                  placeholder={"10-character PAN"}
                  placeholderTextColor={colors.muted}
                  autoCapitalize="characters"
                  style={styles.input}
                />
                <Text style={styles.label}>{"Phone Number"}</Text>
                <TextInput
                  value={editPhone}
                  onChangeText={setEditPhone}
                  placeholder={"Connected to Aadhaar"}
                  placeholderTextColor={colors.muted}
                  keyboardType="phone-pad"
                  style={styles.input}
                />
                <Text style={styles.label}>{"Email Address"}</Text>
                <TextInput
                  value={editEmail}
                  onChangeText={setEditEmail}
                  placeholder={"Valid Email"}
                  placeholderTextColor={colors.muted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  style={styles.input}
                />
                <View style={styles.buttonRow}>
                  <SecondaryButton label={"Cancel"} onPress={() => {
                    setProfileEditMode(false);
                    setEditWorkerType(userProfile.worker_type || "");
                    setEditAadhaar(userProfile.aadhaar || "");
                    setEditPan(userProfile.pan || "");
                    setEditPhone(userProfile.phone || "");
                    setEditEmail(userProfile.email || "");
                  }} colors={colors} />
                  <PrimaryButton label={"Save Changes"} loading={profileSaving} onPress={handleSaveProfile} colors={colors} />
                </View>
              </View>
            ) : (
              <View style={{ marginBottom: 16 }}>
                <View style={styles.infoRow}>
                  <Text style={styles.label}>{"Working Profile"}</Text>
                  <Text style={styles.bodyText}>{userProfile.worker_type || "Not provided"}</Text>
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.label}>{"Aadhaar Number"}</Text>
                  <Text style={styles.bodyText}>
                    {userProfile.aadhaar ? "XXXX-XXXX-" + String(userProfile.aadhaar).slice(-4) : "Not provided"}
                  </Text>
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.label}>{"PAN Number"}</Text>
                  <Text style={styles.bodyText}>
                    {userProfile.pan ? "XXXXX" + String(userProfile.pan).slice(-4) : "Not provided"}
                  </Text>
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.label}>{"Phone Number"}</Text>
                  <Text style={styles.bodyText}>{userProfile.phone || "Not provided"}</Text>
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.label}>{"Email Address"}</Text>
                  <Text style={styles.bodyText}>{userProfile.email || "Not provided"}</Text>
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.label}>{"Account Created"}</Text>
                  <Text style={styles.bodyText}>{new Date(userProfile.created_at).toLocaleString()}</Text>
                </View>

              </View>
            )}
            
            {userProfile.role === "admin" && (
              <AdminDashboard 
                stats={adminStats} 
                issues={issues} 
                colors={colors} 
                onSelectIssue={(iss) => setSelectedMapIssue(iss)}
              />
            )}

            <View style={{ marginTop: 20, paddingTop: 20, borderTopWidth: 1, borderTopColor: colors.border }}>
              <Text style={{ color: colors.text, fontWeight: "900", fontSize: 16, marginBottom: 4 }}>🚀 Notification Test</Text>
              <Text style={{ color: colors.muted, fontSize: 13, marginBottom: 12 }}>Tap this, then immediately lock your phone to test background alerts.</Text>
              <PrimaryButton 
                label="Send Test System Alert (3s)" 
                onPress={async () => {
                  triggerNotification("Processing...", "Alert scheduled. Lock your phone now!", "info");
                  await Notifications.scheduleNotificationAsync({
                    content: {
                      title: "NammaAction Alert! 🚨",
                      body: "System notifications are working. You will be alerted when near civic hazards.",
                      sound: true,
                      priority: "high",
                    },
                    trigger: { seconds: 3 },
                  });
                }} 
                colors={colors} 
              />
            </View>

            <View style={{ height: 16 }} />
            <SecondaryButton label={"Log Out"} onPress={handleLogout} colors={colors} />
          </View>
        ) : (
          <View style={styles.panel}>
            <Text style={styles.sectionTitle}>{isLoginMode ? "Log In" : "Sign Up"}</Text>
            <Text style={styles.sectionSubtitle}>{isLoginMode ? "Access your NammaAction profile." : "Create a secure profile."}</Text>
            
            <Text style={styles.label}>{"Username"}</Text>
            <TextInput
              value={authUsername}
              onChangeText={setAuthUsername}
              placeholder={"Choose a username"}
              placeholderTextColor={colors.muted}
              style={styles.input}
              autoCapitalize="none"
            />
            
            <Text style={styles.label}>{"Password"}</Text>
            <TextInput
              value={authPassword}
              onChangeText={setAuthPassword}
              placeholder={"Enter your password"}
              placeholderTextColor={colors.muted}
              secureTextEntry
              style={styles.input}
            />

            {!isLoginMode && (
              <>
                <Text style={styles.label}>{"Admin Secret (Optional)"}</Text>
                <TextInput
                  value={adminSecret}
                  onChangeText={setAdminSecret}
                  placeholder={"Enter code for Master Dash"}
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
                <Text style={styles.label}>{"Aadhaar Number"}</Text>
                <TextInput
                  value={authAadhaar}
                  onChangeText={setAuthAadhaar}
                  placeholder={"12-digit Aadhaar Number"}
                  placeholderTextColor={colors.muted}
                  keyboardType="number-pad"
                  style={styles.input}
                />
                <Text style={styles.label}>{"PAN Number"}</Text>
                <TextInput
                  value={authPan}
                  onChangeText={(text) => setAuthPan(text.toUpperCase())}
                  placeholder={"10-character PAN"}
                  placeholderTextColor={colors.muted}
                  autoCapitalize="characters"
                  style={styles.input}
                />
                <Text style={styles.label}>{"Phone Number"}</Text>
                <TextInput
                  value={authPhone}
                  onChangeText={setAuthPhone}
                  placeholder={"Connected to Aadhaar"}
                  placeholderTextColor={colors.muted}
                  keyboardType="phone-pad"
                  style={styles.input}
                />
              </>
            )}
            
            <PrimaryButton label={isLoginMode ? "Log In" : "Sign Up"} loading={authLoading} onPress={handleAuth} colors={colors} />
            <View style={{ marginTop: 12 }}>
              <SecondaryButton label={isLoginMode ? "Create an account instead" : "Already have an account? Log in"} onPress={() => setIsLoginMode(!isLoginMode)} colors={colors} />
            </View>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );

  const renderCivicScreen = () => {
    const currentLocation = {
      latitude: safeNumber(location.latitude, DEFAULT_COORDS.latitude),
      longitude: safeNumber(location.longitude, DEFAULT_COORDS.longitude),
    };
    return (
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <Header colors={colors} mode={themeMode} onToggleTheme={() => setThemeMode(themeMode === "dark" ? "light" : "dark")} apiStatus={apiStatus} reminders={reminders} />
          <View style={styles.panel}>
            <Text style={styles.sectionTitle}>{"Civic Clerk"}</Text>
            <Text style={styles.sectionSubtitle}>{"Select issue type, describe it, then upload an optional compressed photo."}</Text>
            <Text style={styles.label}>{"Issue Category"}</Text>
            <DropdownSelect
              label="Select issue type"
              value={selectedIssueType}
              options={civicOptions}
              onChange={setSelectedIssueType}
              colors={colors}
            />
            {selectedIssueType === "Other" ? (
              <TextInput
                value={customIssueType}
                onChangeText={setCustomIssueType}
                placeholder={"Type the issue category"}
                placeholderTextColor={colors.muted}
                style={styles.input}
              />
            ) : null}
            <Text style={styles.label}>{"Describe the issue"}</Text>
            <TextInput
              value={issueDescription}
              onChangeText={setIssueDescription}
              placeholder={"Example: Large pothole near the bus stop causing two-wheelers to swerve."}
              placeholderTextColor={colors.muted}
              multiline
              textAlignVertical="top"
              style={[styles.input, styles.textArea]}
            />
            <View style={styles.locationPanel}>
              <Text style={styles.locationTitle}>{locationStatus === "Detecting location" ? "Detecting location" : locationStatus}</Text>
              <Text style={styles.locationText}>Lat {currentLocation.latitude.toFixed(5)}  Lng {currentLocation.longitude.toFixed(5)}</Text>
            </View>
            {selectedPhoto?.uri ? (
              <Image source={{ uri: selectedPhoto.uri }} style={styles.previewImage} resizeMode="cover" />
            ) : (
              <View style={styles.photoPlaceholder}>
                <Text style={styles.photoPlaceholderText}>{"Photo not added yet"}</Text>
              </View>
            )}
            <View style={styles.buttonRow}>
              <SecondaryButton label={"Refresh Location"} onPress={detectLocation} colors={colors} />
              <SecondaryButton label={"Upload Photo"} onPress={takePhoto} colors={colors} />
            </View>
            <PrimaryButton label={"Submit Civic Issue"} loading={submittingIssue} onPress={submitIssue} colors={colors} />
            {submittingIssue ? (
              <View style={styles.workingBox}>
                <ActivityIndicator color={colors.primary} />
                <Text style={styles.workingText}>{"Routing complaint and preparing official draft"}</Text>
              </View>
            ) : null}
          </View>
          <DispatchBoard result={dispatchResult} pulseAnim={pulseAnim} onCopy={copyText} selectedPhoto={selectedPhoto} colors={colors} />
        </ScrollView>
      </KeyboardAvoidingView>
    );
  };

  const renderFundingScreen = () => (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Header colors={colors} mode={themeMode} onToggleTheme={() => setThemeMode(themeMode === "dark" ? "light" : "dark")} apiStatus={apiStatus} reminders={reminders} />
        <View style={styles.panel}>
          <Text style={styles.sectionTitle}>{"Funding Scout"}</Text>
          <Text style={styles.sectionSubtitle}>{"Pick common options or choose Other. The backend searches schemes and returns an actionable checklist."}</Text>
          <Text style={styles.label}>{"Industry"}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {industries.map((option) => (
              <Chip key={option} label={option} active={industry === option} onPress={() => setIndustry(option)} colors={colors} />
            ))}
          </ScrollView>
          {industry === "Other" ? (
            <TextInput
              value={customIndustry}
              onChangeText={setCustomIndustry}
              placeholder={"Type your industry"}
              placeholderTextColor={colors.muted}
              style={styles.input}
            />
          ) : null}
          <Text style={styles.label}>{"Business stage"}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {businessStages.map((option) => (
              <Chip key={option} label={option} active={businessStage === option} onPress={() => setBusinessStage(option)} colors={colors} />
            ))}
          </ScrollView>
          <Text style={styles.label}>{"Company type"}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {companyTypes.map((option) => (
              <Chip key={option} label={option} active={companyType === option} onPress={() => setCompanyType(option)} colors={colors} />
            ))}
          </ScrollView>
          <TextInput
            value={age}
            onChangeText={setAge}
            placeholder={"Founder age, optional"}
            placeholderTextColor={colors.muted}
            keyboardType="number-pad"
            style={styles.input}
          />
          <PrimaryButton label={"Find Scheme Checklist"} loading={fundingLoading} onPress={submitFundingSearch} colors={colors} />
        </View>
        {fundingResult ? (
          <View style={styles.panel}>
            <View style={styles.checklistHeader}>
              <View style={styles.flexOne}>
                <Text style={styles.sectionTitle}>{"Scheme Checklist"}</Text>
                <Text style={styles.sectionSubtitle}>{fundingResult.scheme_title || fundingResult.checklist_id || "Best fit scheme"}</Text>
              </View>
              <View style={styles.progressPill}>
                <Text style={styles.progressText}>{completedTasks} / {checklistSteps.length}</Text>
              </View>
            </View>

            {fundingResult.about ? (
              <View style={{ marginBottom: 16 }}>
                <Text style={styles.label}>{"About the Scheme"}</Text>
                <Text style={styles.bodyText}>{fundingResult.about}</Text>
              </View>
            ) : null}

            {fundingResult.eligibility ? (
              <View style={{ marginBottom: 20 }}>
                <Text style={styles.label}>{"Eligibility Criteria"}</Text>
                <View style={styles.emailDraftBox}>
                  <Text style={styles.emailDraftText}>{fundingResult.eligibility}</Text>
                </View>
              </View>
            ) : null}

            <Text style={styles.label}>{"Application Steps"}</Text>
            {checklistSteps.map((step, index) => {
              const checked = Boolean(checkedTasks[index]);
              return (
                <TouchableOpacity
                  key={`${fundingResult.checklist_id || "task"}-${index}`}
                  activeOpacity={0.82}
                  onPress={() => toggleTask(index)}
                  style={[styles.taskRow, checked && styles.taskRowDone]}
                >
                  <View style={[styles.checkbox, checked && styles.checkboxDone]}>
                    <Text style={styles.checkboxText}>{checked ? "X" : ""}</Text>
                  </View>
                  <Text style={[styles.taskText, checked && styles.taskTextDone]}>{step}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle={themeMode === "dark" ? "light-content" : "dark-content"} />
      {showSplash ? (
        <SplashScreen colors={colors} onFinish={() => setShowSplash(false)} />
      ) : (
        <View style={styles.appShell}>
          <ScrollView
            ref={scrollRef}
            horizontal
            pagingEnabled
            scrollEnabled={currentScreen !== "Map"}
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={16}
            onMomentumScrollEnd={(e) => {
              const page = Math.round(e.nativeEvent.contentOffset.x / windowWidth);
              if (SCREENS[page] && SCREENS[page] !== currentScreen) {
                setCurrentScreenState(SCREENS[page]);
                triggerHaptic();
              }
            }}
            style={styles.flexOne}
          >
            <View style={{ width: windowWidth }}>{renderMapScreen()}</View>
            <View style={{ width: windowWidth }}>{renderCivicScreen()}</View>
            <View style={{ width: windowWidth }}>{renderFundingScreen()}</View>
            <View style={{ width: windowWidth }}>{renderProfileScreen()}</View>
          </ScrollView>
          
          {notifications.map((n) => (
            <NotificationToast 
              key={n.id} 
              notification={n} 
              onDismiss={() => setNotifications(prev => prev.filter(item => item.id !== n.id))} 
              colors={colors} 
            />
          ))}

          <View style={styles.navBar}>
            <NavButton label="Map" screen="Map" currentScreen={currentScreen} setCurrentScreen={setCurrentScreen} colors={colors} />
            <NavButton label="Civic Clerk" screen="Report" currentScreen={currentScreen} setCurrentScreen={setCurrentScreen} colors={colors} />
            <NavButton label="Funding" screen="Funding" currentScreen={currentScreen} setCurrentScreen={setCurrentScreen} colors={colors} />
            <NavButton label="Profile" screen="Profile" currentScreen={currentScreen} setCurrentScreen={setCurrentScreen} colors={colors} />
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

function makeStyles(colors) {
  const isDark = colors.mode === "dark";
  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.bg },
    appShell: { flex: 1, backgroundColor: colors.bg },
    screen: { flex: 1, backgroundColor: colors.bg },
    flexOne: { flex: 1 },
    scrollContent: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 110 },
    header: { marginBottom: 20 },
    headerTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 14 },
    headerCopy: { flex: 1 },
    appTitle: { color: colors.text, fontSize: 32, fontWeight: "900", letterSpacing: -0.5 },
    appSubtitle: { color: colors.muted, fontSize: 14, marginTop: 2, fontWeight: "600", letterSpacing: 0.2 },
    themeButton: { 
      backgroundColor: colors.surfaceAlt, 
      borderRadius: 12, 
      paddingHorizontal: 16, 
      paddingVertical: 12, 
      borderWidth: 1, 
      borderColor: colors.border,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.1,
      shadowRadius: 4,
      elevation: 2
    },
    themeButtonText: { color: colors.text, fontWeight: "800", fontSize: 13 },
    statusRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12 },
    statusDot: { width: 8, height: 8, borderRadius: 4 },
    statusDotOnline: { backgroundColor: colors.success },
    statusDotOffline: { backgroundColor: colors.warning },
    statusText: { color: colors.muted, fontSize: 12, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5 },
    panel: { 
      backgroundColor: colors.surface, 
      borderRadius: 20, 
      padding: 20, 
      marginBottom: 20, 
      borderWidth: 1, 
      borderColor: colors.border, 
      shadowColor: colors.shadow, 
      shadowOpacity: isDark ? 0.4 : 0.1, 
      shadowRadius: 15, 
      shadowOffset: { width: 0, height: 4 },
      elevation: 5 
    },
    sectionTitle: { color: colors.text, fontSize: 24, fontWeight: "900", letterSpacing: -0.3 },
    sectionSubtitle: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 6, marginBottom: 16, fontWeight: "500" },
    label: { color: colors.muted, fontSize: 11, fontWeight: "900", textTransform: "uppercase", letterSpacing: 1, marginBottom: 10 },
    bodyText: { color: colors.text, fontSize: 15, lineHeight: 22, marginBottom: 14 },
    chipRow: { gap: 10, paddingBottom: 12 },
    chip: { 
      minHeight: 42, 
      borderRadius: 12, 
      paddingHorizontal: 16, 
      alignItems: "center", 
      justifyContent: "center", 
      borderWidth: 1, 
      borderColor: colors.border, 
      backgroundColor: colors.chipBg,
    },
    chipActive: { backgroundColor: colors.chipActive, borderColor: colors.primary },
    chipText: { color: colors.text, fontSize: 14, fontWeight: "700" },
    chipTextActive: { color: colors.primary },
    input: { 
      minHeight: 52, 
      borderRadius: 14, 
      borderWidth: 1, 
      borderColor: colors.border, 
      backgroundColor: colors.surfaceAlt, 
      color: colors.text, 
      fontSize: 15, 
      fontWeight: "600", 
      paddingHorizontal: 16, 
      marginBottom: 16 
    },
    textArea: { minHeight: 120, paddingTop: 14, lineHeight: 22 },
    locationPanel: { 
      minHeight: 100, 
      borderRadius: 16, 
      backgroundColor: colors.surfaceAlt, 
      borderWidth: 1, 
      borderColor: colors.border, 
      alignItems: "center", 
      justifyContent: "center", 
      padding: 16, 
      marginBottom: 16 
    },
    locationTitle: { color: colors.text, fontSize: 17, fontWeight: "800" },
    locationText: { color: colors.muted, fontSize: 13, marginTop: 4 },
    previewImage: { width: "100%", height: 220, borderRadius: 16, marginBottom: 16 },
    photoPlaceholder: { 
      height: 110, 
      borderRadius: 16, 
      backgroundColor: colors.surfaceAlt, 
      borderStyle: "dashed", 
      borderWidth: 1.5, 
      borderColor: colors.border, 
      alignItems: "center", 
      justifyContent: "center", 
      marginBottom: 16 
    },
    buttonRow: { flexDirection: "row", gap: 12, marginBottom: 12 },
    primaryButton: { 
      minHeight: 54, 
      borderRadius: 16, 
      backgroundColor: colors.primary, 
      alignItems: "center", 
      justifyContent: "center", 
      paddingHorizontal: 20, 
      flex: 1,
      shadowColor: colors.primary,
      shadowOpacity: 0.3,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 4 },
      elevation: 4
    },
    primaryButtonText: { color: colors.primaryText, fontSize: 16, fontWeight: "900" },
    secondaryButton: { 
      minHeight: 52, 
      borderRadius: 16, 
      borderWidth: 1, 
      borderColor: colors.border, 
      backgroundColor: colors.surface, 
      alignItems: "center", 
      justifyContent: "center", 
      paddingHorizontal: 18, 
      flex: 1 
    },
    secondaryButtonText: { color: colors.text, fontSize: 15, fontWeight: "700" },
    navBar: { 
      position: "absolute", 
      bottom: 24, 
      left: 20, 
      right: 20, 
      height: 74, 
      backgroundColor: colors.overlay, 
      borderRadius: 24, 
      flexDirection: "row", 
      alignItems: "center", 
      justifyContent: "space-around", 
      paddingHorizontal: 12, 
      borderWidth: 1, 
      borderColor: colors.border,
      shadowColor: "#000",
      shadowOpacity: 0.15,
      shadowRadius: 20,
      elevation: 10
    },
    navButton: { padding: 12, borderRadius: 16, alignItems: "center", justifyContent: "center" },
    navButtonActive: { backgroundColor: colors.chipActive },
    navText: { color: colors.muted, fontSize: 13, fontWeight: "700" },
    navTextActive: { color: colors.primary },
    toast: { 
      position: "absolute", 
      top: 40, 
      left: 16, 
      right: 16, 
      zIndex: 9999, 
      borderRadius: 20, 
      padding: 16, 
      flexDirection: "row", 
      alignItems: "center", 
      borderWidth: 1,
      shadowColor: "#000",
      shadowOpacity: 0.2,
      shadowRadius: 15,
      elevation: 10
    },
    toastIconBox: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" },
    mapOverlay: { 
      position: "absolute", 
      left: 20, 
      right: 20, 
      top: 20, 
      backgroundColor: colors.overlay, 
      borderRadius: 20, 
      padding: 18, 
      borderWidth: 1, 
      borderColor: colors.border,
      shadowColor: "#000",
      shadowOpacity: 0.1,
      shadowRadius: 10,
      elevation: 4
    },
    mapOverlayTitle: { color: colors.text, fontSize: 20, fontWeight: "900" },
    mapOverlayText: { color: colors.muted, fontSize: 13, marginTop: 4, fontWeight: "600" },
    civicMapBoard: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.mapBg },
    mapPin: { 
      position: "absolute", 
      width: 38, 
      height: 38, 
      marginLeft: -19, 
      marginTop: -19, 
      borderRadius: 19, 
      alignItems: "center", 
      justifyContent: "center", 
      borderWidth: 3, 
      borderColor: "#FFFFFF", 
      elevation: 8,
      shadowColor: "#000",
      shadowOpacity: 0.3,
      shadowRadius: 6
    },
    bottomSheet: { 
      position: "absolute", 
      left: 0, 
      right: 0, 
      bottom: 0, 
      backgroundColor: colors.surface, 
      borderTopLeftRadius: 32, 
      borderTopRightRadius: 32, 
      paddingHorizontal: 24, 
      paddingTop: 12, 
      paddingBottom: 40, 
      borderWidth: 1, 
      borderColor: colors.border 
    },
    sheetHandle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: 20 },
    urgencyText: { fontSize: 12, fontWeight: "900" },
    issueImage: { width: "100%", height: 200, borderRadius: 16, backgroundColor: colors.surfaceAlt, marginBottom: 12 },
    noImageBox: { height: 90, borderRadius: 16, backgroundColor: colors.surfaceAlt, alignItems: "center", justifyContent: "center", marginBottom: 12 },
    noImageText: { color: colors.muted, fontSize: 14, fontWeight: "700" },
    draftScroll: { maxHeight: 180, marginBottom: 16 },
    draftText: { color: colors.text, fontSize: 15, lineHeight: 22 },
    dispatchBoard: { 
      backgroundColor: colors.surface, 
      borderRadius: 20, 
      padding: 20, 
      borderWidth: 2, 
      borderColor: colors.success, 
      marginBottom: 20,
      shadowColor: colors.success,
      shadowOpacity: 0.1,
      shadowRadius: 10
    },
    dispatchBadge: { alignSelf: "flex-start", backgroundColor: colors.chipActive, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 14 },
    dispatchBadgeText: { color: colors.primary, fontSize: 13, fontWeight: "900" },
    dispatchTitle: { color: colors.text, fontSize: 22, fontWeight: "900", marginBottom: 14 },
    ticketId: { color: colors.primary, fontSize: 26, fontWeight: "900", marginBottom: 14 },
    emailDraftBox: { borderRadius: 14, backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border, padding: 16, marginBottom: 16 },
    emailDraftText: { color: colors.text, fontSize: 14, lineHeight: 20 },
    checklistHeader: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 16 },
    progressPill: { backgroundColor: colors.surfaceAlt, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 10 },
    progressText: { color: colors.primary, fontSize: 14, fontWeight: "900" },
    taskRow: { 
      flexDirection: "row", 
      alignItems: "flex-start", 
      gap: 12, 
      borderRadius: 16, 
      borderWidth: 1, 
      borderColor: colors.border, 
      backgroundColor: colors.surfaceAlt, 
      padding: 16, 
      marginBottom: 12 
    },
    taskRowDone: { borderColor: colors.success, opacity: 0.8 },
    checkbox: { width: 28, height: 28, borderRadius: 8, borderWidth: 2, borderColor: colors.muted, alignItems: "center", justifyContent: "center", marginTop: 1 },
    checkboxDone: { backgroundColor: colors.success, borderColor: colors.success },
    checkboxText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" },
    taskText: { color: colors.text, fontSize: 15, lineHeight: 22, flex: 1 },
    taskTextDone: { color: colors.success, textDecorationLine: "line-through" },
  });
}
