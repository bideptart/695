import type { Inbox } from '@/interfaces/channel-interface';

/**
 * Seed data for the Channels → Inboxes list. Matches the design reference:
 * one Website inbox, six pre-existing RCS inboxes (RCS itself is not yet
 * creatable from the wizard — see channel-types.ts — but these represent
 * inboxes that already exist from an earlier setup).
 */
export const MOCK_INBOXES: Inbox[] = [
  {
    id: 'inbox-website-1234',
    channelType: 'website',
    name: '1234',
    identifier: 'support.acme.com',
    status: 'connected',
    agentIds: ['agent-1', 'agent-2'],
    createdAt: '2026-08-12T10:00:00.000Z',
  },
  {
    id: 'inbox-rcs-1',
    channelType: 'rcs',
    name: 'RCS – US Support',
    identifier: '+1 415 555 0101',
    status: 'connected',
    agentIds: ['agent-1'],
    createdAt: '2026-07-02T09:15:00.000Z',
  },
  {
    id: 'inbox-rcs-2',
    channelType: 'rcs',
    name: 'RCS – UK Support',
    identifier: '+44 20 7946 0102',
    status: 'connected',
    agentIds: ['agent-3'],
    createdAt: '2026-07-02T09:16:00.000Z',
  },
  {
    id: 'inbox-rcs-3',
    channelType: 'rcs',
    name: 'RCS – Sales',
    identifier: '+1 415 555 0103',
    status: 'connected',
    agentIds: ['agent-2', 'agent-4'],
    createdAt: '2026-07-10T11:00:00.000Z',
  },
  {
    id: 'inbox-rcs-4',
    channelType: 'rcs',
    name: 'RCS – Billing',
    identifier: '+1 415 555 0104',
    status: 'pending',
    agentIds: [],
    createdAt: '2026-07-14T13:30:00.000Z',
  },
  {
    id: 'inbox-rcs-5',
    channelType: 'rcs',
    name: 'RCS – APAC Support',
    identifier: '+65 6011 0105',
    status: 'connected',
    agentIds: ['agent-5'],
    createdAt: '2026-07-20T08:45:00.000Z',
  },
  {
    id: 'inbox-rcs-6',
    channelType: 'rcs',
    name: 'RCS – EU Support',
    identifier: '+49 30 5550 0106',
    status: 'disconnected',
    agentIds: ['agent-6'],
    createdAt: '2026-08-01T16:20:00.000Z',
  },
];
