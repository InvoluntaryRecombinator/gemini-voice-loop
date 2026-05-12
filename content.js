const WIDGET_ID = "gvl-widget";

let isExpanded = false;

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
    setWidgetState(!isExpanded);
  });

  stopButton?.addEventListener("click", () => {
    console.log("[Gemini Voice Loop] Stop button clicked");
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
