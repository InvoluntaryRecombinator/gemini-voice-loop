const WIDGET_ID = "gvl-widget";
const GEMINI_PROMPT_SELECTOR = '.ql-editor[contenteditable="true"]';
const GEMINI_SEND_BUTTON_SELECTOR = 'button[aria-label="Send message"]';
const GEMINI_GENERATING_STOP_SELECTOR = 'mat-icon[data-mat-icon-name="stop"]';
const GEMINI_MORE_OPTIONS_SELECTOR = 'button[data-test-id="more-menu-button"]';
const GEMINI_TTS_BUTTON_SELECTOR = 'button[data-test-id="tts-button"]';

let isExpanded = false;
const SpeechRecognitionCtor = window.webkitSpeechRecognition;
const isSpeechRecognitionSupported =
  typeof SpeechRecognitionCtor === "function";

let recognition = null;
let isRecognizing = false;
let isStoppingRecognition = false;
let silenceTimer = null;
let secondaryButtonMode = "stop";
let generationObserver = null;
let isAwaitingGeminiResponse = false;
let sawGenerationStopIcon = false;
let isTriggeringTts = false;

function clearSilenceTimer() {
  if (silenceTimer) {
    clearTimeout(silenceTimer);
    silenceTimer = null;
  }
}

function getSecondaryActionButton() {
  return document.querySelector(`#${WIDGET_ID} .gvl-stop`);
}

function setSecondaryButtonMode(mode) {
  secondaryButtonMode = mode;

  const secondaryButton = getSecondaryActionButton();

  if (!secondaryButton) {
    return;
  }

  if (mode === "restart") {
    secondaryButton.textContent = "Restart Mic";
    secondaryButton.setAttribute("aria-label", "Restart microphone");
    return;
  }

  secondaryButton.textContent = "🛑 Stop";
  secondaryButton.setAttribute("aria-label", "Stop microphone");
}

function hasGenerationStopIcon() {
  return Boolean(document.querySelector(GEMINI_GENERATING_STOP_SELECTOR));
}

function getLatestMoreOptionsButton() {
  const moreButtons = Array.from(
    document.querySelectorAll(GEMINI_MORE_OPTIONS_SELECTOR)
  );

  return moreButtons.reverse().find((button) => {
    return !button.disabled && button.isConnected && button.getClientRects().length > 0;
  }) || null;
}

function getVisibleTtsButton() {
  const ttsButtons = Array.from(document.querySelectorAll(GEMINI_TTS_BUTTON_SELECTOR));

  return (
    ttsButtons.find((button) => {
      return !button.disabled && button.isConnected && button.getClientRects().length > 0;
    }) || null
  );
}

function handleGenerationStateChange() {
  if (!isAwaitingGeminiResponse) {
    return;
  }

  const generationStopVisible = hasGenerationStopIcon();

  if (generationStopVisible) {
    sawGenerationStopIcon = true;
    return;
  }

  if (!sawGenerationStopIcon || isTriggeringTts) {
    return;
  }

  isAwaitingGeminiResponse = false;
  sawGenerationStopIcon = false;
  isTriggeringTts = true;

  const latestMoreOptionsButton = getLatestMoreOptionsButton();

  if (!latestMoreOptionsButton) {
    console.warn(
      "[Gemini Voice Loop] Gemini response finished, but no More Options button was found for the latest message."
    );
    isTriggeringTts = false;
    return;
  }

  latestMoreOptionsButton.click();
  console.log("[Gemini Voice Loop] Opened More Options on the latest message");

  window.setTimeout(() => {
    const ttsButton = getVisibleTtsButton();

    if (!ttsButton) {
      console.warn(
        "[Gemini Voice Loop] More Options opened, but the Listen button was not found."
      );
      isTriggeringTts = false;
      return;
    }

    ttsButton.click();
    console.log("[Gemini Voice Loop] Triggered Gemini native TTS");
    setSecondaryButtonMode("restart");
    setWidgetState(true);
    isTriggeringTts = false;
  }, 150);
}

function startGenerationObserver() {
  if (generationObserver || !document.body) {
    return;
  }

  sawGenerationStopIcon = hasGenerationStopIcon();

  generationObserver = new MutationObserver(() => {
    handleGenerationStateChange();
  });

  generationObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
  });
}

function handleSilenceTimeout() {
  silenceTimer = null;

  const sendButton = document.querySelector(GEMINI_SEND_BUTTON_SELECTOR);

  if (sendButton && !sendButton.disabled) {
    sendButton.click();
    console.log("[Gemini Voice Loop] Silence timer reached, prompt sent");
    isAwaitingGeminiResponse = true;
    sawGenerationStopIcon = hasGenerationStopIcon();
  } else {
    console.warn(
      "[Gemini Voice Loop] Silence timer reached, but send button was unavailable or disabled."
    );
  }

  setWidgetState(false);

  if (recognition && isRecognizing) {
    isStoppingRecognition = true;
    recognition.stop();
    console.log("[Gemini Voice Loop] Speech recognition stopping after silence");
  }
}

function resetSilenceTimer() {
  clearSilenceTimer();
  silenceTimer = setTimeout(() => {
    handleSilenceTimeout();
  }, 4200);
}

function placeCaretAtEnd(element) {
  const selection = window.getSelection();

  if (!selection) {
    return false;
  }

  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}

function insertTextAtCursor(element, text) {
  if (!placeCaretAtEnd(element)) {
    return false;
  }

  try {
    const inserted = document.execCommand("insertText", false, text);

    if (inserted) {
      return true;
    }
  } catch (error) {
    console.warn("[Gemini Voice Loop] execCommand insertText failed:", error);
  }

  const selection = window.getSelection();

  if (!selection || selection.rangeCount === 0) {
    return false;
  }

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

  if (!promptInput) {
    console.warn("[Gemini Voice Loop] Gemini prompt input not found.");
    return false;
  }

  const existingText = promptInput.innerText || "";
  const needsLeadingSpace =
    existingText.trim().length > 0 && !/\s$/.test(existingText);
  const textToInsert = `${needsLeadingSpace ? " " : ""}${transcript}`;

  promptInput.focus();

  promptInput.dispatchEvent(
    new InputEvent("beforeinput", {
      bubbles: true,
      cancelable: true,
      inputType: "insertText",
      data: textToInsert,
    })
  );

  const didInsert = insertTextAtCursor(promptInput, textToInsert);

  if (!didInsert) {
    console.warn("[Gemini Voice Loop] Failed to inject transcript into prompt.");
    return false;
  }

  promptInput.dispatchEvent(
    new InputEvent("input", {
      bubbles: true,
      inputType: "insertText",
      data: textToInsert,
    })
  );

  promptInput.dispatchEvent(new Event("change", { bubbles: true }));
  promptInput.dispatchEvent(
    new KeyboardEvent("keyup", {
      bubbles: true,
      key: " ",
      code: "Space",
    })
  );

  return true;
}

function createRecognition() {
  if (!isSpeechRecognitionSupported) {
    console.warn(
      "[Gemini Voice Loop] webkitSpeechRecognition is not supported in this browser."
    );
    return null;
  }

  if (recognition) {
    return recognition;
  }

  recognition = new SpeechRecognitionCtor();
  recognition.continuous = true;
  recognition.interimResults = false;

  recognition.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];

      if (!result.isFinal) {
        continue;
      }

      const transcript = result[0]?.transcript?.trim();

      if (transcript) {
        console.log(`[GVL Captured Text]: ${transcript}`);
        const didInject = injectTranscriptIntoPrompt(transcript);

        if (didInject) {
          clearTimeout(silenceTimer);
          resetSilenceTimer();
        }
      }
    }
  };

  recognition.onerror = (event) => {
    console.error("[Gemini Voice Loop] Speech recognition error:", event.error);

    if (event.error === "not-allowed" || event.error === "audio-capture") {
      clearSilenceTimer();
      setWidgetState(false);
    }
  };

  recognition.onend = () => {
    const wasManualStop = isStoppingRecognition;

    isRecognizing = false;
    isStoppingRecognition = false;
    clearSilenceTimer();

    console.log("[Gemini Voice Loop] Speech recognition ended");

    if (wasManualStop || isExpanded) {
      setWidgetState(false);
    }
  };

  return recognition;
}

function startRecognition() {
  const recognitionInstance = createRecognition();

  if (!recognitionInstance) {
    return false;
  }

  if (isRecognizing) {
    return true;
  }

  try {
    recognitionInstance.start();
    isRecognizing = true;
    isStoppingRecognition = false;
    isAwaitingGeminiResponse = false;
    sawGenerationStopIcon = false;
    setSecondaryButtonMode("stop");
    console.log("[Gemini Voice Loop] Speech recognition started");
    return true;
  } catch (error) {
    console.error("[Gemini Voice Loop] Failed to start speech recognition:", error);
    setWidgetState(false);
    return false;
  }
}

function stopRecognition() {
  if (!recognition || !isRecognizing) {
    clearSilenceTimer();
    return;
  }

  clearSilenceTimer();
  isStoppingRecognition = true;
  setSecondaryButtonMode("stop");

  try {
    recognition.stop();
    console.log("[Gemini Voice Loop] Speech recognition stopping");
  } catch (error) {
    console.error("[Gemini Voice Loop] Failed to stop speech recognition:", error);
    isStoppingRecognition = false;
    isRecognizing = false;
    setWidgetState(false);
  }
}

function setWidgetState(expanded) {
  const widget = document.getElementById(WIDGET_ID);

  if (!widget) {
    return;
  }

  isExpanded = expanded;
  widget.classList.toggle("gvl-expanded", isExpanded);
  widget.classList.toggle("gvl-collapsed", !isExpanded);

  const toggleButton = widget.querySelector(".gvl-toggle");
  const panel = widget.querySelector(".gvl-panel");

  if (toggleButton) {
    toggleButton.setAttribute("aria-expanded", String(isExpanded));
    toggleButton.setAttribute(
      "aria-label",
      isExpanded
        ? "Collapse Gemini Voice Loop controls"
        : "Expand Gemini Voice Loop controls"
    );
  }

  if (panel) {
    panel.setAttribute("aria-hidden", String(!isExpanded));
  }

  console.log(
    `[Gemini Voice Loop] Widget ${isExpanded ? "expanded" : "collapsed"}`
  );
}

function createWidget() {
  const widget = document.createElement("div");
  widget.id = WIDGET_ID;
  widget.className = "gvl-widget gvl-collapsed";
  widget.setAttribute("role", "complementary");
  widget.setAttribute("aria-label", "Gemini Voice Loop controls");

  widget.innerHTML = `
    <div class="gvl-widget-shell">
      <button
        type="button"
        class="gvl-toggle"
        aria-expanded="false"
        aria-label="Expand Gemini Voice Loop controls"
      >
        <span class="gvl-toggle-icon" aria-hidden="true">🎙️</span>
      </button>
      <div class="gvl-panel" aria-hidden="true">
        <button type="button" class="gvl-stop">🛑 Stop</button>
      </div>
    </div>
  `;

  const toggleButton = widget.querySelector(".gvl-toggle");
  const stopButton = widget.querySelector(".gvl-stop");

  toggleButton?.addEventListener("click", () => {
    if (isExpanded) {
      stopRecognition();
      setWidgetState(false);
      return;
    }

    setWidgetState(true);

    if (!startRecognition()) {
      setWidgetState(false);
    }
  });

  stopButton?.addEventListener("click", () => {
    if (secondaryButtonMode === "restart") {
      console.log("[Gemini Voice Loop] Restart microphone clicked");
      setWidgetState(true);

      if (!startRecognition()) {
        setWidgetState(false);
      }

      return;
    }

    console.log("[Gemini Voice Loop] Stop button clicked");
    clearSilenceTimer();
    stopRecognition();
    setWidgetState(false);
  });

  setSecondaryButtonMode("stop");
  return widget;
}

function mountWidget() {
  let widget = document.getElementById(WIDGET_ID);

  if (!widget) {
    widget = createWidget();
  }

  if (!document.body) {
    return false;
  }

  if (widget.parentElement !== document.body) {
    document.body.appendChild(widget);
  }

  return true;
}

function observePromptMount() {
  if (mountWidget()) {
    console.log("[Gemini Voice Loop] Widget mounted");
  }

  startGenerationObserver();

  const observer = new MutationObserver(() => {
    mountWidget();
    startGenerationObserver();
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", observePromptMount, {
    once: true,
  });
} else {
  observePromptMount();
}
