import React from 'react';
import { Ambulance, Building2, ShieldAlert } from 'lucide-react';
import { useTheme } from '../lib/theme';

export const DemoStage: React.FC = () => {
  useTheme();

  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        background: 'var(--page)',
      }}
    >
      {/* Clean 3 Side-by-Side Phone Bezels — zero top header clutter */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(320px, 1fr))',
          gap: 18,
          padding: '16px 20px',
          overflowX: 'auto',
          overflowY: 'hidden',
          maxWidth: 1460,
          width: '100%',
          margin: '0 auto',
        }}
      >
        {[
          {
            title: 'Citizen SOS',
            badge: 'Caller',
            icon: <ShieldAlert size={14} color="var(--sos)" />,
            src: '/citizen?demo=1',
          },
          {
            title: 'Fleet Driver',
            badge: 'Unit LM-082',
            icon: <Ambulance size={14} color="var(--accent-text)" />,
            src: '/driver?demo=1',
          },
          {
            title: 'Hospital ER',
            badge: 'St. Aurelia General',
            icon: <Building2 size={14} color="var(--ok)" />,
            src: '/hospital?demo=1',
          },
        ].map((phone) => (
          <div
            key={phone.src}
            style={{
              display: 'flex',
              flexDirection: 'column',
              minHeight: 0,
              height: '100%',
              maxWidth: 420,
              width: '100%',
              justifySelf: 'center',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0 8px 6px',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, font: '800 13.5px var(--f-display)' }}>
                {phone.icon}
                {phone.title}
              </span>
              <span style={{ font: '600 11px var(--f-mono)', color: 'var(--muted)' }}>{phone.badge}</span>
            </div>

            <div
              style={{
                flex: 1,
                minHeight: 0,
                borderRadius: 36,
                padding: 7,
                background: '#0E1713',
                boxShadow: '0 22px 50px rgba(0,0,0,0.26), inset 0 0 0 1.5px rgba(255,255,255,0.14)',
                display: 'flex',
              }}
            >
              <iframe
                src={phone.src}
                title={phone.title}
                allow="geolocation; microphone; camera; vibrate"
                style={{
                  width: '100%',
                  height: '100%',
                  border: 0,
                  borderRadius: 29,
                  background: 'var(--bg)',
                  display: 'block',
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
