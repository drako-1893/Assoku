const DEFAULT_TIP_LOAD_MS = 2400;

export function openTipDialog(dialog, duration = DEFAULT_TIP_LOAD_MS) {
  const button = dialog.querySelector(
    'form[method="dialog"] .session-primary, form[method="dialog"] button[type="submit"], [data-tip-dismiss]',
  );
  if (!button) {
    dialog.showModal();
    return;
  }

  button.disabled = true;
  button.dataset.tipLoading = "";
  button.style.setProperty("--tip-load-duration", `${duration}ms`);

  function guardCancel(event) {
    if (button.disabled) event.preventDefault();
  }

  let timer;
  function unlock() {
    clearTimeout(timer);
    delete button.dataset.tipLoading;
    button.style.removeProperty("--tip-load-duration");
    button.disabled = false;
    if (dialog.open) button.focus();
  }

  function cleanup() {
    clearTimeout(timer);
    dialog.removeEventListener("cancel", guardCancel);
    delete button.dataset.tipLoading;
    button.style.removeProperty("--tip-load-duration");
    button.disabled = false;
  }

  dialog.addEventListener("cancel", guardCancel);
  dialog.addEventListener("close", cleanup, { once: true });
  dialog.showModal();
  timer = setTimeout(unlock, duration);
}
