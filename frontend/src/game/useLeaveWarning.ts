// From scratch: warn before leaving the page with unsaved changes.
// The app uses <BrowserRouter>, which can't block navigation (react-router's
// useBlocker needs a data router), so this catches the two common ways out:
// closing/reloading the tab, and clicking a link (e.g. the navbar).

import { useEffect } from "react";

export const LEAVE_MESSAGE =
  "You have unsaved changes to your questions. Leave without saving?";

export function useLeaveWarning(when: boolean) {
  useEffect(() => {
    if (!when) return;

    // Closing or reloading the tab: the browser shows its own message.
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = ""; // older browsers need this set
    };

    // Clicking a link. Runs before react-router's own click handler
    // (capture phase on document), so it can stop the navigation.
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!link || link.getAttribute("target") === "_blank") return;
      if (!confirm(LEAVE_MESSAGE)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [when]);
}
