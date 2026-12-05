import { z } from "zod";
import * as callCenterRepo from "../db/callCenter.repo.js";
import { recordActivity } from "../services/activityLog.service.js";
import {
  callCenterCallSchema,
  callCenterLeadType,
  callCenterListSchema,
  callCenterManualLeadSchema,
} from "../validators/callCenter.validators.js";

const idSchema = z.string().uuid();

function sendValidationError(res, parsed) {
  return res.status(400).json({
    error: "Validation failed",
    details: parsed.error.issues.map(({ path, message }) => ({ field: path.join("."), message })),
  });
}

export async function listLeads(req, res, next) {
  const parsed = callCenterListSchema.safeParse(req.query);
  if (!parsed.success) return sendValidationError(res, parsed);
  try {
    res.json(await callCenterRepo.listCallCenterLeads({
      ...parsed.data,
      q: parsed.data.q || null,
      followUp: parsed.data.follow_up,
    }));
  } catch (error) {
    next(error);
  }
}

export async function listStaff(req, res, next) {
  try {
    res.json({ items: await callCenterRepo.listCallCenterAssignees() });
  } catch (error) {
    next(error);
  }
}

export async function createLead(req, res, next) {
  const parsed = callCenterManualLeadSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed);
  try {
    const item = await callCenterRepo.createManualCallCenterLead(parsed.data, req.user.id);
    await recordActivity(req, {
      action: "call_center.lead_created",
      entityType: "submission",
      entityId: item.id,
      summary: `Added manual call lead ${item.reference_code}`,
      details: {
        leadType: "contact",
        referenceCode: item.reference_code,
        category: item.category,
        source: item.source,
        assignedStaffId: item.assigned_staff_id,
        initialCallLogged: Boolean(item.initial_call),
      },
    });
    res.status(201).json({ item });
  } catch (error) {
    next(error);
  }
}

function parseLeadParams(req, res) {
  const parsedType = callCenterLeadType.safeParse(req.params.type);
  const parsedId = idSchema.safeParse(req.params.id);
  if (!parsedType.success || !parsedId.success) {
    res.status(400).json({ error: "Invalid lead type or identifier" });
    return null;
  }
  return { type: parsedType.data, id: parsedId.data };
}

export async function listCalls(req, res, next) {
  const params = parseLeadParams(req, res);
  if (!params) return;
  try {
    const lead = await callCenterRepo.getCallCenterLead(params.type, params.id);
    if (!lead) return res.status(404).json({ error: "Lead not found" });
    const items = await callCenterRepo.listCallCenterCalls(params.type, params.id);
    res.json({ lead, items });
  } catch (error) {
    next(error);
  }
}

export async function createCall(req, res, next) {
  const params = parseLeadParams(req, res);
  if (!params) return;
  const parsed = callCenterCallSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed);
  try {
    const result = await callCenterRepo.createCallCenterCall(
      params.type,
      params.id,
      parsed.data,
      req.user.id,
    );
    if (!result) return res.status(404).json({ error: "Lead not found" });
    await recordActivity(req, {
      action: "call_center.call_log",
      entityType: "submission",
      entityId: params.id,
      summary: `Logged ${parsed.data.direction} call for ${result.lead.reference_code || params.type}`,
      details: { leadType: params.type, outcome: parsed.data.outcome },
    });
    res.status(201).json({ item: result.item });
  } catch (error) {
    next(error);
  }
}
