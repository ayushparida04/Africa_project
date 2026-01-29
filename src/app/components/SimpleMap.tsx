import { useEffect, useRef } from "react";
import L from "leaflet";
import type { Coordinate } from "./InputPanel";

interface DetectedPoint extends Coordinate {
  similarity: number;
  clusterLabel?: string;
}

interface SimpleMapProps {
  seedLocations: Coordinate[];
  detectedPoints: DetectedPoint[];
}

export function SimpleMap({ seedLocations, detectedPoints }: SimpleMapProps) {
  const mapRef = useRef<L.Map | null>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const markersRef = useRef<L.Marker[]>([]);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    // Initialize map
    const map = L.map(mapContainerRef.current).setView([-1.286389, 36.817223], 6);
    
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapRef.current) return;

    // Clear existing markers
    markersRef.current.forEach(marker => marker.remove());
    markersRef.current = [];

    const map = mapRef.current;
    const allPoints: Array<[number, number]> = [];

    // Create custom icons
    const seedIcon = L.icon({
      iconUrl: "https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-blue.png",
      shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
      iconSize: [25, 41],
      iconAnchor: [12, 41],
      popupAnchor: [1, -34],
      shadowSize: [41, 41],
    });

    const detectedIcon = L.icon({
      iconUrl: "https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png",
      shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
      iconSize: [25, 41],
      iconAnchor: [12, 41],
      popupAnchor: [1, -34],
      shadowSize: [41, 41],
    });

    // Add seed location markers
    seedLocations.forEach((location) => {
      const marker = L.marker([location.lat, location.lng], { icon: seedIcon })
        .addTo(map)
        .bindPopup(`
          <div style="padding: 8px;">
            <p style="margin: 0 0 4px 0;"><strong>Seed Location</strong></p>
            <p style="margin: 0 0 4px 0; font-size: 14px;">${location.name}</p>
            <p style="margin: 0; font-size: 12px; color: #666;">
              ${location.lat.toFixed(6)}, ${location.lng.toFixed(6)}
            </p>
          </div>
        `);
      
      markersRef.current.push(marker);
      allPoints.push([location.lat, location.lng]);
    });

    // Add detected point markers
    detectedPoints.forEach((point) => {
      const marker = L.marker([point.lat, point.lng], { icon: detectedIcon })
        .addTo(map)
        .bindPopup(`
          <div style="padding: 8px;">
            <p style="margin: 0 0 4px 0;"><strong>Detected Habitat</strong></p>
            <p style="margin: 0 0 4px 0; font-size: 14px;">${point.name}</p>
            <p style="margin: 0 0 8px 0; font-size: 12px; color: #666;">
              ${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}
            </p>
            <p style="margin: 0 0 4px 0; font-size: 12px;">
              <strong>Similarity:</strong> ${(point.similarity * 100).toFixed(1)}%
            </p>
            ${point.clusterLabel ? `<p style="margin: 0; font-size: 12px;">
              <strong>Cluster:</strong> ${point.clusterLabel}
            </p>` : ''}
          </div>
        `);
      
      markersRef.current.push(marker);
      allPoints.push([point.lat, point.lng]);
    });

    // Fit bounds if there are markers
    if (allPoints.length > 0) {
      const bounds = L.latLngBounds(allPoints);
      map.fitBounds(bounds, { padding: [50, 50], maxZoom: 12 });
    }
  }, [seedLocations, detectedPoints]);

  return (
    <div 
      ref={mapContainerRef} 
      className="w-full h-full rounded-md overflow-hidden border"
      style={{ minHeight: "400px" }}
    />
  );
}

export type { DetectedPoint };
