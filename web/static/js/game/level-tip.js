import { gameProgress } from "../shared/progress.js";
import { openTipDialog } from "../shared/tip-dialog.js";

export function showLevelTips(tags) {
  const pending = [...document.querySelectorAll("dialog[data-level-tag]")]
    .filter(tip => tags.includes(tip.dataset.levelTag));

  function showNext() {
    if (!pending.length) return;
    const openDialog = document.querySelector("dialog[open]");
    if (openDialog) {
      openDialog.addEventListener("close", showNext, { once: true });
      return;
    }

    const player = gameProgress.username ? `account:${gameProgress.username}` : "guest";
    while (pending.length) {
      const tip = pending.shift();
      const key = `archivo-nocturno:level-tip:${player}:${tip.dataset.levelTag}`;
      try {
        if (localStorage.getItem(key) === "1") continue;
      } catch {
        // The tip is still available when browser storage is disabled.
      }

      openTipDialog(tip);
      try {
        localStorage.setItem(key, "1");
      } catch {
        // The player can dismiss the tip even when the preference cannot be saved.
      }
      tip.addEventListener("close", showNext, { once: true });
      return;
    }
  }

  showNext();
}
