'use client';

import { useEffect, useMemo, useRef } from 'react';
import { APIProvider, Map, useMap } from '@vis.gl/react-google-maps';
import { useNavStore } from '@/store/useNavStore';

const DARK_STYLES: google.maps.MapTypeStyle[] = [
  { elementType: 'geometry', stylers: [{ color: '#0f172a' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0f172a' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#94a3b8' }] },
  {
    featureType: 'road',
    elementType: 'geometry',
    stylers: [{ color: '#1e293b' }],
  },
  {
    featureType: 'road',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#334155' }],
  },
  {
    featureType: 'water',
    elementType: 'geometry',
    stylers: [{ color: '#020617' }],
  },
  {
    featureType: 'poi',
    stylers: [{ visibility: 'off' }],
  },
];

function RouteOverlay() {
  const map = useMap();
  const route = useNavStore((s) => s.route);
  const polylineRef = useRef<google.maps.Polyline | null>(null);
  const markerRef = useRef<google.maps.Marker | null>(null);

  const loc = useNavStore(
    (s) => s.telemetry.snappedLocation ?? s.telemetry.currentLocation
  );
  const heading = useNavStore((s) => s.telemetry.headingDegrees);
  const navigating = useNavStore(
    (s) =>
      s.navigationStatus === 'NAVIGATING' ||
      s.navigationStatus === 'REROUTING' ||
      s.navigationStatus === 'ARRIVED'
  );

  useEffect(() => {
    if (!map || !route?.decodedPath.length) return;

    const path = route.decodedPath.map(([lng, lat]) => ({ lat, lng }));
    if (polylineRef.current) polylineRef.current.setMap(null);

    polylineRef.current = new google.maps.Polyline({
      path,
      geodesic: true,
      strokeColor: '#10B981',
      strokeOpacity: 0.95,
      strokeWeight: 5,
      map,
    });

    const bounds = new google.maps.LatLngBounds();
    path.forEach((p) => bounds.extend(p));
    map.fitBounds(bounds, 64);

    return () => {
      polylineRef.current?.setMap(null);
      polylineRef.current = null;
    };
  }, [map, route]);

  useEffect(() => {
    if (!map) return;

    if (!markerRef.current) {
      markerRef.current = new google.maps.Marker({
        map,
        icon: {
          path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
          scale: 6,
          fillColor: '#06B6D4',
          fillOpacity: 1,
          strokeColor: '#ECFEFF',
          strokeWeight: 1.5,
          rotation: 0,
        },
      });
    }

    if (loc) {
      markerRef.current.setPosition({
        lat: loc.latitude,
        lng: loc.longitude,
      });
      const icon = markerRef.current.getIcon() as google.maps.Symbol;
      markerRef.current.setIcon({
        ...icon,
        rotation: heading ?? 0,
      });
      if (navigating) {
        map.panTo({ lat: loc.latitude, lng: loc.longitude });
      }
    }

    return () => {
      // keep marker for lifetime of map; cleaned on unmount below
    };
  }, [map, loc, heading, navigating]);

  useEffect(() => {
    return () => {
      markerRef.current?.setMap(null);
      markerRef.current = null;
    };
  }, [map]);

  return null;
}

export function MapViewport() {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY || '';
  const origin = useNavStore((s) => s.origin);
  const telemetryLoc = useNavStore((s) => s.telemetry.currentLocation);

  const center = useMemo(() => {
    const loc = telemetryLoc ?? origin;
    return {
      lat: loc?.latitude ?? 18.5204,
      lng: loc?.longitude ?? 73.8567,
    };
  }, [origin, telemetryLoc]);

  if (!apiKey) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-slate-950 p-6 text-center text-sm text-slate-400">
        Set NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY to enable the map
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey}>
      <Map
        defaultCenter={center}
        defaultZoom={14}
        gestureHandling="greedy"
        disableDefaultUI
        styles={DARK_STYLES}
        className="h-full w-full"
        reuseMaps
      >
        <RouteOverlay />
      </Map>
    </APIProvider>
  );
}
