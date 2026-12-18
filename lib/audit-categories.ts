// 17 Dec 2026: the admin Activity log is split into categories so sign-ins,
// user changes, money and documents don't all sit in one long list.
//
// The category is worked out once, when the row is written (lib/audit.ts),
// and stored on AuditLog.category so the page can filter on an indexed
// column. The migration 20261217140000_main_admin_and_audit_categories
// backfills older rows with the same rules in SQL: keep the two in step.

export const AUDIT_CATEGORIES = [
  { id: "security", label: "Sign-ins & security" },
  { id: "users", label: "Users & roles" },
  { id: "clients", label: "Clients & sales" },
  { id: "projects", label: "Projects & products" },
  { id: "materials", label: "Materials & stock" },
  { id: "finance", label: "Finance" },
  { id: "documents", label: "Documents & uploads" },
  { id: "privacy", label: "Data & privacy" },
  { id: "other", label: "Other" },
] as const;

export type AuditCategory = (typeof AUDIT_CATEGORIES)[number]["id"];

const CATEGORY_IDS = new Set<string>(AUDIT_CATEGORIES.map((c) => c.id));

export function isAuditCategory(value: string | null | undefined): value is AuditCategory {
  return !!value && CATEGORY_IDS.has(value);
}

export function auditCategoryLabel(id: string): string {
  return AUDIT_CATEGORIES.find((c) => c.id === id)?.label ?? "Other";
}

const BY_TARGET_TYPE: Record<string, AuditCategory> = {
  Auth: "security",
  Session: "security",
  User: "users",
  ClientOrganization: "clients",
  ClientContact: "clients",
  Lead: "clients",
  Proposal: "clients",
  Project: "projects",
  ProjectAssignment: "projects",
  Milestone: "projects",
  Task: "projects",
  Product: "projects",
  Formulation: "projects",
  FormulationVersion: "projects",
  IngredientLine: "projects",
  Trial: "projects",
  RevisionRequest: "projects",
  RawMaterial: "materials",
  Supplier: "materials",
  StockMovement: "materials",
  StockBatch: "materials",
  CostSheet: "finance",
  ProjectExpense: "finance",
  Invoice: "finance",
  Payment: "finance",
  PaymentClaim: "finance",
  CreditNote: "finance",
  Document: "documents",
  DocumentVersion: "documents",
  RawMaterialAttachment: "documents",
  TrialAttachment: "documents",
  StoredFile: "documents",
  // A CSV download of a list (lib/lists/export-audit.ts).
  Export: "privacy",
  DataSubjectRequest: "privacy",
};

export function categorizeAudit(entry: { action: string; targetType: string }): AuditCategory {
  const action = entry.action.toLowerCase();
  // Checked before the target type: these act on a User row but are about
  // signing in or about consent, not about managing the account.
  if (action.startsWith("auth.") || action.includes("password")) return "security";
  if (action === "user.accepted_policies" || action.startsWith("data_request.")) return "privacy";
  return BY_TARGET_TYPE[entry.targetType] ?? "other";
}

// Plain words for the actions the Activity log shows most. Anything not
// listed falls back to the stored action, tidied up.
const ACTION_LABELS: Record<string, string> = {
  "auth.sign_in": "Signed in",
  "auth.sign_in_failed": "Failed sign-in",
  "auth.sign_out": "Signed out",
  "auth.password_reset_requested": "Asked for a password reset",
  "auth.password_reset_refused": "Password reset refused",
  "auth.password_reset": "Reset password by email link",
  PASSWORD_CHANGED: "Changed password",
  "auth.two_step_enabled": "Turned on two-step sign-in",
  "auth.two_step_disabled": "Turned off two-step sign-in",
  "auth.two_step_reset": "Reset two-step sign-in",
  "auth.backup_codes_replaced": "Made new backup codes",
  USER_CREATED: "User created",
  USER_UPDATED: "User changed",
  USER_DELETED: "User deleted",
  "user.main_admin_granted": "Made main admin (old setting)",
  "user.main_admin_removed": "Removed as main admin (old setting)",
  "user.accepted_policies": "Accepted policies",
  CLIENT_ORG_CREATED: "Client created",
  CLIENT_ORG_UPDATED: "Client changed",
  CLIENT_CONTACT_CREATED: "Client contact added",
  LEAD_CREATED: "Lead created",
  LEAD_UPDATED: "Lead changed",
  LEAD_CONVERTED: "Lead converted to client",
  PROPOSAL_CREATED: "Proposal created",
  PROPOSAL_EDITED: "Proposal edited",
  PROPOSAL_SUBMITTED_FOR_REVIEW: "Proposal sent for review",
  PROPOSAL_APPROVED_AND_SENT: "Proposal approved and sent",
  PROJECT_CREATED: "Project created",
  PROJECT_UPDATED: "Project changed",
  PROJECT_ASSIGNMENT_ADDED: "Added to project team",
  MILESTONE_ADMIN_OVERRIDE: "Milestone changed by admin",
  "supplier.created": "Supplier added",
  "raw_material.created": "Raw material added",
  "raw_material.approved": "Raw material approved",
  "raw_material.rejected": "Raw material rejected",
  "raw_material.batch_received": "Stock batch received",
  "raw_material.stock_movement": "Stock moved",
  "raw_material.stock_set": "Stock level set",
  "raw_material_attachment.uploaded": "Raw material file uploaded",
  "raw_material_attachment.downloaded": "Raw material file downloaded",
  "cost_sheet.created": "Cost sheet created",
  "cost_sheet.mrp_updated": "MRP changed",
  "invoice.created": "Invoice created",
  "payment.recorded": "Payment recorded",
  "payment.verified": "Payment verified",
  "payment_claim.submitted": "Payment claim submitted",
  "payment_claim.acknowledged": "Payment claim accepted",
  "payment_claim.rejected": "Payment claim rejected",
  "credit_note.issued": "Credit note issued",
  "document.uploaded": "Document uploaded",
  "document.updated": "Document changed",
  "document_version.uploaded": "New document version uploaded",
  "document_version.downloaded": "Document downloaded",
  "data_request.resolved": "Data request resolved",
  submit_for_review: "Sent for review",
  "data.exported": "Downloaded a CSV export",
};

export function describeAuditAction(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  const words = action.replace(/[._]+/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const FAILURE_REASONS: Record<string, string> = {
  unknown_email: "no account with this email",
  wrong_password: "wrong password",
  inactive_account: "account deactivated",
  rate_limited: "too many attempts",
  wrong_account_type: "wrong account type chosen",
  wrong_two_step_code: "wrong two-step code",
};

export function describeSignInFailure(reason: unknown): string | null {
  return typeof reason === "string" ? FAILURE_REASONS[reason] ?? reason : null;
}
