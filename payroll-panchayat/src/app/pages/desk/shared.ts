import { useQuery } from '@tanstack/react-query';
import { get } from '@/lib/api';

export interface SlaInfo { ackDueAt: number; resolutionDueAt: number; paused: boolean; pausedMinutes: number; ack: string; resolution: string; ageMinutes: number }
export interface QueueRow {
  id: string; code: string; title: string; status: string; statusLabel: string; priority: string; payrollMonth: string; location: string; locationCode: string;
  department: string; category: string; subcategory: string; employeeName: string; employeeCode: string; owner: { id: string; name: string } | null; team: string;
  financeInvolved: boolean; reopenedCount: number; escalationLevel: number; adjustmentStatus: string | null; createdAt: number; updatedAt: number; version: number; sla: SlaInfo;
}
export interface Assignee { id: string; name: string; roles: string }

export const useAssignees = () => useQuery({ queryKey: ['assignees'], queryFn: () => get<{ users: Assignee[] }>('/api/desk/assignees'), staleTime: 5 * 60_000 });

/** The SLA that matters most right now: acknowledgement until acknowledged, then resolution. */
export function headlineSla(s: SlaInfo): { state: string; dueAt: number; label: string } {
  if (s.ack === 'breached' || s.ack === 'at_risk' || s.ack === 'on_track') return { state: s.ack, dueAt: s.ackDueAt, label: 'Ack' };
  return { state: s.paused ? 'paused' : s.resolution, dueAt: s.resolutionDueAt, label: 'Resolve' };
}
