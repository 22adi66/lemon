import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Ambulance,
  Bed,
  Bell,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Droplet,
  FileText,
  Heart,
  History,
  Home,
  LogOut,
  MapPin,
  MessageSquare,
  Moon,
  MoreHorizontal,
  Paperclip,
  Phone,
  Send,
  Sun,
  User,
  Users,
  Wind,
  Zap,
} from 'lucide-react';
import { supabase, DEFAULT_HOSPITALS } from '../lib/supabase';
import { emitLiveSync, subscribeLiveSync } from '../lib/liveSync';
import { LiveMap } from '../components/LiveMap';
import { fetchRoadRoute, formatDateTime, formatTime, type LatLng } from '../lib/geo';
import { playPing, playSosAlert, playSuccessChime } from '../lib/audio';
import { useTheme } from '../lib/theme';
import type { ChatMessageRecord, HospitalRecord, IncidentRecord, MciEventRecord } from '../types/lemontea';

type Screen = 'login' | 'dash' | 'incoming' | 'details' | 'track' | 'chat' | 'capacity' | 'mci' | 'history' | 'more';

const QUICK_REPLIES = [
  'Patient accepted.',
  'Send latest vitals.',
  'Prepare for direct CT.',
  'Any change in condition?',
];

export const HospitalApp: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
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
  const [screen, setScreen] = useState<Screen>(() =>
    isDemo || localStorage.getItem('lemontea_hospital_id') ? 'dash' : 'login'
  );
  const [selectedHospId, setSelectedHospId] = useState<string>(
    () => localStorage.getItem('lemontea_hospital_id') || DEFAULT_HOSPITALS[0].id
  );
  const [hospCode, setHospCode] = useState('SA-2041');

  const [hospital, setHospital] = useState<HospitalRecord | null>(null);
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [activeMci, setActiveMci] = useState<MciEventRecord | null>(null);

  const [curId, setCurId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'ov' | 'vi' | 'mh' | 'tr'>('ov');
  const [alertInc, setAlertInc] = useState<IncidentRecord | null>(null);
  const [editCap, setEditCap] = useState<HospitalRecord | null>(null);

  // Chat state
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [chatText, setChatText] = useState('');
  const [uploading, setUploading] = useState(false);

  // Track route
  const [routePts, setRoutePts] = useState<LatLng[]>([]);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const seenAlertsRef = useRef<Set<string>>(new Set());

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  };

  // Load hospital, incidents, and active MCI + subscribe to Realtime
  useEffect(() => {
    if (screen === 'login') return;

    const loadAll = async () => {
      const [{ data: hData }, { data: iData }, { data: mData }] = await Promise.all([
        supabase.from('hospitals').select('*').eq('id', selectedHospId).single(),
        supabase
          .from('incidents')
          .select('*')
          .eq('hospital_id', selectedHospId)
          .order('created_at', { ascending: false })
          .limit(40),
        supabase
          .from('mci_events')
          .select('*')
          .eq('hospital_id', selectedHospId)
          .eq('active', true)
          .order('created_at', { ascending: false })
          .limit(1),
      ]);

      if (hData) setHospital(hData as HospitalRecord);
      if (iData) {
        const list = iData as IncidentRecord[];
        setIncidents(list);
        list.forEach((x) => {
          if (x.status === 'enroute_hospital' || x.status === 'at_hospital') {
            seenAlertsRef.current.add(x.id);
          }
        });
      }
      if (mData && mData.length > 0) setActiveMci(mData[0] as MciEventRecord);
    };
    loadAll();

    const handleIncomingInc = (inc: IncidentRecord) => {
      if (!inc?.id || inc.hospital_id !== selectedHospId) return;
      setIncidents((prev) => {
        const existing = prev.find((x) => x.id === inc.id);
        const merged = existing
          ? { ...inc, hospital_locked: Boolean(existing.hospital_locked || inc.hospital_locked) }
          : inc;
        return existing ? prev.map((x) => (x.id === inc.id ? merged : x)) : [merged, ...prev];
      });
      setAlertInc((cur) => (cur && cur.id === inc.id ? inc : cur));
      if (
        (inc.status === 'pending' || inc.status === 'enroute_hospital' || inc.status === 'at_hospital') &&
        !seenAlertsRef.current.has(`${inc.id}-${inc.status === 'pending' ? 'sos' : 'onboard'}`)
      ) {
        seenAlertsRef.current.add(`${inc.id}-${inc.status === 'pending' ? 'sos' : 'onboard'}`);
        setAlertInc(inc);
        playSosAlert();
      } else if (inc.status === 'at_hospital' && !seenAlertsRef.current.has(`${inc.id}-gate`)) {
        seenAlertsRef.current.add(`${inc.id}-gate`);
        playSuccessChime();
        showToast(`Ambulance ${inc.ambulance_unit || ''} arrived at ER Gate!`);
      }
    };

    const unsubLocal = subscribeLiveSync((pkt) => {
      if (pkt.type === 'demo_reset') {
        setAlertInc(null);
        setCurId(null);
        setScreen('dash');
      } else if (pkt.type === 'incident_upsert' && pkt.incident) {
        handleIncomingInc(pkt.incident);
      }
    });

    const ch = supabase
      .channel(`hospital-live-${selectedHospId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'hospitals', filter: `id=eq.${selectedHospId}` },
        (payload) => {
          if (payload.new) setHospital(payload.new as HospitalRecord);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'incidents', filter: `hospital_id=eq.${selectedHospId}` },
        (payload) => {
          handleIncomingInc(payload.new as IncidentRecord);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mci_events', filter: `hospital_id=eq.${selectedHospId}` },
        (payload) => {
          const m = payload.new as MciEventRecord;
          if (m && m.active) {
            setActiveMci(m);
          } else if (m && !m.active) {
            setActiveMci(null);
          }
        }
      )
      .subscribe();

    return () => {
      unsubLocal();
      supabase.removeChannel(ch);
    };
  }, [screen === 'login', selectedHospId]);

  // Subscribe to chat messages for currently selected incident
  useEffect(() => {
    if (!curId || screen !== 'chat') return;

    const loadChat = async () => {
      const { data } = await supabase
        .from('chat_messages')
        .select('*')
        .eq('incident_id', curId)
        .order('created_at', { ascending: true });
      if (data) setMessages(data as ChatMessageRecord[]);
    };
    loadChat();

    const ch = supabase
      .channel(`hosp-chat-${curId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `incident_id=eq.${curId}` },
        (payload) => {
          const msg = payload.new as ChatMessageRecord;
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          if (msg.sender_role !== 'hospital') playPing();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
  }, [curId, screen]);

  const currentIncident = incidents.find((i) => i.id === curId) || null;

  // Load live road route when viewing tracking map
  useEffect(() => {
    if (screen !== 'track' || !currentIncident) {
      setRoutePts([]);
      return;
    }
    const loadRoute = async () => {
      const start: LatLng =
        currentIncident.amb_lat && currentIncident.amb_lng
          ? [currentIncident.amb_lat, currentIncident.amb_lng]
          : [currentIncident.pickup_lat, currentIncident.pickup_lng];
      const res = await fetchRoadRoute(start, [currentIncident.hospital_lat, currentIncident.hospital_lng]);
      setRoutePts(res.points);
    };
    loadRoute();
  }, [screen, currentIncident?.id, currentIncident?.status]);

  const activeList = incidents
    .filter((i) => ['pending', 'enroute_scene', 'at_scene', 'enroute_hospital', 'at_hospital'].includes(i.status))
    .sort((a, b) => {
      if (a.status === 'at_hospital' && b.status !== 'at_hospital') return -1;
      if (b.status === 'at_hospital' && a.status !== 'at_hospital') return 1;
      if (a.level !== b.level) return a.level - b.level;
      return a.eta_seconds - b.eta_seconds;
    });

  const completedList = incidents.filter((i) => i.status === 'completed');

  const signIn = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    localStorage.setItem('lemontea_hospital_id', selectedHospId);
    setScreen('dash');
    playSuccessChime();
  };

  const signOut = () => {
    localStorage.removeItem('lemontea_hospital_id');
    setScreen('login');
  };

  const saveCapacity = async () => {
    if (!editCap) return;
    const { error } = await supabase
      .from('hospitals')
      .update({
        ed_free: editCap.ed_free,
        icu_free: editCap.icu_free,
        picu_free: editCap.picu_free,
        nicu_free: editCap.nicu_free,
        vent_free: editCap.vent_free,
        ot_free: editCap.ot_free,
        blood_units: editCap.blood_units,
        blood_o_pos: editCap.blood_o_pos,
        updated_at: new Date().toISOString(),
      })
      .eq('id', editCap.id);
    if (!error) {
      setHospital(editCap);
      setEditCap(null);
      playSuccessChime();
      showToast('Live capacity updated for all Citizens & Drivers');
    }
  };

  const confirmHandover = async (inc: IncidentRecord) => {
    const nowIso = new Date().toISOString();
    const updated: IncidentRecord = {
      ...inc,
      status: 'completed',
      handover_by: 'Hospital confirmed',
      completed_at: nowIso,
      updated_at: nowIso,
    };
    setIncidents((prev) => prev.map((x) => (x.id === inc.id ? updated : x)));
    emitLiveSync({ type: 'incident_upsert', incident: updated, progress: 1 });
    playSuccessChime();
    showToast('Patient handover completed');
    setScreen('dash');

    await supabase
      .from('incidents')
      .update({
        status: 'completed',
        handover_by: 'Hospital confirmed',
        completed_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', inc.id);
  };

  const sendChat = async (text: string) => {
    if (!curId || !text.trim()) return;
    setChatText('');
    await supabase.from('chat_messages').insert({
      incident_id: curId,
      sender_role: 'hospital',
      sender_name: 'Dr. Mehta (ER)',
      body: text.trim(),
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !curId) return;
    setUploading(true);
    const path = `${curId}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const { error } = await supabase.storage.from('lemontea-attachments').upload(path, file);
    if (error) {
      showToast('Upload failed: ensure storage bucket exists');
      setUploading(false);
      return;
    }
    const { data: pub } = supabase.storage.from('lemontea-attachments').getPublicUrl(path);
    await supabase.from('chat_messages').insert({
      incident_id: curId,
      sender_role: 'hospital',
      sender_name: 'Dr. Mehta (ER)',
      body: '',
      attachment_url: pub.publicUrl,
      attachment_name: file.name,
    });
    setUploading(false);
    playPing();
  };

  const sendSampleAlert = async () => {
    const h = hospital || DEFAULT_HOSPITALS[0];
    const incId = 'LT-' + Math.floor(1000 + Math.random() * 9000);
    await supabase.from('incidents').insert({
      id: incId,
      status: 'enroute_hospital',
      priority: 'P1',
      level: 1,
      category: 'Suspected Cardiac Arrest',
      patient_name: 'Unknown Patient',
      patient_age: '~45',
      patient_sex: 'Male',
      pickup_address: 'Road No. 12, Banjara Hills',
      pickup_lat: 17.4126,
      pickup_lng: 78.4414,
      amb_lat: 17.4138,
      amb_lng: 78.4388,
      hospital_id: h.id,
      hospital_name: h.name,
      hospital_locked: true,
      hospital_lat: h.lat,
      hospital_lng: h.lng,
      ambulance_unit: 'LM-402',
      driver_emp: 'EMP-4082',
      driver_org: 'RED.Health Fleet',
      driver_tier: 'P1',
      eta_seconds: 240,
      distance_km: 1.9,
      consciousness: 'Unresponsive',
      spo2: '91%',
      bp: '92/60 mmHg',
      treatments: ['Oxygen', 'CPR'],
      special_needs: 'Cardiac team, ICU, defibrillator',
    });
    setScreen('dash');
  };

  const declareMci = async () => {
    const m: MciEventRecord = {
      id: 'MC-' + Date.now().toString().slice(-5),
      hospital_id: selectedHospId,
      incident_id: null,
      title: 'Declared by Hospital ER',
      active: true,
      critical_count: 2,
      serious_count: 4,
      stable_count: 6,
      ambulances_expected: 3,
      ambulances_arrived: 0,
      redirected_count: 1,
      support_requested: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    await supabase.from('mci_events').upsert(m);
    setActiveMci(m);
    playSosAlert();
  };

  const updateMciCount = async (field: 'critical_count' | 'serious_count' | 'stable_count', delta: number) => {
    if (!activeMci) return;
    const next = { ...activeMci, [field]: Math.max(0, activeMci[field] + delta) };
    setActiveMci(next);
    await supabase.from('mci_events').update({ [field]: next[field] }).eq('id', activeMci.id);
  };

  const standDownMci = async () => {
    if (!activeMci) return;
    await supabase.from('mci_events').update({ active: false }).eq('id', activeMci.id);
    setActiveMci(null);
    showToast('Mass-casualty mode stood down');
  };

  // LOGIN SCREEN
  if (screen === 'login') {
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
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginTop: 14 }}>
              <img src="/logo.png" alt="Lemontea" style={{ height: 74, width: 'auto' }} />
              <h1 style={{ font: '800 30px var(--f-display)', letterSpacing: '0.04em', marginTop: 10 }}>
                LEMONTEA
              </h1>
              <div style={{ font: '600 15px var(--f-display)', color: 'var(--muted)' }}>
                Hospital Partner Portal
              </div>
              <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>
                Secure. Connected. Ready to Save Lives.
              </div>
            </div>

            <form onSubmit={signIn} style={{ marginTop: 18 }}>
              <label className="field">
                <span>Hospital</span>
                <div className="input">
                  <Building2 size={18} />
                  <select
                    value={selectedHospId}
                    onChange={(e) => {
                      setSelectedHospId(e.target.value);
                      const found = DEFAULT_HOSPITALS.find((h) => h.id === e.target.value);
                      if (found) setHospCode(found.code);
                    }}
                  >
                    {DEFAULT_HOSPITALS.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                </div>
              </label>

              <label className="field">
                <span>Hospital code</span>
                <div className="input">
                  <FileText size={18} />
                  <input value={hospCode} onChange={(e) => setHospCode(e.target.value)} required />
                </div>
              </label>

              <button className="btn primary" type="submit" style={{ marginTop: 18 }}>
                Sign In to ER Command
              </button>
            </form>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--faint)', fontSize: 13, margin: '14px 0' }}>
              <span style={{ flex: 1, height: 1, background: 'var(--line-2)' }} />
              OR
              <span style={{ flex: 1, height: 1, background: 'var(--line-2)' }} />
            </div>

            <button className="btn ghost" onClick={() => signIn()}>
              <span style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 8px)', gap: 2 }}>
                <i style={{ width: 8, height: 8, background: '#f25022' }} />
                <i style={{ width: 8, height: 8, background: '#7fba00' }} />
                <i style={{ width: 8, height: 8, background: '#00a4ef' }} />
                <i style={{ width: 8, height: 8, background: '#ffb900' }} />
              </span>
              Sign in with Microsoft
            </button>
            <p className="note" style={{ marginTop: 12 }}>
              For authorized hospital staff only
            </p>
          </main>
      </>
    );
  }

  const h = hospital || {
    ...DEFAULT_HOSPITALS[0],
    ed_free: 12,
    ed_total: 20,
    icu_free: 4,
    icu_total: 10,
    picu_free: 2,
    picu_total: 6,
    nicu_free: 1,
    nicu_total: 4,
    vent_free: 3,
    vent_total: 10,
    ot_free: 2,
    ot_total: 6,
    blood_units: 18,
    blood_o_pos: 8,
    ct_available: true,
    mri_available: true,
    cath_available: true,
    cardiologist_oncall: true,
    neurosurgeon_available: true,
    trauma_available: true,
    updated_at: new Date().toISOString(),
  };

  const critCount = activeList.filter((i) => i.level === 1).length;
  const under10Count = activeList.filter((i) => i.eta_seconds < 600).length;
  const showNav = ['dash', 'incoming', 'capacity', 'more', 'mci', 'history'].includes(screen);

  const renderPatientRow = (p: IncidentRecord) => {
    const etaLabel =
      p.status === 'at_hospital'
        ? 'Arrived at ER'
        : p.status === 'at_scene'
        ? 'Paramedics on scene'
        : `ETA ${Math.max(1, Math.ceil(p.eta_seconds / 60))} min`;

    return (
      <button
        key={p.id}
        className={`pt ${p.level === 1 ? 'crit' : ''}`}
        onClick={() => {
          setCurId(p.id);
          setDetailTab('ov');
          setScreen('details');
        }}
      >
        <span
          style={{
            width: 40,
            height: 40,
            borderRadius: '50%',
            background: 'var(--surface-2)',
            display: 'grid',
            placeItems: 'center',
            flex: 'none',
            color: 'var(--muted)',
          }}
        >
          <User size={20} />
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className={`chip ${p.level === 1 ? 'crit' : 'ser'}`} style={{ height: 20, fontSize: 10, marginBottom: 4 }}>
            {p.level === 1 ? 'CRITICAL' : 'SERIOUS'}
          </span>
          <b style={{ display: 'block', fontSize: 14.5 }}>
            {p.patient_name}{' '}
            <span style={{ fontWeight: 500, color: 'var(--muted)', fontSize: 12.5 }}>
              · {p.patient_age !== 'Not available' ? p.patient_age : p.priority}
            </span>
          </b>
          <small style={{ display: 'block', color: 'var(--muted)', fontSize: 12.5 }}>{p.category}</small>
          <small style={{ display: 'block', color: p.status === 'at_hospital' ? 'var(--ok)' : 'var(--muted)', fontSize: 12, fontWeight: p.status === 'at_hospital' ? 700 : 400 }}>
            {etaLabel} · {p.ambulance_unit || 'Assigning'}
          </small>
        </span>
        <ChevronRight size={18} color="var(--muted)" />
      </button>
    );
  };

  return wrap(
    <>
        {activeMci && screen !== 'mci' && (
          <button className="mcibar" onClick={() => setScreen('mci')}>
            <AlertTriangle size={16} />
            <b>MASS-CASUALTY ACTIVE</b>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {activeMci.title} · tap
            </span>
          </button>
        )}

        {/* DASHBOARD */}
        {screen === 'dash' && (
          <>
            <header className="top pad left">
              {showBack && (
                <Link to="/" className="ibtn" aria-label="Home">
                  <ChevronLeft size={20} />
                </Link>
              )}
              <h1>{h.name}</h1>
              <button className="ibtn" onClick={toggleTheme} aria-label="Theme">
                {dark ? <Sun size={18} /> : <Moon size={18} />}
              </button>
              <span className="avatar">ER</span>
            </header>
            <main className="view pad screen">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 12px',
                  borderRadius: 16,
                  background: 'var(--ok-soft)',
                  border: '1px solid var(--line)',
                }}
              >
                <span
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: '50%',
                    background: 'var(--ok)',
                    color: 'var(--on-ok)',
                    display: 'grid',
                    placeItems: 'center',
                    flex: 'none',
                  }}
                >
                  <Check size={16} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ display: 'block', fontSize: 14 }}>Hospital Ready</b>
                  <small style={{ color: 'var(--muted)', fontSize: 11.5 }}>
                    Updated: {formatDateTime(h.updated_at)}
                  </small>
                </div>
                <button
                  style={{
                    height: 32,
                    padding: '0 14px',
                    borderRadius: 10,
                    background: 'var(--lemon)',
                    color: 'var(--lemon-ink)',
                    fontWeight: 700,
                    fontSize: 13,
                  }}
                  onClick={() => setEditCap({ ...h })}
                >
                  Update
                </button>
              </div>

              <div className="tiles">
                <button className="tile" onClick={() => setScreen('incoming')}>
                  <span className="ti i"><Users size={15} /></span>
                  <b>{activeList.length}</b>
                  <small>Incoming Patients</small>
                </button>
                <button className="tile crit" onClick={() => setScreen('incoming')}>
                  <span className="ti"><Heart size={15} /></span>
                  <b>{critCount}</b>
                  <small>Critical Patients</small>
                </button>
                <button className="tile" onClick={() => setScreen('incoming')}>
                  <span className="ti y"><Ambulance size={15} /></span>
                  <b>{under10Count}</b>
                  <small>Units (&lt;10 min)</small>
                </button>
                <button className="tile q" onClick={() => setScreen('capacity')}>
                  <span className="ti g"><Bed size={15} /></span>
                  <b>{h.ed_free}</b>
                  <small>ED Beds</small>
                </button>
                <button className="tile q" onClick={() => setScreen('capacity')}>
                  <span className="ti p"><Bed size={15} /></span>
                  <b>{h.icu_free}</b>
                  <small>ICU Beds</small>
                </button>
                <button className="tile q" onClick={() => setScreen('capacity')}>
                  <span className="ti i"><Wind size={15} /></span>
                  <b>{h.vent_free}</b>
                  <small>Vents</small>
                </button>
                <button className="tile q" onClick={() => setScreen('capacity')}>
                  <span className="ti p"><Droplet size={15} /></span>
                  <b>{h.blood_units}</b>
                  <small>Blood</small>
                </button>
              </div>

              <div className="sec">
                <h2>Incoming Patients</h2>
                <button className="link" onClick={() => setScreen('incoming')}>View All</button>
              </div>
              {activeList.length ? (
                activeList.slice(0, 3).map(renderPatientRow)
              ) : (
                <div className="card" style={{ padding: 18, textAlign: 'center' }}>
                  <p style={{ color: 'var(--muted)', fontSize: 13.5 }}>No patients on the way right now.</p>
                  <button className="btn ghost sm" style={{ marginTop: 10 }} onClick={sendSampleAlert}>
                    <Zap size={15} /> Send Sample Incoming Alert
                  </button>
                </div>
              )}
            </main>
          </>
        )}

        {/* INCOMING LIST */}
        {screen === 'incoming' && (
          <>
            <header className="top pad">
              <h1>Incoming Patients</h1>
              <span className="chip info">{activeList.length} live</span>
            </header>
            <main className="view pad screen">
              {activeList.length ? (
                activeList.map(renderPatientRow)
              ) : (
                <p className="note" style={{ marginTop: 24 }}>No incoming ambulances right now.</p>
              )}
            </main>
          </>
        )}

        {/* PATIENT DETAILS */}
        {screen === 'details' && currentIncident && (
          <>
            <header className="top pad">
              <button className="ibtn" onClick={() => setScreen('dash')}>
                <ChevronLeft size={20} />
              </button>
              <h1>Patient Details</h1>
              <span style={{ width: 40 }} />
            </header>
            <main className="view pad screen">
              <div className="card" style={{ padding: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className={`chip ${currentIncident.level === 1 ? 'crit' : 'ser'}`}>
                    {currentIncident.level === 1 ? 'CRITICAL' : 'SERIOUS'}
                  </span>
                  <span className="chip">
                    {currentIncident.status === 'at_hospital'
                      ? 'Arrived'
                      : currentIncident.status === 'completed'
                      ? 'Handed over'
                      : `ETA ${Math.max(1, Math.ceil(currentIncident.eta_seconds / 60))} min`}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 12 }}>
                  <span
                    style={{
                      width: 56,
                      height: 56,
                      borderRadius: '50%',
                      background: 'var(--surface-2)',
                      display: 'grid',
                      placeItems: 'center',
                      color: 'var(--muted)',
                    }}
                  >
                    <User size={28} />
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h2 style={{ font: '700 18px var(--f-display)' }}>{currentIncident.patient_name}</h2>
                    <small style={{ color: 'var(--muted)', display: 'block' }}>
                      {currentIncident.patient_age} {currentIncident.patient_sex ? `| ${currentIncident.patient_sex}` : ''}
                    </small>
                    <small style={{ color: 'var(--muted)', display: 'block' }}>
                      Ambulance: {currentIncident.ambulance_unit || 'Pending'}
                    </small>
                  </div>
                  <a
                    className="ibtn"
                    style={{ background: 'var(--ok)', color: 'var(--on-ok)', border: 0 }}
                    href={`tel:+91${currentIncident.driver_phone || ''}`}
                  >
                    <Phone size={18} />
                  </a>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  gap: 4,
                  margin: '12px 0',
                  padding: 4,
                  background: 'var(--surface-2)',
                  borderRadius: 14,
                }}
              >
                {(
                  [
                    ['ov', 'Overview'],
                    ['vi', 'Vitals'],
                    ['mh', 'History'],
                    ['tr', 'Treatments'],
                  ] as const
                ).map(([k, l]) => (
                  <button
                    key={k}
                    onClick={() => setDetailTab(k)}
                    style={{
                      flex: 1,
                      padding: '8px 6px',
                      borderRadius: 10,
                      fontWeight: 600,
                      fontSize: 12.5,
                      background: detailTab === k ? 'var(--lemon)' : 'transparent',
                      color: detailTab === k ? 'var(--lemon-ink)' : 'var(--muted)',
                    }}
                  >
                    {l}
                  </button>
                ))}
              </div>

              {detailTab === 'ov' && (
                <div className="card kv">
                  <h3>Emergency Details</h3>
                  <div className="r"><span>Condition</span><b>{currentIncident.category}</b></div>
                  <div className="r"><span>Reported</span><b>{formatDateTime(currentIncident.created_at)}</b></div>
                  <div className="r"><span>Pickup</span><b>{currentIncident.pickup_address}</b></div>
                  <div className="r"><span>Consciousness</span><b>{currentIncident.consciousness}</b></div>
                  <div className="r"><span>Phone</span><b>{currentIncident.patient_phone}</b></div>
                  <div className="r"><span>Emergency Contact</span><b>{currentIncident.emergency_contact}</b></div>
                </div>
              )}

              {detailTab === 'vi' && (
                <div className="card kv">
                  <h3>Live Vitals from Ambulance</h3>
                  <div className="r"><span>SpO₂</span><b>{currentIncident.spo2}</b></div>
                  <div className="r"><span>Blood Pressure</span><b>{currentIncident.bp}</b></div>
                  <div className="r"><span>Consciousness</span><b>{currentIncident.consciousness}</b></div>
                </div>
              )}

              {detailTab === 'mh' && (
                <div className="card kv">
                  <h3>Medical History</h3>
                  <div className="r"><span>Blood group</span><b>{currentIncident.blood_group || 'Not available'}</b></div>
                  <div className="r"><span>Allergies</span><b>{currentIncident.allergies || 'None listed'}</b></div>
                  <div className="r"><span>Conditions</span><b>{currentIncident.medical_history || 'None listed'}</b></div>
                  <div className="r"><span>Special needs</span><b>{currentIncident.special_needs}</b></div>
                </div>
              )}

              {detailTab === 'tr' && (
                <div className="card kv">
                  <h3>Treatments Given</h3>
                  <div className="r">
                    <span>Support</span>
                    <b>{currentIncident.treatments?.length ? currentIncident.treatments.join(', ') : 'None logged yet'}</b>
                  </div>
                  {currentIncident.driver_emp && (
                    <div className="r">
                      <span>Crew</span>
                      <b>{currentIncident.driver_emp} · {currentIncident.driver_org}</b>
                    </div>
                  )}
                </div>
              )}

              {currentIncident.status !== 'completed' && (
                <button
                  className="btn primary"
                  style={{ marginTop: 14 }}
                  onClick={() => confirmHandover(currentIncident)}
                >
                  <Check size={18} /> Receive Patient & Complete Handover
                </button>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 12 }}>
                <a className="btn ghost sm" href={`tel:+91${currentIncident.driver_phone || ''}`}>
                  <Phone size={15} /> Call
                </a>
                <button className="btn ghost sm" onClick={() => setScreen('chat')}>
                  <MessageSquare size={15} /> Chat
                </button>
                <button className="btn ghost sm" onClick={() => setScreen('track')}>
                  <MapPin size={15} /> Map
                </button>
              </div>
            </main>
          </>
        )}

        {/* LIVE AMBULANCE TRACKING MAP */}
        {screen === 'track' && currentIncident && (
          <>
            <header className="top pad">
              <button className="ibtn" onClick={() => setScreen('details')}>
                <ChevronLeft size={20} />
              </button>
              <h1>Live Ambulance Tracking</h1>
              <span style={{ width: 40 }} />
            </header>
            <main className="view pad screen">
              <div style={{ height: 320, borderRadius: 20, overflow: 'hidden', border: '1px solid var(--line)' }}>
                <LiveMap
                  center={[currentIncident.hospital_lat, currentIncident.hospital_lng]}
                  ambulancePos={
                    currentIncident.amb_lat && currentIncident.amb_lng
                      ? [currentIncident.amb_lat, currentIncident.amb_lng]
                      : [currentIncident.pickup_lat, currentIncident.pickup_lng]
                  }
                  ambulanceLabel={currentIncident.ambulance_unit || 'Unit'}
                  hospitalPos={[currentIncident.hospital_lat, currentIncident.hospital_lng]}
                  hospitalLabel={h.name.split(',')[0]}
                  routePoints={routePts}
                  dark={dark}
                />
              </div>
              <div className="card" style={{ marginTop: 12, padding: 14 }}>
                <div style={{ font: '700 18px var(--f-display)' }}>
                  ETA:{' '}
                  {currentIncident.status === 'at_hospital'
                    ? 'Arrived at ER Gate'
                    : `${Math.max(1, Math.ceil(currentIncident.eta_seconds / 60))} minutes`}
                </div>
                <div style={{ color: 'var(--muted)', fontSize: 13.5, marginTop: 4 }}>
                  Distance: {currentIncident.distance_km} km · Unit {currentIncident.ambulance_unit || 'Pending'}
                </div>
                <div style={{ color: 'var(--ok)', fontSize: 13, fontWeight: 600, marginTop: 2 }}>
                  Live GPS Stream Active
                </div>
              </div>
            </main>
          </>
        )}

        {/* TWO-WAY CHAT WITH ECG UPLOAD */}
        {screen === 'chat' && currentIncident && (
          <>
            <header className="top pad">
              <button className="ibtn" onClick={() => setScreen('details')}>
                <ChevronLeft size={20} />
              </button>
              <h1>Chat · {currentIncident.ambulance_unit || 'Crew'}</h1>
              <span style={{ width: 40 }} />
            </header>
            <main className="view pad screen" style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {messages.length === 0 && (
                  <p className="note">Live two-way channel with the ambulance crew. Send instructions or view ECG uploads.</p>
                )}
                {messages.map((m) => {
                  const mine = m.sender_role === 'hospital';
                  return (
                    <div
                      key={m.id}
                      style={{
                        maxWidth: '84%',
                        alignSelf: mine ? 'flex-end' : 'flex-start',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: mine ? 'flex-end' : 'flex-start',
                        gap: 3,
                      }}
                    >
                      <small style={{ fontSize: 11, color: 'var(--muted)' }}>
                        {m.sender_name} · {formatTime(m.created_at)}
                      </small>
                      {m.attachment_url && (
                        <a
                          href={m.attachment_url}
                          target="_blank"
                          rel="noreferrer"
                          className="card"
                          style={{ padding: 8, textDecoration: 'none', color: 'var(--text)' }}
                        >
                          <img
                            src={m.attachment_url}
                            alt={m.attachment_name || 'Attachment'}
                            style={{ maxWidth: 180, borderRadius: 10, display: 'block', marginBottom: 4 }}
                          />
                          <small style={{ fontSize: 11.5 }}>{m.attachment_name}</small>
                        </a>
                      )}
                      {m.body && (
                        <div
                          style={{
                            padding: '9px 13px',
                            borderRadius: 16,
                            fontSize: 14,
                            background: mine ? 'var(--lemon)' : 'var(--surface)',
                            color: mine ? 'var(--lemon-ink)' : 'var(--text)',
                            border: mine ? '0' : '1px solid var(--line)',
                          }}
                        >
                          {m.body}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, margin: '12px 0 8px' }}>
                {QUICK_REPLIES.map((q) => (
                  <button
                    key={q}
                    onClick={() => sendChat(q)}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 12,
                      border: '1.5px solid var(--info)',
                      color: 'var(--info)',
                      fontWeight: 600,
                      fontSize: 12.5,
                      textAlign: 'left',
                      background: 'var(--surface)',
                    }}
                  >
                    {q}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendChat(chatText);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 10px',
                  borderRadius: 18,
                  background: 'var(--surface)',
                  border: '1px solid var(--line-2)',
                }}
              >
                <label style={{ cursor: 'pointer', color: 'var(--muted)', display: 'grid', placeItems: 'center' }}>
                  <Paperclip size={18} />
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleFileUpload} disabled={uploading} />
                </label>
                <input
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder={uploading ? 'Uploading photo/ECG…' : 'Message ambulance…'}
                  style={{ flex: 1, border: 0, background: 'none', outline: 0, height: 36 }}
                />
                <button
                  type="submit"
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: '50%',
                    background: 'var(--lemon)',
                    color: 'var(--lemon-ink)',
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  <Send size={16} />
                </button>
              </form>
            </main>
          </>
        )}

        {/* CAPACITY SCREEN */}
        {screen === 'capacity' && (
          <>
            <header className="top pad">
              <h1>Hospital Capacity</h1>
              <button
                style={{
                  height: 32,
                  padding: '0 14px',
                  borderRadius: 10,
                  background: 'var(--lemon)',
                  color: 'var(--lemon-ink)',
                  fontWeight: 700,
                  fontSize: 13,
                }}
                onClick={() => setEditCap({ ...h })}
              >
                Update
              </button>
            </header>
            <main className="view pad screen">
              <p style={{ color: 'var(--muted)', fontSize: 12.5, marginBottom: 10 }}>
                Last updated: {formatDateTime(h.updated_at)}
              </p>
              <div className="card kv">
                {(
                  [
                    ['Emergency Beds', h.ed_free, h.ed_total],
                    ['ICU Beds', h.icu_free, h.icu_total],
                    ['Paediatric ICU Beds', h.picu_free, h.picu_total],
                    ['Neonatal ICU Beds', h.nicu_free, h.nicu_total],
                    ['Ventilators', h.vent_free, h.vent_total],
                    ['Operating Theatres', h.ot_free, h.ot_total],
                  ] as const
                ).map(([label, free, tot]) => {
                  const ratio = free / Math.max(1, tot);
                  const cls = ratio >= 0.5 ? '' : ratio >= 0.3 ? ' w' : ' c';
                  return (
                    <div key={label} className="r" style={{ alignItems: 'center' }}>
                      <span style={{ flex: 1 }}>{label}</span>
                      <span className={`pill${cls}`}>
                        {free}/{tot}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="card kv" style={{ marginTop: 12 }}>
                <div className="r" style={{ alignItems: 'center' }}>
                  <span style={{ flex: 1 }}>Blood Bank (Total)</span>
                  <span className="pill">{h.blood_units} units</span>
                </div>
                <div className="r" style={{ alignItems: 'center' }}>
                  <span style={{ flex: 1 }}>Blood (O+)</span>
                  <span className="pill">{h.blood_o_pos} units</span>
                </div>
                <div className="r" style={{ alignItems: 'center' }}>
                  <span style={{ flex: 1 }}>CT / MRI / Cath Lab</span>
                  <span className="pill t">Available</span>
                </div>
                <div className="r" style={{ alignItems: 'center' }}>
                  <span style={{ flex: 1 }}>Trauma & Neuro Team</span>
                  <span className="pill t">On Call</span>
                </div>
              </div>
            </main>
          </>
        )}

        {/* MASS-CASUALTY MODE */}
        {screen === 'mci' && (
          <>
            <header className="top pad">
              <h1>Mass-Casualty Mode</h1>
              <span className={`chip ${activeMci ? 'crit' : ''}`}>{activeMci ? 'ACTIVE' : 'STANDBY'}</span>
            </header>
            <main className="view pad screen">
              {!activeMci ? (
                <div className="card" style={{ padding: 20, textAlign: 'center' }}>
                  <AlertTriangle size={34} color="var(--warn)" style={{ margin: '0 auto 8px' }} />
                  <h3 style={{ font: '700 18px var(--f-display)' }}>No active incident</h3>
                  <p className="note" style={{ margin: '6px 0 14px' }}>
                    Activates automatically when a mass-casualty SOS is routed here, or declare one manually.
                  </p>
                  <button className="btn primary" onClick={declareMci}>
                    Declare Mass-Casualty Mode
                  </button>
                </div>
              ) : (
                <>
                  <div className="card" style={{ padding: 14, borderColor: 'var(--sos)', background: 'var(--sos-soft)' }}>
                    <h3 style={{ font: '800 18px var(--f-display)' }}>{activeMci.title}</h3>
                    <small style={{ color: 'var(--muted)' }}>
                      {activeMci.id} · Declared {formatTime(activeMci.created_at)}
                    </small>
                  </div>

                  <div className="card" style={{ padding: 14, marginTop: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                      <b style={{ font: '800 38px var(--f-display)' }}>
                        {activeMci.critical_count + activeMci.serious_count + activeMci.stable_count}
                      </b>
                      <span style={{ color: 'var(--muted)' }}>casualties (live estimate)</span>
                    </div>

                    <div className="stp">
                      <span>Critical (Red)</span>
                      <button onClick={() => updateMciCount('critical_count', -1)}>−</button>
                      <output>{activeMci.critical_count}</output>
                      <button onClick={() => updateMciCount('critical_count', 1)}>+</button>
                    </div>
                    <div className="stp">
                      <span>Serious (Amber)</span>
                      <button onClick={() => updateMciCount('serious_count', -1)}>−</button>
                      <output>{activeMci.serious_count}</output>
                      <button onClick={() => updateMciCount('serious_count', 1)}>+</button>
                    </div>
                    <div className="stp" style={{ borderBottom: 0 }}>
                      <span>Stable (Green)</span>
                      <button onClick={() => updateMciCount('stable_count', -1)}>−</button>
                      <output>{activeMci.stable_count}</output>
                      <button onClick={() => updateMciCount('stable_count', 1)}>+</button>
                    </div>
                  </div>

                  <div className="card kv" style={{ marginTop: 12 }}>
                    <h3>Can we cope?</h3>
                    {[
                      ['ED beds', h.ed_free, activeMci.critical_count + activeMci.serious_count],
                      ['ICU beds', h.icu_free, activeMci.critical_count],
                      ['Ventilators', h.vent_free, Math.ceil(activeMci.critical_count * 0.5)],
                    ].map(([label, have, need]) => {
                      const ok = (have as number) >= (need as number);
                      return (
                        <div key={label as string} className="r" style={{ alignItems: 'center' }}>
                          <span style={{ flex: 1 }}>
                            {label} (need {need}, have {have})
                          </span>
                          <span className={`chip ${ok ? 'ok' : 'crit'}`}>
                            {ok ? 'Enough' : `Short ${(need as number) - (have as number)}`}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12 }}>
                    <button
                      className="btn ghost sm"
                      onClick={() => showToast('Support requested from nearby hospitals')}
                    >
                      <Users size={16} /> Request Support
                    </button>
                    <button className="btn danger sm" onClick={standDownMci}>
                      Stand Down
                    </button>
                  </div>
                </>
              )}
            </main>
          </>
        )}

        {/* HISTORY SCREEN */}
        {screen === 'history' && (
          <>
            <header className="top pad">
              <button className="ibtn" onClick={() => setScreen('more')}>
                <ChevronLeft size={20} />
              </button>
              <h1>Handover History</h1>
              <span className="chip ok">{completedList.length}</span>
            </header>
            <main className="view pad screen">
              <div className="card kv">
                {completedList.length === 0 ? (
                  <p className="note" style={{ padding: 16 }}>No completed handovers yet.</p>
                ) : (
                  completedList.map((item) => (
                    <div key={item.id} className="r" style={{ alignItems: 'center' }}>
                      <div style={{ flex: 1 }}>
                        <b style={{ display: 'block' }}>
                          {item.ambulance_unit || 'Unit'} · {item.category}
                        </b>
                        <small style={{ color: 'var(--muted)' }}>
                          {item.patient_name} · {formatDateTime(item.completed_at || item.created_at)}
                        </small>
                      </div>
                      <span className="chip ok">Handed over</span>
                    </div>
                  ))
                )}
              </div>
            </main>
          </>
        )}

        {/* MORE MENU */}
        {screen === 'more' && (
          <>
            <header className="top pad">
              <h1>More</h1>
            </header>
            <main className="view pad screen">
              <div className="card" style={{ overflow: 'hidden' }}>
                {[
                  { icon: <History size={18} />, title: 'Handover History', sub: `${completedList.length} completed cases`, onClick: () => setScreen('history') },
                  { icon: <AlertTriangle size={18} />, title: 'Mass-Casualty Mode', sub: activeMci ? 'Active incident' : 'Standby', onClick: () => setScreen('mci') },
                  { icon: <Zap size={18} />, title: 'Send Sample Alert', sub: 'Triggers a live incoming cardiac arrest case', onClick: sendSampleAlert },
                  { icon: <LogOut size={18} />, title: 'Sign Out', sub: h.name, onClick: signOut },
                ].map((row, idx) => (
                  <button
                    key={row.title}
                    onClick={row.onClick}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '14px 16px',
                      textAlign: 'left',
                      borderTop: idx > 0 ? '1px solid var(--line)' : 0,
                    }}
                  >
                    <span style={{ color: 'var(--muted)' }}>{row.icon}</span>
                    <span style={{ flex: 1 }}>
                      <b style={{ display: 'block', fontSize: 14.5 }}>{row.title}</b>
                      <small style={{ color: 'var(--muted)' }}>{row.sub}</small>
                    </span>
                    <ChevronRight size={16} color="var(--muted)" />
                  </button>
                ))}
              </div>
            </main>
          </>
        )}

        {/* BOTTOM NAV */}
        {showNav && (
          <nav className="tabbar">
            <button className={`tab ${screen === 'dash' ? 'on' : ''}`} onClick={() => setScreen('dash')}>
              <Home size={21} /> Dashboard
            </button>
            <button className={`tab ${screen === 'incoming' ? 'on' : ''}`} onClick={() => setScreen('incoming')}>
              <Users size={21} /> Incoming
            </button>
            <button className={`tab ${screen === 'capacity' ? 'on' : ''}`} onClick={() => setScreen('capacity')}>
              <Building2 size={21} /> Capacity
            </button>
            <button
              className={`tab ${['more', 'mci', 'history'].includes(screen) ? 'on' : ''}`}
              onClick={() => setScreen('more')}
            >
              <MoreHorizontal size={21} /> More
            </button>
          </nav>
        )}

        {/* INCOMING CRITICAL PATIENT POPUP */}
        {alertInc && (
          <div className="scrim">
            <div className={`alert-card ${alertInc.level === 1 ? '' : 'ser'}`}>
              <Bell size={30} style={{ margin: '0 auto' }} />
              <h2 style={{ font: '800 22px var(--f-display)', marginTop: 8 }}>
                {alertInc.mci_data
                  ? 'MASS-CASUALTY ALERT'
                  : alertInc.level === 1
                  ? 'CRITICAL PATIENT ARRIVING'
                  : 'NEW PATIENT ARRIVING'}
              </h2>
              <p style={{ fontSize: 13.5, opacity: 0.92 }}>Prepare ER bay & trauma team now</p>

              <div className="alert-body">
                <div className="alert-li">
                  <User size={18} color="var(--sos)" />
                  <div>
                    <b>{alertInc.patient_name}</b>
                    <small style={{ display: 'block', color: 'var(--muted)' }}>{alertInc.category}</small>
                  </div>
                </div>
                <div className="alert-li">
                  <Activity size={18} color="var(--sos)" />
                  <div>
                    <b>SpO₂: {alertInc.spo2} · BP: {alertInc.bp}</b>
                    <small style={{ display: 'block', color: 'var(--muted)' }}>
                      Consciousness: {alertInc.consciousness}
                    </small>
                  </div>
                </div>
                <div className="alert-li">
                  <Clock size={18} color="var(--sos)" />
                  <div>
                    <b>ETA: {Math.max(1, Math.ceil(alertInc.eta_seconds / 60))} min</b>
                    <small style={{ display: 'block', color: 'var(--muted)' }}>
                      Ambulance {alertInc.ambulance_unit || 'Assigned'} · {alertInc.distance_km} km
                    </small>
                  </div>
                </div>
              </div>

              <button
                className="big-btn green"
                style={{ marginTop: 14 }}
                onClick={async () => {
                  const inc = alertInc;
                  setAlertInc(null);
                  if (!inc.hospital_locked) {
                    const nowIso = new Date().toISOString();
                    const lockedInc: IncidentRecord = {
                      ...inc,
                      hospital_locked: true,
                      updated_at: nowIso,
                    };
                    setIncidents((prev) => prev.map((x) => (x.id === inc.id ? lockedInc : x)));
                    emitLiveSync({ type: 'incident_upsert', incident: lockedInc });
                    playSuccessChime();
                    showToast('ER Bay reserved & Citizen/Driver notified!');

                    await supabase
                      .from('incidents')
                      .update({ hospital_locked: true, updated_at: nowIso })
                      .eq('id', inc.id);
                    await supabase.from('chat_messages').insert({
                      incident_id: inc.id,
                      sender_role: 'hospital',
                      sender_name: `${h.name} ER`,
                      body: `${h.name} accepted SOS — Trauma Bay 1 & ICU reserved.`,
                    });
                  }
                  setCurId(inc.id);
                  setScreen('details');
                }}
              >
                <Check size={20} />{' '}
                {!alertInc.hospital_locked ? 'ACCEPT & RESERVE ER BAY' : 'UNDERSTOOD — OPEN CASE'}
              </button>
            </div>
          </div>
        )}

        {/* CAPACITY UPDATE SHEET */}
        {editCap && (
          <div className="sheet-scrim">
            <div className="sheet-box">
              <h2 style={{ font: '800 19px var(--f-display)' }}>Update Live Availability</h2>
              <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 10 }}>
                Updates immediately across all connected Citizens & Ambulances.
              </p>
              {(
                [
                  ['ed_free', 'Emergency Beds', editCap.ed_total],
                  ['icu_free', 'ICU Beds', editCap.icu_total],
                  ['picu_free', 'Paediatric ICU', editCap.picu_total],
                  ['nicu_free', 'Neonatal ICU', editCap.nicu_total],
                  ['vent_free', 'Ventilators', editCap.vent_total],
                  ['ot_free', 'Operating Theatres', editCap.ot_total],
                  ['blood_units', 'Blood Units', 999],
                  ['blood_o_pos', 'Blood (O+)', editCap.blood_units],
                ] as const
              ).map(([key, label, max]) => (
                <div key={key} className="stp">
                  <span>
                    {label} {max < 999 ? <small style={{ color: 'var(--faint)' }}>of {max}</small> : null}
                  </span>
                  <button
                    onClick={() =>
                      setEditCap({ ...editCap, [key]: Math.max(0, editCap[key] - 1) })
                    }
                  >
                    −
                  </button>
                  <output>{editCap[key]}</output>
                  <button
                    onClick={() =>
                      setEditCap({ ...editCap, [key]: Math.min(max, editCap[key] + 1) })
                    }
                  >
                    +
                  </button>
                </div>
              ))}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 14 }}>
                <button className="btn ghost sm" onClick={() => setEditCap(null)}>Cancel</button>
                <button className="btn primary sm" onClick={saveCapacity}>Save Live</button>
              </div>
            </div>
          </div>
        )}

        {toast && <div className="toast">{toast}</div>}
    </>
  );
};
