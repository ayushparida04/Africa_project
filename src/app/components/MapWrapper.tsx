import { useEffect, useState } from "react";
import type { Coordinate } from "./InputPanel";
import type { DetectedPoint } from "./SimpleMap";

interface MapWrapperProps {
  seedLocations: Coordinate[];
  detectedPoints: DetectedPoint[];
}

export function MapWrapper({ seedLocations, detectedPoints }: MapWrapperProps) {
  const [MapComponent, setMapComponent] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // Dynamically import the map component to avoid SSR issues
    import("./SimpleMap")
      .then((mod) => {
        setMapComponent(() => mod.SimpleMap);
        setIsLoading(false);
      })
      .catch((err) => {
        console.error("Failed to load map:", err);
        setIsLoading(false);
      });
  }, []);

  if (isLoading || !MapComponent) {
    return (
      <div className="w-full h-full rounded-md overflow-hidden border bg-muted flex items-center justify-center">
        <p className="text-muted-foreground">Loading map...</p>
      </div>
    );
  }

  return <MapComponent seedLocations={seedLocations} detectedPoints={detectedPoints} />;
}