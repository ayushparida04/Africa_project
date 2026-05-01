// Mock data for HabitatScan application

export type UserRole = 'field_worker' | 'admin' | 'pipeline_operator';

export interface User {
  email: string;
  password: string;
  role: UserRole;
  name: string;
  token: string;
}

export interface Habitat {
  id: string;
  coordinates: { lat: number; lng: number };
  probability: number;
  risk_level: 'high' | 'medium' | 'none';
  status: 'pending' | 'in_progress' | 'treated';
  assigned_team: string;
  last_updated: string;
  notes: string;
  proof_photo?: string; // Base64 encoded image data URL
  source?: 'target' | 'prediction_raw' | 'prediction_clustered' | 'training_point';
  seed_label?: 'present' | 'absent';
  custom_color?: string;
  run_id?: string;
  run_label?: string;
}

export interface GroundTruthPoint {
  id: string;
  lat: number;
  lng: number;
  label: 'present' | 'absent';
  date_observed: string;
  notes: string;
  submitted_by: string;
  created_at: string;
  /** When false, point is kept but excluded from pipeline / GEE / SAM runs. */
  use_in_model?: boolean;
}

export interface PipelineRun {
  run_id: string;
  timestamp: string;
  status: 'completed' | 'running' | 'failed';
  /** Legacy UI field; prefer `seed_count` for training seeds. */
  tiles: number;
  /** Seeds used when this run row was recorded from a real pipeline execution. */
  seed_count?: number;
  duration_seconds: number;
  model_used?: string;
  targets_generated?: number;
  steps: {
    ingest: 'completed' | 'running' | 'failed' | 'pending';
    predict: 'completed' | 'running' | 'failed' | 'pending';
    cluster: 'completed' | 'running' | 'failed' | 'pending';
  };
}

export interface WeeklyStat {
  week: string;
  detected: number;
}

// Mock users
export const mockUsers: User[] = [
  {
    email: 'field@malaria.org',
    password: 'password',
    role: 'field_worker',
    name: 'ahmed Lamidi',
    token: 'mock-token-field-worker',
  },
  {
    email: 'admin@malaria.org',
    password: 'password',
    role: 'admin',
    name: 'Dr. Benjamin Jacob',
    token: 'mock-token-admin',
  },
  {
    email: 'pipeline@malaria.org',
    password: 'password',
    role: 'pipeline_operator',
    name: 'Maria Santos',
    token: 'mock-token-pipeline',
  },
];

// Mock habitats near Kisumu, Kenya (lat ~-0.10, lng ~34.75)
export const mockHabitats: Habitat[] = [
  {
    id: 'HAB-001',
    coordinates: { lat: -0.0917, lng: 34.7679 },
    probability: 94,
    risk_level: 'high',
    status: 'pending',
    assigned_team: 'Alpha Team',
    last_updated: '2026-03-20T14:30:00Z',
    notes: 'Standing water detected near residential area',
  },
  {
    id: 'HAB-002',
    coordinates: { lat: -0.1023, lng: 34.7521 },
    probability: 87,
    risk_level: 'high',
    status: 'pending',
    assigned_team: 'Beta Team',
    last_updated: '2026-03-20T10:15:00Z',
    notes: '',
  },
  {
    id: 'HAB-003',
    coordinates: { lat: -0.0845, lng: 34.7612 },
    probability: 91,
    risk_level: 'high',
    status: 'in_progress',
    assigned_team: 'Alpha Team',
    last_updated: '2026-03-21T08:00:00Z',
    notes: 'Team dispatched, treatment in progress',
  },
  {
    id: 'HAB-004',
    coordinates: { lat: -0.1145, lng: 34.7443 },
    probability: 73,
    risk_level: 'medium',
    status: 'treated',
    assigned_team: 'Gamma Team',
    last_updated: '2026-03-19T16:45:00Z',
    notes: 'Larvicide applied, follow-up scheduled',
  },
  {
    id: 'HAB-005',
    coordinates: { lat: -0.0978, lng: 34.7758 },
    probability: 96,
    risk_level: 'high',
    status: 'pending',
    assigned_team: 'Beta Team',
    last_updated: '2026-03-21T06:20:00Z',
    notes: '',
  },
  {
    id: 'HAB-006',
    coordinates: { lat: -0.1089, lng: 34.7589 },
    probability: 82,
    risk_level: 'high',
    status: 'in_progress',
    assigned_team: 'Delta Team',
    last_updated: '2026-03-20T18:00:00Z',
    notes: 'Large irrigation pool, requires multiple treatments',
  },
  {
    id: 'HAB-007',
    coordinates: { lat: -0.0892, lng: 34.7501 },
    probability: 68,
    risk_level: 'medium',
    status: 'treated',
    assigned_team: 'Alpha Team',
    last_updated: '2026-03-18T12:30:00Z',
    notes: 'Treatment completed successfully',
  },
  {
    id: 'HAB-008',
    coordinates: { lat: -0.1156, lng: 34.7698 },
    probability: 89,
    risk_level: 'high',
    status: 'pending',
    assigned_team: 'Gamma Team',
    last_updated: '2026-03-21T07:15:00Z',
    notes: '',
  },
  {
    id: 'HAB-009',
    coordinates: { lat: -0.0956, lng: 34.7634 },
    probability: 75,
    risk_level: 'medium',
    status: 'treated',
    assigned_team: 'Beta Team',
    last_updated: '2026-03-17T14:20:00Z',
    notes: 'Water drained, area monitored',
  },
  {
    id: 'HAB-010',
    coordinates: { lat: -0.1012, lng: 34.7712 },
    probability: 93,
    risk_level: 'high',
    status: 'in_progress',
    assigned_team: 'Alpha Team',
    last_updated: '2026-03-21T09:30:00Z',
    notes: 'Active treatment underway',
  },
  {
    id: 'HAB-011',
    coordinates: { lat: -0.0867, lng: 34.7545 },
    probability: 79,
    risk_level: 'medium',
    status: 'pending',
    assigned_team: 'Delta Team',
    last_updated: '2026-03-20T11:00:00Z',
    notes: '',
  },
  {
    id: 'HAB-012',
    coordinates: { lat: -0.1123, lng: 34.7567 },
    probability: 86,
    risk_level: 'high',
    status: 'treated',
    assigned_team: 'Gamma Team',
    last_updated: '2026-03-16T15:45:00Z',
    notes: 'Area cleared, verification complete',
  },
  {
    id: 'HAB-013',
    coordinates: { lat: -0.0934, lng: 34.7489 },
    probability: 71,
    risk_level: 'medium',
    status: 'in_progress',
    assigned_team: 'Beta Team',
    last_updated: '2026-03-20T16:00:00Z',
    notes: 'Assessment phase',
  },
  {
    id: 'HAB-014',
    coordinates: { lat: -0.1067, lng: 34.7623 },
    probability: 97,
    risk_level: 'high',
    status: 'pending',
    assigned_team: 'Alpha Team',
    last_updated: '2026-03-21T05:30:00Z',
    notes: 'High priority - near school',
  },
  {
    id: 'HAB-015',
    coordinates: { lat: -0.0889, lng: 34.7656 },
    probability: 64,
    risk_level: 'medium',
    status: 'treated',
    assigned_team: 'Delta Team',
    last_updated: '2026-03-15T13:00:00Z',
    notes: 'Minor habitat, successfully treated',
  },
  {
    id: 'HAB-016',
    coordinates: { lat: -0.1134, lng: 34.7512 },
    probability: 88,
    risk_level: 'high',
    status: 'pending',
    assigned_team: 'Gamma Team',
    last_updated: '2026-03-20T17:45:00Z',
    notes: '',
  },
  {
    id: 'HAB-017',
    coordinates: { lat: -0.0945, lng: 34.7701 },
    probability: 76,
    risk_level: 'medium',
    status: 'in_progress',
    assigned_team: 'Beta Team',
    last_updated: '2026-03-21T08:45:00Z',
    notes: 'Community outreach in progress',
  },
  {
    id: 'HAB-018',
    coordinates: { lat: -0.1089, lng: 34.7478 },
    probability: 92,
    risk_level: 'high',
    status: 'treated',
    assigned_team: 'Alpha Team',
    last_updated: '2026-03-14T10:15:00Z',
    notes: 'Follow-up inspection passed',
  },
  {
    id: 'HAB-019',
    coordinates: { lat: -0.0878, lng: 34.7589 },
    probability: 69,
    risk_level: 'medium',
    status: 'pending',
    assigned_team: 'Delta Team',
    last_updated: '2026-03-20T09:20:00Z',
    notes: '',
  },
  {
    id: 'HAB-020',
    coordinates: { lat: -0.1167, lng: 34.7634 },
    probability: 84,
    risk_level: 'high',
    status: 'in_progress',
    assigned_team: 'Gamma Team',
    last_updated: '2026-03-21T07:50:00Z',
    notes: 'Collaborative treatment with local health center',
  },
  {
    id: 'HAB-021',
    coordinates: { lat: -0.0923, lng: 34.7534 },
    probability: 78,
    risk_level: 'medium',
    status: 'treated',
    assigned_team: 'Beta Team',
    last_updated: '2026-03-13T16:30:00Z',
    notes: 'Area secured',
  },
  {
    id: 'HAB-022',
    coordinates: { lat: -0.1045, lng: 34.7667 },
    probability: 95,
    risk_level: 'high',
    status: 'pending',
    assigned_team: 'Alpha Team',
    last_updated: '2026-03-21T06:00:00Z',
    notes: 'Urgent - expanding habitat',
  },
  {
    id: 'HAB-023',
    coordinates: { lat: -0.0901, lng: 34.7612 },
    probability: 72,
    risk_level: 'medium',
    status: 'in_progress',
    assigned_team: 'Delta Team',
    last_updated: '2026-03-20T15:15:00Z',
    notes: 'Drainage improvement needed',
  },
  {
    id: 'HAB-024',
    coordinates: { lat: -0.1178, lng: 34.7556 },
    probability: 81,
    risk_level: 'high',
    status: 'treated',
    assigned_team: 'Gamma Team',
    last_updated: '2026-03-12T11:40:00Z',
    notes: 'Complete treatment verified',
  },
  {
    id: 'HAB-025',
    coordinates: { lat: -0.0967, lng: 34.7723 },
    probability: 90,
    risk_level: 'high',
    status: 'pending',
    assigned_team: 'Beta Team',
    last_updated: '2026-03-21T04:30:00Z',
    notes: '',
  },
  {
    id: 'HAB-026',
    coordinates: { lat: -0.1112, lng: 34.7601 },
    probability: 66,
    risk_level: 'medium',
    status: 'in_progress',
    assigned_team: 'Alpha Team',
    last_updated: '2026-03-20T13:00:00Z',
    notes: 'Environmental assessment ongoing',
  },
  {
    id: 'HAB-027',
    coordinates: { lat: -0.0856, lng: 34.7578 },
    probability: 85,
    risk_level: 'high',
    status: 'treated',
    assigned_team: 'Delta Team',
    last_updated: '2026-03-11T14:55:00Z',
    notes: 'Successful intervention',
  },
  {
    id: 'HAB-028',
    coordinates: { lat: -0.1145, lng: 34.7689 },
    probability: 74,
    risk_level: 'medium',
    status: 'pending',
    assigned_team: 'Gamma Team',
    last_updated: '2026-03-20T12:30:00Z',
    notes: '',
  },
  {
    id: 'HAB-029',
    coordinates: { lat: -0.0989, lng: 34.7645 },
    probability: 89,
    risk_level: 'high',
    status: 'in_progress',
    assigned_team: 'Beta Team',
    last_updated: '2026-03-21T09:00:00Z',
    notes: 'Large-scale treatment operation',
  },
  {
    id: 'HAB-030',
    coordinates: { lat: -0.1034, lng: 34.7523 },
    probability: 77,
    risk_level: 'medium',
    status: 'treated',
    assigned_team: 'Alpha Team',
    last_updated: '2026-03-10T17:20:00Z',
    notes: 'Habitat eliminated',
  },
];

// Mock weekly statistics (last 8 weeks)
export const mockWeeklyStats: WeeklyStat[] = [
  { week: 'Week 6', detected: 12 },
  { week: 'Week 7', detected: 18 },
  { week: 'Week 8', detected: 15 },
  { week: 'Week 9', detected: 22 },
  { week: 'Week 10', detected: 19 },
  { week: 'Week 11', detected: 25 },
  { week: 'Week 12', detected: 28 },
  { week: 'Week 13', detected: 30 },
];

// Mock pipeline runs
export const mockPipelineRuns: PipelineRun[] = [
  {
    run_id: 'RUN-005',
    timestamp: '2026-03-17T02:00:00Z',
    status: 'completed',
    tiles: 1247,
    duration_seconds: 3421,
    steps: {
      ingest: 'completed',
      predict: 'completed',
      cluster: 'completed',
    },
  },
  {
    run_id: 'RUN-004',
    timestamp: '2026-03-10T02:00:00Z',
    status: 'completed',
    tiles: 1198,
    duration_seconds: 3215,
    steps: {
      ingest: 'completed',
      predict: 'completed',
      cluster: 'completed',
    },
  },
  {
    run_id: 'RUN-003',
    timestamp: '2026-03-03T02:00:00Z',
    status: 'completed',
    tiles: 1223,
    duration_seconds: 3567,
    steps: {
      ingest: 'completed',
      predict: 'completed',
      cluster: 'completed',
    },
  },
  {
    run_id: 'RUN-002',
    timestamp: '2026-02-24T02:00:00Z',
    status: 'failed',
    tiles: 456,
    duration_seconds: 892,
    steps: {
      ingest: 'completed',
      predict: 'failed',
      cluster: 'pending',
    },
  },
  {
    run_id: 'RUN-001',
    timestamp: '2026-02-17T02:00:00Z',
    status: 'completed',
    tiles: 1165,
    duration_seconds: 3098,
    steps: {
      ingest: 'completed',
      predict: 'completed',
      cluster: 'completed',
    },
  },
];

// Mock ground truth training points
export const mockGroundTruthPoints: GroundTruthPoint[] = [
  {
    id: 'GT-001',
    lat: -0.0945,
    lng: 34.7612,
    label: 'present',
    date_observed: '2026-02-15',
    notes: 'Confirmed breeding site',
    submitted_by: 'Dr. James Kamau',
    created_at: '2026-02-15T10:30:00Z',
    use_in_model: true,
  },
  {
    id: 'GT-002',
    lat: -0.1023,
    lng: 34.7534,
    label: 'present',
    date_observed: '2026-02-16',
    notes: 'Active larvae observed',
    submitted_by: 'Dr. James Kamau',
    created_at: '2026-02-16T14:20:00Z',
    use_in_model: true,
  },
  {
    id: 'GT-003',
    lat: -0.0878,
    lng: 34.7689,
    label: 'absent',
    date_observed: '2026-02-17',
    notes: 'False positive from satellite imagery',
    submitted_by: 'Sarah Omondi',
    created_at: '2026-02-17T09:15:00Z',
    use_in_model: true,
  },
  {
    id: 'GT-004',
    lat: -0.1156,
    lng: 34.7567,
    label: 'present',
    date_observed: '2026-02-18',
    notes: 'Large stagnant pool',
    submitted_by: 'Dr. James Kamau',
    created_at: '2026-02-18T11:45:00Z',
    use_in_model: true,
  },
  {
    id: 'GT-005',
    lat: -0.0923,
    lng: 34.7645,
    label: 'absent',
    date_observed: '2026-02-19',
    notes: 'Temporary puddle, dried out',
    submitted_by: 'Sarah Omondi',
    created_at: '2026-02-19T16:00:00Z',
    use_in_model: true,
  },
  {
    id: 'GT-006',
    lat: -0.1089,
    lng: 34.7598,
    label: 'present',
    date_observed: '2026-02-20',
    notes: 'Irrigation channel',
    submitted_by: 'Dr. James Kamau',
    created_at: '2026-02-20T08:30:00Z',
    use_in_model: true,
  },
];

// Helper function to calculate summary stats
export function calculateSummaryStats(habitats: Habitat[]) {
  const total = habitats.length;
  const cleared = habitats.filter((h) => h.status === 'treated').length;
  const inProgress = habitats.filter((h) => h.status === 'in_progress').length;
  const pending = habitats.filter((h) => h.status === 'pending').length;
  
  // Mock false positive rate (in real app, would come from ground truth validation)
  const fpr = 8.3;
  
  return {
    total,
    cleared,
    in_progress: inProgress,
    pending,
    fpr,
  };
}

// Helper function to get status breakdown for charts
export function getStatusBreakdown(habitats: Habitat[]) {
  const total = habitats.length;
  const cleared = habitats.filter((h) => h.status === 'treated').length;
  const inProgress = habitats.filter((h) => h.status === 'in_progress').length;
  const pending = habitats.filter((h) => h.status === 'pending').length;
  
  return [
    { name: 'Treated', value: cleared, percentage: Math.round((cleared / total) * 100) },
    { name: 'In Progress', value: inProgress, percentage: Math.round((inProgress / total) * 100) },
    { name: 'Pending', value: pending, percentage: Math.round((pending / total) * 100) },
  ];
}