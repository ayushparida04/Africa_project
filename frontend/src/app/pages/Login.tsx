import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { saveAuth, getRoleHomePath } from '../../lib/auth';
import { loginApi } from '../../lib/api';

export default function Login() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    
    try {
      const response = await loginApi({ email, password });
      saveAuth({
        token: response.token,
        role: response.user.role,
        name: response.user.name,
        email: response.user.email,
        id: response.user.id,
        team_name: response.user.team_name,
      });
      navigate(getRoleHomePath(response.user.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid email or password');
      setIsLoading(false);
    }
  };
  
  return (
    <div className="min-h-screen bg-[#0D1117] flex items-center justify-center p-4 relative overflow-hidden">
      {/* Subtle grid background */}
      <div className="absolute inset-0 opacity-10">
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: `linear-gradient(#30363D 1px, transparent 1px), linear-gradient(90deg, #30363D 1px, transparent 1px)`,
            backgroundSize: '50px 50px',
          }}
        />
      </div>
      
      <Card className="w-full max-w-md bg-[#161B22] border-[#30363D] relative z-10">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl text-[#E6EDF3]">HabitatScan</CardTitle>
          <CardDescription className="text-[#8B949E]">
            Malaria Prevention Intelligence Platform
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email" className="text-[#E6EDF3]">
                Email
              </Label>
              <Input
                id="email"
                type="email"
                placeholder="your@email.org"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="bg-[#0D1117] border-[#30363D] text-[#E6EDF3] placeholder:text-[#8B949E]"
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="password" className="text-[#E6EDF3]">
                Password
              </Label>
              <Input
                id="password"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="bg-[#0D1117] border-[#30363D] text-[#E6EDF3] placeholder:text-[#8B949E]"
              />
            </div>
            
            {error && (
              <div className="text-sm text-[#F85149] bg-[#F85149]/10 border border-[#F85149]/20 rounded px-3 py-2">
                {error}
              </div>
            )}
            
            <Button
              type="submit"
              className="w-full bg-[#58A6FF] hover:bg-[#58A6FF]/90 text-[#0D1117]"
              disabled={isLoading}
            >
              {isLoading ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>
          
          <div className="mt-6 pt-6 border-t border-[#30363D] text-xs text-[#8B949E]">
            Use your issued account credentials.
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
