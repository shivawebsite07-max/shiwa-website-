/** The numbers on the admin page Login codes. No React, so a test can check that none is missing. */
export const LOGIN_NUMBERS = [
  ["per_receiver_10_min", "Codes for one customer in 10 minutes", "Normally 3"],
  ["per_receiver_day", "Codes for one customer in a day", "Normally 10"],
  ["per_ip_hour", "Codes for one internet address in an hour", "Normally 20"],
  [
    "email_per_day",
    "Codes by email in a day, all customers",
    "Normally 300. Gmail sends about 500 emails a day.",
  ],
  [
    "whatsapp_per_day",
    "Codes on WhatsApp in a day, all customers",
    "Normally 500. Each code costs money.",
  ],
  [
    "code_valid_minutes",
    "A code works for (minutes)",
    "Normally 5. From 2 to 15. The WhatsApp message always says 5: change its template at Meta too.",
  ],
  ["code_max_attempts", "Tries for one code", "Normally 5. From 3 to 10. Fewer is safer."],
  [
    "stay_logged_in_days",
    "Customers stay logged in for (days)",
    "Normally 30, at most 90. Counts for new logins; open ones keep their end.",
  ],
  [
    "order_details_minutes",
    "Guests see their order after a code or after buying for (minutes)",
    "Normally 30. From 5 to 120.",
  ],
] as const
export type LoginNumber = (typeof LOGIN_NUMBERS)[number][0]
