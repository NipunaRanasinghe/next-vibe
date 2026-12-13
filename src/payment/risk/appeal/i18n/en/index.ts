export const translations = {
  tag: "Protective refund appeals",
  customer: {
    title: "Refund appeals",
    description:
      "View payments refunded for security reasons and track your appeals.",
    appeal: "Appeal this refund",
    decidedOn: "Decision recorded on {{date}}",
    identity: "Manage your API identity check",
  },
  submit: {
    title: "Appeal a refund",
    description:
      "Tell us what happened. Leave out card numbers and ID documents.",
    message: "What happened?",
    send: "Send appeal",
    done: "Your appeal is on file.",
  },
  review: {
    title: "Protective refund appeals",
    description:
      "Review customer appeals for payments refunded for security reasons.",
    allStatuses: "All statuses",
    clearFilters: "Clear filters",
    empty: "No appeals match these filters.",
    customer: "Account ID",
    identity: "API identity check",
    noIdentity: "None on file",
    submittedAt: "Appeal received",
    decidedAt: "Decision recorded",
    reviewer: "Reviewer ID",
    deletedReviewer: "Deleted account",
    decide: "Decide appeal",
    decideDescription: "Record the outcome and the reason for the review.",
    note: "Review note",
    noteHint:
      "Summarize the evidence behind your decision. This note is internal.",
    save: "Record decision",
    saved: "Decision recorded.",
  },
  fields: {
    transaction: "Payment ID",
    status: "Status",
    page: "Page",
    more: "More results",
    appealId: "Appeal ID",
    decision: "Decision",
  },
  status: {
    pending: "Awaiting review",
    approved: "Approved",
    rejected: "Declined",
  },
  decision: {
    approve: "Approve appeal",
    reject: "Decline appeal",
  },
  paging: {
    previous: "Previous page",
    next: "Next page",
  },
  errors: {
    validation: "Check the fields and try again.",
    network: "Connection lost. Try again.",
    unauthorized: "Sign in to continue.",
    forbidden: "You need admin access to review appeals.",
    notFound: "We couldn't find this appeal.",
    ineligible: "This payment is unavailable for a refund appeal.",
    selfReview: "Another admin must review your appeal.",
    conflict: "A decision is already on file for this appeal.",
    server: "We couldn't complete the request. Try again.",
    unsaved: "You have unsaved changes.",
  },
};
