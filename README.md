# G.R.V.L. (Gemini Reactive Voice-controlled Loop)

Native mobile 'voice mode' or 'live mode' models are heavily throttled to maintain low latency. They refuse complex tasks, limit generation length, and restrict internal tool usage just to keep the conversation moving.

**G.R.V.L.** is a Chrome extension that bypasses this by initiating a continuous, hands-free dictation loop directly on the standard desktop version of Google Gemini. It gives your AI its brain back, letting you have a fluid voice conversation without sacrificing the model's actual intelligence.

## Core Features
* **Zero Server Storage (Privacy First):** Runs entirely within your browser's DOM. We do not route your conversations through third-party APIs or store a single line of your data.
* **Customizable Hot-Phrases:** You control the flow. Configure custom verbal commands to execute actions:
  * **Send Phrase** (e.g., "over to you")
  * **Deletion Phrase** (e.g., "scratch that")
  * **Interrupt Phrase** (e.g., "stop talking")
* **Smart UI Hooking:** Automatically clicks the native TTS (Listen) buttons, watches for generation states, and interrupts playback when it hears your custom interrupt phrase.

## Current Status
Currently in beta testing and preparing for official release on the Chrome Web Store. 

For beta testers and reviewers looking to manually install the current build via Developer Mode, please see the distribution guide on the [GRVL Landing Page Repository](link-to-your-website-repo).
