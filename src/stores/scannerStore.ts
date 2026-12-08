import { create } from "zustand";
import type { PhotoDraftKind } from "../services/photoDraft";

export type ScannerReviewTab = "overview" | "details" | "photos";

type ScannerStoreState = {
  isAnalyzing: boolean;
  analysisStep: string | null;
  showPhotoDraft: boolean;
  photoDraftKind: PhotoDraftKind;
  photoDraftBusy: boolean;
  photoDraftMessage: string | null;
  showVehicleEditor: boolean;
  activeReviewTab: ScannerReviewTab;
  isResultCardCollapsed: boolean;
  focusedObjectIndex: number | null;
  selectedPhotoId: string | undefined;
  photoReviewViewRequest: number;
};

type ScannerStoreActions = {
  setIsAnalyzing: (value: boolean) => void;
  setAnalysisStep: (step: string | null) => void;
  setShowPhotoDraft: (open: boolean) => void;
  setPhotoDraftKind: (kind: PhotoDraftKind) => void;
  setPhotoDraftBusy: (busy: boolean) => void;
  setPhotoDraftMessage: (message: string | null) => void;
  setShowVehicleEditor: (open: boolean) => void;
  setActiveReviewTab: (tab: ScannerReviewTab) => void;
  setIsResultCardCollapsed: (collapsed: boolean) => void;
  toggleResultCardCollapsed: () => void;
  setFocusedObjectIndex: (index: number | null) => void;
  setSelectedPhotoId: (photoId: string | undefined) => void;
  bumpPhotoReviewViewRequest: () => void;
  resetPhotoReviewViewRequest: () => void;
  resetReviewPresentation: () => void;
  resetScannerStore: () => void;
};

export type ScannerStore = ScannerStoreState & ScannerStoreActions;

const INITIAL_STATE: ScannerStoreState = {
  isAnalyzing: false,
  analysisStep: null,
  showPhotoDraft: false,
  photoDraftKind: "upload",
  photoDraftBusy: false,
  photoDraftMessage: null,
  showVehicleEditor: false,
  activeReviewTab: "overview",
  isResultCardCollapsed: false,
  focusedObjectIndex: null,
  selectedPhotoId: undefined,
  photoReviewViewRequest: 0,
};

export const useScannerStore = create<ScannerStore>((set) => ({
  ...INITIAL_STATE,
  setIsAnalyzing: (isAnalyzing) => set({ isAnalyzing }),
  setAnalysisStep: (analysisStep) => set({ analysisStep }),
  setShowPhotoDraft: (showPhotoDraft) => set({ showPhotoDraft }),
  setPhotoDraftKind: (photoDraftKind) => set({ photoDraftKind }),
  setPhotoDraftBusy: (photoDraftBusy) => set({ photoDraftBusy }),
  setPhotoDraftMessage: (photoDraftMessage) => set({ photoDraftMessage }),
  setShowVehicleEditor: (showVehicleEditor) => set({ showVehicleEditor }),
  setActiveReviewTab: (activeReviewTab) => set({ activeReviewTab }),
  setIsResultCardCollapsed: (isResultCardCollapsed) => set({ isResultCardCollapsed }),
  toggleResultCardCollapsed: () => set((state) => ({ isResultCardCollapsed: !state.isResultCardCollapsed })),
  setFocusedObjectIndex: (focusedObjectIndex) => set({ focusedObjectIndex }),
  setSelectedPhotoId: (selectedPhotoId) => set({ selectedPhotoId }),
  bumpPhotoReviewViewRequest: () => set((state) => ({ photoReviewViewRequest: state.photoReviewViewRequest + 1 })),
  resetPhotoReviewViewRequest: () => set({ photoReviewViewRequest: 0 }),
  resetReviewPresentation: () => set({
    activeReviewTab: "overview",
    isResultCardCollapsed: false,
    focusedObjectIndex: null,
    selectedPhotoId: undefined,
    photoReviewViewRequest: 0,
  }),
  resetScannerStore: () => set(INITIAL_STATE),
}));
