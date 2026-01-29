import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/app/components/ui/card";
import { Button } from "@/app/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select";
import { Label } from "@/app/components/ui/label";
import { Download, Filter, Trash2, FileSpreadsheet } from "lucide-react";
import type { DetectedPoint } from "./SimpleMap";
import type { Coordinate } from "./InputPanel";

interface ActionPanelProps {
  seedLocations: Coordinate[];
  detectedPoints: DetectedPoint[];
  onClearAll: () => void;
  onExportCSV: () => void;
  onExportJSON: () => void;
  filterThreshold: number;
  onFilterChange: (threshold: number) => void;
}

export function ActionPanel({
  seedLocations,
  detectedPoints,
  onClearAll,
  onExportCSV,
  onExportJSON,
  filterThreshold,
  onFilterChange,
}: ActionPanelProps) {
  const hasData = seedLocations.length > 0 || detectedPoints.length > 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Filter className="size-5" />
          Actions & Export
        </CardTitle>
        <CardDescription>
          Filter, manage, and export detection results
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Filter Controls */}
        <div className="space-y-2">
          <Label htmlFor="filter">Similarity Filter</Label>
          <Select
            value={filterThreshold.toString()}
            onValueChange={(value) => onFilterChange(parseFloat(value))}
          >
            <SelectTrigger id="filter">
              <SelectValue placeholder="Select threshold" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0">All Results (0%)</SelectItem>
              <SelectItem value="0.3">Low (≥30%)</SelectItem>
              <SelectItem value="0.5">Medium (≥50%)</SelectItem>
              <SelectItem value="0.7">High (≥70%)</SelectItem>
              <SelectItem value="0.8">Very High (≥80%)</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Show only points with similarity above threshold
          </p>
        </div>

        {/* Export Options */}
        <div className="space-y-2">
          <Label>Export Results</Label>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={onExportCSV}
              disabled={!hasData}
            >
              <FileSpreadsheet className="mr-2 size-4" />
              CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onExportJSON}
              disabled={!hasData}
            >
              <Download className="mr-2 size-4" />
              JSON
            </Button>
          </div>
        </div>

        {/* Clear Data */}
        <div className="space-y-2 pt-2 border-t">
          <Button
            variant="destructive"
            size="sm"
            onClick={onClearAll}
            disabled={!hasData}
            className="w-full"
          >
            <Trash2 className="mr-2 size-4" />
            Clear All Data
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}