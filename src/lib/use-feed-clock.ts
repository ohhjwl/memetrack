import { useEffect, useState } from "react";

/** Now, ticking slowly enough for "read 20s ago". */
export function useFeedClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}
