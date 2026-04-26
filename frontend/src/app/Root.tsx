import { useEffect } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router';
import { getAuth, getRoleHomePath } from '../lib/auth';

export default function Root() {
  const navigate = useNavigate();
  const location = useLocation();
  
  useEffect(() => {
    const auth = getAuth();
    const isLoginPage = location.pathname === '/login' || location.pathname === '/';
    
    // If not authenticated and not on login page, redirect to login
    if (!auth && !isLoginPage) {
      navigate('/login');
      return;
    }
    
    // If authenticated and on login page, redirect to role home
    if (auth && isLoginPage) {
      navigate(getRoleHomePath(auth.role));
      return;
    }
    
    // If authenticated, check if user has access to current route
    if (auth && !isLoginPage) {
      const roleHomePath = getRoleHomePath(auth.role);
      
      // Define role access rules
      const accessRules: Record<string, string[]> = {
        field_worker: ['/map'],
        admin: ['/dashboard', '/dashboard/training-data', '/admin/data-quality', '/pipeline', '/map'],
        pipeline_operator: ['/pipeline', '/map'],
      };
      
      const allowedPaths = accessRules[auth.role] || [];
      const hasAccess = allowedPaths.some((path) => location.pathname.startsWith(path));
      
      if (!hasAccess) {
        navigate(roleHomePath);
      }
    }
  }, [location.pathname, navigate]);
  
  return <Outlet />;
}
