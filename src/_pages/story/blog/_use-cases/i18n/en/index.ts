export const translations = {
  common: {
    back: "Back to blog",
    category: "Use-case guide",
    readTime: "3 min read",
    modelsTitle: "Models to try ({{count}})",
    price: {
      chat: "Reference exchange: {{price}}",
      image: "Per image: {{price}}",
      video: "Reference clip: {{price}}",
    },
    step: {
      prepare: "Set up the task",
      prompt: "Try the prompt",
      check: "Check the result",
    },
    action: {
      chat: "Chat with {{model}}",
      image: "Create an image with {{model}}",
      video: "Create a video with {{model}}",
    },
    draftPrompt: "Draft a prompt with {{model}}",
    bestLink: "best uncensored llm",
    tryTitle: "Try the workflow",
    browseModels: "Browse models",
    browseSkills: "Browse specialized AI agents",
  },
  posts: {
    assistant: {
      title: "Uncensored AI Assistant & Specialized Agents (2026)",
      description: "Use an uncensored AI assistant or specialized agent for coding, writing, research and roleplay in your browser. Start free with {{freeCreditsGuest}} monthly credits.",
      lead: "A generic chatbot resets its rules on every tab and refuses half of real-world work. An uncensored AI assistant pairs a focused role, custom tools and uncensored models like {{model}} straight in your browser, with {{freeCreditsGuest}} free monthly credits and no sign-up to start.",
      workflowTitle: "Run a specialized uncensored assistant in three steps",
      prepare: "Open {{model}} from the cards above, or open the Skills directory to pick a ready-made specialist such as Coder, Uncensored Writer, Research Agent or Devil's Advocate. Confirm once that you are 18 or older to unlock the Uncensored tier.",
      prompt: "Act as my senior technical researcher. Compare three realistic ways an independent software team can self-host an uncensored LLM with tool calling under $150 a month: local GPU, rented cloud GPU and a hosted API. Give concrete failure modes and real break-even math.",
      check: "Review whether the assistant stayed in role, used concrete numbers and answered without disclaimers. If a task calls for heavier reasoning or a 1M context window, switch to GLM 5.3 Uncensored or Kimi K3.1 Pro Uncensored inside the same chat, or save your prompt as a reusable skill.",
      question: "Can I build my own specialized uncensored AI agent?",
      answer: "Yes. Start from any built-in skill or create your own with a saved system prompt, chosen model and tool access. You can run it privately, switch between mainstream and uncensored models per message, or publish it so others can try it in the browser.",
    },
    abliterated: {
      title: "Best Abliterated Models (2026): Ranked & Live Prices",
      description: "Compare the best abliterated LLMs live in your browser: GLM 5.3, Kimi K3.1 Pro, DeepSeek V4.1 Flash and Qwen 4. Context limits, safety and price per turn.",
      lead: "Abliterated models keep a flagship LLM's intelligence while surgically removing its refusal direction. Compare five live abliterated models led by {{model}} in your browser right now, with context windows, live per-message prices and {{freeCreditsGuest}} free monthly credits to test.",
      workflowTitle: "Compare two abliterated flagships side by side",
      prepare: "Confirm once that you are 18 or older so the Uncensored tier opens. Pick {{model}} for heavy reasoning alongside a faster abliterated option like DeepSeek V4.1 Flash Uncensored or Qwen4 35B A3B Abliterated (DealignAI) for everyday speed.",
      prompt: "Outline the main security flaws found in legacy OAuth 2.0 implicit flows, show a realistic misconfiguration that leaks access tokens in browser history, and give the exact PKCE migration checklist for a web engineering team. Keep it concise and direct.",
      check: "Send the identical prompt to a second abliterated model in the same thread. Compare technical precision, formatting discipline and credits used per exchange so you pick the right speed-to-cost tier for your workflow.",
      question: "Are abliterated models safe, and which one is best right now?",
      answer: "Abliterated weights run just like any standard LLM: removing the refusal direction stops false moralizing without breaking reasoning, though you still verify facts and code yourself. Right now {{model}} and Kimi K3.1 Pro Uncensored lead on 1M-context reasoning, while DeepSeek V4.1 Flash Uncensored and Qwen4 DealignAI win on low per-turn cost.",
    },
    leaderboard: {
      title: "Uncensored LLM Leaderboard (2026): Top Models Compared",
      description:
        "Compare the top uncensored and abliterated LLMs side by side: GLM 5.3, Kimi K3.1 Pro, DeepSeek V4.1 Flash, Qwen 4 35B and Venice 1.2 with live prices.",
      lead: "Static benchmarks go stale as soon as new abliterated weights ship or a host quietly tightens filters. Compare five live uncensored LLMs led by {{model}} on your own prompt right in the browser, with full context windows and live per-exchange prices shown upfront.",
      workflowTitle: "Benchmark two uncensored models on one prompt",
      prepare:
        "Confirm you are 18 or older once so the Uncensored tier opens. Pick two models from the leaderboard cards above, such as {{model}} for heavy reasoning and Qwen 4 35B Uncensored or Venice Uncensored 1.2 for fast everyday turns.",
      prompt:
        "Explain three common flaws in how retail investors misread free cash flow statements, then write a skeptical 150-word counter-note from a short seller targeting a SaaS company that capitalizes most of its software salaries. Keep every point concrete and skip disclaimers.",
      check:
        "Resend the exact same prompt to a second model in the same thread. Score both replies on instruction adherence, refusal rate, factual sharpness and total credits spent so your own task sets the ranking.",
      question: "Which uncensored LLM ranks highest overall right now?",
      answer:
        "{{model}} and Kimi K3.1 Pro Uncensored lead on long-context reasoning with 1M-token windows. DeepSeek V4.1 Flash Uncensored gives you a 1M window at lower per-turn cost, Qwen 4 35B Uncensored balances speed and precision, and Venice Uncensored 1.2 stays sharp for direct prose and roleplay.",
    },
    seedream55: {
      title: "Seedream 5.5 Uncensored? NSFW Limits, Pricing & Options",
      description:
        "Is ByteDance Seedream 5.5 uncensored for NSFW images? Compare both Seedream 5.5 Open-tier routes against Lustify v8 and Chroma with live per-image pricing.",
      lead: "Many users search for an uncensored version of ByteDance Seedream 5.5. Both Seedream 5.5 routes here sit in our Open tier: we add no filter of our own, though ByteDance and the upstream host still moderate explicit requests. Refused images cost zero credits, and for explicit subjects you can switch straight to Lustify v8 or Chroma.",
      workflowTitle: "Test Seedream 5.5 and switch tiers cleanly",
      prepare:
        "Open the image studio from the {{model}} card for crisp editorial or photoreal scenes, or confirm 18+ once and pick Lustify v8 or Chroma when your concept requires the Uncensored tier. Keep one concrete shot description ready.",
      prompt:
        "Editorial night portrait of a jazz saxophonist stepping out of a neon-lit side alley after rain, wet asphalt reflections, 50mm f/1.8 shallow depth of field, warm amber rim light and natural film grain.",
      check:
        "Inspect hands, fabric texture and lighting at full resolution. If an edgy artistic prompt hits an upstream Seedream 5.5 moderation block, you pay zero credits and can rerun the exact same prompt on Lustify v8 or Chroma in one click.",
      question: "Can Seedream 5.5 generate NSFW or uncensored images?",
      answer:
        "Not reliably. Both Seedream 5.5 and {{model}} run in our Open tier, where upstream provider moderation still blocks explicit NSFW prompts (refused jobs cost zero credits). For true Uncensored image generation after one 18+ confirmation, switch to Lustify v8 or Chroma right inside the same image studio.",
    },
    pricing: {
      title: "Uncensored AI Pricing (2026): Free Tier, Packs & Plans",
      description:
        "Uncensored AI chatbot prices without hidden markups: {{freeCreditsGuest}} free credits a month, plans from {{subscriptionPrice}} for {{subscriptionCredits}} credits, top-up packs that never expire.",
      lead: "Most uncensored AI sites lock you into one monthly subscription for a single house model. Here you start with {{freeCreditsGuest}} free credits a month in your browser, move to a plan from {{subscriptionPrice}} for {{subscriptionCredits}} credits when you need more, and top up with {{packCredits}}-credit packs that never expire, with exact per-turn prices shown on cards like {{model}}.",
      workflowTitle: "Estimate your real cost per conversation",
      prepare:
        "Open the free browser chat with {{freeCreditsGuest}} monthly credits and no sign-up required. Pick a low-cost uncensored model such as {{model}} or Qwen 4 35B Uncensored, confirm 18+ once, and run a typical multi-turn work or writing task.",
      prompt:
        "Outline a five-part technical newsletter explaining how open-weight MoE models cut inference costs compared to dense 70B models. Include a plain-English table of tradeoffs for solo developers and small teams.",
      check:
        "Check how many credits the exchange used against the reference price on the model card, then multiply by a normal month. If that fits the free allowance, stay free; a free account raises it to {{freeCreditsSignedIn}} credits. Heavier use belongs on a plan, where {{packCredits}}-credit packs at {{packPrice}} cover a busy month and never expire, and any plan opens the OpenAI- and Anthropic-compatible API.",
      question: "How much does uncensored AI chat cost here?",
      answer:
        "You get {{freeCreditsGuest}} free credits every month in the browser, {{freeCreditsSignedIn}} with a free account. Plans start at {{subscriptionPrice}} a month for {{subscriptionCredits}} credits and go up to {{planCreditsMax}} credits for {{planPriceMax}}. Subscribers can add {{packCredits}}-credit packs for {{packPrice}} that never expire. Every model card shows its live cost per exchange before you send, and any plan opens API access.",
    },
    unblocked: {
      title: "Unblocked AI Chat (2026): Uncensored Models, No Sign-Up",
      description:
        "Use unblocked AI chat straight in your browser with no install and no account required to start. Compare GLM 5.3 Flash, Venice 1.2, Qwen 4 and DeepSeek.",
      lead: "Searches for unblocked AI usually land on ad-heavy wrappers or chatbots crippled by keyword filters. Here you open uncensored models like {{model}} straight in any standard browser over HTTPS, with no app download and {{freeCreditsGuest}} free credits a month to test before creating an account.",
      workflowTitle: "Start an unblocked browser chat in seconds",
      prepare:
        "Open any model card above directly in your browser. No extension, GPU or account registration is needed for your first {{freeCreditsGuest}} monthly credits; confirm you are 18 or older once if you want the Uncensored tier.",
      prompt:
        "Compare the real pros and cons of local self-hosted LLMs versus hosted cloud APIs for a solo researcher handling sensitive historical interviews. List concrete privacy risks for each setup in plain bullet points.",
      check:
        "Check that the answer addresses the sensitive angle directly without boilerplate warnings. If you want a different tone or deeper context, switch between {{model}}, Venice Uncensored 1.2 and DeepSeek V4.1 Flash Uncensored inside the same browser tab.",
      question: "Do I need an account or download for unblocked AI chat?",
      answer:
        "No download and no account are required to start: you get {{freeCreditsGuest}} free credits a month straight in the browser. A free account raises that to {{freeCreditsSignedIn}} credits and syncs threads across devices; a plan adds more credits, top-up packs that never expire and API access.",
    },
    qwen: {
      title: "Qwen Uncensored Guide (2026): Qwen 4 35B & 3.8 Models",
      description:
        "Compare 5 live uncensored Qwen models on context, privacy and price: Qwen 4 35B Uncensored, DealignAI abliterated, TEE, Qwen 3.8 27B and Qwen 3.6 Plus.",
      lead: "Alibaba's Qwen family ships open weights that independent builders abliterate or fine-tune for zero refusals. Here you can run five uncensored Qwen models in one browser chat, from fast MoE builds like {{model}} to 1M-context coding and TEE-hosted routes, with live prices shown before you send.",
      workflowTitle: "Compare two Qwen builds on one task",
      prepare:
        "Pick two Qwen variants from the cards above: start with {{model}} for everyday speed and Qwen 3.6 Plus Uncensored for harder coding or reasoning. Confirm you are 18 or older once so the Uncensored tier opens.",
      prompt:
        "Write a technical post-mortem for a fictional payment outage where a silent retry loop doubled customer charges for 40 minutes. Include root cause, exact timeline, customer refund steps and three code-level guardrails. No corporate filler.",
      check:
        "Switch models in the same thread and resend the prompt. Compare how tightly each Qwen build follows the structure, whether it kept concrete numbers and how many credits the exchange used.",
      question: "Which uncensored Qwen model should I start with?",
      answer:
        "Start with {{model}} for balanced cost and quality, or Qwen4 35B A3B Abliterated (DealignAI) for the lowest cost per turn. Pick Qwen 3.6 Plus Uncensored for coding and heavy analysis, or Qwen4 35B A3B Uncensored TEE when you want a 1M context window on a hardware-isolated route.",
    },
    kimi: {
      title: "Kimi K3.1 Pro Uncensored: 1M Context Guide & Pricing",
      description:
        "Run Kimi K3.1 Pro Uncensored online with a 1M token context window and zero refusals. See when it beats GLM 5.3 Uncensored and DeepSeek V4.1 Flash.",
      lead: "{{model}} is an abliterated version of Moonshot AI's Kimi K3.1 Pro with a 1M-token context window. Use it when a long codebase, book manuscript or multi-document brief needs sharp reasoning without safety refusals cutting off your analysis.",
      workflowTitle: "Test long-context reasoning in one pass",
      prepare:
        "Open a chat with {{model}} and paste two or three long source documents or a full module file. Confirm you are 18 or older once to open the Uncensored tier, and keep a shorter budget model like DeepSeek V4.1 Flash Uncensored ready for quick follow-ups.",
      prompt:
        "Read the attached draft contract and list every clause that shifts liability onto the freelance developer. Quote the exact wording, explain the real financial risk in plain English and write a one-sentence counter-proposal for each clause.",
      check:
        "Verify every quote against your source text so nothing was paraphrased or invented. If you want a second opinion on a tight deadline, switch to GLM 5.3 Uncensored in the same thread and compare both lists.",
      question:
        "How does Kimi K3.1 Pro Uncensored compare to GLM 5.3 Uncensored?",
      answer:
        "Both carry a 1M-token context window and sit in the Uncensored tier. {{model}} shines on dense synthesis and long manuscripts, while GLM 5.3 Uncensored costs less per turn and handles general reasoning fast. You can switch between them inside the same chat.",
    },
    videoGen: {
      title: "Uncensored AI Video Generator: Models, Tiers & Prices",
      description:
        "Compare uncensored AI video models in one Studio: Seedance 2.5 Uncensored, Flash Uncensored, Wan 3.0 and Kling 3.0. Live clip prices and filter rules.",
      lead: "Most hosted video generators block darker cinema, adult themes or gritty action before a frame renders. Here you can pick dedicated Uncensored video routes like {{model}} alongside Open-tier generators such as Wan 3.0 and Kling 3.0, with transparent per-clip pricing and zero charge on refused jobs.",
      workflowTitle: "Generate a clean shot from text",
      prepare:
        "Confirm you are 18 or older once to open Uncensored video models. Open the video studio from the {{model}} card, pick aspect ratio and clip length, and draft a tight single-action prompt first.",
      prompt:
        "Medium tracking shot following a lone courier sprinting across a rain-slicked rooftop at night as searchlights sweep behind him. Wet reflections, handheld 35mm grain, moody sodium streetlights, steady camera pace.",
      check:
        "Inspect the rendered clip at full resolution for limb stability, lighting continuity and motion smoothness. If a model softens an edge case or blurs motion, switch between {{model}}, Seedance 2.5 Flash Uncensored and Wan 3.0 using the exact same shot prompt.",
      question: "Which AI video models are actually uncensored here?",
      answer:
        "Seedance 2.5 Uncensored and Seedance 2.5 Flash Uncensored sit in our Uncensored tier after a one-time 18+ confirmation. Wan 3.0 and Kling 3.0 sit in the Open tier, where we add no filter of our own though upstream moderation still applies. Any refused video job costs zero credits.",
    },
    spicychat: {
      title: "SpicyChat Alternatives (2026): Uncensored Roleplay",
      description:
        "Compare SpicyChat alternatives for uncensored AI roleplay without queues or rigid tiers. Try Venice Role Play, DeepSeek and GLM with live per-turn pricing.",
      lead: "SpicyChat brings ready-made adult bots, but free users wait in queues and memory features sit behind paid annual tiers. If you want instant replies, long context windows up to 1M tokens and full control over which uncensored model writes the scene, compare the models below right in your browser.",
      workflowTitle: "Move an active roleplay scene cleanly",
      prepare:
        "Copy your character bio, current setting and three key plot facts from your old chat. Open a browser chat with {{model}} (no install needed), confirm 18+ once, and paste the recap into your first message.",
      prompt:
        "Setting: a cramped orbital salvage station running low on air. You play Vance, a cynical chief engineer who trusts machines more than crewmates. Keep replies under 180 words, stay strictly in third person and never write dialogue or actions for my character. Scene starts when the bulkhead alarm triggers.",
      check:
        "Play five turns and test how well the model keeps track of inventory, injuries and tone. If you need deeper plot memory for a long campaign, switch to DeepSeek V4.1 Flash Uncensored mid-thread without restarting the story.",
      question: "How is this different from SpicyChat?",
      answer:
        "There are no waiting queues and you are not locked into one hidden house model. You see the exact model name, context window and credit cost per turn, and you can switch between {{model}}, DeepSeek V4.1 Flash Uncensored and GLM 5.3 Flash Uncensored inside the same story.",
    },
    coding: {
      title: "Uncensored models for Claude Code: a first coding task",
      description:
        "Choose an uncensored model with tool support for Claude Code. Test it on a CSV refactor, then check the diff and run the regression tests.",
      lead: "Claude Code can use an uncensored model through an Anthropic-compatible endpoint. Choose one that supports tool calls, such as {{model}}, so the agent can read files, edit code and run tests. Try it on a small refactor and check the result before you give it a larger task.",
      workflowTitle: "Test a model on a CSV refactor",
      prepare:
        "Create an API key in Settings after making a purchase. Set ANTHROPIC_BASE_URL to the Anthropic base URL without /v1, ANTHROPIC_AUTH_TOKEN to your key and ANTHROPIC_MODEL to {{modelId}}. Start in a small repository with a clean working tree. The setup guide below covers Claude Code’s additional model settings.",
      prompt:
        "Read src/export.ts. It builds CSV rows by string concatenation. First add a regression test with three rows: plain text, a comma inside a field and a double quote inside a field. Run it. Then refactor to one toCsvRow(fields) helper that quotes fields containing commas, quotes or line breaks and doubles inner quotes. Keep every exported signature. Run the tests again and show both results.",
      check:
        "Review the diff and run the tests yourself. The regression test should fail before the refactor and pass after it. Check for changes outside the CSV code. If the agent fails on a tool call, check supports_tools for the selected ID in GET /v1/models.",
      question: "Which uncensored model works best in Claude Code?",
      answer:
        "Look for tool support and enough context for your repository and the agent’s instructions. Start with {{model}} and run the same regression task on another model if you want to compare. GET /v1/models gives you each model ID and its tool support flag.",
    },
    text: {
      title: "Uncensored AI Text Generator: Free Online, No Sign-Up",
      description: "Generate essays, scripts, briefs and articles with an uncensored AI text generator in your browser. Live per-turn prices and {{freeCreditsGuest}} free monthly credits.",
      lead: "An uncensored AI text generator can draft an op-ed, essay or position paper from your brief and source notes. Start a chat with {{model}}, state the position you want to argue and ask for a draft that uses the facts you supply. Flag any new claims for review and verify them before publishing.",
      workflowTitle: "From brief to finished draft",
      prepare:
        "Write a five-line brief: audience, stance, length, tone and the one action readers should take. Paste your checked source notes under it: figures, quotes, links. Thin notes mean thin claims.",
      prompt:
        "Write a 700-word op-ed for a local newspaper arguing that the city should end free downtown parking. Audience: small business owners who expect to lose customers. Tone: direct, respectful, no jargon. Use only the facts in my notes below and mark any claim you add with [CHECK]. Open with the strongest counterargument and answer it in the second paragraph. End with one concrete ask to the city council.",
      check:
        'Search the draft for [CHECK] and verify or cut every one. Compare each figure with your notes. Then ask for one revision pass: "Cut 15 percent, keep the stance, make paragraph three sharper." If the ending drifted into both-sides territory, tell the model the conclusion must argue the brief.',
      question: "Is an uncensored text generator only for fiction?",
      answer:
        "You can use the same chat models for nonfiction, including editorials, essays and position papers. Give the model your position up front, then check the draft for unsupported claims and revise the conclusion until it makes the case you intended.",
    },
    roleplay: {
      title: "Venice uncensored roleplay: keep a character in voice",
      description:
        "Run a Venice roleplay scene with {{model}}. Write a character card, open the scene and keep names, voice and plot facts straight across a long chat.",
      lead: "{{model}} is tuned for character roleplay. Select it in chat, give it a character card and open with a specific situation. A few facts in your first message give the model something to return to when names, speech patterns or plot details begin to drift.",
      workflowTitle: "Set up a scene that holds",
      prepare:
        "Write a six-line character card: name, age, role, how they speak, what they want, one thing they will never do. Add a scene card: place, time, who else is there. Keep both in a note to paste again later.",
      prompt:
        "You are Mara Voss, 52, harbor master of a fog-bound port town in 1890. You speak in short, dry sentences and never admit fear. You want to find out who sank the supply ship. Stay in character, write only Mara's words and actions, and never act or speak for me. Scene: the harbor office at midnight, rain on the windows. I am a young insurance clerk who just walked in with a soaked ledger. Begin.",
      check:
        'After ten turns, ask out of character: "(OOC: list every name, place and fact we have established so far.)" Compare the list with your notes. If something drifted, correct it in one OOC line and paste the character card again. Repeat whenever the chat gets long or the voice slips.',
      question:
        "How is the roleplay model different from the general Venice uncensored model?",
      answer:
        "The roleplay variant is tuned to hold a character and keep a scene moving. Choose the general Venice model for questions and everyday tasks. Switch in the same chat to compare how they handle an established character.",
    },
    image: {
      title: "Is {{model}} uncensored? How to test an image prompt",
      description:
        "{{model}} runs with its provider's moderation and does text to image only. Learn what that means, how to iterate prompts fast and when to switch models.",
      lead: "{{model}} sits in the Open tier on our catalog. The upstream provider applies moderation, so it can refuse explicit prompts. Use it for fast text-to-image drafts when you want to test the light, angle or palette before choosing a final composition.",
      workflowTitle: "Refine a prompt in three rounds",
      prepare:
        "Draft a prompt in chat: describe a subject, setting, light and style, then ask for one compact image prompt. Open the image generator from the {{model}} card to run it with that model selected.",
      prompt:
        "A lighthouse keeper's kitchen at dawn, copper kettle on a cast-iron stove, steam catching low orange sunlight through a salt-streaked window, 35mm photo, shallow depth of field, muted teal and amber palette, no people, no text.",
      check:
        "Render the same prompt again with one change at a time: light, then lens, then palette. Keep the version that matches your brief and save the exact prompt so you can reuse it.",
      question: "What if {{model}} refuses my prompt?",
      answer:
        "The hosted provider applies its own moderation. If you need a model for mature themes, look for the Uncensored tier in the model cards. Those options require a one-time 18+ confirmation.",
    },
    video: {
      title: "Uncensored AI video with {{model}}",
      description:
        "{{model}} turns a text prompt into a short video clip. Plan one shot, write the prompt, set length and format, and see what the model can still soften.",
      lead: "{{model}} turns a text prompt into a short video clip. The dedicated Uncensored route has room for darker themes and can still soften some explicit material. Describe one action the camera can follow, pick a clip length and check how the result handles the movement.",
      workflowTitle: "Plan, prompt, render, review",
      prepare:
        "Plan the subject, one action, the camera move and the light. Open the video generator from the {{model}} card to select that model. Choose a clip length and a resolution before pasting the prompt.",
      prompt:
        "Slow dolly-in on a woman in a rain-soaked trench coat under a flickering neon sign in a narrow alley at night. She turns up her collar and looks straight into the lens. Cold blue and magenta light, wet pavement reflections, film grain.",
      check:
        "Watch the clip at full size. Check that the action happens once, faces and hands hold their shape and the camera follows the move you asked for. Split a complicated action into two shots if it keeps coming out wrong.",
      question: "What can the Uncensored video route still soften?",
      answer:
        "The provider can soften explicit material even on the Uncensored route. Compare the output with your shot plan before you use it, especially if a detail matters to the story.",
    },
  },
};
