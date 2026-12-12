export const translations = {
  tags: {
    supportTickets: "Support tickets",
    bugReports: "Bug reports",
    featureRequests: "Feature requests",
    supportQueue: "Support queue",
  },

  enums: {
    assignee: {
      me: "Assigned to me",
      unassigned: "Unassigned",
    },
    category: {
      bug: "Bug",
      featureRequest: "Feature request",
      question: "Question",
      billing: "Billing",
      other: "Other",
    },
    author: {
      user: "Customer",
      support: "Support",
      note: "Internal note",
    },
    replyKind: {
      reply: "Reply to customer",
      note: "Internal note",
      userEmail: "Customer's email",
    },
  },

  /** Contact status values, labelled in this scope too. */
  status: {
    new: "Open",
    inProgress: "In progress",
    waitingForUser: "Waiting for customer",
    resolved: "Resolved",
    closed: "Closed",
  },
  /** Contact priority values, labelled in this scope too. */
  priority: {
    low: "Low",
    medium: "Medium",
    high: "High",
    urgent: "Urgent",
  },
  /** Contact form subjects, labelled in this scope too. */
  subject: {
    helpSupport: "Help & support",
    generalInquiry: "General question",
    technicalSupport: "Technical problem",
    accountQuestion: "Account question",
    billingQuestion: "Billing question",
    salesInquiry: "Sales question",
    featureRequest: "Feature request",
    bugReport: "Bug report",
    feedback: "Feedback",
    complaint: "Complaint",
    partnership: "Partnership",
    other: "Other",
  },

  fields: {
    assignee: "Assigned to",
    supportAgents: "Support team",
    accessToken: {
      label: "Access token",
      description:
        "From the ticket link in a support mail. Opens this one ticket without signing in.",
    },
    id: "ID",
    ticketId: {
      label: "Ticket",
      description: "Ticket reference like T-42, or the ticket ID.",
      placeholder: "T-42",
    },
    ticketRef: "Ticket",
    ticketUrl: "Ticket link",
    title: "Title",
    category: "Category",
    status: "Status",
    priority: "Priority",
    subject: "Contact form subject",
    messageCount: "Messages",
    lastMessagePreview: "Latest message",
    lastMessageAuthor: "Latest from",
    lastActivityAt: "Last activity",
    createdAt: "Opened",
    authorType: "From",
    authorName: "Name",
    body: "Message",
    emailDelivered: "Mail delivered",
    sourceMailbox: "Mailbox",
    requesterName: "Customer",
    requesterEmail: "Email",
    isGuest: "Guest",
    waitingOnSupport: "Needs a reply",
    userId: "User ID",
    leadId: "Lead ID",
    locale: "Language",
    page: "Sent from page",
  },

  list: {
    title: "My support tickets",
    titleShort: "Support tickets",
    description:
      "Your bug reports, feature requests and questions to support, with status and the latest reply. Check here for answers instead of your inbox.",
    openCount: "Open tickets",
    status: {
      label: "Status",
      description: "Show only tickets with these statuses.",
      placeholder: "All statuses",
    },
    success: {
      title: "Tickets loaded",
      description: "Your support tickets are up to date.",
    },
  },

  detail: {
    title: "Support ticket",
    titleShort: "Ticket",
    description:
      "One of your support tickets with the full conversation: your messages and every reply from support.",
    success: {
      title: "Ticket loaded",
      description: "The full conversation is shown.",
    },
  },

  reply: {
    title: "Reply to a support ticket",
    titleShort: "Reply",
    description:
      "Add a message to one of your support tickets. A resolved or closed ticket opens again, and support gets your message.",
    message: {
      label: "Message",
      description: "What you want to tell support.",
      placeholder: "Write your reply…",
    },
    response: {
      success: "Your message is on ticket {{ticketRef}}. Support has it.",
    },
    success: {
      title: "Message sent",
      description: "Support has your message.",
    },
  },

  resolve: {
    title: "Mark a support ticket as solved",
    titleShort: "Mark solved",
    description:
      "Confirm one of your support tickets is solved. It moves to resolved; writing on it again opens it again.",
    response: {
      success:
        "Ticket {{ticketRef}} is resolved. Write on it any time to open it again.",
    },
    success: {
      title: "Ticket resolved",
      description: "Glad it works. The ticket is closed as resolved.",
    },
  },

  autoResolve: {
    title: "Auto-resolve quiet support tickets",
    titleShort: "Auto-resolve tickets",
    description:
      "Resolves tickets that wait for the customer and got no answer for 7 days. A later customer message opens them again. Runs daily.",
    dryRun: {
      label: "Dry run",
      description: "Only count the tickets that are due. Change nothing.",
    },
    resolved: "Resolved",
    due: "Due",
    success: {
      title: "Sweep finished",
      description: "Quiet tickets are resolved.",
    },
    taskName: "Support tickets: auto-resolve",
    taskDescription:
      "Daily: resolve tickets waiting for the customer with no answer for 7 days.",
  },

  notes: {
    feedbackNoAccount:
      "No account on this ticket, so the 800 feedback credits were not granted. Ask for the account email and grant them by hand.",
  },
  mailSync: {
    reviewedMatches: "Reviewed matches (one ticket and Message-ID per line)",
    title: "File mailbox replies on tickets",
    titleShort: "Ticket mail sync",
    description:
      "Reads the Sent folder and inbox of the support mailboxes and puts every mail between support and a ticket's customer on that ticket: replies written in a mail client and the customer's answers to them. Matches by the [#T-42] tag or the mail thread first, else by the customer's address while the ticket is open. A new ticket then waits for the customer. Read-only, runs every 5 minutes. Raise the days to backfill older tickets.",
    dryRun: {
      label: "Dry run",
      description: "Only report what would be filed. Change nothing.",
    },
    days: {
      label: "Days to read",
      description:
        "How many days back both folders are read. 2 for the regular run, more to backfill older tickets.",
    },
    mailboxes: "Mailboxes",
    listed: "Mails found",
    repliesFiled: "Replies filed",
    answersFiled: "Customer answers filed",
    alreadyOnTicket: "Already on the ticket",
    feedbackCreditsGranted: "Feedback credits granted",
    ticketRefs: "Tickets",
    failedMailboxes: "Mailboxes not reachable",
    success: {
      title: "Mailboxes synced",
      description: "Every reply to a ticket's customer is on the ticket.",
    },
    taskName: "Support tickets: sync mailbox replies",
    taskDescription:
      "Every 5 minutes: file replies sent from the support mailboxes, and the customers' answers to them, on their tickets.",
    errors: {
      notConfigured: "No support mailbox is set up on this instance.",
      mailbox: "The support mailboxes could not be read. Check the error log.",
    },
  },
  mailIntake: {
    title: "File customer mail answers on tickets",
    titleShort: "Ticket mail intake",
    description:
      "Reads unread mails in the support mailbox that carry a ticket tag like [#T-42]. When the sender is the ticket's customer, the new text goes on the ticket as their message, the ticket opens again and the mail is marked read. Other mails stay unread. Runs every 5 minutes.",
    dryRun: {
      label: "Dry run",
      description: "Only report what would be filed. Change nothing.",
    },
    limit: {
      label: "Mails per run",
      description: "How many of the newest unread ticket mails one run reads.",
    },
    scanned: "Mails read",
    filed: "Filed on tickets",
    skipped: "Left unread",
    ticketRefs: "Tickets",
    success: {
      title: "Mailbox checked",
      description: "Customer answers are on their tickets.",
    },
    taskName: "Support tickets: file mail answers",
    taskDescription:
      "Every 5 minutes: file customers' mail answers from the support mailbox on their tickets.",
    errors: {
      notConfigured: "No support mailbox is set up on this instance.",
      mailbox: "The support mailbox could not be read. Check the error log.",
    },
  },
  admin: {
    list: {
      title: "Support queue",
      titleShort: "Support queue",
      description:
        "Every support ticket from the contact form and the AI's contact tool. Filter by status, category and priority; open one to reply.",
      countsByStatus: "Tickets per status",
      summary:
        "{{open}} open · {{waiting}} waiting for customer · {{done}} done",
      empty: "No tickets match these filters.",
      search: {
        label: "Search",
        description: "Name, email, message text or ticket number.",
        placeholder: "T-42, name or text…",
      },
      category: {
        label: "Category",
        description: "Show only these categories.",
        placeholder: "All categories",
      },
      priority: {
        label: "Priority",
        description: "Show only these priorities.",
        placeholder: "All priorities",
      },
      assignee: {
        label: "Owner",
        description: "Show tickets assigned to you or to nobody.",
        placeholder: "Anyone",
      },
      presets: {
        mine: "My tickets",
        unassigned: "Unassigned",
        needsReply: "Needs a reply",
        waiting: "Waiting for customer",
        bugs: "Bugs",
        features: "Feature requests",
      },
      success: {
        title: "Queue loaded",
        description: "The support queue is up to date.",
      },
    },
    detail: {
      title: "Support ticket (support view)",
      titleShort: "Ticket",
      description:
        "A ticket as support sees it: customer details, the full conversation and internal notes.",
      success: {
        title: "Ticket loaded",
        description: "Conversation and notes are shown.",
      },
    },
    update: {
      assignee: {
        description:
          "Support admin who owns the ticket. Empty clears it. The first reply to an unassigned ticket assigns it to the person replying.",
      },
      title: "Update a support ticket",
      titleShort: "Update ticket",
      description: "Change a ticket's status, priority or category.",
      status: {
        description: "New status. The customer sees it on their ticket.",
      },
      priority: {
        description: "How urgent this is for support.",
      },
      category: {
        description: "Bug, feature request, question, billing or other.",
      },
      success: {
        title: "Ticket updated",
        description: "The change is saved.",
      },
    },
    reply: {
      title: "Reply to a support ticket (support)",
      titleShort: "Support reply",
      description:
        "Answer a customer's ticket: the reply is saved on the ticket and mailed to them with a link to it. Use kind 'note' for an internal note, or 'customer's email' to file a mail the customer sent. The mail goes out from the support mailbox, so the customer's answer comes back to support. Support answers tickets with this tool.",
      body: {
        label: "Message",
        description: "Reply, note or the customer's mail text.",
        placeholder: "Write the reply…",
      },
      kind: {
        label: "Kind",
        description:
          "Reply mails the customer. Internal note stays with support. Customer's email files a mail they sent.",
      },
      status: {
        label: "Status afterwards",
        description:
          "Leave empty: a reply sets 'waiting for customer', a filed customer mail reopens the ticket, a note keeps the status.",
      },
      skipFeedbackCredits: {
        label: "No feedback credits (spam or duplicate)",
        description:
          "Bug reports and feature requests from signed-in users earn 800 credits with the first reply. Tick this for spam or duplicates.",
      },
      feedbackCredits: "Feedback credits granted",
      response: {
        mailed: "Reply saved on {{ticketRef}} and mailed to the customer.",
        noAddress:
          "Reply saved on {{ticketRef}}. The customer left no email address, so they only see it on the ticket.",
        mailFailed:
          "Reply saved on {{ticketRef}}, but the mail to the customer failed. Check the error log and send it again.",
        note: "Internal note saved on {{ticketRef}}.",
        userEmail: "Customer's mail filed on {{ticketRef}}.",
      },
      success: {
        title: "Saved on the ticket",
        description: "The message is on the ticket.",
      },
    },
  },

  widget: {
    customerSupportActivity: "Support tickets",
    unassigned: "Nobody",
    assigneeMe: "{{name}} (me)",
    loading: "Loading ticket…",
    you: "You",
    supportBy: "Support · {{name}}",
    noteBy: "Internal note · {{name}}",
    waitingForYou: "Waiting for your reply",
    waitingHint:
      "Support answered. If it is not solved yet, reply below and the ticket opens again.",
    markSolved: "It's solved",
    autoResolveHint: "No reply within {{days}} days closes it as resolved.",
    backToList: "All tickets",
    openedOn: "Opened {{date}}",
    send: "Send",
    sending: "Sending…",
    save: "Save",
    saving: "Saving…",
    replyHint: "Support sees your reply right away.",
    reopenHint: "This ticket is closed. Replying opens it again.",
    filters: {
      all: "All",
      open: "Open",
      waiting: "Waiting for you",
      done: "Done",
    },
    newTicket: "New ticket",
    emptyTitle: "No support tickets yet",
    emptyHint:
      "Bug reports, feature requests and questions you send to support show up here, with every reply.",
    openTicket: "Open ticket {{ticketRef}}",
    guest: "Guest",
    noEmail: "No email given",
    noPriority: "No priority",
    account: "Account",
    requester: "Customer",
    triage: "Triage",
    mailDelivered: "Mailed to the customer",
    mailFailed: "Mail to the customer failed",
    sentByMail: "Sent by mail from {{mailbox}}",
    receivedByMail: "Received by mail at {{mailbox}}",
    composer: {
      reply: {
        placeholder: "Reply to the customer…",
        send: "Send reply",
        hint: "Goes to {{email}} and onto the ticket.",
        noEmail: "No email on file: the customer sees this on the ticket only.",
      },
      note: {
        placeholder: "Note for the support team…",
        send: "Log note",
      },
      userEmail: {
        placeholder: "Paste the customer's mail…",
        send: "File customer mail",
      },
    },
  },

  email: {
    reply: {
      subject: "{{tag}} Re: {{title}}",
      title: "Support answered ticket {{ticketRef}}",
      previewText: "New reply on: {{title}}",
      greeting: "Hi {{name}},",
      intro: "Support replied to your ticket {{ticketRef}} ({{title}}):",
      cta: "Open your ticket",
      answerHint:
        "Answer on the ticket page, or reply to this mail and keep the ticket number in the subject.",
    },
    userMessage: {
      subject: "{{tag}} New message from {{name}}: {{title}}",
      title: "New message on ticket {{ticketRef}}",
      previewText: "{{name}} wrote on their ticket",
      intro: "{{name}} added a message to ticket {{ticketRef}} ({{title}}):",
      cta: "Open the ticket",
    },
  },

  emailTemplates: {
    category: "Support tickets",
    reply: {
      name: "Support ticket reply",
      description:
        "Support's answer to a customer, with the ticket link and the ticket number in the subject.",
    },
    userMessage: {
      name: "Support ticket: new customer message",
      description:
        "Tells support that a customer added a message to their ticket.",
    },
  },

  errors: {
    assigneeNotSupport: "Only support admins can own a ticket.",
    ticketNotFound: "No ticket {{ticketId}} found for this account.",
    database: "The ticket could not be read or saved: {{error}}",
    messageNotSaved: "The message was not saved. Try again.",
    nothingToUpdate: "Give a status, priority or category to change.",
    validation: {
      title: "Check your input",
      description: "Some fields are missing or invalid.",
    },
    network: {
      title: "Connection problem",
      description: "The request did not reach the server. Try again.",
    },
    unauthorized: {
      title: "Sign in required",
      description: "Sign in to see your support tickets.",
    },
    forbidden: {
      title: "Not allowed",
      description: "Your account cannot open this.",
    },
    notFound: {
      title: "Ticket not found",
      description: "This ticket does not exist or belongs to someone else.",
    },
    serverError: {
      title: "Server error",
      description: "Something broke on our side. Try again in a minute.",
    },
    unknown: {
      title: "Unexpected error",
      description: "Something went wrong. Try again.",
    },
    unsavedChanges: {
      title: "Unsaved changes",
      description: "Send or discard your message first.",
    },
    conflict: {
      title: "Ticket changed",
      description: "Someone updated this ticket. Reload and try again.",
    },
  },
};
