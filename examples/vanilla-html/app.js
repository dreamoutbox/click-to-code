let count = 0;

const countEl = document.getElementById("count-value");
const incBtn = document.getElementById("inc-btn");
const decBtn = document.getElementById("dec-btn");
const resetBtn = document.getElementById("reset-btn");
const form = document.getElementById("feedback-form");
const emailInput = document.getElementById("email-input");
const statusEl = document.getElementById("feedback-status");

function renderCount() {
  if (countEl) {
    countEl.textContent = String(count);
  }
}

incBtn?.addEventListener("click", () => {
  count += 1;
  renderCount();
});

decBtn?.addEventListener("click", () => {
  count -= 1;
  renderCount();
});

resetBtn?.addEventListener("click", () => {
  count = 0;
  renderCount();
});

form?.addEventListener("submit", (event) => {
  event.preventDefault();
  if (statusEl && emailInput instanceof HTMLInputElement) {
    statusEl.textContent = `Thanks! Saved feedback for ${emailInput.value}.`;
  }
});
