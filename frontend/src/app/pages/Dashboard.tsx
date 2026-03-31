import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router';
import { LayoutDashboard, Database, ChevronDown, ChevronUp, Image as ImageIcon, Play, Loader2, FlaskConical, Crosshair, BarChart3 } from 'lucide-react';
import Navbar from '../components/Navbar';
import LocationSelector, { type SelectedRegion } from '../components/LocationSelector';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { PieChart, Pie, Cell, ResponsiveContainer, XAxis, YAxis, CartesianGrid, Tooltip, Bar, BarChart } from 'recharts';
import { Habitat } from '../../lib/mockData';
import { loadHabitats } from '../../lib/habitatStore';
import { fetchAdminStats, triggerGEEPipeline, type AdminStats, type GEEPipelineResult } from '../../lib/api';

export default function Dashboard() {
  const navigate = useNavigate();
  const [habitats, setHabitats] = useState<Habitat[]>([]);
  const [filterStatus, setFilterStatus] = useState('all');
  const [sortField, setSortField] = useState<keyof Habitat | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState(new Date());
  const [apiStats, setApiStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedRegion, setSelectedRegion] = useState<SelectedRegion | null>(null);
  const [isRunningAnalysis, setIsRunningAnalysis] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<GEEPipelineResult | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const handleRunAnalysis = async () => {
    if (!selectedRegion) return;
    setIsRunningAnalysis(true);
    setAnalysisError(null);
    setAnalysisResult(null);
    try {
      const result = await triggerGEEPipeline({
        country: selectedRegion.country,
        state: selectedRegion.state,
        district: selectedRegion.district,
        bbox: selectedRegion.bbox,
      });
      setAnalysisResult(result);
      refreshData();
    } catch (err: any) {
      setAnalysisError(err?.message || 'Analysis failed');
    } finally {
      setIsRunningAnalysis(false);
    }
  };

  const treated = apiStats
    ? apiStats.targets_by_status.treated + apiStats.targets_by_status.cleared
    : 0;
  const inProgress = apiStats ? apiStats.targets_by_status.in_progress : 0;
  const pending = apiStats ? apiStats.targets_by_status.pending : 0;
  const totalTargets = apiStats ? apiStats.total_targets : 0;

  const statusBreakdown = (() => {
    const total = treated + inProgress + pending;
    if (total === 0) return [];
    return [
      { name: 'Treated', value: treated, percentage: Math.round((treated / total) * 100) },
      { name: 'In Progress', value: inProgress, percentage: Math.round((inProgress / total) * 100) },
      { name: 'Pending', value: pending, percentage: Math.round((pending / total) * 100) },
    ].filter((s) => s.value > 0);
  })();

  const runHistory = (() => {
    if (!apiStats?.pipeline_runs_history?.length) return [];
    return apiStats.pipeline_runs_history.map((run, idx) => {
      const pixelMatch = run.notes?.match(/(\d+)\s*high-risk\s*pixels/i);
      const highRiskPixels = pixelMatch ? parseInt(pixelMatch[1], 10) : 0;
      return {
        label: `#${idx + 1}`,
        date: new Date(run.run_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
        highRiskPixels,
        targets: run.targets_generated,
        seeds: run.seed_count,
      };
    });
  })();

  const refreshData = async () => {
    setLoading(true);
    try {
      const [freshHabitats] = await Promise.all([
        loadHabitats(),
        fetchAdminStats().then(setApiStats).catch(() => {}),
      ]);
      setHabitats(freshHabitats);
    } finally {
      setLastUpdated(new Date());
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshData();
    const interval = setInterval(refreshData, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  const filteredHabitats = habitats.filter((h) => {
    if (filterStatus === 'all') return true;
    return h.status === filterStatus;
  });

  const sortedHabitats = [...filteredHabitats].sort((a, b) => {
    if (!sortField) return 0;

    let aVal = a[sortField];
    let bVal = b[sortField];

    if (sortField === 'coordinates') {
      aVal = a.coordinates.lat;
      bVal = b.coordinates.lat;
    }

    if (typeof aVal === 'string' && typeof bVal === 'string') {
      return sortDirection === 'asc'
        ? aVal.localeCompare(bVal)
        : bVal.localeCompare(aVal);
    }

    if (typeof aVal === 'number' && typeof bVal === 'number') {
      return sortDirection === 'asc' ? aVal - bVal : bVal - aVal;
    }

    return 0;
  });

  const handleSort = (field: keyof Habitat) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const getMinutesAgo = () => {
    const diff = Date.now() - lastUpdated.getTime();
    const minutes = Math.floor(diff / 60000);
    return minutes === 0 ? 'Just now' : `${minutes} min${minutes > 1 ? 's' : ''} ago`;
  };

  const PIE_COLORS: Record<string, string> = {
    Treated: '#3FB950',
    'In Progress': '#D29922',
    Pending: '#F85149',
  };

  return (
    <div className="flex flex-col h-screen">
      <Navbar />

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <div className="w-64 bg-[#161B22] border-r border-[#30363D] p-4">
          <nav className="space-y-2">
            <Button
              variant="ghost"
              className="w-full justify-start text-[#E6EDF3] bg-[#30363D]"
            >
              <LayoutDashboard className="w-4 h-4 mr-3" />
              Overview
            </Button>
            <Button
              variant="ghost"
              className="w-full justify-start text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#30363D]"
              onClick={() => navigate('/dashboard/training-data')}
            >
              <Database className="w-4 h-4 mr-3" />
              Training Data
            </Button>
            <Button
              variant="ghost"
              className="w-full justify-start text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#30363D]"
              onClick={() => navigate('/pipeline')}
            >
              <Play className="w-4 h-4 mr-3" />
              Pipeline
            </Button>
          </nav>
        </div>

        {/* Main content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="flex items-center justify-between">
            <h1 className="text-2xl font-semibold text-[#E6EDF3]">Dashboard Overview</h1>
            <div className="text-sm text-[#8B949E]">
              {loading ? 'Loading...' : `Last updated: ${getMinutesAgo()}`}
            </div>
          </div>

          {/* Stats cards - Row 1: Targets */}
          <div className="grid grid-cols-4 gap-4">
            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs text-[#8B949E] uppercase tracking-wider">Total Targets</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-semibold text-[#E6EDF3]">{totalTargets}</div>
                {apiStats && apiStats.total_prediction_points > 0 && (
                  <div className="text-xs text-[#8B949E] mt-1">
                    + {apiStats.total_prediction_points} prediction pts
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs text-[#8B949E] uppercase tracking-wider">Treated / Cleared</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-semibold text-[#3FB950]">{treated}</div>
                {totalTargets > 0 && (
                  <div className="text-xs text-[#8B949E] mt-1">
                    {Math.round((treated / totalTargets) * 100)}% of total
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs text-[#8B949E] uppercase tracking-wider">In Progress</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-semibold text-[#D29922]">{inProgress}</div>
              </CardContent>
            </Card>

            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs text-[#8B949E] uppercase tracking-wider">Pending</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-semibold text-[#F85149]">{pending}</div>
              </CardContent>
            </Card>
          </div>

          {/* Stats cards - Row 2: Model & Data */}
          <div className="grid grid-cols-4 gap-4">
            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs text-[#8B949E] uppercase tracking-wider flex items-center gap-1">
                  <FlaskConical className="w-3 h-3" /> Training Samples
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-semibold text-[#E6EDF3]">{apiStats?.total_seeds ?? 0}</div>
                {apiStats && (
                  <div className="text-xs text-[#8B949E] mt-1">
                    {apiStats.positive_seeds} positive &middot; {apiStats.negative_seeds} negative
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs text-[#8B949E] uppercase tracking-wider flex items-center gap-1">
                  <BarChart3 className="w-3 h-3" /> Pipeline Runs
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-semibold text-[#E6EDF3]">{apiStats?.total_pipeline_runs ?? 0}</div>
                {apiStats?.last_pipeline_run && (
                  <div className="text-xs text-[#8B949E] mt-1">
                    Last: {new Date(apiStats.last_pipeline_run.run_at).toLocaleDateString()}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs text-[#8B949E] uppercase tracking-wider flex items-center gap-1">
                  <Crosshair className="w-3 h-3" /> Avg. Priority Score
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-semibold text-[#E6EDF3]">
                  {apiStats ? `${Math.round(apiStats.avg_priority_score * 100)}%` : '--'}
                </div>
              </CardContent>
            </Card>

            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs text-[#8B949E] uppercase tracking-wider">Model Mode</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-semibold text-[#E6EDF3] capitalize">
                  {apiStats?.model_mode?.replace('_', ' ') ?? '--'}
                </div>
                {apiStats && (
                  <div className="text-xs text-[#8B949E] mt-1">
                    {apiStats.model_mode === 'random_forest'
                      ? `${apiStats.total_seeds} seeds (>50 threshold)`
                      : `${apiStats.total_seeds} seeds (need >50 for RF)`}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Run Analysis */}
          <Card className="bg-[#161B22] border-[#30363D]">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-[#E6EDF3]">Run Habitat Analysis</CardTitle>
                <Button
                  onClick={handleRunAnalysis}
                  disabled={isRunningAnalysis || !selectedRegion}
                  className="bg-[#58A6FF] hover:bg-[#58A6FF]/90 text-[#0D1117]"
                >
                  {isRunningAnalysis ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Running...
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 mr-2" />
                      Run Analysis
                    </>
                  )}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <LocationSelector
                onRegionChange={setSelectedRegion}
                disabled={isRunningAnalysis}
              />
              {!selectedRegion && (
                <p className="text-xs text-[#8B949E]">Select a region to run the GEE habitat analysis pipeline.</p>
              )}
              {analysisResult && (
                <div className="p-3 rounded-lg bg-[#3FB950]/10 border border-[#3FB950]/30">
                  <div className="text-sm text-[#3FB950] font-medium">Analysis Complete</div>
                  <div className="text-xs text-[#8B949E] mt-1">
                    {analysisResult.targets_generated} targets generated &middot; {analysisResult.high_risk_pixels} high-risk pixels &middot; {analysisResult.seed_count} seeds used
                  </div>
                </div>
              )}
              {analysisError && (
                <div className="p-3 rounded-lg bg-[#F85149]/10 border border-[#F85149]/30">
                  <div className="text-sm text-[#F85149] font-medium">Analysis Failed</div>
                  <div className="text-xs text-[#8B949E] mt-1">{analysisError}</div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Charts */}
          <div className="grid grid-cols-2 gap-4">
            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader>
                <CardTitle className="text-[#E6EDF3]">Target Status Breakdown</CardTitle>
              </CardHeader>
              <CardContent>
                {statusBreakdown.length > 0 ? (
                  <ResponsiveContainer width="100%" height={300}>
                    <PieChart>
                      <Pie
                        data={statusBreakdown}
                        cx="50%"
                        cy="50%"
                        labelLine={false}
                        label={({ name, percentage }) => `${name}: ${percentage}%`}
                        outerRadius={100}
                        fill="#8884d8"
                        dataKey="value"
                      >
                        {statusBreakdown.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={PIE_COLORS[entry.name] ?? '#8B949E'} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#161B22',
                          border: '1px solid #30363D',
                          borderRadius: '6px',
                          color: '#E6EDF3',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex items-center justify-center h-[300px] text-[#8B949E] text-sm">
                    No target data yet. Run a pipeline analysis to generate targets.
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader>
                <CardTitle className="text-[#E6EDF3]">High-Risk Detections Per Run</CardTitle>
              </CardHeader>
              <CardContent>
                {runHistory.length > 0 ? (
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart data={runHistory}>
                      <defs>
                        <linearGradient id="pixelGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#F85149" stopOpacity={0.9} />
                          <stop offset="95%" stopColor="#F85149" stopOpacity={0.3} />
                        </linearGradient>
                        <linearGradient id="targetGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#58A6FF" stopOpacity={0.9} />
                          <stop offset="95%" stopColor="#58A6FF" stopOpacity={0.3} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#30363D" />
                      <XAxis dataKey="label" stroke="#8B949E" tick={{ fontSize: 11 }} />
                      <YAxis stroke="#8B949E" tick={{ fontSize: 12 }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#161B22',
                          border: '1px solid #30363D',
                          borderRadius: '6px',
                          color: '#E6EDF3',
                        }}
                        labelFormatter={(label: string, payload: any[]) => {
                          const item = payload?.[0]?.payload;
                          return item?.date ? `Run ${label} — ${item.date}` : `Run ${label}`;
                        }}
                        formatter={(value: number, name: string) => [
                          value,
                          name === 'highRiskPixels' ? 'High-Risk Pixels' : 'Clustered Targets',
                        ]}
                      />
                      <Bar dataKey="highRiskPixels" fill="url(#pixelGradient)" radius={[4, 4, 0, 0]} name="highRiskPixels" />
                      <Bar dataKey="targets" fill="url(#targetGradient)" radius={[4, 4, 0, 0]} name="targets" />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex items-center justify-center h-[300px] text-[#8B949E] text-sm">
                    No pipeline runs yet. Run an analysis to see results here.
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Data table */}
          <Card className="bg-[#161B22] border-[#30363D]">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-[#E6EDF3]">
                  Target Data
                  {habitats.length > 0 && (
                    <span className="ml-2 text-sm font-normal text-[#8B949E]">
                      ({filteredHabitats.length} of {habitats.length})
                    </span>
                  )}
                </CardTitle>
                <Select value={filterStatus} onValueChange={setFilterStatus}>
                  <SelectTrigger className="w-48 bg-[#0D1117] border-[#30363D] text-[#E6EDF3]">
                    <SelectValue placeholder="Filter by status" />
                  </SelectTrigger>
                  <SelectContent className="bg-[#161B22] border-[#30363D]">
                    <SelectItem value="all">All Status</SelectItem>
                    <SelectItem value="pending">Pending</SelectItem>
                    <SelectItem value="in_progress">In Progress</SelectItem>
                    <SelectItem value="treated">Treated</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <CardContent>
              {sortedHabitats.length === 0 ? (
                <div className="text-center py-12 text-[#8B949E]">
                  <Crosshair className="w-8 h-8 mx-auto mb-3 opacity-40" />
                  <div className="text-sm">
                    {loading ? 'Loading targets...' : 'No targets found. Run a pipeline analysis to generate targets.'}
                  </div>
                </div>
              ) : (
                <div className="border border-[#30363D] rounded-lg overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-[#30363D] hover:bg-[#0D1117]">
                        <TableHead className="text-[#8B949E]">
                          <button
                            onClick={() => handleSort('id')}
                            className="flex items-center gap-1 hover:text-[#E6EDF3]"
                          >
                            ID
                            {sortField === 'id' && (sortDirection === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                          </button>
                        </TableHead>
                        <TableHead className="text-[#8B949E]">Location</TableHead>
                        <TableHead className="text-[#8B949E]">
                          <button
                            onClick={() => handleSort('probability')}
                            className="flex items-center gap-1 hover:text-[#E6EDF3]"
                          >
                            Risk Score
                            {sortField === 'probability' && (sortDirection === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                          </button>
                        </TableHead>
                        <TableHead className="text-[#8B949E]">
                          <button
                            onClick={() => handleSort('status')}
                            className="flex items-center gap-1 hover:text-[#E6EDF3]"
                          >
                            Status
                            {sortField === 'status' && (sortDirection === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                          </button>
                        </TableHead>
                        <TableHead className="text-[#8B949E]">
                          <button
                            onClick={() => handleSort('last_updated')}
                            className="flex items-center gap-1 hover:text-[#E6EDF3]"
                          >
                            Last Updated
                            {sortField === 'last_updated' && (sortDirection === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                          </button>
                        </TableHead>
                        <TableHead className="text-[#8B949E]">Assigned Team</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sortedHabitats.map((habitat) => (
                        <>
                          <TableRow
                            key={habitat.id}
                            className="border-[#30363D] hover:bg-[#0D1117] cursor-pointer"
                            onClick={() => setExpandedRow(expandedRow === habitat.id ? null : habitat.id)}
                          >
                            <TableCell className="font-mono text-[#E6EDF3] text-xs max-w-[120px] truncate">
                              {habitat.id.length > 12 ? `${habitat.id.slice(0, 8)}...` : habitat.id}
                            </TableCell>
                            <TableCell className="font-mono text-sm text-[#8B949E]">
                              {habitat.coordinates.lat.toFixed(4)}, {habitat.coordinates.lng.toFixed(4)}
                            </TableCell>
                            <TableCell>
                              <span className={`inline-block px-2 py-1 rounded text-xs font-semibold ${
                                habitat.probability >= 85
                                  ? 'bg-[#F85149]/20 text-[#F85149]'
                                  : 'bg-[#D29922]/20 text-[#D29922]'
                              }`}>
                                {habitat.probability}%
                              </span>
                            </TableCell>
                            <TableCell>
                              <span className={`inline-block px-2 py-1 rounded text-xs font-semibold ${
                                habitat.status === 'treated'
                                  ? 'bg-[#3FB950]/20 text-[#3FB950]'
                                  : habitat.status === 'in_progress'
                                  ? 'bg-[#D29922]/20 text-[#D29922]'
                                  : 'bg-[#F85149]/20 text-[#F85149]'
                              }`}>
                                {habitat.status === 'in_progress' ? 'In Progress' : habitat.status.charAt(0).toUpperCase() + habitat.status.slice(1)}
                              </span>
                            </TableCell>
                            <TableCell className="text-sm text-[#8B949E]">
                              {new Date(habitat.last_updated).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-[#E6EDF3]">{habitat.assigned_team}</TableCell>
                          </TableRow>
                          {expandedRow === habitat.id && (
                            <TableRow className="border-[#30363D] bg-[#0D1117]">
                              <TableCell colSpan={6} className="p-4">
                                <div className="space-y-4">
                                  <div className="flex gap-8">
                                    <div>
                                      <div className="text-xs text-[#8B949E] mb-1">Full Coordinates</div>
                                      <div className="font-mono text-sm text-[#E6EDF3]">
                                        {habitat.coordinates.lat.toFixed(6)}, {habitat.coordinates.lng.toFixed(6)}
                                      </div>
                                    </div>
                                    <div>
                                      <div className="text-xs text-[#8B949E] mb-1">Risk Level</div>
                                      <div className="text-sm text-[#E6EDF3]">{habitat.risk_level.toUpperCase()}</div>
                                    </div>
                                    <div>
                                      <div className="text-xs text-[#8B949E] mb-1">Full ID</div>
                                      <div className="font-mono text-sm text-[#E6EDF3]">{habitat.id}</div>
                                    </div>
                                    <div className="flex-1">
                                      <div className="text-xs text-[#8B949E] mb-1">Notes</div>
                                      <div className="text-sm text-[#E6EDF3]">
                                        {habitat.notes || 'No notes'}
                                      </div>
                                    </div>
                                  </div>
                                  {habitat.proof_photo && (
                                    <div>
                                      <div className="text-xs text-[#8B949E] mb-2 flex items-center gap-2">
                                        <ImageIcon className="w-3 h-3" />
                                        Proof Photo
                                      </div>
                                      <img
                                        src={habitat.proof_photo}
                                        alt={`Proof of treatment for ${habitat.id}`}
                                        className="w-64 h-48 object-cover rounded-lg border border-[#30363D]"
                                      />
                                    </div>
                                  )}
                                  {!habitat.proof_photo && habitat.status === 'treated' && (
                                    <div className="text-xs text-[#8B949E] italic">
                                      No proof photo uploaded
                                    </div>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}