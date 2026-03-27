import { useNavigate } from 'react-router';
import { Button } from '../components/ui/button';
import { getAuth, getRoleHomePath } from '../../lib/auth';

export default function NotFound() {
  const navigate = useNavigate();
  const auth = getAuth();
  
  const handleGoHome = () => {
    if (auth) {
      navigate(getRoleHomePath(auth.role));
    } else {
      navigate('/login');
    }
  };
  
  return (
    <div className="min-h-screen bg-[#0D1117] flex items-center justify-center p-4">
      <div className="text-center">
        <h1 className="text-6xl font-semibold text-[#E6EDF3] mb-4">404</h1>
        <p className="text-xl text-[#8B949E] mb-8">Page not found</p>
        <Button
          onClick={handleGoHome}
          className="bg-[#58A6FF] hover:bg-[#58A6FF]/90 text-[#0D1117]"
        >
          Go Home
        </Button>
      </div>
    </div>
  );
}
