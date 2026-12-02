"use client";

import { useEffect, useState } from "react";

/** Değer değişmeyi bıraktıktan `delay` ms sonra güncellenir (yazarken her tuşta istek atılmasın) */
export function useDebounced<T>(value: T, delay = 600): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(id);
  }, [value, delay]);
  return debounced;
}
