import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Habitat } from '../../lib/mockData';
import { getRiskLevel, formatProbability } from '../../lib/risk';
import { getRiskColor, getStatusColor } from '../../lib/markerColor';

interface HabitatMapProps {
  habitats: Habitat[];
  selectedHabitat: Habitat | null;
  onHabitatClick: (habitat: Habitat) => void;
  colorMode?: 'status' | 'risk';
}

export default function HabitatMap({
  habitats,
  selectedHabitat,
  onHabitatClick,
  colorMode = 'status',
}: HabitatMapProps) {
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, L.CircleMarker>>(new Map());
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const lastBoundsSignatureRef = useRef<string>('');
  
  // Initialize map
  useEffect(() => {
    if (!mapRef.current && mapContainerRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [-0.1022, 34.7617],
        zoom: 12,
        zoomControl: true,
      });
      
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        attribution: 'Tiles &copy; Esri',
        maxZoom: 20,
      }).addTo(map);
      
      mapRef.current = map;
      setTimeout(() => map.invalidateSize(), 0);
    }
    
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);
  
  // Update markers
  useEffect(() => {
    if (!mapRef.current) return;
    
    const map = mapRef.current;
    
    // Clear existing markers
    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current.clear();
    
    // Add new markers
    habitats.forEach((habitat) => {
      if (!habitat.coordinates?.lat || !habitat.coordinates?.lng) return;
      const color = getMarkerColor(habitat, colorMode);
      const isHighRisk = habitat.risk_level === 'high' && habitat.status === 'pending';
      
      const marker = L.circleMarker([habitat.coordinates.lat, habitat.coordinates.lng], {
        radius: 9,
        fillColor: color,
        color: '#FFFFFF',
        weight: 3,
        opacity: 1,
        fillOpacity: isHighRisk ? 0.95 : 0.85,
        className: isHighRisk ? 'marker-pulse' : '',
      });
      
      marker.on('click', () => {
        onHabitatClick(habitat);
      });
      
      marker.bindTooltip(
        `<div class="font-mono text-xs">
          <div class="font-semibold">${habitat.id}</div>
          <div>${formatProbability(habitat.probability)} (${getRiskLevel(habitat.probability)})</div>
          <div>${
            habitat.source === 'prediction_raw'
              ? 'Saved raw prediction'
              : habitat.source === 'prediction_clustered'
              ? 'Saved clustered prediction'
              : 'Operational target'
          }</div>
        </div>`,
        { direction: 'top', offset: [0, -10] }
      );
      
      marker.addTo(map);
      markersRef.current.set(habitat.id, marker);
    });

    if (habitats.length > 0) {
      const boundsSignature = habitats
        .map((habitat) => `${habitat.id}:${habitat.coordinates.lat.toFixed(5)},${habitat.coordinates.lng.toFixed(5)}`)
        .sort()
        .join('|');
      // Only auto-fit when the displayed point set materially changes.
      if (boundsSignature !== lastBoundsSignatureRef.current) {
        const bounds = L.latLngBounds(
          habitats.map((habitat) => [habitat.coordinates.lat, habitat.coordinates.lng] as [number, number]),
        );
        map.fitBounds(bounds.pad(0.2), {
          padding: [24, 24],
          maxZoom: 14,
          animate: false,
        });
        lastBoundsSignatureRef.current = boundsSignature;
      }
    }
  }, [habitats, onHabitatClick, colorMode]);
  
  // Highlight selected marker
  useEffect(() => {
    markersRef.current.forEach((marker, id) => {
      if (id === selectedHabitat?.id) {
        marker.setStyle({ weight: 4, color: '#58A6FF' });
      } else {
        marker.setStyle({ weight: 2, color: '#fff' });
      }
    });
    
    // Pan to selected marker
    if (selectedHabitat && mapRef.current) {
      mapRef.current.setView(
        [selectedHabitat.coordinates.lat, selectedHabitat.coordinates.lng],
        14,
        { animate: true }
      );
    }
  }, [selectedHabitat]);
  
  return <div ref={mapContainerRef} className="w-full h-full" />;
}

function getMarkerColor(habitat: Habitat, colorMode: 'status' | 'risk'): string {
  const derivedRiskColor = getRiskColor(getRiskLevel(habitat.probability));

  if (colorMode === 'risk') {
    return derivedRiskColor;
  }

  // Non-operational points (training + prediction points) should still follow
  // probability/risk-derived R/Y/G coding so all markers remain consistent.
  if (habitat.source === 'training_point' || habitat.source === 'prediction_raw' || habitat.source === 'prediction_clustered') {
    return derivedRiskColor;
  }

  // Operational targets in status mode: pending=red, in_progress=yellow, treated=green.
  return getStatusColor(habitat.status);
}
