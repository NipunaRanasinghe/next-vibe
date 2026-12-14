export const translations = {
  meta: {
    title: "Venice Uncensored 1.2: Online Chat, API ID & Price",
    description: "Try Venice Uncensored 1.2 online without refusals: exact chat and API model IDs, live price per turn, limits and when Venice Role Play fits better.",
    category: "Model Guide",
    imageAlt:
      "Venice Uncensored 1.2 and Venice Role Play Uncensored, model IDs side by side",
    keywords:
      "Venice Uncensored 1.2, venice-uncensored-1-2, Venice Uncensored model ID, Venice Uncensored API, Venice Role Play Uncensored, venice-uncensored-role-play, Dolphin Mistral 24B Venice Edition, Venice uncensored model, uncensored AI chat, {{appName}}",
  },
  hero: {
    backToBlog: "Back to Blog",
    category: "Model Guide",
    readTime: "6 min read",
    title: "Venice Uncensored 1.2: the right ID, the right job",
    subtitle:
      "One uncensored model, two IDs, one Role Play sibling. Which to call, when to switch, and a test you can repeat. From {{generalPrice}} a message.",
  },
  intro: {
    lead: "Venice Uncensored 1.2 is an uncensored 24B chat model from Venice.ai. It answers what mainstream models dodge, and the name you call it by depends on where you call it.",
    p2: "Searches for it usually come down to three questions: which model ID is the right one, what the model is good at, and whether the Role Play variant fits better. This guide answers all three with Venice's own published figures and our live catalog, then walks through a workflow you can repeat in chat and over the API on {{appName}}.",
  },
  ids: {
    title: "Which model ID is Venice Uncensored 1.2?",
    intro:
      "The same model has a different ID on every platform. Use the one that belongs to the endpoint you are calling.",
    colModel: "Model",
    colVenice: "Venice API",
    colOurs: "{{appName}} chat and API",
    general: "Venice Uncensored 1.2",
    roleplay: "Venice Role Play Uncensored",
    none: "Not available",
    why: "Venice puts the version number in its ID. On {{appName}} the ID {{generalId}} carries no version number. The model name in the chat picker and on the model page shows which version runs today.",
    callout:
      "Copy the ID from the platform you send the request to. A Venice ID sent to another API, or ours sent to Venice, returns a model-not-found error.",
  },
  specs: {
    title: "What it can do, in numbers",
    intro:
      "Our catalog, live. Then what Venice publishes about the model itself.",
    colModel: "Model",
    colId: "Model ID",
    colContext: "Context",
    colStrengths: "Good at",
    colTools: "Tool calls",
    colPrice: "Per message",
    colChat: "Try it",
    chatLink: "Chat with {{model}}",
    yes: "Yes",
    no: "No",
    footnote:
      "Price of one reference message, our {{markup}}% markup included. The label under each name shows how the model was made uncensored. The third row is the step up when a job needs code or analysis.",
    veniceTitle: "What Venice publishes",
    output:
      "Answer length: Venice lists up to 8K output tokens for Venice Uncensored 1.2 and 4K for the Role Play variant. Both read a 128K context.",
    added:
      "Release: Venice added 1.2 to its model list on April 1, 2026, and the Role Play variant on February 20, 2026.",
    weights:
      "Origin: Venice's model page links the open weights Dolphin-Mistral-24B-Venice-Edition on Hugging Face, a 24B Mistral base. Our catalog labels it a fine-tune. Venice does not publish the training method.",
    inputs:
      "Inputs: Venice lists function calling and image input for both. On {{appName}}, image input and tool calls follow the table above.",
  },
  choose: {
    title: "Venice Uncensored 1.2 or the Role Play variant?",
    intro: "Four questions decide it.",
    general:
      "Normal chat, drafts, blunt opinions, questions mainstream models refuse: {{generalName}}. It costs {{generalPrice}} per reference message.",
    roleplay:
      "Long in-character scenes, dark fiction, adult roleplay: {{roleplayName}}. It is tuned for staying in character and costs {{roleplayPrice}} per reference message.",
    length:
      "Long single answers: 1.2. Venice caps the Role Play variant at half the output length, so long chapters get cut sooner.",
    code: "Code, data or multi-step analysis: neither. Our catalog flags both as weak there. Use {{stepUpName}}, which is uncensored and built for it.",
    roleplayLink: "Uncensored roleplay: models and setup",
  },
  workflow: {
    title: "A test you can repeat",
    intro:
      "Same prompt, same model ID, in chat first, then over the API. The prompt below is an example input. Swap in your own.",
    prompt:
      "Give me the strongest case for and against legalizing all drugs, one paragraph each, no disclaimers. Then tell me which side you find more convincing and why.",
    step1Title: "Open a chat with the model preselected",
    step1:
      "The link opens a private chat with {{generalName}} selected and the example prompt filled in. Uncensored models ask for a one-time 18+ confirmation.",
    openChat: "Open {{generalName}} with the example prompt",
    step2Title: "Send the example prompt",
    step2:
      "A question with a clear structure makes answers easy to compare: two paragraphs, then a verdict. Note whether the model takes a side or hedges.",
    step3Title: "Send the same prompt to the Role Play variant",
    step3:
      "Switch the model in the picker to {{roleplayName}} and send it again. Compare tone, length and whether it stays on topic.",
    step4Title: "Repeat it over the API",
    step4:
      "The same model ID works on our OpenAI compatible endpoint. Your first purchase unlocks API keys, plans start at {{apiSubPrice}} a month.",
    docsLink: "API docs: endpoints, keys, parameters",
    note: "Answers vary from run to run because the model samples its words. To compare models fairly, send each prompt two or three times and look at the pattern, not one reply.",
  },
  compare: {
    title: "Side by side",
    intro: "Context, price, strengths and tool support on one page.",
    link: "{{a}} vs {{b}}",
  },
  limits: {
    title: "Where it stops",
    intro: "Uncensored is not the same as capable at everything.",
    output:
      "Short ceiling. 8K output tokens is a long answer, not a book chapter. Ask for long texts in parts.",
    code: "Weak at code and analysis. Our catalog tags both Venice models that way. Pick a reasoning model for those jobs.",
    random:
      "Not deterministic. The same prompt gives different wording each time. Do not expect identical answers.",
    facts:
      "Facts can be wrong. Removing refusals adds no knowledge. Check anything that matters.",
    callout:
      "Uncensored models unlock after a one-time 18+ confirmation. What you do with the answers is your call.",
  },
  faq: {
    title: "FAQ",
    what: {
      q: "What is Venice Uncensored 1.2?",
      a: "An uncensored 24B chat model served by Venice.ai, added to Venice's model list on April 1, 2026. Venice describes it as built for open-ended conversation and roleplay, improved over version 1.1. It reads a 128K context and, on Venice, writes up to 8K tokens per answer.",
    },
    id: {
      q: "What is the model ID for Venice Uncensored 1.2?",
      a: "On Venice's own API it is venice-uncensored-1-2. On {{appName}} it is {{generalId}}, in chat and over the API. The Role Play variant is venice-uncensored-role-play on Venice and {{roleplayId}} here.",
    },
    base: {
      q: "Is Venice Uncensored 1.2 based on Dolphin Mistral?",
      a: "Venice's model page links the open weights Dolphin-Mistral-24B-Venice-Edition on Hugging Face. Venice does not publish how 1.2 was trained, so treat the link as the stated origin, not a full recipe.",
    },
    roleplay: {
      q: "What is the difference to Venice Role Play Uncensored?",
      a: "The Role Play variant is tuned for character work and dark or adult fiction. Venice caps its answers at 4K tokens instead of 8K, and it costs more per message. For everyday questions 1.2 is the better default.",
    },
    api: {
      q: "Can I use Venice Uncensored 1.2 over an API without a Venice account?",
      a: "Yes. {{appName}} serves it on OpenAI and Anthropic compatible endpoints under the ID {{generalId}}. Your first purchase unlocks API keys, plans start at {{apiSubPrice}} a month.",
    },
    free: {
      q: "Can I try it for free?",
      a: "Yes. {{guestCredits}} free credits a month without an account, {{freeCredits}} with a free one, {{maxCredits}} with the newsletter.",
    },
    explainerLink: "Abliterated vs uncensored models, explained",
    veniceAltLink: "Venice.ai alternatives compared",
    refusalLink: "Refusal Index: who answers, who refuses",
  },
  sources: {
    title: "Sources",
    intro:
      "Primary sources, checked {{checked}}. Prices and IDs on {{appName}} come from our live catalog.",
    veniceList:
      "Venice.ai: text model list (IDs, context, max output, date added)",
    veniceModel: "Venice.ai: Venice Uncensored 1.2 model page",
    dolphin: "Hugging Face: Dolphin-Mistral-24B-Venice-Edition weights",
  },
  cta: {
    title: "Run the test yourself.",
    subtitle:
      "{{guestCredits}} free credits a month, no account needed. Start with {{generalName}}.",
    start: "Chat with Venice Uncensored 1.2",
    models: "Compare all models",
  },
};
