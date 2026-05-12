const WIDGET_ID = "gvl-widget";

let isExpanded = false;
const SpeechRecognitionCtor = window.webkitSpeechRecognition;
const isSpeechRecognitionSupported =
  typeof SpeechRecognitionCtor === "function";

let recognition = null;
let isRecognizing = false;
let isStoppingRecognition = false;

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
      }
    }
  };

  recognition.onerror = (event) => {
    console.error("[Gemini Voice Loop] Speech recognition error:", event.error);

    if (event.error === "not-allowed" || event.error === "audio-capture") {
      setWidgetState(false);
    }
  };

  recognition.onend = () => {
    const wasManualStop = isStoppingRecognition;

    isRecognizing = false;
    isStoppingRecognition = false;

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
    return;
  }

  isStoppingRecognition = true;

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
    console.log("[Gemini Voice Loop] Stop button clicked");
    stopRecognition();
    setWidgetState(false);
  });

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

  const observer = new MutationObserver(() => {
    mountWidget();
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
