import { z } from 'zod';
import { label } from '../../src/lib/oauth/v1/trace-fence.js';

// Parent pipe only. There are no caller-selected files, commands, DB URLs or grant lists.
export const start = z.object({
  op: z.literal('start'), tenantId: label, environmentId: label,
  resolver: z.literal(true).optional(),
  profile: z.literal('podcast-five').optional(),
  pgLab: z.literal('docker-private').optional(),
  signerKeyId: label, publicKey: z.string().max(256).startsWith('-----BEGIN PUBLIC KEY-----'),
}).strict().refine(p => p.profile === undefined || p.resolver === true);
