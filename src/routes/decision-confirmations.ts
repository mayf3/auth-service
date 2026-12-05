import { Router, type Request } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import {
  signV1DecisionConfirmationProof,
  signV1WorkflowDecisionHumanToken,
  verifyAnyRegisteredV1HumanAccessToken,
} from '../lib/oauth/v1/decision-confirmation.js';
import { asyncHandler } from '../utils/async-handler.js';
import { OAuthHttpError } from '../utils/http-error.js';

const uuidSchema = z.string().uuid();
const decisionConfirmationBodySchema = z.object({
  domainId: uuidSchema,
  workflowInstanceId: uuidSchema,
  nodeVisitId: uuidSchema,
  assistanceCaseId: uuidSchema,
  questionId: uuidSchema,
  sourceRevision: z.number().int().positive(),
  requestId: uuidSchema,
  answerDigest: z.string().regex(/^[0-9a-f]{64}$/),
  sourceMessageId: z.string().min(1).max(256),
  channel: z.string().min(1).max(64),
  actingPrincipalId: uuidSchema.optional(),
}).strict();

const decisionTokenBodySchema = z.object({
  actingPrincipalId: uuidSchema.optional(),
}).strict();

export interface DecisionConfirmationRouterDeps {
  isHumanActive?: (userId: string) => Promise<boolean>;
  verifyHumanToken?: typeof verifyAnyRegisteredV1HumanAccessToken;
}

function setNoStore(res: { setHeader(name: string, value: string): void }): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
}

function extractBearer(req: Request): string {
  const header = req.headers.authorization ?? '';
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) {
    throw new OAuthHttpError(401, 'invalid_token');
  }
  return match[1];
}

async function defaultIsHumanActive(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, status: true },
  });
  return Boolean(user && user.status === 'active');
}

export function createDecisionConfirmationRouter(deps?: DecisionConfirmationRouterDeps): Router {
  const isHumanActive = deps?.isHumanActive ?? defaultIsHumanActive;
  const verifyHumanToken = deps?.verifyHumanToken ?? verifyAnyRegisteredV1HumanAccessToken;
  const router = Router();

  const limiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'too_many_requests' },
  });

  router.post('/decision-tokens', limiter, asyncHandler(async (req, res) => {
    setNoStore(res);
    const bearer = extractBearer(req);
    let humanClaims;
    try {
      humanClaims = verifyHumanToken(bearer);
    } catch {
      throw new OAuthHttpError(401, 'invalid_token');
    }
    if (!(await isHumanActive(humanClaims.sub))) {
      throw new OAuthHttpError(403, 'human_principal_inactive');
    }
    const parsed = decisionTokenBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new OAuthHttpError(400, 'invalid_request');
    }
    try {
      const minted = signV1WorkflowDecisionHumanToken({
        humanPrincipalId: humanClaims.sub,
        clientId: humanClaims.client_id,
        actingPrincipalId: parsed.data.actingPrincipalId,
        sourceExp: humanClaims.exp,
      });
      res.status(200).json(minted);
    } catch {
      throw new OAuthHttpError(401, 'invalid_token');
    }
  }));

  router.post('/decision-confirmations', limiter, asyncHandler(async (req, res) => {
    setNoStore(res);
    const bearer = extractBearer(req);
    let humanClaims;
    try {
      humanClaims = verifyHumanToken(bearer);
    } catch {
      throw new OAuthHttpError(401, 'invalid_token');
    }
    if (!(await isHumanActive(humanClaims.sub))) {
      throw new OAuthHttpError(403, 'human_principal_inactive');
    }
    const parsed = decisionConfirmationBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new OAuthHttpError(400, 'invalid_request');
    }
    try {
      const minted = signV1DecisionConfirmationProof({
        humanPrincipalId: humanClaims.sub,
        domainId: parsed.data.domainId,
        workflowInstanceId: parsed.data.workflowInstanceId,
        nodeVisitId: parsed.data.nodeVisitId,
        assistanceCaseId: parsed.data.assistanceCaseId,
        questionId: parsed.data.questionId,
        sourceRevision: parsed.data.sourceRevision,
        requestId: parsed.data.requestId,
        answerDigest: parsed.data.answerDigest,
        sourceMessageId: parsed.data.sourceMessageId,
        channel: parsed.data.channel,
        actingPrincipalId: parsed.data.actingPrincipalId,
        sourceExp: humanClaims.exp,
      });
      res.status(200).json(minted);
    } catch {
      throw new OAuthHttpError(400, 'invalid_request');
    }
  }));

  return router;
}

export const decisionConfirmationRouter = createDecisionConfirmationRouter();
