import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router';
import { LayoutDashboard, Database, ChevronDown, ChevronUp, Image as ImageIcon, Play, Loader2 } from 'lucide-react';
import Navbar from '../components/Navbar';
import LocationSelector, { type SelectedRegion } from '../components/LocationSelector';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { PieChart, Pie, Cell, ResponsiveContainer, Legend, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Area, AreaChart } from 'recharts';
import { Habitat, mockWeeklyStats } from '../../lib/mockData';
import { getAllHabitats, loadHabitats } from '../../lib/habitatStore';
import { calculateSummaryStats, getStatusBreakdown } from '../../lib/mockData';
import { fetchAdminStats, triggerGEEPipeline, type AdminStats, type GEEPipelineResult } from '../../lib/api';

export default function Dashboard() {
  const navigate = useNavigate();
  const [habitats, setHabitats] = useState<Habitat[]>(getAllHabitats());
  const [filterStatus, setFilterStatus] = useState('all');
  const [sortField, setSortField] = useState<keyof Habitat | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState(new Date());
  const [apiStats, setApiStats] = useState<AdminStats | null>(null);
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

  const localStats = calculateSummaryStats(habitats);
  const stats = apiStats
    ? {
        total: apiStats.total_targets,
        cleared: apiStats.targets_by_status.treated + apiStats.targets_by_status.cleared,
        in_progress: 0,
        pending: apiStats.targets_by_status.pending,
        fpr: 8.3,
      }
    : localStats;
  const statusBreakdown = getStatusBreakdown(habitats);
  
  const refreshData = async () => {
    const [freshHabitats] = await Promise.all([
      loadHabitats(),
      fetchAdminStats().then(setApiStats).catch(() => {}),
    ]);
    setHabitats(freshHabitats);
    setLastUpdated(new Date());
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
  
  const COLORS = {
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
            <div className="text-sm text-[#8B949E]">Last updated: {getMinutesAgo()}</div>
          </div>
          
          {/* Stats cards */}
          <div className="grid grid-cols-5 gap-4">
            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm text-[#8B949E]">Total Habitats</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-semibold text-[#E6EDF3]">{stats.total}</div>
              </CardContent>
            </Card>
            
            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm text-[#8B949E]">Cleared</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-semibold text-[#3FB950]">{stats.cleared}</div>
              </CardContent>
            </Card>
            
            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm text-[#8B949E]">In Progress</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-semibold text-[#D29922]">{stats.in_progress}</div>
              </CardContent>
            </Card>
            
            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm text-[#8B949E]">Pending</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-semibold text-[#F85149]">{stats.pending}</div>
              </CardContent>
            </Card>
            
            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm text-[#8B949E]">False Positive Rate</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-semibold text-[#E6EDF3]">{stats.fpr}%</div>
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
                    {analysisResult.targets_generated} targets generated from {analysisResult.seed_count} seeds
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
                <CardTitle className="text-[#E6EDF3]">Status Breakdown</CardTitle>
              </CardHeader>
              <CardContent>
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
                        <Cell key={`cell-${index}`} fill={COLORS[entry.name as keyof typeof COLORS]} />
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
              </CardContent>
            </Card>
            
            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader>
                <CardTitle className="text-[#E6EDF3]">Habitats Detected Per Week</CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <AreaChart data={mockWeeklyStats}>
                    <defs>
                      <linearGradient id="colorDetected" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#58A6FF" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#58A6FF" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#30363D" />
                    <XAxis dataKey="week" stroke="#8B949E" />
                    <YAxis stroke="#8B949E" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#161B22',
                        border: '1px solid #30363D',
                        borderRadius: '6px',
                        color: '#E6EDF3',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="detected"
                      stroke="#58A6FF"
                      strokeWidth={2}
                      fill="url(#colorDetected)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>
          
          {/* Data table */}
          <Card className="bg-[#161B22] border-[#30363D]">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-[#E6EDF3]">Habitat Data</CardTitle>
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
                          <TableCell className="font-mono text-[#E6EDF3]">{habitat.id}</TableCell>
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
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}