import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useSchool } from './data/schoolData';
import { log } from './logger';

// Renders nothing. Records page visits and actions for troubleshooting.
export function ActivityLog() {
  const { state, role } = useSchool();
  const { pathname } = useLocation();
  const lastAuditId = useRef(state.auditLogs[0]?.id);

  useEffect(() => {
    log('info', 'page_view', { role });
  }, [pathname, role]);

  useEffect(() => {
    const newest = state.auditLogs.findIndex((a) => a.id === lastAuditId.current);
    const added = newest === -1 ? state.auditLogs : state.auditLogs.slice(0, newest);
    // Only the area and action name: the detail text holds names and amounts.
    [...added].reverse().forEach((a) => log('info', 'action', { role: a.role, message: `${a.domain}: ${a.action}` }));
    lastAuditId.current = state.auditLogs[0]?.id;
  }, [state.auditLogs]);

  return null;
}
