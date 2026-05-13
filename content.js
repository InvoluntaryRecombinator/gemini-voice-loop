const WIDGET_ID = "gvl-widget";
const GEMINI_PROMPT_SELECTOR = '.ql-editor[contenteditable="true"]';
const GEMINI_SEND_BUTTON_SELECTOR = 'button[aria-label="Send message"]';
const GEMINI_GENERATING_STOP_SELECTOR = 'mat-icon[data-mat-icon-name="stop"]';
const GEMINI_MORE_OPTIONS_SELECTOR = 'button[data-test-id="more-menu-button"]';
const GEMINI_TTS_BUTTON_SELECTOR = 'button[data-test-id="tts-button"]';
const GEMINI_TTS_PAUSE_SELECTOR = 'button[aria-label="Pause"], [aria-label*="Pause"]';

let isExpanded = false;
let customTriggerPhrase = "over to you";
const SpeechRecognitionCtor = window.webkitSpeechRecognition;
const isSpeechRecognitionSupported = typeof SpeechRecognitionCtor === "function";

let recognition = null;
let isRecognizing = false;
let isStoppingRecognition = false;
let secondaryButtonMode = "stop";
let isSettingsOpen = false;

// Intervals
let generationInterval = null;
let ttsInterval = null;

// --- WIDGET & UI HELPERS ---
function getSecondaryActionButton() { return document.querySelector(`#${WIDGET_ID} .gvl-stop`); }
function getSettingsPanel() { return document.querySelector(`#${WIDGET_ID} .gvl-settings-panel`); }
function getSettingsInput() { return document.querySelector(`#${WIDGET_ID} .gvl-settings-input`); }
function getSettingsSaveButton() { return document.querySelector(`#${WIDGET_ID} .gvl-settings-save`); }

function updateSettingsInputValue() {
  const settingsInput = getSettingsInput();
  if (settingsInput) settingsInput.value = customTriggerPhrase;
}

function setSettingsPanelState(open) {
  isSettingsOpen = open;
  const widget = document.getElementById(WIDGET_ID);
  const settingsPanel = getSettingsPanel();

  if (!widget || !settingsPanel) return;

  widget.classList.toggle("gvl-settings-open", isSettingsOpen);
  settingsPanel.setAttribute("aria-hidden", String(!isSettingsOpen));

  if (isSettingsOpen) {
    updateSettingsInputValue();
    getSettingsInput()?.focus();
    getSettingsInput()?.select();
  }
}

function loadCustomTriggerPhrase() {
  if (!chrome?.storage?.sync) return;
  chrome.storage.sync.get(["gvlTriggerPhrase"], (result) => {
    const savedPhrase = result?.gvlTriggerPhrase;
    if (typeof savedPhrase === "string" && savedPhrase.trim()) {
      customTriggerPhrase = savedPhrase.trim();
      updateSettingsInputValue();
      console.log("[GVL] Loaded saved trigger phrase");
    }
  });
}

function setSecondaryButtonMode(mode) {
  secondaryButtonMode = mode;
  const secondaryButton = getSecondaryActionButton();
  if (!secondaryButton) return;

  if (mode === "restart") {
    secondaryButton.textContent = "Restart Mic";
    secondaryButton.setAttribute("aria-label", "Restart microphone");
  } else {
    secondaryButton.textContent = "🛑 Stop";
    secondaryButton.setAttribute("aria-label", "Stop microphone");
  }
}

// --- DOM INJECTION ---
function escapeRegExp(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

function placeCaretAtEnd(element) {
  const selection = window.getSelection();
  if (!selection) return false;
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}

function insertTextAtCursor(element, text) {
  if (!placeCaretAtEnd(element)) return false;
  try {
    const inserted = document.execCommand("insertText", false, text);
    if (inserted) return true;
  } catch (error) {}

  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return false;
  const range = selection.getRangeAt(0);
  range.deleteContents();
  const textNode = document.createTextNode(text);
  range.insertNode(textNode);
  range.setStartAfter(textNode);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}

function injectTranscriptIntoPrompt(transcript) {
  const promptInput = document.querySelector(GEMINI_PROMPT_SELECTOR);
  if (!promptInput) return false;

  const existingText = promptInput.innerText || "";
  const needsLeadingSpace = existingText.trim().length > 0 && !/\s$/.test(existingText);
  const textToInsert = `${needsLeadingSpace ? " " : ""}${transcript}`;

  promptInput.focus();
  promptInput.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data: textToInsert }));
  if (!insertTextAtCursor(promptInput, textToInsert)) return false;

  promptInput.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: textToInsert }));
  promptInput.dispatchEvent(new Event("change", { bubbles: true }));
  promptInput.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: " ", code: "Space" }));
  return true;
}

function transcriptHasTriggerPhrase(transcript) {
  const normalizedPhrase = customTriggerPhrase.trim().toLowerCase();
  return normalizedPhrase ? transcript.toLowerCase().includes(normalizedPhrase) : false;
}

function stripTriggerPhrase(transcript) {
  const normalizedPhrase = customTriggerPhrase.trim();
  if (!normalizedPhrase) return transcript.trim();
  const triggerRegex = new RegExp(escapeRegExp(normalizedPhrase), "gi");
  return transcript.replace(triggerRegex, "").replace(/\s+/g, " ").trim();
}

// --- THE HUMAN-SPEED RELAY & SMART DOUBLE-TAP ---

function sendGeminiPrompt() {
  const sendButton = document.querySelector(GEMINI_SEND_BUTTON_SELECTOR);
  if (sendButton && !sendButton.disabled) {
    sendButton.click();
    console.log("[GVL] Prompt sent.");
    setTimeout(startGenerationCheck, 2000);
    return true;
  }
  return false;
}

function startGenerationCheck() {
  if (generationInterval) clearInterval(generationInterval);
  console.log("[GVL] Waiting for generation to finish...");

  generationInterval = setInterval(() => {
    const stopIcon = document.querySelector(GEMINI_GENERATING_STOP_SELECTOR);
    if (!stopIcon) {
      clearInterval(generationInterval);
      generationInterval = null;
      console.log("[GVL] Generation complete.");
      
      // Wait 500ms before starting the UI clicks so the DOM settles
      setTimeout(triggerListenFlow, 500);
    }
  }, 500);
}

function triggerListenFlow() {
  const moreBtns = Array.from(document.querySelectorAll(GEMINI_MORE_OPTIONS_SELECTOR));
  // Grab absolute newest menu button
  const latestMoreBtn = moreBtns.reverse().find(btn => !btn.disabled && btn.isConnected && btn.getClientRects().length > 0);

  if (!latestMoreBtn) {
    console.warn("[GVL] Could not find the 3-dots menu.");
    failsafeMicStart();
    return;
  }
  
  latestMoreBtn.click();
  console.log("[GVL] Clicked 3-dots menu.");

  // Wait 500ms for menu to open, then click Listen
  setTimeout(() => {
    const ttsBtns = Array.from(document.querySelectorAll(GEMINI_TTS_BUTTON_SELECTOR));
    const latestTtsBtn = ttsBtns.reverse().find(btn => !btn.disabled && btn.isConnected && btn.getClientRects().length > 0);

    if (!latestTtsBtn) {
      console.warn("[GVL] Could not find Listen button.");
      failsafeMicStart();
      return;
    }

    latestTtsBtn.click();
    console.log("[GVL] First Listen click sent. Verifying...");

    // Wait 800ms to see if the Pause button appears (Verification Gap)
    setTimeout(() => {
      const pauseBtns = Array.from(document.querySelectorAll(GEMINI_TTS_PAUSE_SELECTOR));
      const isPlaying = pauseBtns.some(btn => btn && btn.isConnected && window.getComputedStyle(btn).display !== "none");

      if (isPlaying) {
        console.log("[GVL] Audio playing successfully on first click.");
        finalizeTtsAndWatch();
      } else {
        console.log("[GVL] Click swallowed by UI. Executing second click...");
        
        // Menu usually closes on a swallowed click. Open it again.
        latestMoreBtn.click();
        
        // Wait 500ms for menu to open again, then click Listen again
        setTimeout(() => {
          const retryTtsBtns = Array.from(document.querySelectorAll(GEMINI_TTS_BUTTON_SELECTOR));
          const retryTtsBtn = retryTtsBtns.reverse().find(btn => !btn.disabled && btn.isConnected && btn.getClientRects().length > 0);
          
          if (retryTtsBtn) retryTtsBtn.click();
          console.log("[GVL] Second Listen click sent.");
          
          finalizeTtsAndWatch();
        }, 500);
      }
    }, 800);
  }, 500);
}

function finalizeTtsAndWatch() {
  setSecondaryButtonMode("restart");
  setWidgetState(true);
  
  // Wait 3000ms (3 seconds) for audio server to load BEFORE we check if it's over
  setTimeout(() => {
    console.log("[GVL] Watching for audio to end...");
    if (ttsInterval) clearInterval(ttsInterval);
    
    ttsInterval = setInterval(() => {
      const pauseBtns = Array.from(document.querySelectorAll(GEMINI_TTS_PAUSE_SELECTOR));
      const isPlaying = pauseBtns.some(btn => btn && btn.isConnected && window.getComputedStyle(btn).display !== "none");
      
      if (!isPlaying) {
        clearInterval(ttsInterval);
        ttsInterval = null;
        console.log("[GVL] Audio finished. Restarting Mic.");
        
        setTimeout(() => {
          setWidgetState(true);
          startRecognition();
        }, 1000); // Wait 1 second after audio ends before mic goes hot
      }
    }, 500);
  }, 3000);
}

function failsafeMicStart() {
  setWidgetState(true);
  startRecognition();
}

// --- WATCHDOG VARIABLES ---
let silenceRetries = 0;
const MAX_SILENCE_RETRIES = 5;

// --- SPEECH ENGINE ---
function createRecognition() {
  if (!isSpeechRecognitionSupported) return null;
  if (recognition) return recognition;

  recognition = new SpeechRecognitionCtor();
  recognition.continuous = true;
  recognition.interimResults = false;

  recognition.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      if (!event.results[i].isFinal) continue;

      const transcript = event.results[i][0]?.transcript?.trim();
      if (transcript) {
        // Reset the watchdog because we heard actual speech
        silenceRetries = 0; 
        
        console.log(`[GVL Captured Text]: ${transcript}`);
        const shouldSend = transcriptHasTriggerPhrase(transcript);
        const finalTranscript = shouldSend ? stripTriggerPhrase(transcript) : transcript;

        if (!finalTranscript) {
          if (shouldSend) { sendGeminiPrompt(); stopRecognition(); setWidgetState(false); }
          continue;
        }

        const didInject = injectTranscriptIntoPrompt(finalTranscript);
        if (didInject && shouldSend) {
          sendGeminiPrompt();
          stopRecognition();
          setWidgetState(false);
        }
      }
    }
  };

  recognition.onerror = (event) => {
    // 'no-speech' is thrown right before Chrome kills the mic due to silence
    if (event.error === "no-speech") {
       console.log("[GVL] Silence detected by browser.");
    } else if (event.error === "not-allowed" || event.error === "audio-capture") {
       setWidgetState(false);
    }
  };

  recognition.onend = () => {
    isRecognizing = false;
    
    // If user manually stopped it, or sent a prompt, stay dead.
    if (isStoppingRecognition || !isExpanded) {
      isStoppingRecognition = false;
      if (isExpanded) setWidgetState(false);
      return;
    }

    // Watchdog: If mic died from silence, try to restart it up to 5 times.
    if (silenceRetries < MAX_SILENCE_RETRIES) {
      silenceRetries++;
      console.log(`[GVL] Mic timeout. Watchdog restarting (${silenceRetries}/${MAX_SILENCE_RETRIES})...`);
      startRecognition();
    } else {
      console.log("[GVL] Max silence retries reached. Shutting down mic.");
      silenceRetries = 0; // Reset for next manual start
      setWidgetState(false);
    }
  };

  return recognition;
}

function startRecognition() {
  const recognitionInstance = createRecognition();
  if (!recognitionInstance) return false;
  if (isRecognizing) return true;

  try {
    recognitionInstance.start();
    isRecognizing = true;
    isStoppingRecognition = false;
    setSecondaryButtonMode("stop");
    console.log("[GVL] Mic hot.");
    return true;
  } catch (error) {
    setWidgetState(false);
    return false;
  }
}

function stopRecognition() {
  if (generationInterval) clearInterval(generationInterval);
  if (ttsInterval) clearInterval(ttsInterval);

  if (!recognition || !isRecognizing) return;
  isStoppingRecognition = true;
  setSecondaryButtonMode("stop");

  try {
    recognition.stop();
    console.log("[GVL] Mic stopped.");
  } catch (error) {
    isStoppingRecognition = false;
    isRecognizing = false;
    setWidgetState(false);
  }
}

// --- WIDGET MOUNTING ---
function setWidgetState(expanded) {
  const widget = document.getElementById(WIDGET_ID);
  if (!widget) return;

  isExpanded = expanded;
  widget.classList.toggle("gvl-expanded", isExpanded);
  widget.classList.toggle("gvl-collapsed", !isExpanded);

  const toggleButton = widget.querySelector(".gvl-toggle");
  const panel = widget.querySelector(".gvl-panel");

  if (toggleButton) {
    toggleButton.setAttribute("aria-expanded", String(isExpanded));
    toggleButton.setAttribute("aria-label", isExpanded ? "Collapse" : "Expand");
  }
  if (panel) panel.setAttribute("aria-hidden", String(!isExpanded));
  if (!isExpanded) setSettingsPanelState(false);
}

function createWidget() {
  const widget = document.createElement("div");
  widget.id = WIDGET_ID;
  widget.className = "gvl-widget gvl-collapsed";
  widget.innerHTML = `
    <div class="gvl-widget-shell">
      <button type="button" class="gvl-toggle" aria-expanded="false"><span class="gvl-toggle-icon" aria-hidden="true">🎙️</span></button>
      <div class="gvl-panel" aria-hidden="true">
        <button type="button" class="gvl-stop">🛑 Stop</button>
        <button type="button" class="gvl-settings-toggle">⚙️</button>
      </div>
      <div class="gvl-settings-panel" aria-hidden="true">
        <div style="display: flex; flex-direction: column; gap: 8px; padding: 4px;">
          <label for="gvl-phrase-input" style="font-size: 13px; opacity: 0.85; font-family: inherit;">Custom Trigger Phrase</label>
          <div style="display: flex; gap: 6px;">
            <input id="gvl-phrase-input" type="text" class="gvl-settings-input" placeholder="e.g. over to you" value="${customTriggerPhrase}" style="flex-grow: 1;" />
            <button type="button" class="gvl-settings-save">Save</button>
          </div>
        </div>
      </div>
    </div>
  `;

  widget.querySelector(".gvl-toggle")?.addEventListener("click", () => {
    if (isExpanded) { stopRecognition(); setWidgetState(false); return; }
    setWidgetState(true);
    if (!startRecognition()) setWidgetState(false);
  });

  widget.querySelector(".gvl-stop")?.addEventListener("click", () => {
    if (secondaryButtonMode === "restart") {
      setWidgetState(true);
      if (!startRecognition()) setWidgetState(false);
      return;
    }
    stopRecognition();
    setWidgetState(false);
  });

  widget.querySelector(".gvl-settings-toggle")?.addEventListener("click", () => setSettingsPanelState(!isSettingsOpen));

  widget.querySelector(".gvl-settings-save")?.addEventListener("click", () => {
    const input = widget.querySelector(".gvl-settings-input");
    customTriggerPhrase = input?.value?.trim() || "over to you";
    if (input) input.value = customTriggerPhrase;
    if (chrome?.storage?.sync) {
      chrome.storage.sync.set({ gvlTriggerPhrase: customTriggerPhrase }, () => {
        const btn = widget.querySelector(".gvl-settings-save");
        btn.textContent = "Saved!";
        window.setTimeout(() => { btn.textContent = "Save"; }, 1200);
      });
    }
  });

  setSecondaryButtonMode("stop");
  return widget;
}

function mountWidget() {
  let widget = document.getElementById(WIDGET_ID);
  if (!widget) widget = createWidget();
  if (document.body && widget.parentElement !== document.body) document.body.appendChild(widget);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountWidget, { once: true });
} else {
  mountWidget();
}
loadCustomTriggerPhrase();