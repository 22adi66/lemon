import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Ambulance,
  ArrowRight,
  Building2,
  Columns3,
  Moon,
  Radio,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useTheme } from '../lib/theme';

export const Launcher: React.FC = () => {
  const { dark, toggleTheme } = useTheme();
  const [stats, setStats] = useState({ drivers: 0, incidents: 0, hospitals: 0 });
  const [dbStatus, setDbStatus] = useState<'checking' | 'connected' | 'needs-schema'>('checking');

  useEffect(() => {
    const fetchStats = async () => {
      const [dRes, iRes, hRes] = await Promise.all([
        supabase.from('drivers').select('*', { count: 'exact', head: true }).eq('is_online', true),
        supabase
          .from('incidents')
          .select('*', { count: 'exact', head: true })
          .in('status', ['pending', 'enroute_scene', 'at_scene', 'enroute_hospital', 'at_hospital']),
        supabase.from('hospitals').select('*', { count: 'exact', head: true }),
      ]);

      if (hRes.error) {
        setDbStatus('needs-schema');
        return;
      }
      setDbStatus('connected');
      setStats({
        drivers: dRes.count || 0,
        incidents: iRes.count || 0,
        hospitals: hRes.count || 0,
      });
    };
    fetchStats();

    const ch = supabase
      .channel('launcher-stats')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'drivers' }, fetchStats)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'incidents' }, fetchStats)
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
  }, []);

  return (
    <div style={{ height: '100%', overflowY: 'auto' }}>
      <div className="launcher">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <img src="/logo.png" alt="Lemontea" style={{ height: 46, width: 'auto' }} />
            <div>
              <h1 style={{ font: '800 24px/1.1 var(--f-display)', letterSpacing: '0.02em' }}>LEMONTEA</h1>
              <span style={{ fontSize: 13, color: 'var(--muted)' }}>
                Real-Time Emergency Response Network
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className={`chip ${dbStatus === 'connected' ? 'ok' : dbStatus === 'needs-schema' ? 'crit' : 'warn'}`}>
              <Radio size={13} />
              {dbStatus === 'connected'
                ? 'Supabase Live'
                : dbStatus === 'needs-schema'
                ? 'Run schema.sql'
                : 'Connecting…'}
            </span>
            <button className="ibtn" onClick={toggleTheme} aria-label="Toggle theme">
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </div>

        {/* Live Telemetry Strip */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
            gap: 12,
            marginTop: 22,
          }}
        >
          <div className="card" style={{ padding: '14px 18px' }}>
            <small style={{ color: 'var(--muted)', fontSize: 12 }}>Online Ambulances</small>
            <b style={{ display: 'block', font: '800 28px var(--f-display)', color: 'var(--ok)' }}>
              {stats.drivers}
            </b>
          </div>
          <div className="card" style={{ padding: '14px 18px' }}>
            <small style={{ color: 'var(--muted)', fontSize: 12 }}>Active SOS Cases</small>
            <b style={{ display: 'block', font: '800 28px var(--f-display)', color: 'var(--sos)' }}>
              {stats.incidents}
            </b>
          </div>
          <div className="card" style={{ padding: '14px 18px' }}>
            <small style={{ color: 'var(--muted)', fontSize: 12 }}>Partner Hospitals</small>
            <b style={{ display: 'block', font: '800 28px var(--f-display)' }}>{stats.hospitals}</b>
          </div>
        </div>

        {/* 3 App Cards */}
        <div className="launcher-grid">
          <Link to="/citizen" className="launch-card">
            <span
              style={{
                width: 48,
                height: 48,
                borderRadius: 16,
                background: 'var(--sos-soft)',
                color: 'var(--sos)',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <ShieldAlert size={24} />
            </span>
            <h2 style={{ font: '800 21px var(--f-display)' }}>Citizen SOS App</h2>
            <p style={{ fontSize: 14, color: 'var(--muted)', flex: 1 }}>
              1-tap SOS & Silent SOS, Mass-Casualty reporting, Medical ID, live ambulance tracking, and real-time ER bed availability.
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: 'var(--sos)' }}>
              Open Citizen App <ArrowRight size={16} />
            </div>
          </Link>

          <Link to="/driver" className="launch-card">
            <span
              style={{
                width: 48,
                height: 48,
                borderRadius: 16,
                background: 'var(--lemon-soft)',
                color: 'var(--accent-text)',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <Ambulance size={24} />
            </span>
            <h2 style={{ font: '800 21px var(--f-display)' }}>Driver Fleet App</h2>
            <p style={{ fontSize: 14, color: 'var(--muted)', flex: 1 }}>
              Shift login, online radar, 15s countdown SOS offers, live GPS / simulated road routing, on-scene vitals, and handover receipts.
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
              Open Driver App <ArrowRight size={16} />
            </div>
          </Link>

          <Link to="/hospital" className="launch-card">
            <span
              style={{
                width: 48,
                height: 48,
                borderRadius: 16,
                background: 'var(--ok-soft)',
                color: 'var(--ok)',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <Building2 size={24} />
            </span>
            <h2 style={{ font: '800 21px var(--f-display)' }}>Hospital ER Portal</h2>
            <p style={{ fontSize: 14, color: 'var(--muted)', flex: 1 }}>
              Critical arrival alerts, live ambulance map, real two-way chat with ECG uploads, live bed/ICU capacity editor, and Mass-Casualty Mode.
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: 'var(--ok)' }}>
              Open Hospital Portal <ArrowRight size={16} />
            </div>
          </Link>
        </div>

        {/* Desktop 3-Phone Split Demo Banner */}
        <div
          className="card"
          style={{
            marginTop: 22,
            padding: 20,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <span
              style={{
                width: 46,
                height: 46,
                borderRadius: 14,
                background: 'var(--info-soft)',
                color: 'var(--info)',
                display: 'grid',
                placeItems: 'center',
                flex: 'none',
              }}
            >
              <Columns3 size={22} />
            </span>
            <div>
              <b style={{ display: 'block', font: '700 16px var(--f-display)' }}>
                3-Screen Live Demo Command Center
              </b>
              <small style={{ color: 'var(--muted)' }}>
                Run Citizen, Driver, and Hospital side-by-side on one desktop screen — synced in real time through Supabase!
              </small>
            </div>
          </div>
          <Link to="/demo" className="btn primary sm" style={{ width: 'auto', padding: '0 20px' }}>
            Launch 3-Screen Demo <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </div>
  );
};

export const SplitDemo: React.FC = () => {
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <header
        style={{
          padding: '10px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'var(--surface)',
          borderBottom: '1px solid var(--line)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src="/logo.png" alt="Lemontea" style={{ height: 28 }} />
          <b style={{ font: '800 16px var(--f-display)' }}>Lemontea 3-Way Live Sync Demo</b>
          <span className="chip ok">Real-Time Supabase</span>
        </div>
        <Link to="/" className="btn ghost sm" style={{ width: 'auto', height: 34, padding: '0 14px' }}>
          Exit Demo
        </Link>
      </header>
      <div
        style={{
          flex: 1,
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(320px, 1fr))',
          gap: 14,
          padding: 14,
          overflowX: 'auto',
          minHeight: 0,
        }}
      >
        {[
          { title: '1. Citizen SOS', src: '/citizen' },
          { title: '2. Driver Fleet', src: '/driver' },
          { title: '3. Hospital ER', src: '/hospital' },
        ].map((pane) => (
          <div key={pane.src} style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            <div style={{ font: '700 13px var(--f-display)', color: 'var(--muted)', marginBottom: 6, textAlign: 'center' }}>
              {pane.title}
            </div>
            <iframe
              src={pane.src}
              title={pane.title}
              style={{
                flex: 1,
                width: '100%',
                border: '1px solid var(--line-2)',
                borderRadius: 28,
                background: 'var(--bg)',
              }}
            />
          </div>
        ))}
      </div>
    </div>
  );
};
