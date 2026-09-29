import type { InboxAgent } from '@/interfaces/channel-interface';

/**
 * Standalone mock roster for Phase 1 (dummy data only, no API calls). Kept
 * separate from the real UCAAS user list on purpose — swapping this module
 * for a real `getUserList()` call later is a one-file change once assignment
 * has a backend to talk to.
 */
export const MOCK_AGENTS: InboxAgent[] = [
  { id: 'agent-1', name: 'Umar Ansari', email: 'umar.ansari@example.com', avatarColor: '#2563eb' },
  { id: 'agent-2', name: 'Priya Nair', email: 'priya.nair@example.com', avatarColor: '#059669' },
  { id: 'agent-3', name: 'Diego Fernandez', email: 'diego.fernandez@example.com', avatarColor: '#d97706' },
  { id: 'agent-4', name: 'Hana Suzuki', email: 'hana.suzuki@example.com', avatarColor: '#7c3aed' },
  { id: 'agent-5', name: 'Liam O’Connor', email: 'liam.oconnor@example.com', avatarColor: '#db2777' },
  { id: 'agent-6', name: 'Amara Okafor', email: 'amara.okafor@example.com', avatarColor: '#0891b2' },
];
