import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { supabase, DEFAULT_HOSPITALS, HYDERABAD_ZONES } from '../lib/supabase';
import { haversineKm } from '../lib/geo';
import { emitLiveSync, subscribeLiveSync } from '../lib/liveSync';
import type { IncidentRecord } from '../types/lemontea';

export const CitizenApp: React.FC = () => {
  const [searchParams] = useSearchParams();
  const isDemo = searchParams.get('demo') === '1';
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [activeIncId, setActiveIncId] = useState<string | null>(null);
  const prevRef = useRef<{ status?: string; hospital_locked?: boolean }>({});
  // Realistic local Jubilee Hills coordinates (~1.4 km from Ambulance, ~2.6 km from Hospital ER)
  const gpsCacheRef = useRef<[number, number]>([HYDERABAD_ZONES[0].lat, HYDERABAD_ZONES[0].lng]);

  // Only use real device GPS if user is physically within 15 km of the Hyderabad fleet zone
  useEffect(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const candidate: [number, number] = [pos.coords.latitude, pos.coords.longitude];
        const distFromFleet = haversineKm(candidate, [DEFAULT_HOSPITALS[0].lat, DEFAULT_HOSPITALS[0].lng]);
        if (distFromFleet <= 15) {
          gpsCacheRef.current = candidate;
        }
      },
      () => {},
      { timeout: 3000 }
    );
  }, []);

  // Bridge postMessage events from lemontea-emergency.html -> Instant BroadcastChannel + Supabase
  useEffect(() => {
    const onMessage = async (e: MessageEvent) => {
      const d = e.data;
      if (!d || d.src !== 'lemontea-citizen') return;

      if (d.type === 'new') {
        const incId: string = d.incId || 'LT-' + Math.floor(1000 + Math.random() * 9000);
        prevRef.current = { status: 'pending', hospital_locked: false };
        setActiveIncId(incId);

        const [lat, lng] = gpsCacheRef.current;
        const hosp = DEFAULT_HOSPITALS[0];
        const nowIso = new Date().toISOString();

        const fullInc: IncidentRecord = {
          id: incId,
          status: 'pending',
          priority: d.tag || (d.lvl === 1 ? 'P1' : 'P2'),
          level: d.lvl || 1,
          category: d.label || 'Emergency',
          silent_sos: Boolean(d.silent),
          who: d.who === 'self' ? 'self' : 'other',
          reporter_label: d.mci
            ? 'Caller reporting multiple casualties'
            : d.who === 'self'
            ? 'Victim'
            : 'Good Samaritan Witness',
          patient_name: d.name || 'Unknown Patient',
          patient_age: d.age || 'Not available',
          patient_sex: d.gender || '',
          patient_phone: d.phone || 'Not shared',
          emergency_contact: d.contact || 'Not available',
          home_address: d.home || 'Not available',
          blood_group: d.blood || '',
          allergies: d.allergies || '',
          medical_history: d.history || '',
          special_needs:
            [
              d.blood && `Blood: ${d.blood}`,
              d.allergies && `Allergies: ${d.allergies}`,
              d.history && d.history,
              d.mci && 'Mass-casualty protocol',
            ]
              .filter(Boolean)
              .join(' · ') || 'None listed',
          pickup_address: HYDERABAD_ZONES[0].name,
          pickup_lat: lat,
          pickup_lng: lng,
          hospital_id: hosp.id,
          hospital_name: hosp.name,
          hospital_locked: false,
          hospital_lat: hosp.lat,
          hospital_lng: hosp.lng,
          driver_id: null,
          driver_emp: null,
          driver_org: null,
          driver_tier: null,
          driver_phone: null,
          ambulance_unit: null,
          amb_lat: null,
          amb_lng: null,
          eta_seconds: 150,
          distance_km: 1.6,
          consciousness: d.cons || 'Not available',
          spo2: 'Not available',
          bp: 'Not available',
          treatments: [],
          mci_data: d.mci || null,
          handover_by: null,
          accepted_at: null,
          scene_at: null,
          onboard_at: null,
          arrived_hospital_at: null,
          completed_at: null,
          created_at: nowIso,
          updated_at: nowIso,
        };

        emitLiveSync({ type: 'incident_upsert', incident: fullInc, progress: 0 });
        await supabase.from('incidents').upsert(fullInc);
      } else if (d.type === 'update' && d.incId) {
        const { data } = await supabase
          .from('incidents')
          .update({
            priority: d.tag || (d.lvl === 1 ? 'P1' : 'P2'),
            level: d.lvl || 1,
            category: d.label || 'Emergency',
            consciousness: d.cons || 'Not available',
            updated_at: new Date().toISOString(),
          })
          .eq('id', d.incId)
          .select()
          .single();
        if (data) emitLiveSync({ type: 'incident_upsert', incident: data as IncidentRecord });
      } else if (d.type === 'cancel' && d.incId) {
        const { data } = await supabase
          .from('incidents')
          .update({ status: 'cancelled', updated_at: new Date().toISOString() })
          .eq('id', d.incId)
          .select()
          .single();
        if (data) emitLiveSync({ type: 'incident_upsert', incident: data as IncidentRecord });
        setActiveIncId(null);
      } else if (d.type === 'closed' && d.incId) {
        // Citizen handed patient to the Ambulance Crew at scene!
        // Do NOT complete the hospital trip — Driver still transports patient to the Hospital ER!
        await supabase.from('chat_messages').insert({
          incident_id: d.incId,
          sender_role: 'system',
          sender_name: 'Citizen App',
          body: 'Caller confirmed patient handed over to the ambulance crew at scene.',
        });
        setActiveIncId(null);
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Forward Driver & Hospital live updates back into lemontea-emergency.html
  useEffect(() => {
    if (!activeIncId) return;

    const sendToCitizen = (payload: Record<string, unknown>) => {
      iframeRef.current?.contentWindow?.postMessage(
        { dst: 'citizen', incId: activeIncId, ...payload },
        '*'
      );
    };

    const handleIncidentUpdate = (inc: IncidentRecord, progress?: number) => {
      if (inc.id !== activeIncId) return;
      const prev = prevRef.current;

      if (inc.hospital_locked && !prev.hospital_locked) {
        sendToCitizen({
          type: 'hospital_accepted',
          hospital: inc.hospital_name,
        });
      }

      if (inc.status !== prev.status) {
        if (inc.status === 'enroute_scene') {
          sendToCitizen({
            type: 'driver_accepted',
            unit: inc.ambulance_unit,
            org: inc.driver_org,
            emp: inc.driver_emp,
            tier: inc.driver_tier,
            ambLat: inc.amb_lat,
            ambLng: inc.amb_lng,
          });
        } else if (inc.status === 'at_scene') {
          sendToCitizen({
            type: 'at_scene',
            unit: inc.ambulance_unit,
            ambLat: inc.amb_lat,
            ambLng: inc.amb_lng,
          });
        } else if (inc.status === 'enroute_hospital') {
          // Patient is now onboard the ambulance -> Citizen's handover to ambulance is complete!
          sendToCitizen({
            type: 'ambulance_handover',
            unit: inc.ambulance_unit,
            org: inc.driver_org,
            hospital: inc.hospital_name,
          });
          setActiveIncId(null);
        } else if (inc.status === 'completed') {
          sendToCitizen({
            type: 'ambulance_handover',
            unit: inc.ambulance_unit,
            org: inc.driver_org,
            hospital: inc.hospital_name,
          });
          setActiveIncId(null);
        }
      } else if (inc.status === 'enroute_scene') {
        const computedProg =
          typeof progress === 'number'
            ? progress
            : Math.max(0, Math.min(1, 1 - inc.eta_seconds / 120));
        sendToCitizen({
          type: 'driver_progress',
          status: inc.status,
          progress: computedProg,
          etaSec: inc.eta_seconds,
          distKm: inc.distance_km,
          ambLat: inc.amb_lat,
          ambLng: inc.amb_lng,
        });
      }

      prevRef.current = {
        status: inc.status,
        hospital_locked: inc.hospital_locked,
      };
    };

    const unsubLocal = subscribeLiveSync((pkt) => {
      if (pkt.type === 'incident_upsert' && pkt.incident) {
        handleIncidentUpdate(pkt.incident, pkt.progress);
      }
    });

    const ch = supabase
      .channel(`citizen-bridge-${activeIncId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'incidents', filter: `id=eq.${activeIncId}` },
        (payload) => {
          handleIncidentUpdate(payload.new as IncidentRecord);
        }
      )
      .subscribe();

    return () => {
      unsubLocal();
      supabase.removeChannel(ch);
    };
  }, [activeIncId]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      {!isDemo && (
        <Link
          to="/"
          aria-label="Switch role"
          style={{
            position: 'fixed',
            top: 12,
            left: 12,
            zIndex: 50,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            height: 36,
            padding: '0 12px 0 8px',
            borderRadius: 99,
            background: 'var(--glass)',
            backdropFilter: 'blur(12px)',
            border: '1px solid var(--line-2)',
            color: 'var(--text)',
            font: '700 12.5px var(--f-body)',
            textDecoration: 'none',
            boxShadow: '0 4px 14px rgba(0,0,0,0.12)',
          }}
        >
          <ChevronLeft size={16} /> Roles
        </Link>
      )}
      <iframe
        ref={iframeRef}
        src="/lemontea-emergency.html"
        title="Lemontea Emergency Response"
        allow="geolocation; microphone; camera; vibrate"
        style={{
          width: '100%',
          height: '100%',
          border: 0,
          display: 'block',
        }}
      />
    </div>
  );
};
