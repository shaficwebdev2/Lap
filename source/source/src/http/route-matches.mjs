const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const REVIEW_API = new RegExp(`^/api/v1/tenants/${UUID}/(?:review(?:/|$)|inbox$|validation-profile$|shipments/|exceptions(?:/|$)|extraction-calibration$)`);
const NOTIFICATION_API = new RegExp(`^/api/v1/tenants/${UUID}/notification-(?:route|reminder-policy)$`);
const PLATFORM_NOTIFICATION_API = new RegExp(`^/api/v1/platform/tenants/${UUID}/notification-(?:route|reminder-policy)$`);

export function isReviewApiPath(pathname) {
  return pathname === '/api/v1/me/tenants' || REVIEW_API.test(pathname);
}

export function isNotificationApiPath(pathname) {
  return NOTIFICATION_API.test(pathname) || PLATFORM_NOTIFICATION_API.test(pathname);
}
