export function auditSessionAgentName(userId: string, accountId: string) {
  return `audit-session-${safeName(userId)}-${safeName(accountId)}`;
}

function safeName(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "-");
}
