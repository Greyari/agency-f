/**
 * i18n key for an audit event name. Event names contain dots (`user.created`) and i18next reads a dot as a nesting
 * level, so the catalogue stores them with underscores (`audit.events.user_created`).
 */
export const eventKey = (event: string) => `audit.events.${event.replace(/\./g, '_')}`

/** i18n key for the record type the API names by class basename (`JobOrder`); unknown types fall back to the raw name. */
export const subjectKey = (type: string) => `audit.subjects.${type}`
