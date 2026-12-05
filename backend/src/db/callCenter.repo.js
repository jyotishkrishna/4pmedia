import { query, withTransaction } from "../config/db.js";
import { generateReferenceCode } from "./submissions.repo.js";

const leadSources = Object.freeze({
  contact: {
    table: "contact_messages",
    callColumn: "contact_message_id",
  },
  research: {
    table: "research_requests",
    callColumn: "research_request_id",
  },
  business_enquiry: {
    table: "directory_enquiries",
    callColumn: "directory_enquiry_id",
  },
  job_application: {
    table: "job_applications",
    callColumn: "job_application_id",
  },
  buy_request: {
    table: "buy_requests",
    callColumn: "buy_request_id",
  },
});

const leadQueries = Object.freeze({
  contact: `SELECT id, name, phone, email, reference_code, subject AS title, status, follow_up_at,
                   call_center_category AS category, call_center_source AS source,
                   assigned_staff_id, created_at
            FROM contact_messages WHERE id = $1`,
  research: `SELECT id, name, phone, email, reference_code, research_type AS title, status, follow_up_at, created_at
             FROM research_requests WHERE id = $1`,
  business_enquiry: `SELECT directory_enquiries.id, directory_enquiries.name, directory_enquiries.phone,
                            directory_enquiries.email, directory_enquiries.reference_code,
                            directory_listings.business_name AS title, directory_enquiries.status,
                            directory_enquiries.follow_up_at, directory_enquiries.created_at
                     FROM directory_enquiries
                     LEFT JOIN directory_listings ON directory_listings.id = directory_enquiries.listing_id
                     WHERE directory_enquiries.id = $1`,
  job_application: `SELECT id, name, phone, email, reference_code, job_title AS title, status, follow_up_at, created_at
                    FROM job_applications WHERE id = $1`,
  buy_request: `SELECT id, name, phone, email, reference_code, listing_title AS title, status, follow_up_at, created_at
                FROM buy_requests WHERE id = $1`,
});

function callEventsQuery() {
  return Object.entries(leadSources).map(([type, source]) => (
    `SELECT '${type}'::text AS lead_type, ${source.callColumn} AS lead_id,
            id, direction, outcome, follow_up_at, created_at
     FROM call_center_calls WHERE ${source.callColumn} IS NOT NULL`
  )).join("\nUNION ALL\n");
}

function leadUnionQuery() {
  return `
    SELECT contact_messages.id, 'contact'::text AS lead_type, contact_messages.reference_code,
           contact_messages.name, contact_messages.phone, contact_messages.email,
           contact_messages.subject AS title, contact_messages.status,
           contact_messages.created_at, contact_messages.follow_up_at,
           call_center_category AS category, call_center_source AS source,
           contact_messages.assigned_staff_id,
           COALESCE(users.full_name, users.email) AS assignee_name
    FROM contact_messages
    LEFT JOIN users ON users.id = contact_messages.assigned_staff_id
    WHERE contact_messages.phone IS NOT NULL AND btrim(contact_messages.phone) <> ''
    UNION ALL
    SELECT id, 'research'::text, reference_code, name, phone, email,
           research_type AS title, status, created_at, follow_up_at,
           'research'::text, NULL::text, NULL::uuid, NULL::text
    FROM research_requests
    WHERE phone IS NOT NULL AND btrim(phone) <> ''
    UNION ALL
    SELECT directory_enquiries.id, 'business_enquiry'::text, directory_enquiries.reference_code,
           directory_enquiries.name, directory_enquiries.phone, directory_enquiries.email,
           directory_listings.business_name AS title, directory_enquiries.status, directory_enquiries.created_at,
           directory_enquiries.follow_up_at, 'business_enquiry'::text, NULL::text, NULL::uuid, NULL::text
    FROM directory_enquiries
    LEFT JOIN directory_listings ON directory_listings.id = directory_enquiries.listing_id
    WHERE directory_enquiries.phone IS NOT NULL AND btrim(directory_enquiries.phone) <> ''
    UNION ALL
    SELECT id, 'job_application'::text, reference_code, name, phone, email,
           job_title AS title, status, created_at, follow_up_at,
           'job_application'::text, NULL::text, NULL::uuid, NULL::text
    FROM job_applications
    WHERE phone IS NOT NULL AND btrim(phone) <> ''
    UNION ALL
    SELECT id, 'buy_request'::text, reference_code, name, phone, email,
           listing_title AS title, status, created_at, follow_up_at,
           'buy_request'::text, NULL::text, NULL::uuid, NULL::text
    FROM buy_requests
    WHERE phone IS NOT NULL AND btrim(phone) <> ''`;
}

function filteredLeadsCte() {
  return `
    WITH leads AS (${leadUnionQuery()}),
    call_events AS (${callEventsQuery()}),
    call_counts AS (
      SELECT lead_type, lead_id, COUNT(*)::int AS call_count
      FROM call_events GROUP BY lead_type, lead_id
    ),
    latest_calls AS (
      SELECT DISTINCT ON (lead_type, lead_id)
             lead_type, lead_id, id, direction AS last_direction, outcome AS last_outcome,
             follow_up_at, created_at AS last_call_at
      FROM call_events
      ORDER BY lead_type, lead_id, created_at DESC, id DESC
    ),
    leads_with_calls AS (
      SELECT leads.id, leads.lead_type, leads.reference_code, leads.name, leads.phone, leads.email,
             leads.title, leads.status, leads.created_at, leads.category, leads.source,
             leads.assigned_staff_id, leads.assignee_name,
             COALESCE(call_counts.call_count, 0)::int AS call_count,
             latest_calls.last_direction, latest_calls.last_outcome,
             leads.follow_up_at,
             latest_calls.last_call_at
      FROM leads
      LEFT JOIN call_counts
        ON call_counts.lead_type = leads.lead_type AND call_counts.lead_id = leads.id
      LEFT JOIN latest_calls
        ON latest_calls.lead_type = leads.lead_type AND latest_calls.lead_id = leads.id
    ),
    filtered AS (
      SELECT * FROM leads_with_calls
      WHERE ($1::text IS NULL OR lead_type = $1)
        AND ($2::text IS NULL OR status = $2 OR ($2 = 'resolved' AND status = 'completed'))
        AND ($3::text IS NULL OR
             name ILIKE $3 OR phone ILIKE $3 OR email ILIKE $3 OR
             COALESCE(reference_code, '') ILIKE $3 OR COALESCE(title, '') ILIKE $3)
        AND ($4::text IS NULL
             OR ($4 = 'due' AND follow_up_at IS NOT NULL AND follow_up_at <= CURRENT_DATE)
             OR ($4 = 'scheduled' AND follow_up_at > CURRENT_DATE)
             OR ($4 = 'none' AND follow_up_at IS NULL))
        AND ($5::text IS NULL OR category = $5)
        AND ($6::text IS NULL OR source = $6)
        AND ($7::uuid IS NULL OR assigned_staff_id = $7)
    )`;
}

export function buildCallCenterLeadsQueries({
  type, category, source, assignee, status, q, followUp, page, limit,
}) {
  const values = [
    type || null,
    status || null,
    q ? `%${q}%` : null,
    followUp || null,
    category || null,
    source || null,
    assignee || null,
  ];
  const cte = filteredLeadsCte();
  return {
    summary: {
      text: `${cte}
        SELECT COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE follow_up_at IS NOT NULL AND follow_up_at <= CURRENT_DATE)::int AS due_followups,
               COALESCE(SUM(call_count), 0)::int AS logged_calls
        FROM filtered`,
      values,
    },
    leads: {
      text: `${cte}
        SELECT id, lead_type AS type, reference_code, name, phone, email, title, status, created_at,
               category, source, assigned_staff_id, assignee_name,
               call_count, last_direction, last_outcome, follow_up_at, last_call_at
        FROM filtered
        ORDER BY (follow_up_at IS NOT NULL AND follow_up_at <= CURRENT_DATE) DESC,
                 follow_up_at ASC NULLS LAST, created_at DESC, id DESC
        LIMIT $8 OFFSET $9`,
      values: [...values, limit, (page - 1) * limit],
    },
  };
}

export async function listCallCenterLeads(filters) {
  const statements = buildCallCenterLeadsQueries(filters);
  const [summary, results] = await Promise.all([
    query(statements.summary.text, statements.summary.values),
    query(statements.leads.text, statements.leads.values),
  ]);
  const totals = summary.rows[0];
  return {
    items: results.rows,
    summary: totals,
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total: totals.total,
      pages: Math.ceil(totals.total / filters.limit),
    },
  };
}

export async function listCallCenterAssignees() {
  const result = await query(
    `SELECT id, full_name, email
     FROM users
     WHERE account_type = 'staff' AND is_active = TRUE
     ORDER BY full_name, email`,
  );
  return result.rows;
}

const categorySubjects = Object.freeze({
  general: "Call Center Lead",
  research: "Research enquiry",
  business_enquiry: "Business enquiry",
  job_application: "Job application",
  buy_request: "Buy request",
  other: "Other call center lead",
});

export async function createManualCallCenterLead(lead, createdBy) {
  return withTransaction(async (client) => {
    if (lead.assigned_staff_id) {
      const assignee = await client.query(
        "SELECT id FROM users WHERE id = $1 AND account_type = 'staff' AND is_active = TRUE",
        [lead.assigned_staff_id],
      );
      if (!assignee.rows[0]) {
        throw Object.assign(new Error("Assignee must be an active staff account"), { status: 400 });
      }
    }

    const result = await client.query(
      `INSERT INTO contact_messages
         (name, organization, email, phone, subject, message, status, assigned_staff_id,
          follow_up_at, reference_code, call_center_category, call_center_source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING id, 'contact'::text AS type, reference_code, name, phone, email,
                 subject AS title, status, created_at, follow_up_at,
                 call_center_category AS category, call_center_source AS source,
                 assigned_staff_id`,
      [
        lead.name,
        lead.company || null,
        lead.email || null,
        lead.phone,
        categorySubjects[lead.category],
        lead.notes || "Added manually from the Super Admin Call Center.",
        lead.status,
        lead.assigned_staff_id,
        lead.follow_up_at,
        generateReferenceCode("contact"),
        lead.category,
        lead.source,
      ],
    );
    const item = result.rows[0];

    if (lead.initial_call) {
      const callResult = await client.query(
        `INSERT INTO call_center_calls
           (contact_message_id, direction, outcome, notes, follow_up_at, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, direction, outcome, notes, follow_up_at, created_at`,
        [
          item.id,
          lead.initial_call.direction,
          lead.initial_call.outcome,
          lead.initial_call.notes,
          lead.follow_up_at,
          createdBy,
        ],
      );
      item.initial_call = callResult.rows[0];
    }

    return item;
  });
}

export async function getCallCenterLead(type, id) {
  const statement = leadQueries[type];
  if (!statement) return null;
  const result = await query(statement, [id]);
  return result.rows[0] || null;
}

export async function listCallCenterCalls(type, id) {
  const source = leadSources[type];
  if (!source) return [];
  const result = await query(
    `SELECT call_center_calls.id, call_center_calls.direction, call_center_calls.outcome,
            call_center_calls.notes, call_center_calls.follow_up_at, call_center_calls.created_at,
            users.full_name AS created_by_name
     FROM call_center_calls
     LEFT JOIN users ON users.id = call_center_calls.created_by
     WHERE call_center_calls.${source.callColumn} = $1
     ORDER BY call_center_calls.created_at DESC, call_center_calls.id DESC`,
    [id],
  );
  return result.rows;
}

export async function createCallCenterCall(type, id, call, createdBy) {
  const source = leadSources[type];
  if (!source) return null;
  return withTransaction(async (client) => {
    const existing = await client.query(`SELECT id FROM ${source.table} WHERE id = $1 FOR UPDATE`, [id]);
    if (!existing.rows[0]) return null;
    const leadResult = await client.query(leadQueries[type], [id]);
    const result = await client.query(
      `INSERT INTO call_center_calls
         (${source.callColumn}, direction, outcome, notes, follow_up_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, direction, outcome, notes, follow_up_at, created_at`,
      [id, call.direction, call.outcome, call.notes, call.follow_up_at, createdBy],
    );
    await client.query(`UPDATE ${source.table} SET follow_up_at = $1 WHERE id = $2`, [call.follow_up_at, id]);
    return { lead: leadResult.rows[0], item: result.rows[0] };
  });
}
