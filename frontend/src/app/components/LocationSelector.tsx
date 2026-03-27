import { useState, useEffect } from 'react';
import { Loader2, MapPin } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { fetchRegions, type RegionInfo } from '../../lib/api';

export interface SelectedRegion {
  country: string;
  state?: string;
  district?: string;
  bbox: [number, number, number, number];
}

interface LocationSelectorProps {
  onRegionChange: (region: SelectedRegion) => void;
  disabled?: boolean;
}

function RegionSelect({
  label,
  items,
  value,
  onChange,
  loading,
  disabled,
  placeholder,
}: {
  label: string;
  items: RegionInfo[];
  value: string;
  onChange: (name: string, bbox: [number, number, number, number]) => void;
  loading: boolean;
  disabled: boolean;
  placeholder: string;
}) {
  const selectDisabled = disabled || loading || items.length === 0;

  return (
    <div className="flex-1 min-w-[180px]">
      <div className="mb-1.5 flex items-center gap-2 text-xs font-medium text-[#8B949E]">
        <span>{label}</span>
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      </div>
      <Select
        value={value || undefined}
        onValueChange={(selectedName) => {
          const item = items.find((entry) => entry.name === selectedName);
          if (item) onChange(item.name, item.bbox);
        }}
        disabled={selectDisabled}
      >
        <SelectTrigger className="w-full bg-[#0D1117] border-[#30363D] text-[#E6EDF3] hover:bg-[#161B22] h-10">
          <SelectValue placeholder={loading ? 'Loading...' : placeholder} />
        </SelectTrigger>
        <SelectContent className="bg-[#161B22] border-[#30363D]">
          {items.map((item) => (
            <SelectItem
              key={`${item.name}-${item.code}`}
              value={item.name}
              className="text-[#E6EDF3] focus:bg-[#30363D] focus:text-[#E6EDF3]"
            >
              {item.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export default function LocationSelector({ onRegionChange, disabled }: LocationSelectorProps) {
  const [countries, setCountries] = useState<RegionInfo[]>([]);
  const [states, setStates] = useState<RegionInfo[]>([]);
  const [districts, setDistricts] = useState<RegionInfo[]>([]);

  const [selectedCountry, setSelectedCountry] = useState('');
  const [selectedState, setSelectedState] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState('');

  const [loadingCountries, setLoadingCountries] = useState(false);
  const [loadingStates, setLoadingStates] = useState(false);
  const [loadingDistricts, setLoadingDistricts] = useState(false);

  useEffect(() => {
    setLoadingCountries(true);
    fetchRegions(0)
      .then(setCountries)
      .catch(() => setCountries([]))
      .finally(() => setLoadingCountries(false));
  }, []);

  const handleCountryChange = (name: string, bbox: [number, number, number, number]) => {
    setSelectedCountry(name);
    setSelectedState('');
    setSelectedDistrict('');
    setStates([]);
    setDistricts([]);
    onRegionChange({ country: name, bbox });

    setLoadingStates(true);
    fetchRegions(1, name)
      .then(setStates)
      .catch(() => setStates([]))
      .finally(() => setLoadingStates(false));
  };

  const handleStateChange = (name: string, bbox: [number, number, number, number]) => {
    setSelectedState(name);
    setSelectedDistrict('');
    setDistricts([]);
    onRegionChange({ country: selectedCountry, state: name, bbox });

    setLoadingDistricts(true);
    fetchRegions(2, name)
      .then(setDistricts)
      .catch(() => setDistricts([]))
      .finally(() => setLoadingDistricts(false));
  };

  const handleDistrictChange = (name: string, bbox: [number, number, number, number]) => {
    setSelectedDistrict(name);
    onRegionChange({
      country: selectedCountry,
      state: selectedState,
      district: name,
      bbox,
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm text-[#8B949E]">
        <MapPin className="w-4 h-4" />
        <span className="font-medium">Analysis Region</span>
      </div>
      <div className="flex gap-3 flex-wrap">
        <RegionSelect
          label="Country"
          items={countries}
          value={selectedCountry}
          onChange={handleCountryChange}
          loading={loadingCountries}
          disabled={!!disabled}
          placeholder="Select country..."
        />
        <RegionSelect
          label="State / Province"
          items={states}
          value={selectedState}
          onChange={handleStateChange}
          loading={loadingStates}
          disabled={!!disabled || !selectedCountry}
          placeholder="Select state..."
        />
        {(selectedState && (districts.length > 0 || loadingDistricts)) && (
          <RegionSelect
            label="District"
            items={districts}
            value={selectedDistrict}
            onChange={handleDistrictChange}
            loading={loadingDistricts}
            disabled={!!disabled || !selectedState}
            placeholder="Select district..."
          />
        )}
      </div>
    </div>
  );
}
