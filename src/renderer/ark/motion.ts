import { useEffect, useState } from "react";

const query = "(prefers-reduced-motion: reduce)";
function reduced() {
  return (
    document.documentElement.dataset.motion === "off" ||
    matchMedia(query).matches
  );
}

export function useReducedMotion() {
  const [value, set] = useState(reduced);
  useEffect(() => {
    const system = matchMedia(query);
    const update = () => set(reduced());
    const preferences = new MutationObserver(update);
    preferences.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-motion"],
    });
    system.addEventListener("change", update);
    update();
    return () => {
      preferences.disconnect();
      system.removeEventListener("change", update);
    };
  }, []);
  return value;
}
