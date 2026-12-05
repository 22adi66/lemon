import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder',
  {
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  }
);

export const DEFAULT_HOSPITALS = [
  {
    id: 'st-aurelia',
    name: 'St. Aurelia General',
    code: 'SA-2041',
    address: 'Road No. 12, Banjara Hills, Hyderabad',
    lat: 17.4156,
    lng: 78.4347,
  },
  {
    id: 'apollo-jh',
    name: 'Apollo Trauma Centre, Jubilee Hills',
    code: 'AP-1088',
    address: 'Film Nagar, Jubilee Hills, Hyderabad',
    lat: 17.4153,
    lng: 78.4126,
  },
  {
    id: 'care-bh',
    name: 'Care Hospitals, Banjara Hills',
    code: 'CR-3012',
    address: 'Road No. 1, Banjara Hills, Hyderabad',
    lat: 17.4121,
    lng: 78.4488,
  },
];

export const HYDERABAD_ZONES = [
  { name: 'Road No. 36, Jubilee Hills, Hyderabad', lat: 17.4312, lng: 78.4095 },
  { name: 'Madhapur Main Road, Hyderabad', lat: 17.4415, lng: 78.3965 },
  { name: 'Road No. 12, Banjara Hills, Hyderabad', lat: 17.4126, lng: 78.4414 },
  { name: 'Film Nagar, Jubilee Hills, Hyderabad', lat: 17.4178, lng: 78.4112 },
  { name: 'Outer Ring Road, Gachibowli', lat: 17.4401, lng: 78.3489 },
];
