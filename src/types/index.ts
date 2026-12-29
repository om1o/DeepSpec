import type { VehicleReferenceOrigins } from "./vehicleReference.js";

export type MotionPermissionState = "idle" | "granted" | "denied" | "unsupported";

export type CapturedFrame = {
  imageBase64: string;
  capturedAt: string;
};

export const SCAN_PHOTO_LABELS = ["overview", "close_up", "marking", "mounting", "other"] as const;
export type ScanPhotoLabel = (typeof SCAN_PHOTO_LABELS)[number];
export const PHOTO_RELATIONSHIPS = ["same_part_or_area", "independent", "unknown"] as const;
export type PhotoRelationship = (typeof PHOTO_RELATIONSHIPS)[number];
export type ScanPhoto = CapturedFrame & {
  id: string;
  label: ScanPhotoLabel;
};

export type VisualFocusMode = "mask" | "crop" | "full_frame";

export type VisualFocusBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
};

export type SafetyTriage = "can_help" | "needs_better_photo" | "needs_professional";

export type Confidence = "high" | "medium" | "low";

export type ConfirmationNeed = "none" | "one_more_angle" | "reference_needed";

export type LabelRescueTrigger = "too_blurry";

export type ScanQualityFailureReason =
  | "too_dark"
  | "lens_covered"
  | "too_bright"
  | "too_blurry"
  | "object_too_small"
  | "needs_better_photo";

export type ScanQualitySnapshot = {
  accepted: boolean;
  averageLuminance: number | null;
  brightPixelRatio: number | null;
  brightnessScore: number | null;
  cameraId: string;
  checkedAt: string;
  darkPixelRatio: number | null;
  failureReason?: ScanQualityFailureReason;
  firstPass: boolean;
  fixAction?: string;
  glareScore: number | null;
  gradientVariance: number | null;
  motionFallback: boolean;
  motionScore: number | null;
  motionStable: boolean;
  objectSizeRatio: number | null;
  previousFailureReason?: ScanQualityFailureReason;
  sampleHeight: number | null;
  sampleWidth: number | null;
  sharpnessScore: number | null;
  targetCenteredScore: number | null;
  targetConfidence: number | null;
  targetLocked: boolean;
};

export const SCAN_CATEGORIES = [
  "engine",
  "electrical",
  "brakes",
  "steering",
  "suspension",
  "fuel",
  "airbag",
  "body",
  "leak",
  "unknown",
] as const;

export type ScanCategory = (typeof SCAN_CATEGORIES)[number];

export type CandidateMatch = {
  partName: string;
  confidence: Confidence;
  scanCategory: ScanCategory;
  reason: string;
};

export type VehicleContextField = "vin" | "year" | "make" | "model" | "engine" | "buildDetails" | "mileage" | "modifications";

export type VehicleContext = {
  vin?: string;
  year?: string;
  make?: string;
  model?: string;
  engine?: string;
  buildDetails?: string;
  mileage?: string;
  mileageUnit?: "mi" | "km" | "unknown";
  modifications?: { status: "unknown" | "none_known" | "modified"; details?: string };
  confirmedFields?: Partial<Record<VehicleContextField, { value: string; confirmedAt: string }>>;
  symptom?: string;
  notes?: string;
};

export type ShopRole = "owner" | "admin" | "technician" | "viewer";

export type ShopJobStatus = "open" | "in_progress" | "ready_for_review" | "closed";

export type ShopReviewStatus = "needs_review" | "confirmed" | "corrected";

export type Organization = {
  id: string;
  createdAt: string;
  name: string;
  ownerUserId?: string;
  slug: string;
};

export type OrganizationMember = {
  id: string;
  createdAt: string;
  orgId: string;
  role: ShopRole;
  userId: string;
};

export type ShopVehicleContext = VehicleContext & {
  referenceOrigins?: VehicleReferenceOrigins;
  bayOrRo?: string;
  customerName?: string;
  jobTitle?: string;
  plate?: string;
  technicianName?: string;
};

export type ShopJob = {
  referenceOrigins?: VehicleReferenceOrigins;
  id: string;
  bayOrRo?: string;
  createdAt: string;
  createdByUserId?: string;
  customerName?: string;
  engine?: string;
  buildDetails?: string;
  make: string;
  mileage?: string;
  mileageUnit?: VehicleContext["mileageUnit"];
  modifications?: VehicleContext["modifications"];
  confirmedFields?: VehicleContext["confirmedFields"];
  model: string;
  notes?: string;
  orgId: string;
  plate?: string;
  reviewStatus: ShopReviewStatus;
  scanIds: string[];
  status: ShopJobStatus;
  symptom: string;
  technicianName: string;
  title: string;
  updatedAt: string;
  vin?: string;
  year: string;
};

export type CustomerVisibleReport = {
  generatedAt: string;
  summary: string;
  title: string;
};

export type ShopFeedbackPermission = {
  orgId: string;
  learningOptIn: boolean;
  updatedAt: string;
};

export type MeasurementReferenceType = "card_short_edge" | "card_long_edge" | "us_quarter" | "us_nickel" | "known_fastener" | "custom";

export type MeasurementContext = {
  referenceType: MeasurementReferenceType;
  referenceLabel: string;
  referenceMm: number;
  referencePx?: number;
  selectedRegion?: {
    height: number;
    width: number;
    x: number;
    y: number;
  };
};

export type CandidatePart = {
  partName: string;
  confidence: Confidence;
  scanCategory: ScanCategory;
  evidence: string[];
  whyNotPrimary?: string;
};

export type PossibleVehicleContext = {
  label: string;
  confidence: Confidence;
  evidence: string[];
};

export type PartMeasurement = {
  label: string;
  valueMm: number;
  confidence: Confidence;
  method: "reference_object" | "visible_marking" | "estimated";
  caveat: string;
};

export type FitmentConfidence = "not_applicable" | "needs_vehicle_context" | "needs_catalog_verification" | "possible" | "supported";

export type EvidenceRegion = {
  label: string;
  observation: string;
  regionLabel: string;
};

/** Unverified AI location in one entire saved image, never measured geometry. */
export type ConditionObservationArea = {
  photoId: string;
  rectangle: { x: number; y: number; width: number; height: number };
};

export type ConditionObservation = {
  id: string;
  text: string;
  photoIds: string[];
  regionLabel?: string;
  /** Available only in assessment version 2; absence is not a located finding. */
  areas?: ConditionObservationArea[];
};

export type ConditionHypothesis = {
  text: string;
  observationIds: string[];
};

export type NextConditionEvidence = {
  kind: "photo" | "marking" | "measurement" | "professional_inspection";
  request: string;
  purpose: string;
  photoIds?: string[];
};

/** AI-reported visual evidence. Human checks remain in PartInspection. */
export type ConditionAssessment = {
  version: 1 | 2;
  observations: ConditionObservation[];
  possibleCauses: ConditionHypothesis[];
  unknowns: string[];
  nextEvidence?: NextConditionEvidence;
};

export type PhotoReviewStatus = "observations_returned" | "limited_view" | "not_assessed";
export type PhotoReview = {
  version: 1;
  photos: { photoId: string; status: PhotoReviewStatus; summary: string }[];
  disagreements: {
    id: string;
    photoIds: string[];
    description: string;
    nextEvidence: { request: string; purpose: string };
  }[];
};

export type SceneObject = {
  /** Suggested bounds in the first original photo, normalized from its top left. */
  rectangle?: SelectedPartReference["rectangle"];
  name: string;
  category: ScanCategory | string;
  regionLabel: string;
  primary: boolean;
};

// Keep the selection even when segmentation is unavailable or the user corrects its area.
export type IsolatedObject = {
  name: string;
  category: ScanCategory | string;
  focusBox: VisualFocusBox;
  isolatedImageBase64: string;
  focusMode?: VisualFocusMode;
  correctedAt?: string;
  primary: boolean;
};

// Dev-only isolation diagnostics for the on-screen debug overlay (gated by VITE_DEEPSPEC_DEBUG).
export type ScanDebugInfo = {
  webgpu?: boolean;
  segmenter?: "SAM" | "MVANet" | "crop" | "full frame" | "none";
  focusMode?: VisualFocusMode;
  samLoadMs?: number;
  samInferenceMs?: number;
  samModelMs?: number;
  samPostMs?: number;
  samMaskDims?: string;
  samOk?: boolean;
  samError?: string;
  // Geometry diagnostics for the "mask succeeded but the cutout is a wrong/tiny blob" failure
  // mode: where we told SAM to look (frame dims + target box) vs. what it actually saw and found.
  samFrameDims?: string;
  samModelDims?: string;
  samMaskBoxNorm?: string;
  samMaskCoverage?: number;
  samTargetBoxNorm?: string;
};

export type SourceLink = {
  label: string;
  url: string;
  sourceType: "dataset" | "reference" | "search" | "safety";
};

export type IdentifyProvider = "gemini" | "huggingface" | "groq" | "ollama" | "on-device";

export type SelectionInput = {
  originals: number;
  view: "box" | "crop" | "located_crop";
  epa: "none" | "options" | "tests" | "question";
};

export type IdentifyModelRun = {
  runId?: string;
  promptVersion?: string;
  pipelineVersion?: string;
  provider: IdentifyProvider;
  model: string;
  latencyMs: number;
  fallbackReason?: string;
  ocrUsed: boolean;
  selectionInput?: SelectionInput;
};

export type IdentificationResult = {
  partName: string;
  primaryPart?: CandidatePart;
  confidence: Confidence;
  confidenceScore?: number;
  confidenceRange?: {
    low: number;
    high: number;
  };
  candidateParts?: CandidatePart[];
  possibleVehicleContexts?: PossibleVehicleContext[];
  measurements?: PartMeasurement[];
  requiredNextEvidence?: string[];
  fitmentConfidence?: FitmentConfidence;
  confirmationNeed?: ConfirmationNeed;
  scanCategory: ScanCategory;
  candidateMatches: CandidateMatch[];
  whatItDoes: string;
  visibleObservations: string[];
  evidenceRegions: EvidenceRegion[];
  conditionAssessment?: ConditionAssessment;
  photoReview?: PhotoReview;
  sceneObjects?: SceneObject[];
  concerns: string[];
  safetyTriage: SafetyTriage;
  isSafetyCritical: boolean;
  nextAction: string;
  needsBetterPhoto: boolean;
  evidence: string[];
  sourceLinks: SourceLink[];
  modelRun?: IdentifyModelRun;
};

export type SelectedPartReference = {
  photoId: string;
  rectangle: { x: number; y: number; width: number; height: number };
  cropPhotoId?: string;
  /** Retained for inspection after the user moved the box. Never current model input. */
  previousCropPhotoId?: string;
  /** Time of the last manual change, including edits without a crop. */
  correctedAt?: string;
};

export type ScanAnalysisState = {
  analysisAttemptId?: string;
  frame: CapturedFrame;
  photos?: ScanPhoto[];
  photoRelationship?: PhotoRelationship;
  selectedPart?: SelectedPartReference;
  focusBox?: VisualFocusBox;
  focusMode?: VisualFocusMode;
  isolatedImageBase64?: string;
  isolatedObjects?: IsolatedObject[];
  debug?: ScanDebugInfo;
  result?: IdentificationResult;
  errorMessage?: string;
  errorCode?: string;
  analyzedAt?: string;
  scanQuality?: ScanQualitySnapshot;
  storageWarning?: string;
  provenance?: ScanProvenance;
  customerVisibleReport?: CustomerVisibleReport;
  jobId?: string;
  orgId?: string;
  reviewStatus?: ShopReviewStatus;
  technicianUserId?: string;
  vehicleContext?: ShopVehicleContext;
};

export type AIInput = {
  type: "vision" | "text";
  imageBase64?: string;
  imageBase64_2?: string;
  photos?: ScanPhoto[];
  photoRelationship?: PhotoRelationship;
  selectedPart?: SelectedPartReference;
  labelRescueTrigger?: LabelRescueTrigger;
  measurementContext?: MeasurementContext;
  userMessage: string;
  vehicleContext?: VehicleContext;
  systemPrompt: string;
  responseAsJson?: boolean;
};

export type Rating = "up" | "down" | null;

export type TrainingStatus = "raw_unreviewed" | "user_confirmed" | "user_corrected";

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: SourceLink[];
  timestamp: string;
};

export type ScanCaptureMode = "camera" | "upload";

export type ScanAnalysisSource = "ai_detection" | "cached_match" | "manual_retry" | "offline_upgrade";

export type ScanProvenance = {
  analysisSource: ScanAnalysisSource;
  captureMode: ScanCaptureMode;
  savedAt: string;
};

export type PartInspection = {
  confirmedPartName: string;
  partNumber: string;
  identityEvidence: string;
  visibleCondition: "not_inspected" | "no_visible_damage" | "visible_damage" | "uncertain";
  visibleNotes: string;
  functionalStatus: "not_tested" | "passed" | "failed" | "inconclusive";
  functionalNotes: string;
  inspectorName: string;
  inspectedAt: string;
};

export type PartInspectionDraft = Omit<PartInspection, "inspectedAt">;

export type Lookup = {
  // Revision of the cloud content this device last read or successfully wrote.
  cloudRevision?: number;
  analysisAttemptId?: string;
  analysisFailures?: { attemptId: string; errorCode: string; errorMessage: string; attemptedAt: string }[];
  cloudSave?: {
    attemptId: string;
    attemptedAt: string;
    status: "unconfirmed" | "acknowledged" | "failed";
    scope: "scan" | "inspection" | "chat";
    shopAssociation?: "private" | "cloud";
  };
  inspection?: PartInspection;
  id: string;
  createdAt: string;
  frame: CapturedFrame;
  photos?: ScanPhoto[];
  photoRelationship?: PhotoRelationship;
  selectedPart?: SelectedPartReference;
  isolatedObjects?: IsolatedObject[];
  focusBox?: VisualFocusBox;
  focusMode?: VisualFocusMode;
  isolatedImageBase64?: string;
  result?: IdentificationResult;
  errorMessage?: string;
  errorCode?: string;
  analyzedAt?: string;
  scanQuality?: ScanQualitySnapshot;
  rating: Rating;
  correction: string | null;
  notes: string;
  scanCategory: ScanCategory;
  trainingLabel: string;
  trainingStatus: TrainingStatus;
  chatHistory: ChatMessage[];
  provenance: ScanProvenance;
  customerVisibleReport?: CustomerVisibleReport;
  jobId?: string;
  orgId?: string;
  reviewStatus?: ShopReviewStatus;
  technicianUserId?: string;
  vehicleContext?: ShopVehicleContext;
};

export type WaitlistSignup = {
  id: string;
  createdAt: string;
  email: string;
  userType: "car_owner" | "van_life" | "used_car_buyer" | "weekend_wrencher" | "other";
  mainProblem: string;
};

export type FeedbackSubmission = {
  issue?: import("../services/feedbackDetails.js").FeedbackIssue;
  context?: import("../services/feedbackDetails.js").FeedbackContext;
  id: string;
  createdAt: string;
  category: "scanner" | "ai_result" | "saved_scans" | "chat" | "business" | "other";
  message: string;
  contactEmail: string;
};
