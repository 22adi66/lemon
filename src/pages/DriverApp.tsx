import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Ambulance,
  Bell,
  Building2,
  Check,
  ChevronLeft,
  Clock,
  FileText,
  Lock,
  LogOut,
  MapPin,
  MessageSquare,
  Moon,
  Navigation,
  Phone,
  Radio,
  Shield,
  Sun,
  User,
  Video,
  VolumeX,
} from 'lucide-react';
import { supabase, DEFAULT_HOSPITALS, HYDERABAD_ZONES } from '../lib/supabase';
import { emitLiveSync, subscribeLiveSync } from '../lib/liveSync';
import { LiveMap } from '../components/LiveMap';
import {
  fetchRoadRoute,
  formatMMSS,
  formatTime,
  haversineKm,
  interpolateAlongRoute,
  type LatLng,
} from '../lib/geo';
import { playPing, playSosAlert, playSuccessChime } from '../lib/audio';
import { useTheme } from '../lib/theme';
import type { AmbulanceTier, DriverRecord, IncidentRecord } from '../types/lemontea';

const ORGS = [
  'RED.Health Fleet',
  'Deccan Emergency Services',
  'Apollo Fleet Ops',
  'Other (type name)',
];

const TIERS: Array<[AmbulanceTier, string, string]> = [
  ['P1', 'ALS', 'Advanced Life Support, cardiac and ventilator'],
  ['P2', 'BLS', 'Basic Life Support, EMT and oxygen'],
  ['P3', 'Trauma', 'Rapid first-responder unit'],
  ['P4', 'Transport', 'Patient transport, basic medical van'],
];

const STATUS_OPTS = ['Conscious', 'Unconscious', 'Critical bleeding'];
const SUPPORT_OPTS = ['Oxygen', 'CPR', 'Bleeding control', 'Immobilization'];

export const DriverApp: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const [searchParams] = useSearchParams();
  const isDemo = searchParams.get('demo') === '1';
  const showBack = !embedded && !isDemo;
  const wrap = (children: React.ReactNode) =>
    embedded ? <>{children}</> : (
      <div className="phone-shell">
        <div className="app">{children}</div>
      </div>
    );
  const { dark, toggleTheme } = useTheme();

  // Login form state
  const [org, setOrg] = useState(ORGS[0]);
  const [customOrg, setCustomOrg] = useState('');
  const [orgCode, setOrgCode] = useState('ORG-HYD-09');
  const [empId, setEmpId] = useState('EMP-4082');
  const [tier, setTier] = useState<AmbulanceTier>('P2');
  const [phone, setPhone] = useState('9848012345');
  const [pin, setPin] = useState('1234');
  const [otpSent, setOtpSent] = useState(true);
  const [loginErr, setLoginErr] = useState<Record<string, string>>({});

  // Authenticated driver state
  const [driver, setDriver] = useState<DriverRecord | null>(() => {
    try {
      const saved = localStorage.getItem('lemontea_driver_profile');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [online, setOnline] = useState(() => isDemo);
  // Jubilee Hills Checkpost (~1.4 km from Road No. 36 Jubilee Hills & ~1.9 km from Banjara Hills ER)
  const [ambPos, setAmbPos] = useState<LatLng>([17.4258, 78.4198]);
  const [simDrive, setSimDrive] = useState(true);

  // Auto-provision demo driver when ?demo=1 so the 3-phone demo is ready immediately
  useEffect(() => {
    if (!isDemo) return;
    const demoDriver: DriverRecord = driver || {
      id: 'EMP-4082',
      org_name: 'RED.Health Fleet',
      org_code: 'ORG-HYD-09',
      emp_id: 'EMP-4082',
      unit_code: 'LM-082',
      tier: 'P1',
      phone: '9848012345',
      is_online: true,
      lat: 17.4258,
      lng: 78.4198,
      trips_completed: 6,
      avg_response_min: 4.2,
      updated_at: new Date().toISOString(),
    };
    if (!driver) {
      localStorage.setItem('lemontea_driver_profile', JSON.stringify(demoDriver));
      setDriver(demoDriver);
    }
    setOnline(true);
    supabase.from('drivers').upsert({ ...demoDriver, is_online: true, updated_at: new Date().toISOString() });
  }, [isDemo]);

  // Dispatch / job state
  const [pendingOffer, setPendingOffer] = useState<IncidentRecord | null>(null);
  const [offerLeft, setOfferLeft] = useState(30);
  const [activeJob, setActiveJob] = useState<IncidentRecord | null>(null);
  const [receipt, setReceipt] = useState<IncidentRecord | null>(null);
  const [routePts, setRoutePts] = useState<LatLng[]>([]);
  const [docCall, setDocCall] = useState(false);

  // On-scene vitals form
  const [pStatus, setPStatus] = useState('');
  const [pSupport, setPSupport] = useState<string[]>([]);
  const [pSpo2, setPSpo2] = useState('96%');
  const [pBp, setPBp] = useState('118/76 mmHg');

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const routeRef = useRef<LatLng[]>([]);
  const driveProgressRef = useRef(0);
  const activeJobRef = useRef<IncidentRecord | null>(null);
  activeJobRef.current = activeJob;

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  };

  // Sync driver record to Supabase when online status changes
  const upsertDriver = async (d: DriverRecord, isOnline: boolean) => {
    const updated = { ...d, is_online: isOnline, lat: ambPos[0], lng: ambPos[1], updated_at: new Date().toISOString() };
    await supabase.from('drivers').upsert(updated);
  };

  // Handle shift login
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const finalOrg = org.startsWith('Other') ? customOrg.trim() : org;
    if (!finalOrg) errs.code = 'Enter the organization name';
    if (!/^ORG-[A-Z]{3}-\d{2}$/i.test(orgCode.trim())) errs.code = 'Use format ORG-HYD-09';
    if (!/^EMP-\d{4}$/i.test(empId.trim())) errs.emp = 'Use format EMP-4082';
    if (!/^\d{10}$/.test(phone.trim())) errs.phone = 'Enter a 10-digit mobile number';
    else if (!otpSent) errs.phone = 'Tap Send PIN first';
    else if (pin.trim() !== '1234') errs.pin = 'Wrong PIN (demo PIN is 1234)';

    setLoginErr(errs);
    if (Object.keys(errs).length) return;

    const unitCode = 'LM-' + (empId.replace(/\D/g, '').slice(-3) || '204');
    const newDriver: DriverRecord = {
      id: empId.trim().toUpperCase(),
      org_name: finalOrg,
      org_code: orgCode.trim().toUpperCase(),
      emp_id: empId.trim().toUpperCase(),
      unit_code: unitCode,
      tier,
      phone: phone.trim(),
      is_online: true,
      lat: ambPos[0],
      lng: ambPos[1],
      trips_completed: 6,
      avg_response_min: 4.2,
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase.from('drivers').upsert(newDriver);
    if (error) {
      showToast(`Error: ${error.message}`);
      console.error(error);
    }

    localStorage.setItem('lemontea_driver_profile', JSON.stringify(newDriver));
    setDriver(newDriver);
    setOnline(true);
    playSuccessChime();
    showToast(`Shift started · Unit ${unitCode} ONLINE`);
  };

  const toggleOnline = async () => {
    if (!driver) return;
    const next = !online;
    setOnline(next);
    await upsertDriver(driver, next);
    playPing();
    showToast(next ? 'You are ONLINE for dispatches' : 'You are OFFLINE');
  };

  const endShift = async () => {
    if (driver) {
      await upsertDriver(driver, false);
    }
    localStorage.removeItem('lemontea_driver_profile');
    setDriver(null);
    setOnline(false);
    setActiveJob(null);
    setPendingOffer(null);
    setReceipt(null);
  };

  // Listen for pending SOS incidents when driver is online and idle
  useEffect(() => {
    if (!driver || !online) return;

    const applyIncoming = (inc: IncidentRecord) => {
      if (inc.status === 'pending' && !activeJob) {
        setPendingOffer((prev) => {
          if (!prev) {
            setOfferLeft(30);
            playSosAlert();
            return inc;
          }
          return prev.id === inc.id ? inc : prev;
        });
        return;
      }
      setPendingOffer((prev) => (prev && prev.id === inc.id && inc.status !== 'pending' ? null : prev));
      setActiveJob((prev) => {
        if (!prev || prev.id !== inc.id) return prev;
        if (inc.status === 'cancelled') {
          showToast('Caller cancelled this dispatch');
          return null;
        }
        if (inc.status === 'completed') {
          playSuccessChime();
          setReceipt(inc);
          return null;
        }
        if (inc.hospital_locked && !prev.hospital_locked) {
          showToast(`Hospital ER confirmed: ${inc.hospital_name}`);
        }
        return {
          ...inc,
          hospital_locked: Boolean(prev.hospital_locked || inc.hospital_locked),
        };
      });
    };

    const checkPending = async () => {
      if (activeJob || pendingOffer) return;
      const { data } = await supabase
        .from('incidents')
        .select('*')
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(1);
      if (data && data.length > 0) {
        applyIncoming(data[0] as IncidentRecord);
      }
    };
    checkPending();

    const unsubLocal = subscribeLiveSync((pkt) => {
      if (pkt.type === 'demo_reset') {
        setPendingOffer(null);
        setActiveJob(null);
        setReceipt(null);
      } else if (pkt.type === 'incident_upsert' && pkt.incident) {
        applyIncoming(pkt.incident);
      }
    });

    const ch = supabase
      .channel(`driver-dispatch-${driver.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'incidents' },
        (payload) => {
          if (payload.new) applyIncoming(payload.new as IncidentRecord);
        }
      )
      .subscribe();

    return () => {
      unsubLocal();
      supabase.removeChannel(ch);
    };
  }, [driver?.id, online, activeJob?.id, pendingOffer?.id]);

  // Offer ring countdown: in demo mode, hold at 1s so it NEVER auto-accepts before you click ACCEPT!
  useEffect(() => {
    if (!pendingOffer) return;
    if (offerLeft <= 0) {
      if (!isDemo) acceptOffer();
      return;
    }
    if (isDemo && offerLeft <= 1) return;
    const t = window.setTimeout(() => setOfferLeft((s) => s - 1), 1000);
    return () => window.clearTimeout(t);
  }, [pendingOffer?.id, offerLeft, isDemo]);

  // Fetch road route when active job enters enroute_scene or enroute_hospital
  useEffect(() => {
    if (!activeJob) {
      setRoutePts([]);
      routeRef.current = [];
      return;
    }
    const loadRoute = async () => {
      if (activeJob.status === 'enroute_scene') {
        const res = await fetchRoadRoute(ambPos, [activeJob.pickup_lat, activeJob.pickup_lng]);
        setRoutePts(res.points);
        routeRef.current = res.points;
        driveProgressRef.current = 0;
      } else if (activeJob.status === 'enroute_hospital') {
        const res = await fetchRoadRoute(
          [activeJob.pickup_lat, activeJob.pickup_lng],
          [activeJob.hospital_lat, activeJob.hospital_lng]
        );
        setRoutePts(res.points);
        routeRef.current = res.points;
        driveProgressRef.current = 0;
      }
    };
    loadRoute();
  }, [activeJob?.id, activeJob?.status, activeJob?.hospital_id]);

  // Live GPS streaming OR Smooth Simulated Road Driving (streams real coordinates to Supabase!)
  useEffect(() => {
    if (!activeJob) return;
    if (activeJob.status !== 'enroute_scene' && activeJob.status !== 'enroute_hospital') return;

    if (simDrive) {
      const interval = window.setInterval(async () => {
        const curJob = activeJobRef.current;
        if (!curJob) return;
        const pts = routeRef.current;
        if (pts.length < 2) return;
        if (driveProgressRef.current >= 1) {
          window.clearInterval(interval);
          return;
        }
        driveProgressRef.current = Math.min(1, driveProgressRef.current + 0.08);
        const nextPos = interpolateAlongRoute(pts, driveProgressRef.current);
        setAmbPos(nextPos);

        const target: LatLng =
          curJob.status === 'enroute_scene'
            ? [curJob.pickup_lat, curJob.pickup_lng]
            : [curJob.hospital_lat, curJob.hospital_lng];
        const remKm = Math.max(0.1, +(haversineKm(nextPos, target) * 1.2).toFixed(1));
        const remSec = Math.max(0, Math.round((1 - driveProgressRef.current) * 120));

        const nextStatus =
          driveProgressRef.current >= 1 && curJob.status === 'enroute_hospital'
            ? 'at_hospital'
            : curJob.status;

        const updates: Partial<IncidentRecord> = {
          status: nextStatus,
          amb_lat: nextPos[0],
          amb_lng: nextPos[1],
          distance_km: driveProgressRef.current >= 1 ? 0 : remKm,
          eta_seconds: driveProgressRef.current >= 1 ? 0 : remSec,
          updated_at: new Date().toISOString(),
        };

        if (nextStatus === 'at_hospital' && curJob.status !== 'at_hospital') {
          updates.arrived_hospital_at = new Date().toISOString();
          playSuccessChime();
          showToast('Reached Hospital ER Gate!');
        }

        setActiveJob((prev) => {
          const base = prev || curJob;
          const merged = {
            ...base,
            ...updates,
            hospital_locked: Boolean(base.hospital_locked),
          } as IncidentRecord;
          emitLiveSync({
            type: 'incident_upsert',
            incident: merged,
            progress: driveProgressRef.current,
          });
          return merged;
        });

        await supabase.from('incidents').update(updates).eq('id', curJob.id);
        if (driveProgressRef.current >= 1) {
          window.clearInterval(interval);
        }
      }, 1200);

      return () => window.clearInterval(interval);
    } else if (navigator.geolocation) {
      const watchId = navigator.geolocation.watchPosition(
        async (pos) => {
          const nextPos: LatLng = [pos.coords.latitude, pos.coords.longitude];
          setAmbPos(nextPos);
          const target: LatLng =
            activeJob.status === 'enroute_scene'
              ? [activeJob.pickup_lat, activeJob.pickup_lng]
              : [activeJob.hospital_lat, activeJob.hospital_lng];
          const remKm = Math.max(0.1, +(haversineKm(nextPos, target) * 1.2).toFixed(1));
          const remSec = Math.max(15, Math.round((remKm / 30) * 3600));
          await supabase
            .from('incidents')
            .update({
              amb_lat: nextPos[0],
              amb_lng: nextPos[1],
              distance_km: remKm,
              eta_seconds: remSec,
              updated_at: new Date().toISOString(),
            })
            .eq('id', activeJob.id);
        },
        () => {},
        { enableHighAccuracy: true }
      );
      return () => navigator.geolocation.clearWatch(watchId);
    }
  }, [activeJob?.id, activeJob?.status, simDrive]);

  const acceptOffer = async () => {
    if (!pendingOffer || !driver) return;
    const inc = pendingOffer;
    setPendingOffer(null);

    const acceptedInc: IncidentRecord = {
      ...inc,
      status: 'enroute_scene',
      driver_id: driver.id,
      driver_emp: driver.emp_id,
      driver_org: driver.org_name,
      driver_tier: driver.tier,
      driver_phone: driver.phone,
      ambulance_unit: driver.unit_code,
      amb_lat: ambPos[0],
      amb_lng: ambPos[1],
      eta_seconds: 120,
      accepted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    // Instant <1ms sync across all open phones!
    setActiveJob(acceptedInc);
    setPStatus('');
    setPSupport([]);
    emitLiveSync({ type: 'incident_upsert', incident: acceptedInc, progress: 0 });
    playSuccessChime();

    const { data, error } = await supabase
      .from('incidents')
      .update({
        status: 'enroute_scene',
        driver_id: driver.id,
        driver_emp: driver.emp_id,
        driver_org: driver.org_name,
        driver_tier: driver.tier,
        driver_phone: driver.phone,
        ambulance_unit: driver.unit_code,
        amb_lat: ambPos[0],
        amb_lng: ambPos[1],
        eta_seconds: 120,
        accepted_at: acceptedInc.accepted_at,
        updated_at: acceptedInc.updated_at,
      })
      .eq('id', inc.id)
      .select()
      .single();

    if (error || !data) {
      showToast('Dispatch error');
      return;
    }

    await supabase.from('chat_messages').insert({
      incident_id: inc.id,
      sender_role: 'driver',
      sender_name: `${driver.emp_id} (${driver.unit_code})`,
      body: `Driver ${driver.emp_id} (${driver.org_name}, ${driver.tier}) accepted dispatch. Unit ${driver.unit_code} heading to scene.`,
    });
  };

  const declineOffer = () => {
    setPendingOffer(null);
    showToast('Dispatch declined');
  };

  const sendQuickMsg = async (text: string) => {
    if (!activeJob || !driver) return;
    await supabase.from('chat_messages').insert({
      incident_id: activeJob.id,
      sender_role: 'driver',
      sender_name: `${driver.emp_id} (${driver.unit_code})`,
      body: text,
    });
    playPing();
    showToast(`Sent: ${text}`);
  };

  const markAtScene = async () => {
    if (!activeJob || !driver) return;
    const nowIso = new Date().toISOString();
    const updated: IncidentRecord = {
      ...activeJob,
      status: 'at_scene',
      amb_lat: activeJob.pickup_lat,
      amb_lng: activeJob.pickup_lng,
      eta_seconds: 0,
      distance_km: 0,
      scene_at: nowIso,
      updated_at: nowIso,
    };
    setActiveJob(updated);
    emitLiveSync({ type: 'incident_upsert', incident: updated, progress: 1 });
    playPing();

    await supabase
      .from('incidents')
      .update({
        status: 'at_scene',
        amb_lat: activeJob.pickup_lat,
        amb_lng: activeJob.pickup_lng,
        eta_seconds: 0,
        distance_km: 0,
        scene_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', activeJob.id);

    await supabase.from('chat_messages').insert({
      incident_id: activeJob.id,
      sender_role: 'driver',
      sender_name: `${driver.emp_id} (${driver.unit_code})`,
      body: `Ambulance ${driver.unit_code} reached the scene.`,
    });
  };

  const markOnboard = async () => {
    if (!activeJob || !driver) return;
    if (!pStatus) {
      showToast('Tap the patient status first');
      return;
    }
    const nowIso = new Date().toISOString();
    const updated: IncidentRecord = {
      ...activeJob,
      status: 'enroute_hospital',
      consciousness: pStatus,
      spo2: pSpo2 || 'Not available',
      bp: pBp || 'Not available',
      treatments: pSupport,
      hospital_locked: true,
      eta_seconds: 120,
      distance_km: 2.2,
      onboard_at: nowIso,
      updated_at: nowIso,
    };
    setActiveJob(updated);
    emitLiveSync({ type: 'incident_upsert', incident: updated, progress: 0 });
    playSuccessChime();
    showToast('Hospital ER notified: patient incoming!');

    await supabase
      .from('incidents')
      .update({
        status: 'enroute_hospital',
        consciousness: pStatus,
        spo2: pSpo2 || 'Not available',
        bp: pBp || 'Not available',
        treatments: pSupport,
        hospital_locked: true,
        eta_seconds: 120,
        distance_km: 2.2,
        onboard_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', activeJob.id);

    await supabase.from('chat_messages').insert({
      incident_id: activeJob.id,
      sender_role: 'driver',
      sender_name: `${driver.emp_id} (${driver.unit_code})`,
      body: `Patient onboard. Status: ${pStatus}. SpO2: ${pSpo2}, BP: ${pBp}.${
        pSupport.length ? ` Support: ${pSupport.join(', ')}.` : ''
      } Heading to ${activeJob.hospital_name}.`,
    });

    // If Mass-Casualty Incident, activate MCI event at hospital
    if (activeJob.mci_data) {
      await supabase.from('mci_events').upsert({
        id: 'MC-' + activeJob.id.replace('LT-', ''),
        hospital_id: activeJob.hospital_id,
        incident_id: activeJob.id,
        title: activeJob.mci_data.cause,
        active: true,
        critical_count: 3,
        serious_count: 5,
        stable_count: 4,
        ambulances_expected: activeJob.mci_data.units || 3,
        ambulances_arrived: 0,
        redirected_count: 2,
      });
    }
  };

  const completeHandover = async () => {
    if (!activeJob || !driver) return;
    const nowIso = new Date().toISOString();
    const completedInc: IncidentRecord = {
      ...activeJob,
      status: 'completed',
      handover_by: 'Driver confirmed',
      completed_at: nowIso,
      updated_at: nowIso,
    };
    setActiveJob(null);
    setAmbPos([17.4258, 78.4198]);
    setReceipt(completedInc);
    emitLiveSync({ type: 'incident_upsert', incident: completedInc, progress: 1 });
    playSuccessChime();

    await supabase
      .from('incidents')
      .update({
        status: 'completed',
        handover_by: 'Driver confirmed',
        completed_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', activeJob.id);

    const nextTrips = (driver.trips_completed || 6) + 1;
    const updatedDriver = { ...driver, trips_completed: nextTrips };
    setDriver(updatedDriver);
    localStorage.setItem('lemontea_driver_profile', JSON.stringify(updatedDriver));
    await supabase.from('drivers').update({ trips_completed: nextTrips }).eq('id', driver.id);
  };

  const triggerTestDispatch = async () => {
    const z = HYDERABAD_ZONES[Math.floor(Math.random() * HYDERABAD_ZONES.length)];
    const h = DEFAULT_HOSPITALS[0];
    const incId = 'LT-' + Math.floor(1000 + Math.random() * 9000);
    await supabase.from('incidents').insert({
      id: incId,
      status: 'pending',
      priority: 'P1',
      level: 1,
      category: 'Road accident',
      silent_sos: false,
      who: 'other',
      reporter_label: 'Good Samaritan Witness',
      patient_name: 'Unknown Patient',
      patient_phone: '+91 90000 12345',
      pickup_address: z.name,
      pickup_lat: z.lat,
      pickup_lng: z.lng,
      hospital_id: h.id,
      hospital_name: h.name,
      hospital_lat: h.lat,
      hospital_lng: h.lng,
      eta_seconds: 150,
      distance_km: 2.4,
    });
  };

  // 1. LOGIN SCREEN
  if (!driver) {
    const codeOk = /^ORG-[A-Z]{3}-\d{2}$/i.test(orgCode.trim());
    return wrap(
      <>
          <main className="view pad screen">
            <div style={{ display: 'flex', justifyContent: !showBack ? 'flex-end' : 'space-between', paddingTop: 12 }}>
              {showBack && (
                <Link to="/" className="ibtn" aria-label="Home">
                  <ChevronLeft size={20} />
                </Link>
              )}
              <button className="ibtn" onClick={toggleTheme} aria-label="Theme">
                {dark ? <Sun size={18} /> : <Moon size={18} />}
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginTop: 8 }}>
              <img src="/logo.png" alt="Lemontea" style={{ height: 70, width: 'auto' }} />
              <h1 style={{ font: '800 28px var(--f-display)', letterSpacing: '0.04em', marginTop: 10 }}>
                LEMONTEA FLEET
              </h1>
              <div style={{ font: '600 14.5px var(--f-display)', color: 'var(--muted)' }}>
                Authorized Paramedic & Driver Shift Login
              </div>
              <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>
                Every second counts. Drive safe.
              </div>
            </div>

            <form onSubmit={handleLogin} style={{ marginTop: 12 }}>
              <label className="field">
                <span>Organization name</span>
                <div className="input">
                  <Building2 size={18} />
                  <select value={org} onChange={(e) => setOrg(e.target.value)}>
                    {ORGS.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                </div>
              </label>

              {org.startsWith('Other') && (
                <label className="field">
                  <span>Custom organization</span>
                  <div className="input">
                    <input value={customOrg} onChange={(e) => setCustomOrg(e.target.value)} placeholder="Organization name" />
                  </div>
                </label>
              )}

              <label className="field">
                <span>Organization code</span>
                <div className="input">
                  <FileText size={18} />
                  <input value={orgCode} onChange={(e) => setOrgCode(e.target.value.toUpperCase())} placeholder="ORG-HYD-09" />
                  {codeOk && <Check size={18} color="var(--ok)" />}
                </div>
                {loginErr.code && <div className="err">{loginErr.code}</div>}
              </label>

              <label className="field">
                <span>Employee ID</span>
                <div className="input">
                  <User size={18} />
                  <input value={empId} onChange={(e) => setEmpId(e.target.value.toUpperCase())} placeholder="EMP-4082" />
                </div>
                {loginErr.emp && <div className="err">{loginErr.emp}</div>}
              </label>

              <div className="field">
                <span>Ambulance type</span>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {TIERS.map(([code, name, desc]) => {
                    const on = tier === code;
                    return (
                      <button
                        type="button"
                        key={code}
                        onClick={() => setTier(code)}
                        style={{
                          textAlign: 'left',
                          padding: '10px 12px',
                          borderRadius: 16,
                          background: on ? 'var(--lemon-soft)' : 'var(--surface)',
                          border: `2px solid ${on ? 'var(--lemon)' : 'var(--line-2)'}`,
                        }}
                      >
                        <b style={{ display: 'block', font: '800 17px var(--f-display)' }}>
                          {code} · {name}
                        </b>
                        <small style={{ color: 'var(--muted)', fontSize: 11.5 }}>{desc}</small>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="field">
                <span>Driver contact number</span>
                <div className="input">
                  <span style={{ fontWeight: 700 }}>+91</span>
                  <input
                    inputMode="numeric"
                    maxLength={10}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                    placeholder="10-digit mobile"
                  />
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      setOtpSent(true);
                      showToast('Shift PIN sent (demo PIN: 1234)');
                    }}
                  >
                    {otpSent ? 'Resend PIN' : 'Send PIN'}
                  </button>
                </div>
                {loginErr.phone && <div className="err">{loginErr.phone}</div>}
              </label>

              {otpSent && (
                <label className="field">
                  <span>Shift PIN</span>
                  <div className="input">
                    <Lock size={18} />
                    <input
                      inputMode="numeric"
                      maxLength={4}
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="1234"
                    />
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>Demo PIN: 1234</div>
                  {loginErr.pin && <div className="err">{loginErr.pin}</div>}
                </label>
              )}

              <button className="big-btn" type="submit" style={{ marginTop: 18, marginBottom: 16 }}>
                <Shield size={20} /> VERIFY AND START SHIFT
              </button>
            </form>
          </main>
          {toast && <div className="toast">{toast}</div>}
      </>
    );
  }

  // 2. HOSPITAL HANDOVER RECEIPT (Driver handed patient to Hospital ER)
  if (receipt) {
    return wrap(
      <>
          <header className="top pad left">
            <h1>Hospital Handover Receipt</h1>
          </header>
          <main className="view pad screen">
            <div className="card" style={{ padding: 18, textAlign: 'center' }}>
              <div
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: '50%',
                  background: 'var(--ok-soft)',
                  color: 'var(--ok)',
                  display: 'grid',
                  placeItems: 'center',
                  margin: '0 auto 8px',
                }}
              >
                <Check size={34} />
              </div>
              <h2 style={{ font: '800 21px var(--f-display)' }}>Handed over to Hospital ER</h2>
              <p style={{ color: 'var(--muted)', fontSize: 13.5 }}>
                Patient received by {receipt.hospital_name} · {formatTime(receipt.completed_at || Date.now())}
              </p>
              <span
                className="mono"
                style={{
                  display: 'inline-block',
                  marginTop: 10,
                  padding: '6px 12px',
                  border: '2px dashed var(--ok)',
                  borderRadius: 10,
                  color: 'var(--ok)',
                  fontSize: 12,
                  fontWeight: 800,
                }}
              >
                {driver.org_name} · {driver.emp_id} · {driver.tier}
              </span>
            </div>

            <div className="card kv" style={{ marginTop: 12 }}>
              <div className="r"><span>Case</span><b>{receipt.id}</b></div>
              <div className="r"><span>Unit</span><b>{driver.unit_code} ({driver.tier})</b></div>
              <div className="r"><span>Patient</span><b>{receipt.patient_name}</b></div>
              <div className="r"><span>Condition</span><b>{receipt.category}</b></div>
              <div className="r"><span>Status</span><b>{receipt.consciousness}</b></div>
              <div className="r"><span>Support</span><b>{receipt.treatments?.join(', ') || 'None'}</b></div>
              <div className="r"><span>Delivered to</span><b>{receipt.hospital_name}</b></div>
            </div>

            <button className="big-btn" style={{ marginTop: 14 }} onClick={() => setReceipt(null)}>
              BACK TO STANDBY
            </button>
          </main>
      </>
    );
  }

  // 3. ACTIVE JOB SCREENS (enroute_scene -> at_scene -> enroute_hospital / at_hospital)
  if (activeJob) {
    // ON SCENE CLINICAL SCREEN
    if (activeJob.status === 'at_scene') {
      return wrap(
        <>
            <header className="top pad left">
              <h1>On Scene</h1>
              <span className="chip crit">{activeJob.priority}</span>
            </header>
            <main className="view pad screen">
              <div className="card" style={{ padding: 12, display: 'flex', gap: 12, alignItems: 'center' }}>
                <span className="avatar">{activeJob.priority}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ display: 'block', fontSize: 15 }}>{activeJob.patient_name}</b>
                  <small style={{ color: 'var(--muted)' }}>
                    {activeJob.category} · {activeJob.pickup_address}
                  </small>
                </div>
              </div>

              <div style={{ font: '700 12.5px var(--f-body)', color: 'var(--muted)', margin: '14px 2px 8px', textTransform: 'uppercase' }}>
                Patient status (tap one)
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {STATUS_OPTS.map((s) => (
                  <button
                    key={s}
                    onClick={() => setPStatus(s)}
                    style={{
                      padding: '10px 14px',
                      borderRadius: 14,
                      fontWeight: 700,
                      background: pStatus === s ? 'var(--lemon-soft)' : 'var(--surface)',
                      border: `2px solid ${pStatus === s ? 'var(--lemon)' : 'var(--line-2)'}`,
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>

              <div style={{ font: '700 12.5px var(--f-body)', color: 'var(--muted)', margin: '14px 2px 8px', textTransform: 'uppercase' }}>
                Support given
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {SUPPORT_OPTS.map((s) => {
                  const on = pSupport.includes(s);
                  return (
                    <button
                      key={s}
                      onClick={() =>
                        setPSupport((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]))
                      }
                      style={{
                        padding: '10px 14px',
                        borderRadius: 14,
                        fontWeight: 700,
                        background: on ? 'var(--lemon-soft)' : 'var(--surface)',
                        border: `2px solid ${on ? 'var(--lemon)' : 'var(--line-2)'}`,
                      }}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12 }}>
                <label className="field" style={{ marginTop: 0 }}>
                  <span>SpO₂</span>
                  <div className="input">
                    <input value={pSpo2} onChange={(e) => setPSpo2(e.target.value)} />
                  </div>
                </label>
                <label className="field" style={{ marginTop: 0 }}>
                  <span>Blood Pressure</span>
                  <div className="input">
                    <input value={pBp} onChange={(e) => setPBp(e.target.value)} />
                  </div>
                </label>
              </div>

              <button className="btn ghost" style={{ marginTop: 14 }} onClick={() => setDocCall(true)}>
                <Video size={18} /> Call ER doctor at {activeJob.hospital_name.split(',')[0]}
              </button>

              <button className="big-btn green" onClick={markOnboard}>
                <Ambulance size={22} /> PATIENT ONBOARD: START ROUTE
              </button>
              <p className="note">Hospital ER sees these updates live the instant you tap.</p>
            </main>

            {docCall && (
              <div className="scrim">
                <div className="card" style={{ width: '100%', padding: 22, textAlign: 'center' }}>
                  <div className="avatar" style={{ width: 64, height: 64, margin: '0 auto 10px' }}>
                    <User size={30} />
                  </div>
                  <h2 style={{ font: '800 20px var(--f-display)' }}>ER Doctor</h2>
                  <p style={{ color: 'var(--muted)', margin: '4px 0 12px', fontSize: 13.5 }}>
                    {activeJob.hospital_name} · Connected
                  </p>
                  <span className="chip ok" style={{ marginBottom: 16 }}>Live audio link</span>
                  <button className="btn primary" onClick={() => setDocCall(false)}>
                    End call
                  </button>
                </div>
              </div>
            )}
            {toast && <div className="toast">{toast}</div>}
        </>
      );
    }

    // NAVIGATION SCREEN (to scene OR to hospital)
    const toHosp = activeJob.status === 'enroute_hospital' || activeJob.status === 'at_hospital';
    const atER = activeJob.status === 'at_hospital';

    return wrap(
      <>
          <div className="split">
            <div className="mapwrap">
              <LiveMap
                center={ambPos}
                ambulancePos={ambPos}
                ambulanceLabel={driver.unit_code}
                pickupPos={!toHosp ? [activeJob.pickup_lat, activeJob.pickup_lng] : null}
                pickupLabel="Pickup"
                hospitalPos={toHosp ? [activeJob.hospital_lat, activeJob.hospital_lng] : null}
                hospitalLabel={activeJob.hospital_name.split(',')[0]}
                routePoints={routePts}
                dark={dark}
              />
              <span className={`chipr chip ${toHosp ? 'ok' : 'crit'}`}>
                {activeJob.priority} · {toHosp ? 'Patient onboard' : activeJob.category.slice(0, 18)}
              </span>
              <div className="map-top-right">
                <button
                  className="chip"
                  style={{ background: 'var(--surface)', border: '1px solid var(--line-2)' }}
                  onClick={() => setSimDrive((s) => !s)}
                >
                  <Radio size={13} color={simDrive ? 'var(--ok)' : 'var(--info)'} />
                  {simDrive ? 'Sim Drive' : 'Real GPS'}
                </button>
              </div>
            </div>

            <div className="drawer screen">
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                <b className="mono" style={{ font: '800 40px/1 var(--f-display)' }}>
                  {atER ? 'AT ER' : formatMMSS(activeJob.eta_seconds)}
                </b>
                <span style={{ color: 'var(--muted)', fontWeight: 600 }}>
                  {toHosp ? 'to hospital' : 'to scene'}
                </span>
                <span style={{ marginLeft: 'auto', font: '800 20px var(--f-display)' }}>
                  {activeJob.distance_km} km
                </span>
              </div>

              {!toHosp ? (
                <>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', color: 'var(--muted)', fontSize: 13.5, marginTop: 6 }}>
                    <MapPin size={16} />
                    <span>{activeJob.pickup_address}</span>
                  </div>

                  <div
                    className="card"
                    style={{
                      marginTop: 10,
                      padding: '10px 12px',
                      background: activeJob.hospital_locked ? 'var(--ok-soft)' : 'var(--warn-soft)',
                      display: 'flex',
                      gap: 10,
                      alignItems: 'center',
                      fontSize: 13,
                    }}
                  >
                    {activeJob.hospital_locked ? <Check size={18} /> : <Clock size={18} />}
                    <div>
                      <b>
                        {activeJob.hospital_locked
                          ? `Hospital locked: ${activeJob.hospital_name}`
                          : `Nearest ER: ${activeJob.hospital_name}`}
                      </b>
                      <div style={{ color: 'var(--muted)', fontSize: 12 }}>
                        {activeJob.level === 1 ? 'ICU bed reserved' : 'ER bay reserved'}
                      </div>
                    </div>
                  </div>

                  <div
                    className="card"
                    style={{ marginTop: 10, padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 10 }}
                  >
                    <span className="avatar">
                      <User size={18} />
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <b style={{ display: 'block', fontSize: 14.5 }}>{activeJob.patient_name}</b>
                      <small style={{ color: 'var(--muted)' }}>
                        {activeJob.reporter_label} · {activeJob.patient_phone}
                      </small>
                    </div>
                    <a
                      className="ibtn"
                      style={{ background: 'var(--ok)', color: 'var(--on-ok)', border: 0 }}
                      href={`tel:${activeJob.patient_phone.replace(/[^+\d]/g, '')}`}
                      aria-label="Call caller"
                    >
                      <Phone size={18} />
                    </a>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
                    <button className="btn ghost sm" onClick={() => sendQuickMsg('2 mins away from scene')}>
                      <MessageSquare size={15} /> 2 mins away
                    </button>
                    <button className="btn ghost sm" onClick={() => sendQuickMsg('Slight traffic delay')}>
                      <AlertTriangle size={15} /> Traffic delay
                    </button>
                  </div>

                  <button className="big-btn" onClick={markAtScene}>
                    <MapPin size={20} /> ARRIVED AT SCENE
                  </button>
                </>
              ) : (
                <>
                  <div className="card kv" style={{ marginTop: 10 }}>
                    <div className="r"><span>Hospital</span><b>{activeJob.hospital_name}</b></div>
                    <div className="r"><span>ER Gate / Bay</span><b>Gate 2 · Bay {activeJob.level === 1 ? '1' : '3'}</b></div>
                    <div className="r"><span>Reserved</span><b>{activeJob.level === 1 ? 'ICU bed, trauma team ready' : 'ER bay ready'}</b></div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
                    <a className="btn ghost sm" href="tel:108">
                      <Phone size={15} /> ER desk call
                    </a>
                    <button className="btn ghost sm" onClick={() => setDocCall(true)}>
                      <Video size={15} /> ER doctor
                    </button>
                  </div>

                  <button className="big-btn green" onClick={completeHandover}>
                    <Check size={22} /> {atER ? 'COMPLETE HOSPITAL HANDOVER' : 'MARK ARRIVED & HANDOVER'}
                  </button>
                </>
              )}
            </div>
          </div>
          {toast && <div className="toast">{toast}</div>}
      </>
    );
  }

  // 4. STANDBY SCREEN + INCOMING OFFER MODAL
  const tierInfo = TIERS.find((t) => t[0] === driver.tier);
  const ringC = 2 * Math.PI * 50;
  const ringOffset = ringC * (1 - Math.max(0, offerLeft) / 30);

  return wrap(
    <>
        <header className="top pad left">
          {showBack && (
            <Link to="/" className="ibtn" aria-label="Home">
              <ChevronLeft size={20} />
            </Link>
          )}
          <h1>Standby</h1>
          <button className="ibtn" onClick={toggleTheme} aria-label="Theme">
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button className="ibtn" onClick={endShift} aria-label="End shift">
            <LogOut size={18} />
          </button>
        </header>

        <main className="view pad screen">
          <div className="card" style={{ padding: '12px 14px', display: 'flex', gap: 12, alignItems: 'center' }}>
            <span
              style={{
                minWidth: 44,
                height: 32,
                padding: '0 10px',
                borderRadius: 10,
                background: 'var(--lemon)',
                color: 'var(--lemon-ink)',
                display: 'grid',
                placeItems: 'center',
                font: '800 15px var(--f-display)',
              }}
            >
              {driver.tier}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <b style={{ display: 'block', font: '700 15px var(--f-display)' }}>{driver.org_name}</b>
              <small style={{ color: 'var(--muted)', fontSize: 12.5 }}>
                {driver.emp_id} · {tierInfo?.[1]} · {driver.unit_code}
              </small>
            </div>
          </div>

          <button className={`duty ${online ? 'on' : ''}`} onClick={toggleOnline} role="switch" aria-checked={online}>
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: '50%',
                background: 'currentColor',
              }}
            />
            {online ? 'ONLINE' : 'OFFLINE'}
          </button>

          <p className="note" style={{ marginTop: 8 }}>
            {online
              ? 'Listening live for Citizen SOS dispatches near Hyderabad…'
              : 'Go ONLINE to receive live emergency dispatches.'}
          </p>

          <div
            style={{
              height: 210,
              borderRadius: 20,
              overflow: 'hidden',
              border: '1px solid var(--line)',
              marginTop: 12,
            }}
          >
            <LiveMap center={ambPos} ambulancePos={ambPos} ambulanceLabel={driver.unit_code} dark={dark} radarMode />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 12 }}>
            <div className="card" style={{ padding: '12px 8px', textAlign: 'center' }}>
              <b style={{ display: 'block', font: '800 24px var(--f-display)' }}>{driver.trips_completed}</b>
              <small style={{ color: 'var(--muted)', fontSize: 11.5 }}>Trips completed</small>
            </div>
            <div className="card" style={{ padding: '12px 8px', textAlign: 'center' }}>
              <b style={{ display: 'block', font: '800 24px var(--f-display)' }}>
                {driver.avg_response_min.toFixed(1)}<span style={{ fontSize: 12 }}>m</span>
              </b>
              <small style={{ color: 'var(--muted)', fontSize: 11.5 }}>Avg response</small>
            </div>
            <div className="card" style={{ padding: '12px 8px', textAlign: 'center' }}>
              <b style={{ display: 'block', font: '800 20px var(--f-display)', color: 'var(--ok)' }}>Active</b>
              <small style={{ color: 'var(--muted)', fontSize: 11.5 }}>Fleet status</small>
            </div>
          </div>

          {online && (
            <button className="btn ghost sm" style={{ marginTop: 14 }} onClick={triggerTestDispatch}>
              <Bell size={16} /> Simulate Test SOS Offer
            </button>
          )}
        </main>

        {/* INCOMING SOS OFFER OVERLAY */}
        {pendingOffer && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 45,
              background: 'var(--bg)',
              display: 'flex',
              flexDirection: 'column',
              padding: 18,
              boxShadow: 'inset 0 0 0 4px var(--sos)',
              overflowY: 'auto',
            }}
          >
            <span className="chip crit" style={{ alignSelf: 'center' }}>
              <Bell size={14} /> INCOMING LIVE SOS
            </span>

            <div style={{ position: 'relative', width: 112, height: 112, margin: '14px auto 0' }}>
              <svg width="112" height="112" viewBox="0 0 112 112" style={{ transform: 'rotate(-90deg)' }}>
                <circle cx="56" cy="56" r="50" fill="none" stroke="var(--surface-3)" strokeWidth="8" />
                <circle
                  cx="56"
                  cy="56"
                  r="50"
                  fill="none"
                  stroke="var(--sos)"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={ringC}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <b
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'grid',
                  placeItems: 'center',
                  font: '800 36px var(--f-display)',
                }}
              >
                {offerLeft}
              </b>
            </div>

            <div style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 12.5, marginTop: 4 }}>
              {isDemo ? 'Waiting for you to tap Accept' : 'Auto-accepts when the ring closes'}
            </div>

            <h2 style={{ font: '800 24px/1.1 var(--f-display)', textAlign: 'center', marginTop: 10 }}>
              {pendingOffer.priority === 'P1' ? 'CRITICAL' : 'NEW'} SOS: {pendingOffer.category}
            </h2>

            <div style={{ font: '800 30px var(--f-display)', textAlign: 'center', marginTop: 8, color: 'var(--sos)' }}>
              {pendingOffer.distance_km} km
              <small style={{ display: 'block', font: '600 13px var(--f-body)', color: 'var(--muted)' }}>
                Pickup: {pendingOffer.pickup_address}
              </small>
            </div>

            <div className="card kv" style={{ marginTop: 12 }}>
              <div className="r"><span>Reporter</span><b>{pendingOffer.reporter_label}</b></div>
              {pendingOffer.mci_data && (
                <div className="r">
                  <span>Casualties</span>
                  <b>About {pendingOffer.mci_data.count} people ({pendingOffer.mci_data.units} units)</b>
                </div>
              )}
              <div className="r"><span>Priority</span><b>{pendingOffer.priority} · {driver.tier} matched</b></div>
            </div>

            {pendingOffer.silent_sos && (
              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginTop: 10,
                  padding: '9px 12px',
                  borderRadius: 12,
                  background: 'var(--lemon)',
                  color: 'var(--lemon-ink)',
                  fontWeight: 700,
                  fontSize: 12.5,
                }}
              >
                <VolumeX size={16} /> Silent SOS: caller may not be able to speak
              </div>
            )}

            <div style={{ marginTop: 'auto', paddingTop: 14, display: 'grid', gap: 8 }}>
              <button className="big-btn green" onClick={acceptOffer}>
                <Navigation size={20} /> ACCEPT AND START NAVIGATION
              </button>
              <button className="btn ghost" onClick={declineOffer}>
                DECLINE
              </button>
            </div>
          </div>
        )}

        {toast && <div className="toast">{toast}</div>}
    </>
  );
};
