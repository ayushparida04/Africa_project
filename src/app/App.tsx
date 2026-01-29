import { useState, useMemo } from "react";
import { InputPanel, type Coordinate } from "@/app/components/InputPanel";
import { MapWrapper } from "@/app/components/MapWrapper";
import type { DetectedPoint } from "@/app/components/SimpleMap";
import { ResultsPanel } from "@/app/components/ResultsPanel";
import { ActionPanel } from "@/app/components/ActionPanel";
import { Satellite } from "lucide-react";

export default function App() {
  const [seedLocations, setSeedLocations] = useState<Coordinate[]>([]);
  const [detectedPoints, setDetectedPoints] = useState<DetectedPoint[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [clusteringEnabled, setClusteringEnabled] = useState(true);
  const [filterThreshold, setFilterThreshold] = useState(0);

  const handleCoordinatesAdd = (coords: Coordinate[]) => {
    setSeedLocations((prev) => [...prev, ...coords]);
  };

  const handleRunDetection = () => {
    if (seedLocations.length === 0) return;

    setIsProcessing(true);

    // Simulate the detection pipeline with mock data
    setTimeout(() => {
      const mockDetectedPoints: DetectedPoint[] = [];
      
      seedLocations.forEach((seed, seedIndex) => {
        // Generate 3-8 random detected points around each seed location
        const numPoints = Math.floor(Math.random() * 6) + 3;
        
        for (let i = 0; i < numPoints; i++) {
          // Random offset from seed location (within ~50km)
          const latOffset = (Math.random() - 0.5) * 0.5;
          const lngOffset = (Math.random() - 0.5) * 0.5;
          
          // Random similarity score
          const similarity = Math.random() * 0.6 + 0.3; // 0.3 to 0.9
          
          // Assign cluster if clustering is enabled
          let clusterLabel: string | undefined;
          if (clusteringEnabled) {
            if (similarity >= 0.7) {
              clusterLabel = `Hotspot ${String.fromCharCode(65 + seedIndex)}`;
            } else if (similarity >= 0.4) {
              clusterLabel = `Medium Zone ${seedIndex + 1}`;
            } else {
              clusterLabel = `Coldspot ${seedIndex + 1}`;
            }
          }

          mockDetectedPoints.push({
            id: `detected-${seedIndex}-${i}-${Date.now()}`,
            lat: seed.lat + latOffset,
            lng: seed.lng + lngOffset,
            name: `Detected Site ${mockDetectedPoints.length + 1}`,
            similarity,
            clusterLabel,
          });
        }
      });

      setDetectedPoints(mockDetectedPoints);
      setIsProcessing(false);
    }, 2000);
  };

  const handleClearAll = () => {
    if (confirm("Are you sure you want to clear all data?")) {
      setSeedLocations([]);
      setDetectedPoints([]);
      setFilterThreshold(0);
    }
  };

  const handleExportCSV = () => {
    const allPoints = [
      ...seedLocations.map(p => ({ ...p, type: "seed", similarity: 1.0, clusterLabel: "" })),
      ...detectedPoints.map(p => ({ ...p, type: "detected" })),
    ];

    const headers = ["type", "name", "lat", "lng", "similarity", "clusterLabel"];
    const csvContent = [
      headers.join(","),
      ...allPoints.map(p => 
        `${p.type},"${p.name}",${p.lat},${p.lng},${p.similarity},${p.clusterLabel || ""}`
      ),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `malaria-detection-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJSON = () => {
    const exportData = {
      seedLocations,
      detectedPoints,
      exportDate: new Date().toISOString(),
      clusteringEnabled,
    };

    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `malaria-detection-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredDetectedPoints = useMemo(() => {
    return detectedPoints.filter(p => p.similarity >= filterThreshold);
  }, [detectedPoints, filterThreshold]);

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center gap-3">
            <Satellite className="size-8 text-primary" />
            <div>
              <h1 className="text-2xl">
                Malaria Mosquito Habitat Detection
              </h1>
              <p className="text-sm text-muted-foreground">
                Geospatial detection pipeline for identifying potential breeding habitats
              </p>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="container mx-auto px-4 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Sidebar - Input & Actions */}
          <div className="space-y-6">
            <InputPanel onCoordinatesAdd={handleCoordinatesAdd} />
            <ActionPanel
              seedLocations={seedLocations}
              detectedPoints={detectedPoints}
              onClearAll={handleClearAll}
              onExportCSV={handleExportCSV}
              onExportJSON={handleExportJSON}
              filterThreshold={filterThreshold}
              onFilterChange={setFilterThreshold}
            />
          </div>

          {/* Center - Map */}
          <div className="lg:col-span-2 h-[600px] lg:h-[800px]">
            <MapWrapper
              seedLocations={seedLocations}
              detectedPoints={filteredDetectedPoints}
            />
          </div>
        </div>

        {/* Bottom - Results */}
        <div className="mt-6">
          <ResultsPanel
            seedLocations={seedLocations}
            detectedPoints={filteredDetectedPoints}
            isProcessing={isProcessing}
            clusteringEnabled={clusteringEnabled}
            onClusteringToggle={setClusteringEnabled}
            onRunDetection={handleRunDetection}
          />
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t mt-12">
        <div className="container mx-auto px-4 py-6">
          <p className="text-sm text-center text-muted-foreground">
            Seed coordinate → Signature Extraction → Candidate Sampling → Similarity Scoring → Clustering → Web/API → Field Validation
          </p>
        </div>
      </footer>
    </div>
  );
}