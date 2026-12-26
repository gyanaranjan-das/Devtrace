import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { draft, getStatus, suggestFix, triage } from './ai.controller.js';

const router = Router();

router.get('/status', getStatus);
router.post('/draft', authenticate as any, draft as any);
router.post('/triage', authenticate as any, triage as any);
router.post('/suggest-fix', authenticate as any, suggestFix as any);

export default router;
