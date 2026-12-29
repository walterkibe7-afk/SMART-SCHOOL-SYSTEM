// A map for choosing or showing places. The tiles come from OpenStreetMap, which sees the area being viewed
// but nothing about the pupil.
import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { MapPlace } from '../../data/schoolData';
import { Button, Field, inputClass } from '.';

/** Nairobi, until there is a pin to open at. */
const START: L.LatLngTuple = [-1.2921, 36.8219];

const marker = (at: L.LatLngTuple, colour: string, label?: string) => {
  const pin = L.marker(at, {
    keyboard: false,
    icon: L.divIcon({
      className: '',
      iconSize: [24, 24],
      iconAnchor: [12, 24],
      html: `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M12 24S3 14 3 9a9 9 0 0 1 18 0c0 5-9 15-9 15z" fill="${colour}" stroke="#fff" stroke-width="1.5"/><circle cx="12" cy="9" r="3" fill="#fff"/></svg>`,
    }),
  });
  if (label) {
    // As text, never HTML: people typed it.
    const text = document.createElement('span');
    text.textContent = label;
    pin.bindTooltip(text);
  }
  return pin;
};

const newMap = (box: HTMLElement) => {
  const map = L.map(box).setView(START, 11);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  return map;
};

// `isolate` keeps the map's layers below pop-ups and sticky headers.
const box = 'isolate w-full h-64 rounded-lg border border-slate-300 overflow-hidden';

/** What is being entered: a landmark, and a pin once one is placed. */
export type PlaceDraft = { lat: number | null; lng: number | null; landmark: string };
export const noPlace: PlaceDraft = { lat: null, lng: null, landmark: '' };

export type NamedPin = { place: Pick<MapPlace, 'lat' | 'lng'>; name: string };

/** The finished place, or nothing while the pin or the landmark is missing. */
export const toPlace = (d: PlaceDraft): MapPlace | null =>
  d.lat !== null && d.lng !== null && d.landmark.trim() ? { lat: d.lat, lng: d.lng, landmark: d.landmark.trim() } : null;

export const PlacePicker: React.FC<{
  label: string;
  textLabel?: string;
  placeholder?: string;
  value: PlaceDraft;
  onChange: (place: PlaceDraft) => void;
  /** Where the map opens while there is no pin. */
  near?: Pick<MapPlace, 'lat' | 'lng'> | null;
}> = ({ label, textLabel = 'Landmark or directions', placeholder = 'e.g. Green gate opposite the clinic', value, onChange, near }) => {
  const holder = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const change = useRef((_lat: number, _lng: number) => {});
  change.current = (lat, lng) => onChange({ ...value, lat, lng });
  const [error, setError] = useState('');

  useEffect(() => {
    if (!holder.current) return;
    const made = newMap(holder.current);
    made.on('click', (e) => change.current(e.latlng.lat, e.latlng.lng));
    map.current = made;
    return () => {
      map.current = null;
      made.remove();
    };
  }, []);

  useEffect(() => {
    if (near && value.lat === null) map.current?.setView([near.lat, near.lng], 15);
  }, [near?.lat, near?.lng]);

  useEffect(() => {
    if (!map.current || value.lat === null || value.lng === null) return;
    const at: L.LatLngTuple = [value.lat, value.lng];
    const pin = marker(at, '#B91C1C').addTo(map.current);
    if (!map.current.getBounds().contains(at) || map.current.getZoom() < 14) map.current.setView(at, 16);
    return () => {
      pin.remove();
    };
  }, [value.lat, value.lng]);

  const here = () => {
    setError('');
    if (!navigator.geolocation) return setError('This device cannot find its location. Tap the map instead.');
    navigator.geolocation.getCurrentPosition(
      (p) => change.current(p.coords.latitude, p.coords.longitude),
      () => setError('Your location could not be read. Tap the map instead.'),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };
  const centre = () => {
    const at = map.current?.getCenter();
    if (at) change.current(at.lat, at.lng);
  };

  return (
    <fieldset className="space-y-2 min-w-0">
      <legend className="text-[13px] font-medium text-slate-700 mb-1.5">{label}</legend>
      <div ref={holder} role="application" aria-label={`${label}: map`} className={box} />
      <p className="text-[12px] text-slate-500">
        {value.lat === null ? 'Tap the map to put the pin.' : 'Tap somewhere else to move the pin.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={here}>Use my location</Button>
        <Button type="button" size="sm" variant="secondary" onClick={centre}>Pin the middle of the map</Button>
      </div>
      {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}
      <Field label={textLabel}>
        <input
          value={value.landmark}
          maxLength={200}
          placeholder={placeholder}
          onChange={(e) => onChange({ ...value, landmark: e.target.value })}
          className={inputClass}
        />
      </Field>
    </fieldset>
  );
};

/** Shows places, each with a name that appears when it is pointed at. */
export const PlacesMap: React.FC<{ places: NamedPin[] }> = ({ places }) => {
  const holder = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(places);
  useEffect(() => {
    if (!holder.current) return;
    const map = newMap(holder.current);
    const points = places.map((p): L.LatLngTuple => [p.place.lat, p.place.lng]);
    places.forEach((p, i) => marker(points[i], '#B91C1C', p.name).addTo(map));
    if (points.length) map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 16 });
    return () => {
      map.remove();
    };
    // Drawn again only when the places differ, not at every refresh.
  }, [key]);
  return <div ref={holder} role="application" aria-label="Map of the places listed" className={box} />;
};

/** Older than this, a position no longer counts as live. */
const LIVE_SECONDS = 45;

const busIcon = (live: boolean) =>
  L.divIcon({
    className: '',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    html: `<svg viewBox="0 0 36 36" width="36" height="36" aria-hidden="true"><circle cx="18" cy="18" r="16" fill="${live ? '#132A4A' : '#64748B'}" stroke="#fff" stroke-width="2"/><path d="M11 11h14v12H11zM11 18h14M14 23v3M22 23v3" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`,
  });

const lastSeen = (seconds: number) =>
  seconds < 60 ? `${seconds} seconds ago` : `${Math.round(seconds / 60)} min ago`;

/** One bus on the road. It glides between positions, and says so when they stop arriving. */
export const LiveBus: React.FC<{
  position: { lat: number; lng: number; secondsAgo: number } | undefined;
  places: NamedPin[];
}> = ({ position, places }) => {
  const holder = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const bus = useRef<L.Marker | null>(null);
  const touched = useRef(false);
  const shown = Boolean(position);
  const live = position !== undefined && position.secondsAgo <= LIVE_SECONDS;
  const key = JSON.stringify(places);

  useEffect(() => {
    if (!shown || !holder.current) return;
    const made = newMap(holder.current);
    // Once someone moves the map themselves, it stops following the bus.
    made.on('dragstart', () => { touched.current = true; });
    map.current = made;
    touched.current = false;
    return () => {
      map.current = null;
      bus.current = null;
      made.remove();
    };
  }, [shown]);

  useEffect(() => {
    if (!map.current) return;
    const pins = L.layerGroup(places.map((p) => marker([p.place.lat, p.place.lng], '#B91C1C', p.name))).addTo(map.current);
    return () => {
      pins.remove();
    };
  }, [shown, key]);

  useEffect(() => {
    if (!map.current || !position) return;
    const to = L.latLng(position.lat, position.lng);
    if (!bus.current) {
      bus.current = L.marker(to, { icon: busIcon(live), keyboard: false, zIndexOffset: 1000 }).addTo(map.current);
      const all = [to, ...places.map((p) => L.latLng(p.place.lat, p.place.lng))];
      map.current.fitBounds(L.latLngBounds(all), { padding: [40, 40], maxZoom: 15 });
      return;
    }
    const pin = bus.current;
    const from = pin.getLatLng();
    if (!touched.current && !map.current.getBounds().pad(-0.1).contains(to)) map.current.panTo(to);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      pin.setLatLng(to);
      return;
    }
    const began = performance.now();
    let frame = 0;
    const move = () => {
      const part = Math.min(1, (performance.now() - began) / 4500);
      pin.setLatLng([from.lat + (to.lat - from.lat) * part, from.lng + (to.lng - from.lng) * part]);
      if (part < 1) frame = requestAnimationFrame(move);
    };
    frame = requestAnimationFrame(move);
    return () => cancelAnimationFrame(frame);
  }, [shown, position?.lat, position?.lng]);

  useEffect(() => {
    bus.current?.setIcon(busIcon(live));
  }, [live]);

  if (!position) return <p className="text-sm text-slate-600">The bus is not sending its location right now.</p>;
  return (
    <div className="space-y-2">
      <div ref={holder} role="application" aria-label="Map of the bus" className={box} />
      <p className={`text-sm font-medium ${live ? 'text-[#15803D]' : 'text-[#B45309]'}`}>
        {live ? 'Live' : `Not live: last seen ${lastSeen(position.secondsAgo)}. The bus may have no signal.`}
      </p>
    </div>
  );
};
