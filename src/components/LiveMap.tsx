import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { LatLng } from '../lib/geo';

interface LiveMapProps {
  center: LatLng;
  ambulancePos?: LatLng | null;
  ambulanceLabel?: string;
  pickupPos?: LatLng | null;
  pickupLabel?: string;
  hospitalPos?: LatLng | null;
  hospitalLabel?: string;
  routePoints?: LatLng[];
  height?: string;
  dark?: boolean;
  radarMode?: boolean;
}

function makeDivIcon(html: string, size: [number, number] = [32, 32], anchor?: [number, number]) {
  return L.divIcon({
    className: 'lm-map-icon',
    html,
    iconSize: size,
    iconAnchor: anchor || [size[0] / 2, size[1] / 2],
  });
}

export const LiveMap: React.FC<LiveMapProps> = ({
  center,
  ambulancePos,
  ambulanceLabel,
  pickupPos,
  pickupLabel = 'Pickup',
  hospitalPos,
  hospitalLabel = 'Hospital ER',
  routePoints = [],
  height = '100%',
  dark = false,
  radarMode = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const ambMarkerRef = useRef<L.Marker | null>(null);
  const pickupMarkerRef = useRef<L.Marker | null>(null);
  const hospMarkerRef = useRef<L.Marker | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const radarLayerRef = useRef<L.LayerGroup | null>(null);
  const fittedRef = useRef(false);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center,
      zoom: 13,
      zoomControl: false,
      attributionControl: false,
    });
    mapRef.current = map;
    routeLayerRef.current = L.layerGroup().addTo(map);
    radarLayerRef.current = L.layerGroup().addTo(map);

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      ambMarkerRef.current = null;
      pickupMarkerRef.current = null;
      hospMarkerRef.current = null;
      routeLayerRef.current = null;
      radarLayerRef.current = null;
      fittedRef.current = false;
    };
  }, []);

  // Update map tiles (OpenStreetMap — 100% free, zero API key required)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) {
      map.removeLayer(tileRef.current);
    }
    tileRef.current = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);
  }, []);

  // Update radar hotspot rings (Driver standby mode)
  useEffect(() => {
    const group = radarLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!radarMode) return;

    const hotspots: Array<{ pos: LatLng; r: number; color: string }> = [
      { pos: [17.4401, 78.3489], r: 900, color: '#E02B1D' },
      { pos: [17.4483, 78.3915], r: 750, color: '#E02B1D' },
      { pos: [17.4326, 78.4071], r: 650, color: '#C77700' },
    ];
    hotspots.forEach((h) => {
      L.circle(h.pos, {
        radius: h.r,
        color: h.color,
        weight: 1,
        opacity: 0.35,
        fillColor: h.color,
        fillOpacity: 0.14,
      }).addTo(group);
    });
    // Radar sweep rings around ambulance
    [500, 1200, 2200].forEach((r) => {
      L.circle(ambulancePos || center, {
        radius: r,
        color: '#1F6FE0',
        weight: 1,
        opacity: 0.3,
        fillOpacity: 0,
      }).addTo(group);
    });
  }, [radarMode, ambulancePos, center]);

  // Update route polyline
  useEffect(() => {
    const group = routeLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (routePoints.length >= 2) {
      L.polyline(routePoints, {
        color: '#F6E04B',
        weight: 8,
        opacity: 0.65,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(group);
      L.polyline(routePoints, {
        color: '#1F6FE0',
        weight: 3.5,
        dashArray: '2 8',
        opacity: 0.95,
        lineCap: 'round',
      }).addTo(group);
    }
  }, [routePoints]);

  // Update markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Ambulance marker
    if (ambulancePos) {
      const html = `
        <div class="lm-pin-amb">
          <span class="lm-pin-pulse"></span>
          <span class="lm-pin-core">+</span>
          ${ambulanceLabel ? `<span class="lm-pin-tag">${ambulanceLabel}</span>` : ''}
        </div>
      `;
      if (!ambMarkerRef.current) {
        ambMarkerRef.current = L.marker(ambulancePos, { icon: makeDivIcon(html, [30, 30]) }).addTo(map);
      } else {
        ambMarkerRef.current.setLatLng(ambulancePos);
        ambMarkerRef.current.setIcon(makeDivIcon(html, [30, 30]));
      }
    } else if (ambMarkerRef.current) {
      map.removeLayer(ambMarkerRef.current);
      ambMarkerRef.current = null;
    }

    // Pickup marker
    if (pickupPos) {
      const html = `
        <div class="lm-pin-sos">
          <span class="lm-pin-core">!</span>
          <span class="lm-pin-tag">${pickupLabel}</span>
        </div>
      `;
      if (!pickupMarkerRef.current) {
        pickupMarkerRef.current = L.marker(pickupPos, { icon: makeDivIcon(html, [30, 30]) }).addTo(map);
      } else {
        pickupMarkerRef.current.setLatLng(pickupPos);
        pickupMarkerRef.current.setIcon(makeDivIcon(html, [30, 30]));
      }
    } else if (pickupMarkerRef.current) {
      map.removeLayer(pickupMarkerRef.current);
      pickupMarkerRef.current = null;
    }

    // Hospital marker
    if (hospitalPos) {
      const html = `
        <div class="lm-pin-hosp">
          <span class="lm-pin-core">H</span>
          <span class="lm-pin-tag">${hospitalLabel}</span>
        </div>
      `;
      if (!hospMarkerRef.current) {
        hospMarkerRef.current = L.marker(hospitalPos, { icon: makeDivIcon(html, [30, 30]) }).addTo(map);
      } else {
        hospMarkerRef.current.setLatLng(hospitalPos);
        hospMarkerRef.current.setIcon(makeDivIcon(html, [30, 30]));
      }
    } else if (hospMarkerRef.current) {
      map.removeLayer(hospMarkerRef.current);
      hospMarkerRef.current = null;
    }

    // Fit bounds nicely when key points change
    const pts: LatLng[] = [];
    if (ambulancePos) pts.push(ambulancePos);
    if (pickupPos) pts.push(pickupPos);
    if (hospitalPos) pts.push(hospitalPos);

    if (pts.length >= 2 && !fittedRef.current) {
      map.fitBounds(L.latLngBounds(pts), { padding: [46, 46], maxZoom: 15 });
      fittedRef.current = true;
    } else if (pts.length === 1 && !fittedRef.current) {
      map.setView(pts[0], 14);
      fittedRef.current = true;
    }
  }, [ambulancePos, ambulanceLabel, pickupPos, pickupLabel, hospitalPos, hospitalLabel]);

  return (
    <div
      ref={containerRef}
      className={dark ? 'lm-map-dark' : ''}
      style={{ width: '100%', height, minHeight: 200, position: 'relative', zIndex: 1 }}
    />
  );
};
