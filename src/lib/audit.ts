/**
 * ============================================================================
 * @file audit.ts
 * @description Helper pemetaan kunci terjemahan i18n untuk event dan tipe subjek
 *              pada modul Audit Trail.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. `eventKey` mengubah titik pada nama event (`user.created`) menjadi garis
 *    bawah (`audit.events.user_created`) agar aman dibaca i18next.
 * 2. `subjectKey` menghasilkan kunci terjemahan berdasarkan nama kelas model.
 * ============================================================================
 */

// ============================================================================
// 1. HELPER KUNCI I18N AUDIT (AUDIT KEY HELPERS)
// ============================================================================

/**
 * i18n key for an audit event name. Event names contain dots (`user.created`) and i18next reads a dot as a nesting
 * level, so the catalogue stores them with underscores (`audit.events.user_created`).
 */
export const eventKey = (event: string) => `audit.events.${event.replace(/\./g, '_')}`

/** i18n key for the record type the API names by class basename (`JobOrder`); unknown types fall back to the raw name. */
export const subjectKey = (type: string) => `audit.subjects.${type}`
