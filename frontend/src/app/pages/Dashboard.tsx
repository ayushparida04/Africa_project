import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router';
import { LayoutDashboard, Database, ChevronDown, ChevronUp, Image as ImageIcon, Play, Loader2, FlaskConical, Crosshair, Satellite } from 'lucide-react';
import Navbar from '../components/Navbar';
import LocationSelector, { type SelectedRegion } from '../components/LocationSelector';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Habitat } from '../../lib/mockData';
import { loadHabitats } from '../../lib/habitatStore';
import {
  createAdminUser,
  deletePipelineRun,
  fetchAdminStats,
  fetchAdminUsers,
  triggerGEEPipeline,
  updateAdminUserTeam,
  type AdminStats,
  type AdminUser,
  type GEEPipelineResult,
} from '../../lib/api';
import { HABITATS_SYNC_CHANNEL } from '../../lib/habitatSync';
import { writeLastPipelineRegion } from '../../lib/lastPipelineRegion';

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
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
  const [newWorkerName, setNewWorkerName] = useState('');
  const [newWorkerEmail, setNewWorkerEmail] = useState('');
  const [newWorkerPassword, setNewWorkerPassword] = useState('');
  const [newWorkerTeam, setNewWorkerTeam] = useState('');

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
      writeLastPipelineRegion({
        country: selectedRegion.country,
        state: selectedRegion.state,
        district: selectedRegion.district,
        bbox: selectedRegion.bbox,
      });
      void refreshData();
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



  const refreshData = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = opts?.silent === true;
    if (!silent) setLoading(true);
    try {
      const [freshHabitats] = await Promise.all([
        loadHabitats(),
        fetchAdminStats().then(setApiStats).catch(() => { }),
        fetchAdminUsers().then(setAdminUsers).catch(() => { }),
      ]);
      setHabitats(freshHabitats);
    } finally {
      setLastUpdated(new Date());
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshData();

    const pollMs = 5000;
    const interval = setInterval(() => {
      void refreshData({ silent: true });
    }, pollMs);

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshData({ silent: true });
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    const onHabitatsChanged = () => {
      void refreshData({ silent: true });
    };
    window.addEventListener('habitats-changed', onHabitatsChanged);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(HABITATS_SYNC_CHANNEL);
        bc.addEventListener('message', onHabitatsChanged);
      } catch {
        bc = null;
      }
    }

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('habitats-changed', onHabitatsChanged);
      if (bc) {
        bc.removeEventListener('message', onHabitatsChanged);
        bc.close();
      }
    };
  }, [refreshData]);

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

  const handleCreateFieldWorker = async () => {
    if (!newWorkerName.trim() || !newWorkerEmail.trim() || !newWorkerPassword.trim()) return;
    await createAdminUser({
      full_name: newWorkerName.trim(),
      email: newWorkerEmail.trim().toLowerCase(),
      password: newWorkerPassword,
      role: 'field_worker',
      team_name: newWorkerTeam.trim() || null,
    });
    setNewWorkerName('');
    setNewWorkerEmail('');
    setNewWorkerPassword('');
    setNewWorkerTeam('');
    await refreshData({ silent: true });
  };

  const handleUpdateWorkerTeam = async (userId: string, teamName: string) => {
    await updateAdminUserTeam(userId, teamName.trim() || null);
    await refreshData({ silent: true });
  };

  const handleDeleteRun = async (runId: string) => {
    if (!window.confirm('Delete this pipeline run and its generated points/targets?')) return;
    await deletePipelineRun(runId);
    await refreshData({ silent: true });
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
              onClick={() => navigate('/admin/data-quality')}
            >
              <Satellite className="w-4 h-4 mr-3" />
              Data Quality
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

          {/* Target Status Breakdown */}
          <Card className="bg-[#161B22] border-[#30363D]">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs text-[#8B949E] uppercase tracking-wider">Overall Progress</div>
                  <CardTitle className="text-[#E6EDF3]">{totalTargets} targets</CardTitle>
                </div>
                <div className="text-xs text-[#8B949E]">Live status mix</div>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              <div>
                <div className="text-xs text-[#8B949E] mb-3">Completed, pending, and active targets</div>

                {totalTargets > 0 ? (
                  <div className="flex h-8 rounded-lg overflow-hidden border border-[#30363D]">
                    {treated > 0 && (
                      <div
                        className="bg-[#3FB950] transition-all"
                        style={{ width: `${(treated / totalTargets) * 100}%` }}
                      />
                    )}
                    {inProgress > 0 && (
                      <div
                        className="bg-[#D29922] transition-all"
                        style={{ width: `${(inProgress / totalTargets) * 100}%` }}
                      />
                    )}
                    {pending > 0 && (
                      <div
                        className="bg-[#F85149] transition-all"
                        style={{ width: `${(pending / totalTargets) * 100}%` }}
                      />
                    )}
                  </div>
                ) : (
                  <div className="flex h-8 rounded-lg bg-[#0D1117] border border-[#30363D] items-center justify-center">
                    <span className="text-xs text-[#8B949E]">No targets yet</span>
                  </div>
                )}

                <div className="text-xs text-[#8B949E] mt-2 text-right">100% total</div>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div className="p-3 rounded-lg bg-[#0D1117] border border-[#30363D]">
                  <div className="flex items-center gap-2 mb-2">
                    <div className="w-3 h-3 rounded-full bg-[#3FB950]" />
                    <span className="text-sm text-[#E6EDF3]">Treated</span>
                  </div>
                  <div className="text-2xl font-semibold text-[#E6EDF3]">{treated}</div>
                  <div className="text-xs text-[#8B949E] mt-1">
                    {totalTargets > 0 ? `${Math.round((treated / totalTargets) * 100)}% of status total` : '0% of status total'}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-[#0D1117] border border-[#30363D]">
                  <div className="flex items-center gap-2 mb-2">
                    <div className="w-3 h-3 rounded-full bg-[#D29922]" />
                    <span className="text-sm text-[#E6EDF3]">In Progress</span>
                  </div>
                  <div className="text-2xl font-semibold text-[#E6EDF3]">{inProgress}</div>
                  <div className="text-xs text-[#8B949E] mt-1">
                    {totalTargets > 0 ? `${Math.round((inProgress / totalTargets) * 100)}% of status total` : '0% of status total'}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-[#0D1117] border border-[#30363D]">
                  <div className="flex items-center gap-2 mb-2">
                    <div className="w-3 h-3 rounded-full bg-[#F85149]" />
                    <span className="text-sm text-[#E6EDF3]">Pending</span>
                  </div>
                  <div className="text-2xl font-semibold text-[#E6EDF3]">{pending}</div>
                  <div className="text-xs text-[#8B949E] mt-1">
                    {totalTargets > 0 ? `${Math.round((pending / totalTargets) * 100)}% of status total` : '0% of status total'}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Stats cards - Row 2: Model & Data */}
          <div className="grid grid-cols-2 gap-4">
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
                    {typeof apiStats.seeds_enabled_for_model === 'number' && (
                      <span className="block mt-0.5">
                        {apiStats.seeds_enabled_for_model} enabled for runs
                        {apiStats.total_seeds !== apiStats.seeds_enabled_for_model
                          ? ` (${apiStats.total_seeds} stored)`
                          : ''}
                      </span>
                    )}
                  </div>
                )}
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
                      ? `${apiStats.seeds_enabled_for_model ?? apiStats.total_seeds} enabled seeds (>50 threshold)`
                      : `${apiStats.seeds_enabled_for_model ?? apiStats.total_seeds} enabled seeds (need >50 for RF)`}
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

          <Card className="bg-[#161B22] border-[#30363D]">
            <CardHeader>
              <CardTitle className="text-[#E6EDF3]">Field Worker Accounts</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-4 gap-3">
                <div className="space-y-1">
                  <Label className="text-[#8B949E]">Full name</Label>
                  <Input value={newWorkerName} onChange={(e) => setNewWorkerName(e.target.value)} className="bg-[#0D1117] border-[#30363D] text-[#E6EDF3]" />
                </div>
                <div className="space-y-1">
                  <Label className="text-[#8B949E]">Email</Label>
                  <Input value={newWorkerEmail} onChange={(e) => setNewWorkerEmail(e.target.value)} className="bg-[#0D1117] border-[#30363D] text-[#E6EDF3]" />
                </div>
                <div className="space-y-1">
                  <Label className="text-[#8B949E]">Password</Label>
                  <Input type="password" value={newWorkerPassword} onChange={(e) => setNewWorkerPassword(e.target.value)} className="bg-[#0D1117] border-[#30363D] text-[#E6EDF3]" />
                </div>
                <div className="space-y-1">
                  <Label className="text-[#8B949E]">Team</Label>
                  <Input value={newWorkerTeam} onChange={(e) => setNewWorkerTeam(e.target.value)} className="bg-[#0D1117] border-[#30363D] text-[#E6EDF3]" />
                </div>
              </div>
              <div>
                <Button onClick={() => void handleCreateFieldWorker()} className="bg-[#58A6FF] hover:bg-[#58A6FF]/90 text-[#0D1117]">
                  Create Field Worker
                </Button>
              </div>
              <div className="border border-[#30363D] rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="border-[#30363D]">
                      <TableHead className="text-[#8B949E]">Name</TableHead>
                      <TableHead className="text-[#8B949E]">Email</TableHead>
                      <TableHead className="text-[#8B949E]">Role</TableHead>
                      <TableHead className="text-[#8B949E]">Team</TableHead>
                      <TableHead className="text-[#8B949E]">Update Team</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {adminUsers.filter((u) => u.role === 'field_worker').map((u) => (
                      <TableRow key={u.id} className="border-[#30363D]">
                        <TableCell className="text-[#E6EDF3]">{u.full_name}</TableCell>
                        <TableCell className="text-[#8B949E]">{u.email}</TableCell>
                        <TableCell className="text-[#8B949E]">{u.role}</TableCell>
                        <TableCell className="text-[#E6EDF3]">{u.team_name || 'Unassigned'}</TableCell>
                        <TableCell>
                          <div className="flex gap-2">
                            <Input
                              defaultValue={u.team_name || ''}
                              className="bg-[#0D1117] border-[#30363D] text-[#E6EDF3]"
                              onBlur={(e) => {
                                if ((u.team_name || '') !== e.target.value) {
                                  void handleUpdateWorkerTeam(u.id, e.target.value);
                                }
                              }}
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-[#161B22] border-[#30363D]">
            <CardHeader>
              <CardTitle className="text-[#E6EDF3]">Pipeline Runs (Admin)</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="border border-[#30363D] rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="border-[#30363D]">
                      <TableHead className="text-[#8B949E]">Run</TableHead>
                      <TableHead className="text-[#8B949E]">Model</TableHead>
                      <TableHead className="text-[#8B949E]">Seeds</TableHead>
                      <TableHead className="text-[#8B949E]">Targets</TableHead>
                      <TableHead className="text-[#8B949E]">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(apiStats?.pipeline_runs_history ?? []).slice().reverse().map((run) => (
                      <TableRow key={run.run_id} className="border-[#30363D]">
                        <TableCell className="text-[#E6EDF3] font-mono text-xs">{run.run_id.slice(0, 8)}</TableCell>
                        <TableCell className="text-[#8B949E]">{run.model_used}</TableCell>
                        <TableCell className="text-[#8B949E]">{run.seed_count}</TableCell>
                        <TableCell className="text-[#8B949E]">{run.targets_generated}</TableCell>
                        <TableCell>
                          <Button
                            variant="outline"
                            className="border-[#F85149] text-[#F85149] hover:bg-[#F85149]/10"
                            onClick={() => void handleDeleteRun(run.run_id)}
                          >
                            Delete
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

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
                              {habitat.coordinates?.lat?.toFixed?.(4) ?? 'N/A'}, {habitat.coordinates?.lng?.toFixed?.(4) ?? 'N/A'}
                            </TableCell>
                            <TableCell>
                              <span className={`inline-block px-2 py-1 rounded text-xs font-semibold ${habitat.probability > 50
                                ? 'bg-[#F85149]/20 text-[#F85149]'
                                : habitat.probability > 0
                                  ? 'bg-[#D29922]/20 text-[#D29922]'
                                  : 'bg-[#3FB950]/20 text-[#3FB950]'
                                }`}>
                                {habitat.probability}%
                              </span>
                            </TableCell>
                            <TableCell>
                              <span className={`inline-block px-2 py-1 rounded text-xs font-semibold ${habitat.status === 'treated'
                                ? 'bg-[#3FB950]/20 text-[#3FB950]'
                                : habitat.status === 'in_progress'
                                  ? 'bg-[#D29922]/20 text-[#D29922]'
                                  : 'bg-[#F85149]/20 text-[#F85149]'
                                }`}>
                                {habitat.status === 'in_progress'
                                  ? 'In Progress'
                                  : habitat.status === 'treated'
                                    ? 'Treated'
                                    : habitat.status.charAt(0).toUpperCase() + habitat.status.slice(1)}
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
                                        {habitat.coordinates?.lat?.toFixed?.(6) ?? 'N/A'}, {habitat.coordinates?.lng?.toFixed?.(6) ?? 'N/A'}
                                      </div>
                                    </div>
                                    <div>
                                      <div className="text-xs text-[#8B949E] mb-1">Risk Level</div>
                                      <div className="text-sm text-[#E6EDF3]">
                                        {habitat.risk_level === 'none' ? 'NO RISK' : habitat.risk_level.toUpperCase()}
                                      </div>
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