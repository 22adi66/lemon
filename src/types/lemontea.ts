export type IncidentStatus =
  | 'pending'
  | 'enroute_scene'
  | 'at_scene'
  | 'enroute_hospital'
  | 'at_hospital'
  | 'completed'
  | 'cancelled';

export type AmbulanceTier = 'P1' | 'P2' | 'P3' | 'P4';

export interface MciData {
  cause: string;
  count: string;
  units: number;
}

export interface HospitalRecord {
  id: string;
  name: string;
  code: string;
  address: string;
  lat: number;
  lng: number;
  ed_free: number;
  ed_total: number;
  icu_free: number;
  icu_total: number;
  picu_free: number;
  picu_total: number;
  nicu_free: number;
  nicu_total: number;
  vent_free: number;
  vent_total: number;
  ot_free: number;
  ot_total: number;
  blood_units: number;
  blood_o_pos: number;
  ct_available: boolean;
  mri_available: boolean;
  cath_available: boolean;
  cardiologist_oncall: boolean;
  neurosurgeon_available: boolean;
  trauma_available: boolean;
  updated_at: string;
}

export interface DriverRecord {
  id: string;
  org_name: string;
  org_code: string;
  emp_id: string;
  unit_code: string;
  tier: AmbulanceTier;
  phone: string;
  is_online: boolean;
  lat: number;
  lng: number;
  trips_completed: number;
  avg_response_min: number;
  updated_at: string;
}

export interface IncidentRecord {
  id: string;
  status: IncidentStatus;
  priority: string;
  level: number;
  category: string;
  silent_sos: boolean;
  who: 'self' | 'other';
  reporter_label: string;
  patient_name: string;
  patient_age: string;
  patient_sex: string;
  patient_phone: string;
  emergency_contact: string;
  home_address: string;
  blood_group: string;
  allergies: string;
  medical_history: string;
  special_needs: string;
  pickup_address: string;
  pickup_lat: number;
  pickup_lng: number;
  hospital_id: string;
  hospital_name: string;
  hospital_locked: boolean;
  hospital_lat: number;
  hospital_lng: number;
  driver_id: string | null;
  driver_emp: string | null;
  driver_org: string | null;
  driver_tier: string | null;
  driver_phone: string | null;
  ambulance_unit: string | null;
  amb_lat: number | null;
  amb_lng: number | null;
  eta_seconds: number;
  distance_km: number;
  consciousness: string;
  spo2: string;
  bp: string;
  treatments: string[];
  mci_data: MciData | null;
  handover_by: string | null;
  accepted_at: string | null;
  scene_at: string | null;
  onboard_at: string | null;
  arrived_hospital_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatMessageRecord {
  id: string;
  incident_id: string;
  sender_role: 'hospital' | 'driver' | 'system';
  sender_name: string;
  body: string;
  attachment_url: string | null;
  attachment_name: string | null;
  created_at: string;
}

export interface MciEventRecord {
  id: string;
  hospital_id: string;
  incident_id: string | null;
  title: string;
  active: boolean;
  critical_count: number;
  serious_count: number;
  stable_count: number;
  ambulances_expected: number;
  ambulances_arrived: number;
  redirected_count: number;
  support_requested: boolean;
  created_at: string;
  updated_at: string;
}

export interface CitizenMedicalProfile {
  name: string;
  age: string;
  sex: string;
  phone: string;
  emergency_contact: string;
  home_address: string;
  blood_group: string;
  allergies: string;
  medical_history: string;
}
