import type { NextFunction, Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import envConfig from '../../config/envConfig.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import * as issuesService from '../issues/issues.service.js';
import * as aiService from './ai.service.js';

export const getStatus = (_req: Request, res: Response) => {
  return sendSuccess(res, StatusCodes.OK, 'AI status', {
    enabled: aiService.isAiEnabled(),
    model: envConfig.nvidiaChatModel,
  });
};

export const draft = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) {
      return sendError(res, StatusCodes.BAD_REQUEST, 'Please enter a short description to draft from');
    }
    const result = await aiService.draftIssue(prompt);
    return sendSuccess(res, StatusCodes.OK, 'Issue drafted successfully', result);
  } catch (error) {
    next(error);
  }
};

export const triage = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const excludeId = req.body?.excludeId ? Number(req.body.excludeId) : undefined;

    if (!title && !description) {
      return sendError(res, StatusCodes.BAD_REQUEST, 'Provide a title or description to analyze');
    }

    const result = await aiService.triageIssue(title, description, excludeId);
    return sendSuccess(res, StatusCodes.OK, 'Issue triaged successfully', result);
  } catch (error) {
    next(error);
  }
};

export const suggestFix = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const issueId = Number(req.body?.issueId);
    if (!Number.isInteger(issueId) || issueId <= 0) {
      return sendError(res, StatusCodes.BAD_REQUEST, 'Valid issueId is required');
    }
    const issue = await issuesService.getIssueById(issueId);
    if (!issue) {
      return sendError(res, StatusCodes.NOT_FOUND, 'Issue not found');
    }
    const result = await aiService.suggestFix(issue);
    return sendSuccess(res, StatusCodes.OK, 'Fix suggestion generated', result);
  } catch (error) {
    next(error);
  }
};
