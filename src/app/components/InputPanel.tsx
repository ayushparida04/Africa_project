import { useState, useRef } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/app/components/ui/card";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs";
import { Upload, MapPin } from "lucide-react";
import Papa from "papaparse";

export interface Coordinate {
  id: string;
  lat: number;
  lng: number;
  name?: string;
}

interface InputPanelProps {
  onCoordinatesAdd: (coords: Coordinate[]) => void;
}

export function InputPanel({ onCoordinatesAdd }: InputPanelProps) {
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [locationName, setLocationName] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleManualSubmit = () => {
    const lat = parseFloat(latitude);
    const lng = parseFloat(longitude);

    if (isNaN(lat) || isNaN(lng)) {
      alert("Please enter valid coordinates");
      return;
    }

    if (lat < -90 || lat > 90) {
      alert("Latitude must be between -90 and 90");
      return;
    }

    if (lng < -180 || lng > 180) {
      alert("Longitude must be between -180 and 180");
      return;
    }

    const newCoord: Coordinate = {
      id: `manual-${Date.now()}`,
      lat,
      lng,
      name: locationName || `Location ${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    };

    onCoordinatesAdd([newCoord]);
    setLatitude("");
    setLongitude("");
    setLocationName("");
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const coordinates: Coordinate[] = [];
        
        results.data.forEach((row: any, index: number) => {
          // Try different common column name variations
          const lat = parseFloat(row.lat || row.latitude || row.Lat || row.Latitude);
          const lng = parseFloat(row.lng || row.lon || row.longitude || row.Lng || row.Lon || row.Longitude);
          const name = row.name || row.Name || row.location || row.Location;

          if (!isNaN(lat) && !isNaN(lng)) {
            coordinates.push({
              id: `csv-${Date.now()}-${index}`,
              lat,
              lng,
              name: name || `Point ${index + 1}`,
            });
          }
        });

        if (coordinates.length === 0) {
          alert("No valid coordinates found. Please ensure your CSV has 'lat' and 'lng' columns.");
        } else {
          onCoordinatesAdd(coordinates);
          if (fileInputRef.current) {
            fileInputRef.current.value = "";
          }
        }
      },
      error: (error) => {
        alert(`Error parsing CSV: ${error.message}`);
      },
    });
  };

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MapPin className="size-5" />
          Input Seed Locations
        </CardTitle>
        <CardDescription>
          Enter coordinates manually or upload a CSV file with lat/lng columns
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="manual" className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="manual">Manual Entry</TabsTrigger>
            <TabsTrigger value="csv">CSV Upload</TabsTrigger>
          </TabsList>

          <TabsContent value="manual" className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="location-name">Location Name (Optional)</Label>
              <Input
                id="location-name"
                placeholder="e.g., Nairobi Site 1"
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
              />
            </div>
            
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="latitude">Latitude</Label>
                <Input
                  id="latitude"
                  type="number"
                  step="any"
                  placeholder="-1.2921"
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="longitude">Longitude</Label>
                <Input
                  id="longitude"
                  type="number"
                  step="any"
                  placeholder="36.8219"
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                />
              </div>
            </div>

            <Button 
              onClick={handleManualSubmit} 
              className="w-full"
              disabled={!latitude || !longitude}
            >
              Add Location
            </Button>
          </TabsContent>

          <TabsContent value="csv" className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="csv-file">Upload CSV File</Label>
              <div className="flex flex-col gap-2">
                <Input
                  id="csv-file"
                  type="file"
                  accept=".csv"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  className="cursor-pointer"
                />
                <p className="text-sm text-muted-foreground">
                  CSV should contain columns: lat, lng (and optionally: name)
                </p>
              </div>
            </div>

            <div className="rounded-md bg-muted p-4">
              <p className="text-sm">
                <strong>Example CSV format:</strong>
              </p>
              <pre className="mt-2 text-xs">
{`lat,lng,name
-1.2921,36.8219,Nairobi Site 1
-4.0435,39.6682,Mombasa Site 2`}
              </pre>
            </div>

            <Button
              variant="outline"
              className="w-full"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="mr-2 size-4" />
              Choose CSV File
            </Button>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
