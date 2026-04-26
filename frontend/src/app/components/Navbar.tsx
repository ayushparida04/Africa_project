import { useLocation, useNavigate } from 'react-router';
import { Home, LogOut, Map, Play, Database, Satellite } from 'lucide-react';
import { getAuth, clearAuth, getRoleHomePath } from '../../lib/auth';
import { Button } from './ui/button';

export default function Navbar() {
  const navigate = useNavigate();
  const location = useLocation();
  const auth = getAuth();
  
  if (!auth) return null;
  
  const handleSignOut = () => {
    clearAuth();
    navigate('/login');
  };

  const roleHomePath = getRoleHomePath(auth.role);
  
  const getRoleBadgeColor = () => {
    switch (auth.role) {
      case 'field_worker':
        return 'bg-[#3FB950] text-[#0D1117]';
      case 'admin':
        return 'bg-[#58A6FF] text-[#0D1117]';
      case 'pipeline_operator':
        return 'bg-[#D29922] text-[#0D1117]';
      default:
        return 'bg-[#30363D] text-[#E6EDF3]';
    }
  };
  
  const getRoleLabel = () => {
    switch (auth.role) {
      case 'field_worker':
        return 'Field Worker';
      case 'admin':
        return 'Administrator';
      case 'pipeline_operator':
        return 'Pipeline Operator';
      default:
        return auth.role;
    }
  };

  const navItems = [
    { label: 'Home', path: roleHomePath, icon: Home, roles: ['field_worker', 'admin', 'pipeline_operator'] },
    { label: 'Map', path: '/map', icon: Map, roles: ['field_worker', 'admin', 'pipeline_operator'] },
    { label: 'Pipeline', path: '/pipeline', icon: Play, roles: ['admin', 'pipeline_operator'] },
    { label: 'Training Data', path: '/dashboard/training-data', icon: Database, roles: ['admin'] },
    { label: 'Data Quality', path: '/admin/data-quality', icon: Satellite, roles: ['admin'] },
  ].filter((item) => item.roles.includes(auth.role));
  
  return (
    <nav className="bg-[#161B22] border-b border-[#30363D] px-6 py-3 flex items-center justify-between">
      <div className="flex items-center gap-6">
        <button
          type="button"
          onClick={() => navigate(roleHomePath)}
          className="flex items-center gap-3 text-left"
        >
          <h1 className="text-xl font-semibold text-[#E6EDF3]">HabitatScan</h1>
        </button>
        <span className="text-sm text-[#8B949E]">Malaria Prevention Intelligence</span>
        <div className="flex items-center gap-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.path === roleHomePath
                ? location.pathname === roleHomePath
                : location.pathname.startsWith(item.path);

            return (
              <Button
                key={item.path}
                variant="ghost"
                size="sm"
                onClick={() => navigate(item.path)}
                className={
                  isActive
                    ? 'bg-[#30363D] text-[#E6EDF3] hover:bg-[#30363D]'
                    : 'text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#30363D]'
                }
              >
                <Icon className="w-4 h-4 mr-2" />
                {item.label}
              </Button>
            );
          })}
        </div>
      </div>
      
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-3">
          <span className="text-sm text-[#E6EDF3]">{auth.name}</span>
          <span className={`text-xs px-2 py-1 rounded ${getRoleBadgeColor()}`}>
            {getRoleLabel()}
          </span>
        </div>
        
        <Button
          variant="ghost"
          size="sm"
          onClick={handleSignOut}
          className="text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#30363D]"
        >
          <LogOut className="w-4 h-4 mr-2" />
          Sign Out
        </Button>
      </div>
    </nav>
  );
}
