export const CRM_STORAGE_KEY = "arkley-crm-demo-state-v1"
export const CRM_DEMO_AUTH_KEY = "arkley-crm-demo-auth-v1"
export const DEMO_PASSWORD = "arkley-demo"

export const DEMO_USERS = [
  {
    id: "user-admin",
    name: "Amelia Arkley",
    email: "amelia@arkley.test",
    role: "admin",
  },
  {
    id: "user-sales-1",
    name: "Daniel Moss",
    email: "daniel@arkley.test",
    role: "sales",
  },
  {
    id: "user-sales-2",
    name: "Freya Lane",
    email: "freya@arkley.test",
    role: "sales",
  },
]

export const CLIENT_TYPES = {
  PERSON: "person",
  HOUSEHOLD: "household",
  ORGANISATION: "organisation",
}

export const OPPORTUNITY_WORKFLOW_STAGES = {
  LEAD_QUEUE: "lead_queue",
  PIPELINE: "pipeline",
}

export const OPPORTUNITY_STATUSES = [
  "new",
  "contact_due",
  "contacted",
  "interested",
  "offer_sent",
  "follow_up_later",
  "no_response",
  "not_interested",
  "sold",
  "closed",
]

export const FOLLOW_UP_STATUSES = ["due", "completed", "cancelled", "snoozed"]

export const PRIORITY_RANK = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
}

export const SIGNAL_STRENGTH_RANK = {
  very_strong: 0,
  strong: 1,
  medium: 2,
  weak: 3,
}

export const ACTIVE_OPPORTUNITY_STATUSES = new Set([
  "new",
  "contact_due",
  "contacted",
  "interested",
  "offer_sent",
  "follow_up_later",
])

export const CONTACT_WARNING_TONES = {
  do_not_contact: "danger",
  deceased: "danger",
  mailchimp_suppressed: "muted",
  mailchimp_cleaned: "muted",
  mailchimp_unsubscribed: "orange",
  uncertain_consent: "warning",
  phone_do_not_call: "warning",
  whatsapp_do_not_contact: "warning",
  sms_do_not_contact: "warning",
}

export const DEFAULT_MESSAGE_TEMPLATES = {
  whatsapp: ({ greetingName, artist, artwork, link }) =>
    `Hi ${greetingName}, I thought of you because we have a ${artist} work that may suit your collection. It is ${artwork}. Would you like me to send over the details? ${link}`.trim(),
  emailSubject: ({ artist, artwork }) => `${artist} | ${artwork}`,
  emailBody: ({ greetingName, artist, artwork, link }) =>
    `Hi ${greetingName},\n\nI thought of you because a ${artist} work we believe may suit your collection is now available.\n\nWork: ${artwork}\nLink: ${link}\n\nIf helpful, I can also send over the image, price, and a short summary.\n\nBest,\nArkley Fine Art`,
  sms: ({ greetingName, artist, artwork, link }) =>
    `Hi ${greetingName}, Arkley Fine Art here. We have a ${artist} work that may be of interest: ${artwork}. ${link}`.trim(),
}
