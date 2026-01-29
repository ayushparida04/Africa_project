import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/app/components/ui/card";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import { Progress } from "@/app/components/ui/progress";
import { Switch } from "@/app/components/ui/switch";
import { Label } from "@/app/components/ui/label";
import { ScrollArea } from "@/app/components/ui/scroll-area";
import { Activity, TrendingUp, MapPin, Layers } from "lucide-react";
import type { DetectedPoint } from "./SimpleMap";
import type { Coordinate } from "./InputPanel";

interface ResultsPanelProps {
  seedLocations: Coordinate[];
  detectedPoints: DetectedPoint[];
  isProcessing: boolean;
  clusteringEnabled: boolean;
  onClusteringToggle: (enabled: boolean) => void;
  onRunDetection: () => void;
}

export function ResultsPanel({
  seedLocations,
  detectedPoints,
  isProcessing,
  clusteringEnabled,
  onClusteringToggle,
  onRunDetection,
}: ResultsPanelProps) {
  const avgSimilarity = detectedPoints.length > 0
    ? detectedPoints.reduce((sum, p) => sum + p.similarity, 0) / detectedPoints.length
    : 0;

  const clusters = [...new Set(detectedPoints.map(p => p.clusterLabel).filter(Boolean))];
  const hotspots = detectedPoints.filter(p => p.similarity >= 0.8).length;
  const coldspots = detectedPoints.filter(p => p.similarity < 0.5).length;

  return (
    <div className="space-y-4">
      {/* Control Card */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="size-5" />
            Detection Control
          </CardTitle>
          <CardDescription>
            Configure and run the habitat detection pipeline
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label htmlFor="clustering">Enable Clustering</Label>
              <p className="text-sm text-muted-foreground">
                Group similar locations into hotspots
              </p>
            </div>
            <Switch
              id="clustering"
              checked={clusteringEnabled}
              onCheckedChange={onClusteringToggle}
            />
          </div>

          <Button
            onClick={onRunDetection}
            disabled={seedLocations.length === 0 || isProcessing}
            className="w-full"
          >
            {isProcessing ? "Processing..." : "Run Detection Model"}
          </Button>

          {isProcessing && (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">Processing satellite data...</p>
              <Progress value={66} />
            </div>
          )}
        </CardContent>
      </Card>

      {/* Statistics Card */}
      {detectedPoints.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="size-5" />
              Detection Statistics
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">Seed Locations</p>
                <p className="text-2xl">{seedLocations.length}</p>
              </div>
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">Detected Sites</p>
                <p className="text-2xl">{detectedPoints.length}</p>
              </div>
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">Avg Similarity</p>
                <p className="text-2xl">{(avgSimilarity * 100).toFixed(1)}%</p>
              </div>
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">Clusters</p>
                <p className="text-2xl">{clusteringEnabled ? clusters.length : 'Off'}</p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm">High Priority (≥80%)</span>
                <Badge variant="destructive">{hotspots}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm">Low Priority (&lt;50%)</span>
                <Badge variant="secondary">{coldspots}</Badge>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Detected Points List */}
      {detectedPoints.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MapPin className="size-5" />
              Detected Habitats
            </CardTitle>
            <CardDescription>
              {detectedPoints.length} potential breeding sites found
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[300px] pr-4">
              <div className="space-y-2">
                {detectedPoints
                  .sort((a, b) => b.similarity - a.similarity)
                  .map((point) => (
                    <div
                      key={point.id}
                      className="flex items-start justify-between p-3 rounded-md border bg-card hover:bg-accent transition-colors"
                    >
                      <div className="space-y-1 flex-1">
                        <p className="text-sm">{point.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {point.lat.toFixed(4)}, {point.lng.toFixed(4)}
                        </p>
                        {point.clusterLabel && (
                          <Badge variant="outline" className="text-xs">
                            <Layers className="mr-1 size-3" />
                            {point.clusterLabel}
                          </Badge>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <Badge
                          variant={
                            point.similarity >= 0.8
                              ? "destructive"
                              : point.similarity >= 0.5
                              ? "default"
                              : "secondary"
                          }
                        >
                          {(point.similarity * 100).toFixed(0)}%
                        </Badge>
                      </div>
                    </div>
                  ))}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>
      )}
    </div>
  );
}