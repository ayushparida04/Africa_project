import { useEffect } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import type { Coordinate } from "./InputPanel";

// Fix for default marker icons in React Leaflet
if (typeof window !== "undefined") {
  delete (L.Icon.Default.prototype as any)._getIconUrl;
  L.Icon.Default.mergeOptions({
    iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
    iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
    shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  });
}

// Custom icons for different marker types
const seedIcon = new L.Icon({
  iconUrl: "https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-blue.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

const detectedIcon = new L.Icon({
  iconUrl: "https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

interface DetectedPoint extends Coordinate {
  similarity: number;
  clusterLabel?: string;
}

interface MapViewProps {
  seedLocations: Coordinate[];
  detectedPoints: DetectedPoint[];
}

// Component to auto-fit bounds when markers change
function MapBoundsUpdater({ seedLocations, detectedPoints }: MapViewProps) {
  const map = useMap();
  
  useEffect(() => {
    const allPoints = [...seedLocations, ...detectedPoints];
    if (allPoints.length > 0) {
      const bounds = L.latLngBounds(
        allPoints.map((point) => [point.lat, point.lng])
      );
      map.fitBounds(bounds, { padding: [50, 50], maxZoom: 12 });
    }
  }, [seedLocations, detectedPoints, map]);

  return null;
}

export function MapView({ seedLocations, detectedPoints }: MapViewProps) {
  // Default center (Kenya)
  const defaultCenter: [number, number] = [-1.286389, 36.817223];
  const defaultZoom = 6;

  return (
    <div className="w-full h-full rounded-md overflow-hidden border bg-muted">
      <MapContainer
        center={defaultCenter}
        zoom={defaultZoom}
        style={{ height: "100%", width: "100%" }}
        className="z-0"
        key="map-container"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        
        {seedLocations.length > 0 || detectedPoints.length > 0 ? (
          <MapBoundsUpdater seedLocations={seedLocations} detectedPoints={detectedPoints} />
        ) : null}

        {/* Seed location markers */}
        {seedLocations.map((location) => (
          <Marker
            key={location.id}
            position={[location.lat, location.lng]}
            icon={seedIcon}
          >
            <Popup>
              <div className="p-2">
                <p><strong>Seed Location</strong></p>
                <p className="text-sm">{location.name}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {location.lat.toFixed(6)}, {location.lng.toFixed(6)}
                </p>
              </div>
            </Popup>
          </Marker>
        ))}

        {/* Detected breeding site markers */}
        {detectedPoints.map((point) => (
          <Marker
            key={point.id}
            position={[point.lat, point.lng]}
            icon={detectedIcon}
          >
            <Popup>
              <div className="p-2">
                <p><strong>Detected Habitat</strong></p>
                <p className="text-sm">{point.name}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {point.lat.toFixed(6)}, {point.lng.toFixed(6)}
                </p>
                <p className="text-xs mt-2">
                  <strong>Similarity:</strong> {(point.similarity * 100).toFixed(1)}%
                </p>
                {point.clusterLabel && (
                  <p className="text-xs">
                    <strong>Cluster:</strong> {point.clusterLabel}
                  </p>
                )}
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}

export type { DetectedPoint };