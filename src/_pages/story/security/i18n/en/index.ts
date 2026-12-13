export const translations = {
  breadcrumb: "Security",
  meta: {
    title: "Security & Data Architecture | {{appName}}",
    category: "Security",
    description:
      "Where {{appName}} stores data in Germany, how transit encryption and hashing work, our current at-rest encryption status, and self-hosting.",
    imageAlt: "{{appName}} security and architecture",
    keywords:
      "{{appName}} security, encryption at rest, German hosting, GDPR security, AI privacy architecture, open source security",
  },
  printAriaLabel: "Print security overview",
  onThisPage: "On this page",
  printButton: "Print",
  title: "Security and Data Architecture",
  lastUpdated: "Verified against production architecture: 13 December 2026",
  introduction:
    "This page documents how {{appName}} stores, isolates and transmits data on the hosted service, including what is encrypted today and what is not.",
  summary: {
    title: "Plain-language summary",
    body: "{{appName}} runs on virtual servers in Germany with TLS in transit, WireGuard between nodes, Argon2id password hashes and SHA-256 hashed API keys. We hold no ISO 27001 or SOC 2 certification of our own, and synced chats and files in our database and object storage are not currently encrypted at the application or guest-OS filesystem layer.",
  },
  sections: {
    location: {
      title: "Where Your Data Lives",
      intro: "Storage locations for the hosted service:",
      items: {
        servers:
          "Primary platform data (accounts, synced private chats, memories, uploaded and generated files, billing records) runs on virtual servers rented from Hostinger in data centres in Germany. PostgreSQL, MinIO object storage and Redis are operated directly by us with no separate cloud storage vendor.",
        backups:
          "Daily database dumps and object-storage mirrors are pulled over SSH to operator-controlled hardware in Germany (7 daily and 4 weekly copies). Deleted data rotates out of backups within 35 days.",
        email:
          "Transactional and support email runs on a self-hosted mail server in Switzerland (covered by an EU Commission adequacy decision).",
        incognito:
          "Incognito chat text history stays in your browser's local storage and is not written to our database. Media generated without an account is stored on our servers so it can be downloaded and is deleted automatically after 4 months.",
        api: "The /v1 API is stateless: it stores only the billing record (model and credits charged), not your prompts or model replies.",
      },
    },
    transit: {
      title: "Encryption in Transit",
      intro: "How traffic is encrypted between clients and infrastructure:",
      items: {
        tls: "All web, API and WebSocket connections to the platform use HTTPS (TLS).",
        nodes:
          "Database replication and object-storage synchronization between our high-availability nodes in Germany run over encrypted WireGuard tunnels.",
        admin:
          "Deployments, administrative access and backup pulls run over SSH using Ed25519 keys.",
      },
    },
    atRest: {
      title: "At-Rest Storage and Encryption",
      intro: "Exact status of stored credentials, database tables and files:",
      items: {
        passwords:
          "User passwords are never stored in plaintext. They are hashed with Argon2id.",
        apiKeys:
          "API keys are displayed once on creation and stored only as SHA-256 hashes.",
        payments:
          "Full payment card numbers are never stored on our servers. Card checkouts are handled by Whop (and legacy subscriptions by Stripe).",
        databaseAndFiles:
          "Synced chats, memories, account records in PostgreSQL, files in MinIO and backups are not currently encrypted at the application layer, database column layer or guest-OS disk layer. Protection at rest relies on network isolation, private bucket permissions, host firewalling, SSH key-only server access and the data centre operator's physical security.",
        selfHost:
          "If your workload requires encrypted disks, KMS-backed object storage or full data residency on your own infrastructure, you can self-host the open-source codebase on your own encrypted volumes.",
      },
      selfHostLink: "Read the self-hosting guide",
    },
    isolation: {
      title: "Network Isolation and Access Controls",
      intro: "Technical safeguards protecting the hosted infrastructure:",
      items: {
        firewall:
          "A host firewall exposes only the public web, DNS and SSH ports. PostgreSQL, MinIO and Redis bind internally and are not reachable from the public internet.",
        storage:
          "The MinIO media bucket disables anonymous access. Every file download is proxied through the application after checking account or session permissions.",
        ssh: "Server administration uses SSH key authentication with automated blocking of repeated failed login attempts.",
        application:
          "Records are scoped per account, private folders are visible only to their owner, and administrative endpoints enforce role-based access control.",
      },
    },
    upstream: {
      title: "Upstream Model Providers and Prompt Access",
      body: "{{appName}} does not train AI models on your content and does not sell your chats. When you send a chat message, generate media or call the API, your request goes to the provider of the model you selected (never your email address or account ID).",
      routing:
        "Storage, retention, training policies and international transfer safeguards vary by model provider. Review each provider's published terms in our Privacy Policy before sending sensitive data.",
      providersLink:
        "Inspect every AI and search provider in the Privacy Policy",
    },
    certifications: {
      title: "Certifications and Business Compliance",
      own: "{{appName}} does not currently hold an ISO 27001, SOC 2 or similar independent security certification of its own.",
      vendors:
        "Our hosting provider states that Hostinger Operations, UAB is certified to ISO/IEC 27001:2022, and our speech subprocessor Eden AI SAS states ISO/IEC 27001 certification.",
      dpa: "Business customers processing personal data can execute our Article 28 GDPR Data Processing Agreement, which documents technical and organisational measures and customer audit rights.",
      dpaLink: "Read the Data Processing Agreement (Art. 28 GDPR)",
    },
    verification: {
      title: "Deletion, Export and Verification",
      items: {
        exportDelete:
          "Export your account data as JSON (with download links for uploaded and generated files) or delete your account directly from Settings.",
        retention:
          "Account deletion removes your profile, chats and memories immediately, purges uploaded and generated files within 1 hour, and clears backups within 35 days. Billing records required by tax law are kept pseudonymized for 8 years.",
        openSource:
          "The platform is open source (MIT, with the next-vibe framework core under GPL-3.0). Anyone can audit the authentication, storage and routing code on GitHub.",
        status:
          "Live service availability and 90-day incident history are published on the public status page.",
      },
      githubLink: "Inspect the source code on GitHub",
      statusLink: "View public status page",
      supportLink: "Contact support",
      reportPrefix: "To report a security issue or request a signed DPA, email",
    },
  },
};
