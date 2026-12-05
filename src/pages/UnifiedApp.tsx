import React from 'react';
import { Link } from 'react-router-dom';
import { Ambulance, Building2, ChevronRight, Columns3, Moon, ShieldAlert, Sun } from 'lucide-react';
import { useTheme } from '../lib/theme';

export const UnifiedApp: React.FC = () => {
  const { dark, toggleTheme } = useTheme();

  return (
    <div className="phone-shell">
      <div className="app">
        <main className="view screen">
          <div className="welcome-wrap">
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button className="ibtn" onClick={toggleTheme} aria-label="Toggle theme">
                {dark ? <Sun size={18} /> : <Moon size={18} />}
              </button>
            </div>

            <div style={{ textAlign: 'center', marginTop: 18, marginBottom: 30 }}>
              <img src="/logo.png" alt="Lemontea" style={{ height: 82, width: 'auto' }} />
              <h1 style={{ font: '800 32px/1.1 var(--f-display)', letterSpacing: '0.03em', marginTop: 14 }}>
                LEMONTEA
              </h1>
              <p style={{ fontSize: 14.5, color: 'var(--muted)', marginTop: 6 }}>
                Every second counts. Choose how you’re signing in.
              </p>
            </div>

            <div style={{ display: 'grid', gap: 12 }}>
              <Link to="/citizen" className="welcome-card sos-card">
                <span
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 16,
                    background: 'var(--sos)',
                    color: '#fff',
                    display: 'grid',
                    placeItems: 'center',
                    flex: 'none',
                  }}
                >
                  <ShieldAlert size={24} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ display: 'block', font: '800 17px var(--f-display)' }}>Citizen SOS</b>
                  <small style={{ color: 'var(--muted)', fontSize: 13 }}>
                    1-tap ambulance dispatch & live tracking
                  </small>
                </div>
                <ChevronRight size={20} color="var(--muted)" />
              </Link>

              <Link to="/driver" className="welcome-card">
                <span
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 16,
                    background: 'var(--lemon)',
                    color: 'var(--lemon-ink)',
                    display: 'grid',
                    placeItems: 'center',
                    flex: 'none',
                  }}
                >
                  <Ambulance size={24} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ display: 'block', font: '800 17px var(--f-display)' }}>Fleet Driver</b>
                  <small style={{ color: 'var(--muted)', fontSize: 13 }}>
                    Paramedic shift login, live dispatch & ER nav
                  </small>
                </div>
                <ChevronRight size={20} color="var(--muted)" />
              </Link>

              <Link to="/hospital" className="welcome-card">
                <span
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 16,
                    background: 'var(--ok)',
                    color: 'var(--on-ok)',
                    display: 'grid',
                    placeItems: 'center',
                    flex: 'none',
                  }}
                >
                  <Building2 size={24} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ display: 'block', font: '800 17px var(--f-display)' }}>Hospital ER</b>
                  <small style={{ color: 'var(--muted)', fontSize: 13 }}>
                    Incoming triage alerts, live beds & crew chat
                  </small>
                </div>
                <ChevronRight size={20} color="var(--muted)" />
              </Link>
            </div>

            <Link
              to="/demo"
              className="btn primary"
              style={{ marginTop: 18 }}
            >
              <Columns3 size={18} /> Launch 3-Phone Live Demo
            </Link>

            <p className="note" style={{ marginTop: 'auto', paddingTop: 20 }}>
              Lemontea Emergency Network · Hyderabad
            </p>
          </div>
        </main>
      </div>
    </div>
  );
};
