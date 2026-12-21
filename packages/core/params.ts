export const PARAMS = {
  // no more than limits.eventsPerHour, or a full batch could never be accepted
  eventBatchMax: 300,
  passBatchMax: 2000,
  eventFutureToleranceMs: 5 * 60 * 1000,
  eventMaxAgeMs: 90 * 24 * 60 * 60 * 1000,
  clusterRadiusM: 15,
  featureZoneRadiusM: 15,
  headingToleranceDeg: 45,
  candidateMaxAgeMs: 30 * 24 * 60 * 60 * 1000,
  matchMaxAgeMs: 30 * 24 * 60 * 60 * 1000,
  matchSimilarity: 0.6,
  dtwPoints: 64,
  dtwBand: 6,
  dtwScale: 8,
  dtwHalfRangeM: 3,
  // seconds an uploaded IMU window covers (the detector keeps 1 s either side)
  imuWindowSeconds: 2,
  // Shape matching compares only the newest windows, so a busy hazard stays cheap
  // (100 windows = 4,950 pairs).
  dtwMaxWindows: 100,
  flatWindowStdDevG: 0.02,
  severityMedium: 0.8,
  severityHigh: 1.5,
  laneMinDevices: 2,
  photo: {
    maxBytes: 400 * 1024,
    maxPx: 640,
    mimeTypes: ["image/jpeg", "image/webp"]
  },
  lowAccuracyM: 25,
  youngDeviceAgeMs: 24 * 60 * 60 * 1000,
  confirmationScore: 0.7,
  modelConfidenceGate: 0.4,
  // with these, a camera fooled on 5% of passes confirms under 5% of spots in 20 trips
  cameraMinDevices: 3,
  cameraMinShare: 0.2,
  scoreWeights: {
    model: 0.4,
    crowd: 0.25,
    shape: 0.25,
    recency: 0.1
  },
  crowdDecay: 0.5,
  recencyFullMs: 7 * 24 * 60 * 60 * 1000,
  recencyZeroMs: 30 * 24 * 60 * 60 * 1000,
  candidateExpiryMs: 30 * 24 * 60 * 60 * 1000,
  possiblyFixedArchiveMs: 14 * 24 * 60 * 60 * 1000,
  cleanPassesToPossiblyFixed: 5,
  voteWindowMs: 24 * 60 * 60 * 1000,
  autoZoneWindowMs: 30 * 24 * 60 * 60 * 1000,
  autoZoneMinTrips: 3,
  manualCommunityWindowMs: 7 * 24 * 60 * 60 * 1000,
  manualCommunityRadiusM: 25,
  manualOtherConfirmDevices: 2,
  otherCategoryExpiryMs: 7 * 24 * 60 * 60 * 1000,
  fixedVotesToArchive: 3,
  notPotholeVotesToDismiss: 3,
  signedPhotoReadSeconds: 60 * 60,
  rateWindowsSeconds: {
    hour: 60 * 60,
    day: 24 * 60 * 60
  },
  limits: {
    eventsPerHour: 300,
    passesPerHour: 2000,
    reportsPerDay: 30,
    votesPerDay: 100,
    segmentUploadsPerHour: 60
  }
} as const;

// Vehicle profiles (spec 30.2). Starting guesses, untuned: no real drive recordings yet.
// forceFactor converts a measured severity to the common (sedan) scale.
// alertsFrom is the lowest common severity that alerts this vehicle.
// reportFromG is the peak g over 1 g that creates an incident report.
export const VEHICLE_TYPES = ["sedan", "sports", "suv", "truck", "motorcycle", "bike"] as const;
export type VehicleType = typeof VEHICLE_TYPES[number];

export const VEHICLE_PROFILES: Record<VehicleType, {
  forceFactor: number;
  alertsFrom: "low" | "medium" | "high";
  reportFromG: number;
}> = {
  sedan: { forceFactor: 1.0, alertsFrom: "medium", reportFromG: 2.0 },
  sports: { forceFactor: 0.85, alertsFrom: "low", reportFromG: 1.7 },
  suv: { forceFactor: 1.15, alertsFrom: "medium", reportFromG: 2.3 },
  truck: { forceFactor: 1.3, alertsFrom: "high", reportFromG: 2.6 },
  motorcycle: { forceFactor: 0.9, alertsFrom: "low", reportFromG: 1.6 },
  bike: { forceFactor: 0.8, alertsFrom: "low", reportFromG: 1.4 }
};

export const LANES = ["left", "middle", "right", "unknown"] as const;
export type Lane = typeof LANES[number];
