import React, { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { KeyRound, ShieldCheck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Banner, type BannerMessage } from '@/components/ui/feedback';
import { Input, Label, Select } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/context/AuthContext';
import { useSiteContext } from '@/context/SiteContext';
import { USER_ROLES, type PublicUser, type UserRole } from '@/types/auth';
import { formatDateUK } from '@/utils/dateUtils';

export const AdminUsers: React.FC = () => {
  const { user, provider } = useAuth();
  const { sites, setSiteMembers, auditTrail } = useSiteContext();
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [message, setMessage] = useState<BannerMessage | null>(null);
  const [pwFor, setPwFor] = useState<PublicUser | null>(null);
  const [tempPw, setTempPw] = useState('');
  const [siteId, setSiteId] = useState('');

  const load = useCallback(async () => {
    if (user) setUsers(await provider.listUsers(user));
  }, [provider, user]);

  useEffect(() => {
    void load();
  }, [load, auditTrail.length]);

  useEffect(() => {
    if (!siteId && sites[0]) setSiteId(sites[0].siteId);
  }, [sites, siteId]);

  if (user?.role !== 'NatureLoop Ecologist') return <Navigate to="/dashboard" replace />;

  const report = (res: { success: boolean; message: string }) => {
    setMessage({ kind: res.success ? 'success' : 'error', text: res.message });
    void load();
  };

  const site = sites.find((s) => s.siteId === siteId);

  return (
    <div className="space-y-6">
      <Banner message={message} onDismiss={() => setMessage(null)} />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-[#245C42]" /> User accounts
          </CardTitle>
          <CardDescription>
            Assign roles, disable accounts and help people reset their passwords. People choose only client roles when they register; staff
            roles are granted here.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Organisation</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="font-medium">
                    {u.fullName}
                    {u.id === user.id && <span className="ml-1 text-xs text-[#64748B]">(you)</span>}
                    {u.roleReviewRequired && <div className="text-[11px] text-amber-800">Role carried over from the prototype — please confirm.</div>}
                  </TableCell>
                  <TableCell className="text-xs">{u.email}</TableCell>
                  <TableCell className="text-xs">{u.organisation}</TableCell>
                  <TableCell>
                    <Select
                      aria-label={`Role for ${u.fullName}`}
                      value={u.role}
                      onChange={async (e) => report(await provider.updateRole(user, u.id, e.target.value as UserRole))}
                      className="h-8 text-xs"
                    >
                      {USER_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </Select>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={u.status === 'active' ? 'Active' : 'Not Started'} />
                  </TableCell>
                  <TableCell className="text-xs text-[#64748B]">{formatDateUK(u.createdAt)}</TableCell>
                  <TableCell className="space-x-2 text-right whitespace-nowrap">
                    {provider.supportsTemporaryPasswords ? (
                      <Button size="sm" variant="outline" onClick={() => { setPwFor(u); setTempPw(''); }}>
                        <KeyRound className="h-3.5 w-3.5" /> Temp password
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" onClick={async () => report(await provider.sendResetEmailFor(user, u.id))}>
                        <KeyRound className="h-3.5 w-3.5" /> Send reset email
                      </Button>
                    )}
                    {u.id !== user.id && (
                      <Button
                        size="sm"
                        variant={u.status === 'active' ? 'outline' : 'secondary'}
                        onClick={async () => report(await provider.setStatus(user, u.id, u.status === 'active' ? 'disabled' : 'active'))}
                      >
                        {u.status === 'active' ? 'Disable' : 'Enable'}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#245C42]" /> Site access
          </CardTitle>
          <CardDescription>Clients, surveyors and LPA officers only see the sites they are added to. Ecologists see every site.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {sites.length === 0 ? (
            <p className="text-sm text-[#64748B]">No sites yet.</p>
          ) : (
            <>
              <div className="max-w-sm space-y-1.5">
                <Label htmlFor="access-site">Site</Label>
                <Select id="access-site" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                  {sites.map((s) => (
                    <option key={s.siteId} value={s.siteId}>
                      {s.siteId} – {s.siteName}
                    </option>
                  ))}
                </Select>
              </div>
              {site && (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {users
                    .filter((u) => u.role !== 'NatureLoop Ecologist')
                    .map((u) => {
                      const member = site.memberUids.includes(u.id);
                      return (
                        <li key={u.id} className="flex items-center justify-between rounded-md border border-[#E2E8E3] px-3 py-2 text-sm">
                          <span>
                            {u.fullName} <span className="text-xs text-[#64748B]">· {u.role}</span>
                          </span>
                          <Button
                            size="sm"
                            variant={member ? 'secondary' : 'outline'}
                            onClick={async () =>
                              report(
                                await setSiteMembers(
                                  site.siteId,
                                  member ? site.memberUids.filter((id) => id !== u.id) : [...site.memberUids, u.id]
                                )
                              )
                            }
                          >
                            {member ? 'Remove access' : 'Give access'}
                          </Button>
                        </li>
                      );
                    })}
                </ul>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(pwFor)} onClose={() => setPwFor(null)} title={`Temporary password for ${pwFor?.fullName ?? ''}`} maxWidthClass="max-w-md">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!pwFor) return;
            const res = await provider.setTemporaryPassword(user, pwFor.id, tempPw);
            report(res);
            if (res.success) setPwFor(null);
          }}
        >
          <p className="text-sm text-[#64748B]">Tell the user this password in person. They must change it the next time they sign in.</p>
          <div className="space-y-1.5">
            <Label htmlFor="temp-pw">Temporary password (min. 10 characters)</Label>
            <Input id="temp-pw" type="text" value={tempPw} onChange={(e) => setTempPw(e.target.value)} autoComplete="off" />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPwFor(null)}>
              Cancel
            </Button>
            <Button type="submit">Set password</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
