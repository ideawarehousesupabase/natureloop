import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Leaf } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label, Select } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { useAuth } from '@/context/AuthContext';
import { MIN_PASSWORD_LENGTH, SELF_REGISTER_ROLES, type UserRole } from '@/types/auth';

export const Register: React.FC = () => {
  const { isAuthenticated, register, login, provider } = useAuth();
  const [firstAccount, setFirstAccount] = useState(false);
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [organisation, setOrganisation] = useState('');
  const [role, setRole] = useState<UserRole>(SELF_REGISTER_ROLES[0]);

  // Until the first admin exists, the NatureLoop Ecologist (admin) role is offered — and pre-selected — once.
  useEffect(() => {
    void provider.isFirstAccount().then((first) => {
      setFirstAccount(first);
      if (first) setRole('NatureLoop Ecologist');
    });
  }, [provider]);
  const roleOptions: UserRole[] = firstAccount ? ['NatureLoop Ecologist', ...SELF_REGISTER_ROLES] : SELF_REGISTER_ROLES;
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    const result = await register({
      fullName,
      email,
      organisation,
      role,
      password,
      confirmPassword,
      makeAdmin: firstAccount && role === 'NatureLoop Ecologist',
    });

    if (!result.success) {
      setSubmitting(false);
      setError(result.message);
      return;
    }

    // Signed in straight away — no separate login step.
    const signedIn = await login({ email, password });
    setSubmitting(false);
    if (!signedIn.success) {
      setError(signedIn.message);
      return;
    }
    navigate('/dashboard');
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F7F9F6] px-4 py-10">
      <div className="mb-6 flex items-center gap-2.5">
        <Link to="/" className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#245C42] text-white">
            <Leaf className="h-5 w-5" />
          </div>
          <span className="text-xl font-bold text-[#173C2B]">NatureLoop</span>
        </Link>
      </div>

      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle className="text-xl">Create Account</CardTitle>
          <CardDescription>
            Register to work on NatureLoop site records with role-based access.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="reg-fullName">Full Name *</Label>
                <Input
                  id="reg-fullName"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reg-email">Email Address *</Label>
                <Input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@organisation.example"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="reg-org">Organisation Name *</Label>
                <Input
                  id="reg-org"
                  value={organisation}
                  onChange={(e) => setOrganisation(e.target.value)}
                  placeholder="e.g. Surrey Habitat Trust"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reg-role">User Role *</Label>
                <Select
                  id="reg-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                >
                  {roleOptions.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="reg-password">Password * (min. {MIN_PASSWORD_LENGTH} characters)</Label>
                <PasswordInput
                  id="reg-password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create a password"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reg-confirm">Confirm Password *</Label>
                <PasswordInput
                  id="reg-confirm"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat password"
                  required
                />
              </div>
            </div>

            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? 'Creating account…' : 'Create Account'}
            </Button>
          </form>

          <div className="flex items-center justify-between border-t border-[#E2E8E3] pt-4 text-xs text-[#64748B]">
            <span>Already have an account?</span>
            <Link to="/login" className="font-semibold text-[#245C42] hover:underline">
              Login
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
