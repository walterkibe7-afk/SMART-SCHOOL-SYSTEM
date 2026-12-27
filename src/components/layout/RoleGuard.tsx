import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { ROLE_HOME, ROLE_ROUTES, UserRole, useSchool } from '../../data/schoolData';
import { Button } from '../ui';

interface RoleGuardProps {
  path: string;
  allowedRoles?: UserRole[];
  children: React.ReactNode;
}

export const RoleGuard: React.FC<RoleGuardProps> = ({ path, allowedRoles, children }) => {
  const { role } = useSchool();

  const routeAllowed = ROLE_ROUTES[role].includes(path);
  const explicitAllowed = allowedRoles ? allowedRoles.includes(role) : true;

  if (!routeAllowed || !explicitAllowed) {
    const home = ROLE_HOME[role];
    return (
      <div className="max-w-lg mx-auto my-12 bg-white border border-slate-200 rounded-xl p-6 text-center">
        <div className="w-12 h-12 rounded-full bg-[#FDF6EC] text-[#B46910] flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h2 className="mt-4 text-xl font-semibold text-[#0C1C33]">Restricted view</h2>
        <p className="mt-2 text-sm text-slate-600">
          Your current role (<span className="font-medium text-slate-900">{role}</span>) does not have access to this module. Use the role switcher in the top bar to switch accounts.
        </p>
        <div className="mt-5 flex justify-center">
          <Link to={home}>
            <Button variant="primary">Go to {role} home</Button>
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
