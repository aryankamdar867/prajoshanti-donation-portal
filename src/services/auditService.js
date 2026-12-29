import { supabase } from '../lib/supabase';

/**
 * Appends an entry to audit_logs. Best-effort: failures are logged to the
 * console but never block the user action. Never pass personal data
 * (names, Aadhaar, mobile numbers) in `details`.
 */
export async function logAuditEvent({ adminId, action, entityType, entityId = null, details = {} }) {
  if (!supabase || !adminId) return;
  const { error } = await supabase.from('audit_logs').insert({
    admin_id: adminId,
    action,
    entity_type: entityType,
    entity_id: entityId,
    details,
  });
  if (error && import.meta.env.DEV) {
    console.warn('[audit] failed to record event:', error.message);
  }
}
